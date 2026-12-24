const express = require('express');
const { pool, conTimeout } = require('../config/db');
const { MAX_PDF_DATA_URL_CHARS, censurarValor, normalizarEntero } = require('../config/env');
const { registrarAuditoria, ajustarContadorSiUsuario } = require('../services/auditoria');
const { exigirSesionEnBase, exigirRol } = require('../middleware/seguridad');
const { cola, exigir } = require('../services/archivos');
const { transaction } = require('../config/db');
async function estado(db, sid) {
  const [[r]] = await db.execute('SELECT datos FROM gd_cola WHERE sid=? AND vence>UTC_TIMESTAMP()', [sid]);
  return r ? JSON.parse(r.datos) : { cola: [], documentoActivo: '', borrador: {}, actualizadoEn: Date.now() };
}
// mysql2 usa dateStrings y conserva la hora de la sesión SQL.
function horaRegistro(fecha) {
  const partes = String(fecha || '').trim().match(/(?:^|[T\s])(\d{2}:\d{2})(:\d{2})?(?:[.Z+\s-]|$)/);
  return partes ? partes[1] + (partes[2] || ':00') : '';
}

function crearDocumentosRouter() {
  const router = express.Router();
  router.get(
    '/indexamiento/estado',
    exigirSesionEnBase,
    exigirRol(['administrador', 'usuario']),
    async (req, res) => {
      res.json({ status: 'success', estado: await estado(pool, req.sesion.sid) });
    },
  );
  router.put(
    '/indexamiento/estado',
    exigirSesionEnBase,
    exigirRol(['administrador', 'usuario']),
    async (req, res) => {
      const sid = req.sesion.sid;
      const saved = await transaction(async (db) => {
        const [[s]] = await db.execute('SELECT sid FROM gd_sesiones WHERE sid=? FOR UPDATE', [sid]);
        exigir(s, 401);
        const value = cola(req.body || {}, await estado(db, sid));
        await db.execute(
          'INSERT INTO gd_cola (sid,datos,vence) VALUES (?,?,UTC_TIMESTAMP()+INTERVAL 30 MINUTE) ON DUPLICATE KEY UPDATE datos=VALUES(datos),vence=VALUES(vence)',
          [sid, JSON.stringify(value)],
        );
        return value;
      });
      res.json({ status: 'success', estado: saved });
    },
  );
  router.delete(
    '/indexamiento/estado',
    exigirSesionEnBase,
    exigirRol(['administrador', 'usuario']),
    async (req, res) => {
      await pool.execute('DELETE FROM gd_cola WHERE sid=?', [req.sesion.sid]);
      res.json({ status: 'success' });
    },
  );
  router.use(['/clientes', '/control-tiempos'], (req, res, next) => {
    for (const [k, v] of Object.entries(req.body || {})) {
      exigir(v === null || ['string', 'number', 'boolean'].includes(typeof v));
      if (typeof v === 'string')
        exigir(v.length <= (k === 'observaciones' ? 4000 : 512) && !v.includes(String.fromCharCode(0)));
    }
    next();
  });
  router.get('/reportes/:id/pdf', exigirSesionEnBase, async (req, res) => {
    const id = Number(req.params.id);
    exigir(Number.isSafeInteger(id) && id > 0);
    const [[pdf]] = await pool.execute(
      'SELECT v.contenido FROM gd_envios v JOIN documentos d ON d.id=v.doc WHERE v.sid=? AND v.doc=? AND v.vence>UTC_TIMESTAMP() AND (d.usuario_indexo=? OR ?=1)',
      [req.sesion.sid, id, req.sesion.usuario, Number(req.sesion.rol === 'administrador')],
    );
    exigir(pdf?.contenido, 404);
    await registrarAuditoria(req, 'PDF_CONSULTA', String(id));
    res
      .set({
        'Content-Disposition': 'inline; filename="consulta.pdf"',
        'Content-Security-Policy': "frame-ancestors 'self'",
        'X-Frame-Options': 'SAMEORIGIN',
      })
      .type('application/pdf')
      .send(pdf.contenido);
  });
  router.get('/clientes', exigirSesionEnBase, async (req, res) => {
    const limiteSolicitado = normalizarEntero(req.query?.limit, 150);
    const limiteFinal = limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 150;
    const esAdmin = String(req.sesion.rol || '').toLowerCase() === 'administrador';

    try {
      const sql = esAdmin
        ? `SELECT id, no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id, observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, usuario_indexo, fecha_creacion FROM documentos ORDER BY id DESC LIMIT ?`
        : `SELECT id, no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id, observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, usuario_indexo, fecha_creacion FROM documentos WHERE usuario_indexo = ? ORDER BY id DESC LIMIT ?`;
      const [rows] = await conTimeout(
        pool.query(sql, esAdmin ? [limiteFinal] : [req.sesion.usuario, limiteFinal]),
        15000,
      );

      const [views] = await pool.execute(
        'SELECT doc FROM gd_envios WHERE sid=? AND contenido IS NOT NULL AND vence>UTC_TIMESTAMP()',
        [req.sesion.sid],
      );
      const pdfs = new Set(views.map((r) => Number(r.doc)));
      return res.status(200).json(
        rows.map((r) => ({
          id: Number(r.id),
          nroContrato: r.no_folio || '',
          fechaProceso: r.fecha_proceso || '',
          fechaContrato: r.fecha_contrato || '',
          nroDistribuidor: r.distribuidor_id || '',
          nombreCliente: r.cliente_id || '',
          observaciones: r.observaciones || '',
          nombreEmpresa: r.nombre_empresa || '',
          codigoEmpresa: r.codigo_empresa || '',
          areaEmpresa: r.area_empresa || '',
          archivo: r.archivo || '',
          driveUrl: '',
          pdfUrl: pdfs.has(Number(r.id)) ? '/api/reportes/' + r.id + '/pdf' : '',
          usuarioIndexo: r.usuario_indexo || '',
          usuario_indexo: r.usuario_indexo || '',
          fecha_creacion: r.fecha_creacion || null,
          fechaCreacion: r.fecha_creacion || null,
          hora_registro: horaRegistro(r.fecha_creacion),
          horaRegistro: horaRegistro(r.fecha_creacion),
        })),
      );
    } catch (err) {
      console.error('Operación documental fallida', err.code || 'DB');
      return res.status(500).json({ status: 'error', mensaje: 'Error al consultar documentos en MySQL.' });
    }
  });

  const operar = [exigirSesionEnBase, exigirRol(['administrador', 'usuario'])];
  function campos(b) {
    const datos = [
      'nroContrato',
      'fechaProceso',
      'fechaContrato',
      'nroDistribuidor',
      'nombreCliente',
      'observaciones',
      'nombreEmpresa',
      'codigoEmpresa',
      'areaEmpresa',
      'archivo',
    ].map((k) => String(b[k] ?? '').trim());
    exigir(datos[0] && datos[4]);
    return datos;
  }
  async function propio(db, req) {
    const id = Number(req.params.id);
    exigir(Number.isSafeInteger(id) && id > 0);
    const [[doc]] = await db.execute(
      'SELECT id,usuario_indexo,fecha_proceso FROM documentos WHERE id=? FOR UPDATE',
      [id],
    );
    exigir(doc, 404);
    exigir(req.sesion.rol === 'administrador' || doc.usuario_indexo === req.sesion.usuario, 403);
    return doc;
  }
  router.post('/clientes', ...operar, async (req, res) => {
    const b = req.body || {};
    const solicitado = String(b.usuarioIndexo || b.usuario_indexo || '').trim();
    const owner = req.sesion.rol === 'administrador' && solicitado ? solicitado : req.sesion.usuario;
    const data = campos(b);
    const sid = req.sesion.sid;
    const key = b.idUnicoFila ? require('../services/tokens').digest(String(b.idUnicoFila)) : null;
    const saved = await transaction(async (db) => {
      if (key) {
        const [[locked]] = await db.execute('SELECT sid FROM gd_sesiones WHERE sid=? FOR UPDATE', [sid]);
        exigir(locked, 401);
        const [[prev]] = await db.execute('SELECT doc FROM gd_envios WHERE sid=? AND clave=?', [sid, key]);
        if (prev) return { id: prev.doc, repetido: true };
      }
      const [[row]] = await db.execute('SELECT usuario_cedula FROM usuarios WHERE usuario_cedula=?', [owner]);
      exigir(row);
      const [result] = await db.execute(
        'INSERT INTO documentos(no_folio,fecha_proceso,fecha_contrato,distribuidor_id,cliente_id,observaciones,nombre_empresa,codigo_empresa,area_empresa,archivo,drive_url,usuario_indexo,fecha_creacion) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)',
        [...data, '', row.usuario_cedula],
      );
      const contador_si = await ajustarContadorSiUsuario(db, row.usuario_cedula, 1);
      // Vista temporal limitada a la misma sesión durante 30 minutos.
      let buf = null;
      if (key) {
        if (b.documentoOrigen) {
          const source = (await estado(db, sid)).cola.filter((f) => f.nombre === b.documentoOrigen);
          if (source.length === 1 && source[0].pdfDataUrl) {
            const content = Buffer.from(source[0].pdfDataUrl.split(',')[1], 'base64');
            const [[r]] = await db.execute(
              'SELECT COALESCE(SUM(OCTET_LENGTH(contenido)),0) AS n FROM gd_envios WHERE sid=?',
              [sid],
            );
            if (Number(r.n) + content.length <= 24 * 1024 * 1024) buf = content;
          }
        }
        await db.execute(
          'INSERT INTO gd_envios(sid,clave,doc,contenido,vence) VALUES(?,?,?,?,UTC_TIMESTAMP()+INTERVAL 30 MINUTE)',
          [sid, key, result.insertId, buf],
        );
      }
      return { id: result.insertId, contador_si, vista: Boolean(buf) };
    });
    if (!saved.repetido) await registrarAuditoria(req, 'DOCUMENTO_CREAR', String(saved.id));
    res.json({ status: 'success', ...saved, message: 'Documento indexado.' });
  });
  router.put('/clientes/:id', ...operar, async (req, res) => {
    const values = campos(req.body || {});
    await transaction(async (db) => {
      const doc = await propio(db, req);
      await db.execute(
        'UPDATE documentos SET no_folio=?,fecha_proceso=?,fecha_contrato=?,distribuidor_id=?,cliente_id=?,observaciones=?,nombre_empresa=?,codigo_empresa=?,area_empresa=?,archivo=? WHERE id=?',
        [...values, doc.id],
      );
    });
    await registrarAuditoria(req, 'DOCUMENTO_ACTUALIZAR', req.params.id);
    res.json({ status: 'success', mensaje: 'Documento actualizado.' });
  });
  router.delete('/clientes/:id', ...operar, async (req, res) => {
    const contador_si = await transaction(async (db) => {
      const doc = await propio(db, req);
      await db.execute('DELETE FROM gd_envios WHERE doc=?', [doc.id]);
      await db.execute('DELETE FROM documentos WHERE id=?', [doc.id]);
      const fecha = String(doc.fecha_proceso || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        const [turnos] = await db.execute(
          'SELECT id FROM control_tiempos WHERE fecha_turno IN (?,?) LIMIT 2 FOR UPDATE',
          [fecha, fecha.split('-').reverse().join('/')],
        );
        if (turnos.length === 1)
          await db.execute(
            'UPDATE control_tiempos SET cantidad_2=GREATEST(0,CAST(cantidad_2 AS SIGNED)-1) WHERE id=?',
            [turnos[0].id],
          );
      }
      return ajustarContadorSiUsuario(db, doc.usuario_indexo, -1);
    });
    await registrarAuditoria(req, 'DOCUMENTO_ELIMINAR', req.params.id);
    res.json({ status: 'success', contador_si, mensaje: 'Documento eliminado.' });
  });

  router.get('/control-tiempos', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const limiteSolicitado = normalizarEntero(req.query?.limit, 150);
    const limiteFinal = limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 150;
    try {
      const [rows] = await conTimeout(
        pool.query(
          'SELECT id, fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion FROM control_tiempos ORDER BY id DESC LIMIT ?',
          [limiteFinal],
        ),
        15000,
      );
      return res.status(200).json(rows);
    } catch (err) {
      console.error('Operación documental fallida', err.code || 'DB');
      return res.status(500).json({ status: 'error', mensaje: 'Error al consultar control de tiempos.' });
    }
  });

  router.post(
    '/control-tiempos',
    exigirSesionEnBase,
    exigirRol(['administrador', 'usuario']),
    async (req, res) => {
      const body = { ...req.body };
      const admin = req.sesion.rol === 'administrador';
      if (!admin)
        Object.assign(body, {
          cantidad1: 1,
          cantidad2: 1,
          horaInicio1: '10:00 a. m.',
          horaFin1: '11:30 a. m.',
          horaInicio2: '11:00 a. m.',
          horaFin2: '17:00 p. m.',
          horasPorcentaje: '2:00',
          horasPorProceso: '6:00',
          totalHoras: '8:00',
          fechaCreacion: new Date().toISOString().slice(0, 19).replace('T', ' '),
        });
      const fechaTurno = String(body.fechaTurno || body.fecha_turno || '').trim();
      if (!fechaTurno || fechaTurno.length > 128 || /[<>]/.test(fechaTurno))
        return res.status(400).json({ status: 'error', mensaje: 'Falta fechaTurno.' });

      try {
        const [result] = await conTimeout(
          pool.query(
            `INSERT INTO control_tiempos (fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE ${admin ? 'cantidad_1 = VALUES(cantidad_1), hora_inicio_1 = VALUES(hora_inicio_1), hora_fin_1 = VALUES(hora_fin_1), cantidad_2 = cantidad_2 + VALUES(cantidad_2), hora_inicio_2 = VALUES(hora_inicio_2), hora_fin_2 = VALUES(hora_fin_2), horas_porcentaje = VALUES(horas_porcentaje), horas_por_proceso = VALUES(horas_por_proceso), total_horas = VALUES(total_horas)' : 'cantidad_2 = cantidad_2 + 1'}`,
            [
              fechaTurno,
              normalizarEntero(body.cantidad1, 1),
              String(body.horaInicio1 || '').trim(),
              String(body.horaFin1 || '').trim(),
              normalizarEntero(body.cantidad2, 0),
              String(body.horaInicio2 || '').trim(),
              String(body.horaFin2 || '').trim(),
              String(body.horasPorcentaje || '').trim(),
              String(body.horasPorProceso || '').trim(),
              String(body.totalHoras || '').trim(),
              String(body.fechaCreacion || '').trim(),
            ],
          ),
          15000,
        );
        await registrarAuditoria(req, 'TIEMPOS_REGISTRAR', fechaTurno);
        const [[fila]] = await conTimeout(
          pool.query('SELECT * FROM control_tiempos WHERE fecha_turno = ? LIMIT 1', [fechaTurno]),
          10000,
        );
        return res
          .status(200)
          .json({
            status: 'success',
            id: fila?.id || result.insertId,
            registro: fila || null,
            message: 'Control de tiempos guardado y consolidado en MySQL con éxito',
          });
      } catch (err) {
        console.error('Operación documental fallida', err.code || 'DB');
        return res.status(500).json({ status: 'error', mensaje: 'Error al guardar control de tiempos.' });
      }
    },
  );

  router.post(
    '/control-tiempos/ajustar-folios',
    exigirSesionEnBase,
    exigirRol(['administrador']),
    async (req, res) => {
      const delta = Number(req.body?.delta);
      const fecha = String(req.body?.fecha || '').trim();
      exigir(fecha && Number.isSafeInteger(delta) && Math.abs(delta) <= 10000);
      const [r] = await pool.execute(
        'UPDATE control_tiempos SET cantidad_2=GREATEST(0,cantidad_2+?) WHERE fecha_turno=?',
        [delta, fecha],
      );
      await registrarAuditoria(req, 'TIEMPOS_AJUSTAR', fecha);
      res.json({ status: 'success', adjustedRows: r.affectedRows });
    },
  );
  router.delete(
    '/control-tiempos/por-fecha',
    exigirSesionEnBase,
    exigirRol(['administrador']),
    async (req, res) => {
      const fechaTurno = String(req.body?.fechaTurno || '').trim();
      if (!fechaTurno || fechaTurno.length > 128 || /[<>]/.test(fechaTurno))
        return res.status(400).json({ status: 'error', mensaje: 'Falta fechaTurno.' });
      try {
        const [result] = await conTimeout(
          pool.query('DELETE FROM control_tiempos WHERE fecha_turno = ?', [fechaTurno]),
          12000,
        );
        if (!result || result.affectedRows === 0)
          return res.status(404).json({ status: 'error', mensaje: 'No se encontró la fila.' });
        await registrarAuditoria(req, 'TIEMPOS_ELIMINAR_FECHA', fechaTurno, 'Eliminación por fecha');
        return res.status(200).json({ status: 'success', mensaje: 'Fila eliminada de MySQL correctamente.' });
      } catch (err) {
        console.error('Operación documental fallida', err.code || 'DB');
        return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar control de tiempos.' });
      }
    },
  );

  router.delete('/control-tiempos/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    const id = Number(req.params?.id);
    if (!Number.isInteger(id) || id <= 0)
      return res.status(400).json({ status: 'error', mensaje: 'ID inválido.' });
    try {
      const [result] = await conTimeout(pool.query('DELETE FROM control_tiempos WHERE id = ?', [id]), 12000);
      if (!result || result.affectedRows === 0)
        return res.status(404).json({ status: 'error', mensaje: 'Registro no encontrado.' });
      await registrarAuditoria(req, 'TIEMPOS_ELIMINAR', String(id), 'Eliminación por ID');
      return res.status(200).json({ status: 'success', mensaje: 'Control de tiempos eliminado.' });
    } catch (err) {
      console.error('Operación documental fallida', err.code || 'DB');
      return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar registro.' });
    }
  });

  return router;
}

module.exports = crearDocumentosRouter;
