const express = require('express');
const crypto = require('crypto');
const { pool, conTimeout } = require('../config/db');
const { MAX_PDF_DATA_URL_CHARS, censurarValor, normalizarEntero } = require('../config/env');
const { registrarAuditoria, ajustarContadorSiUsuario } = require('../services/auditoria');
const { ESTADO_INDEX_POR_USUARIO, exigirSesionEnBase, exigirRol } = require('../middleware/seguridad');

function obtenerClaveCifradoRespuesta() {
  const rawHex = String(process.env.DOC_RESPONSE_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(rawHex)) {
    return Buffer.from(rawHex, 'hex');
  }
  const semilla = String(process.env.DOC_RESPONSE_SECRET || process.env.JWT_SECRET || 'docmanager_dev_key').trim();
  return crypto.createHash('sha256').update(semilla).digest();
}

function cifrarPayload(payload) {
  const key = obtenerClaveCifradoRespuesta();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const jsonStr = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(jsonStr, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    enc: true,
    alg: 'AES-256-GCM',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

function extraerHoraSql(valor) {
  if (!valor) return '';
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    return valor.toISOString().slice(11, 19);
  }
  const str = String(valor).trim();
  const match = str.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/);
  if (match) return match[1].length === 5 ? `${match[1]}:00` : match[1];
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) return str.length === 5 ? `${str}:00` : str;
  return '';
}

function instalarCifradoRespuestasJson(router) {
  router.use((req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (req.query && req.query.raw === '1') {
        return originalJson(body);
      }
      if (body && typeof body === 'object' && body.enc === true && body.data) {
        return originalJson(body);
      }
      try {
        return originalJson(cifrarPayload(body));
      } catch (err) {
        console.error('❌ [CIFRADO_RESPUESTA] Error:', err.message);
        return originalJson(body);
      }
    };
    next();
  });
}

function crearDocumentosRouter() {
  const router = express.Router();
  instalarCifradoRespuestasJson(router);

  router.get('/indexamiento/estado', exigirSesionEnBase, (req, res) => {
    const usuario = String(req.sesion?.usuario || '').trim();
    const actual = ESTADO_INDEX_POR_USUARIO.get(usuario) || {
      cola: [],
      documentoActivo: '',
      borrador: {},
      actualizadoEn: Date.now(),
    };
    return res.status(200).json({ status: 'success', estado: actual });
  });

  router.put('/indexamiento/estado', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), (req, res) => {
    const usuario = String(req.sesion?.usuario || '').trim();
    const body = req.body || {};
    const anterior = ESTADO_INDEX_POR_USUARIO.get(usuario);
    const mapaAnteriores = new Map(
      Array.isArray(anterior?.cola)
        ? anterior.cola.map((d) => [String(d?.nombre || '').trim(), d])
        : []
    );

    const colaLimpia = Array.isArray(body.cola)
      ? body.cola
          .map((doc) => {
            const nombre = String(doc?.nombre || '').trim();
            const previo = mapaAnteriores.get(nombre);
            const urlRaw =
              doc?.url && !String(doc.url).startsWith('blob:')
                ? String(doc.url).trim()
                : previo?.url && !String(previo.url).startsWith('blob:')
                ? String(previo.url).trim()
                : '';
            const pdfCandidato =
              typeof doc?.pdfDataUrl === 'string' && doc.pdfDataUrl.startsWith('data:application/pdf')
                ? doc.pdfDataUrl
                : typeof previo?.pdfDataUrl === 'string' && previo.pdfDataUrl.startsWith('data:application/pdf')
                ? previo.pdfDataUrl
                : '';
            return {
              nombre,
              origen: String(doc?.origen || previo?.origen || 'local').trim(),
              driveId: doc?.driveId ? String(doc.driveId).trim() : previo?.driveId,
              url: urlRaw,
              pdfDataUrl: pdfCandidato.length <= MAX_PDF_DATA_URL_CHARS ? pdfCandidato : '',
            };
          })
          .filter((d) => d.nombre)
      : [];

    const guardado = {
      cola: colaLimpia,
      documentoActivo: String(body.documentoActivo || '').trim(),
      borrador: body.borrador && typeof body.borrador === 'object' ? body.borrador : {},
      actualizadoEn: Date.now(),
    };
    ESTADO_INDEX_POR_USUARIO.set(usuario, guardado);
    return res.status(200).json({ status: 'success', estado: guardado });
  });

  router.delete('/indexamiento/estado', exigirSesionEnBase, (req, res) => {
    ESTADO_INDEX_POR_USUARIO.delete(String(req.sesion?.usuario || '').trim());
    return res.status(200).json({ status: 'success' });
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
        15000
      );

      return res.status(200).json(
        rows.map((r) => {
          const horaRegistro = extraerHoraSql(r.fecha_creacion);
          return {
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
            driveUrl: censurarValor(),
            usuarioIndexo: r.usuario_indexo || '',
            usuario_indexo: r.usuario_indexo || '',
            fecha_creacion: r.fecha_creacion || null,
            fechaCreacion: r.fecha_creacion || null,
            hora_registro: horaRegistro,
            horaRegistro,
          };
        })
      );
    } catch (err) {
      console.error('❌ [GET /api/clientes] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al consultar documentos en MySQL.' });
    }
  });

  router.post('/clientes', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const body = req.body || {};
    const esAdmin = String(req.sesion.rol || '').toLowerCase() === 'administrador';
    const usuarioIndexo = esAdmin
      ? String(body.usuarioIndexo || body.usuario_indexo || req.sesion.usuario).trim()
      : req.sesion.usuario;

    try {
      const [result] = await conTimeout(
        pool.query(
          `INSERT INTO documentos (no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id, observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, drive_url, usuario_indexo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(body.nroContrato || '').trim(),
            String(body.fechaProceso || '').trim(),
            String(body.fechaContrato || '').trim(),
            String(body.nroDistribuidor || '').trim(),
            String(body.nombreCliente || '').trim(),
            String(body.observaciones || '').trim(),
            String(body.nombreEmpresa || '').trim(),
            String(body.codigoEmpresa || '').trim(),
            String(body.areaEmpresa || '').trim(),
            String(body.archivo || '').trim(),
            String(body.driveUrl || '').trim(),
            usuarioIndexo,
          ]
        ),
        15000
      );
      const nuevoContadorSi = await ajustarContadorSiUsuario(usuarioIndexo, 1);
      await registrarAuditoria(req, 'DOCUMENTO_CREAR', String(result.insertId), `folio=${String(body.nroContrato || '').trim()}`);
      return res.status(200).json({
        status: 'success',
        id: result.insertId,
        contador_si: nuevoContadorSi,
        message: 'Documento indexado y guardado en MySQL con éxito',
      });
    } catch (err) {
      console.error('❌ [POST /api/clientes] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al guardar documento en MySQL.' });
    }
  });

  router.put('/clientes/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const id = Number(req.params?.id);
    const body = req.body || {};
    const esAdmin = String(req.sesion.rol || '').toLowerCase() === 'administrador';
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ status: 'error', mensaje: 'ID de documento inválido.' });
    }

    try {
      const [actual] = await conTimeout(pool.query('SELECT usuario_indexo FROM documentos WHERE id = ? LIMIT 1', [id]), 10000);
      if (!actual.length) return res.status(404).json({ status: 'error', mensaje: 'Documento no encontrado.' });
      if (!esAdmin && String(actual[0].usuario_indexo || '').trim() !== req.sesion.usuario) {
        return res.status(403).json({ status: 'error', mensaje: 'No tienes permiso sobre este documento.' });
      }
      await conTimeout(
        pool.query(
          `UPDATE documentos SET no_folio = ?, fecha_proceso = ?, fecha_contrato = ?, distribuidor_id = ?, cliente_id = ?, observaciones = ?, nombre_empresa = ?, codigo_empresa = ?, area_empresa = ?, archivo = ?, drive_url = ? WHERE id = ?`,
          [
            String(body.nroContrato || '').trim(),
            String(body.fechaProceso || '').trim(),
            String(body.fechaContrato || '').trim(),
            String(body.nroDistribuidor || '').trim(),
            String(body.nombreCliente || '').trim(),
            String(body.observaciones || '').trim(),
            String(body.nombreEmpresa || '').trim(),
            String(body.codigoEmpresa || '').trim(),
            String(body.areaEmpresa || '').trim(),
            String(body.archivo || '').trim(),
            String(body.driveUrl || '').trim(),
            id,
          ]
        ),
        15000
      );
      await registrarAuditoria(req, 'DOCUMENTO_ACTUALIZAR', String(id), `folio=${String(body.nroContrato || '').trim()}`);
      return res.status(200).json({ status: 'success', mensaje: 'Documento actualizado en MySQL correctamente.' });
    } catch (err) {
      console.error(`❌ [PUT /api/clientes/${id}] Error:`, err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al actualizar documento en MySQL.' });
    }
  });

  router.delete('/clientes/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const id = Number(req.params?.id);
    const esAdmin = String(req.sesion.rol || '').toLowerCase() === 'administrador';
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ status: 'error', mensaje: 'ID de documento inválido.' });
    }

    try {
      const [docRows] = await conTimeout(
        pool.query('SELECT fecha_proceso, usuario_indexo FROM documentos WHERE id = ? LIMIT 1', [id]),
        12000
      );
      if (!docRows.length) return res.status(404).json({ status: 'error', mensaje: 'Documento no encontrado.' });
      const usuarioDueno = docRows[0].usuario_indexo ? String(docRows[0].usuario_indexo).trim() : '';
      if (!esAdmin && usuarioDueno !== req.sesion.usuario) {
        return res.status(403).json({ status: 'error', mensaje: 'No tienes permiso para eliminar este documento.' });
      }

      const fechaDoc = docRows[0].fecha_proceso ? String(docRows[0].fecha_proceso).trim() : '';
      await conTimeout(pool.query('DELETE FROM documentos WHERE id = ?', [id]), 12000);
      const nuevoContadorSi = usuarioDueno ? await ajustarContadorSiUsuario(usuarioDueno, -1) : null;

      let targetRows = [];
      if (fechaDoc) {
        const partes = fechaDoc.split('-');
        const fechaLatam = partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : fechaDoc;
        const [rowsFecha] = await conTimeout(
          pool.query(
            'SELECT id, cantidad_2 FROM control_tiempos WHERE fecha_turno LIKE ? OR fecha_turno LIKE ? ORDER BY id DESC LIMIT 1',
            [`%${fechaDoc}%`, `%${fechaLatam}%`]
          ),
          12000
        );
        targetRows = rowsFecha;
      }
      if (!targetRows.length) {
        const [rowsUltimo] = await conTimeout(
          pool.query('SELECT id, cantidad_2 FROM control_tiempos ORDER BY id DESC LIMIT 1'),
          12000
        );
        targetRows = rowsUltimo;
      }
      if (targetRows.length > 0) {
        const fila = targetRows[0];
        const nuevaCantidad2 = Math.max(0, normalizarEntero(fila.cantidad_2, 0) - 1);
        await conTimeout(pool.query('UPDATE control_tiempos SET cantidad_2 = ? WHERE id = ?', [nuevaCantidad2, fila.id]), 12000);
      }

      await registrarAuditoria(req, 'DOCUMENTO_ELIMINAR', String(id), `dueno=${usuarioDueno}`);
      return res.status(200).json({
        status: 'success',
        contador_si: nuevoContadorSi,
        mensaje: 'Documento eliminado de MySQL y contador descontado correctamente.',
      });
    } catch (err) {
      console.error(`❌ [DELETE /api/clientes/${id}] Error:`, err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar documento en MySQL.' });
    }
  });

  router.get('/control-tiempos', exigirSesionEnBase, async (req, res) => {
    const limiteSolicitado = normalizarEntero(req.query?.limit, 150);
    const limiteFinal = limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 150;
    try {
      const [rows] = await conTimeout(
        pool.query(
          'SELECT id, fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion FROM control_tiempos ORDER BY id DESC LIMIT ?',
          [limiteFinal]
        ),
        15000
      );
      return res.status(200).json(rows);
    } catch (err) {
      console.error('❌ [GET /api/control-tiempos] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al consultar control de tiempos.' });
    }
  });

  router.post('/control-tiempos', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const body = req.body || {};
    const fechaTurno = String(body.fechaTurno || body.fecha_turno || '').trim();
    if (!fechaTurno) return res.status(400).json({ status: 'error', mensaje: 'Falta fechaTurno.' });

    try {
      const [result] = await conTimeout(
        pool.query(
          `INSERT INTO control_tiempos (fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE cantidad_1 = VALUES(cantidad_1), hora_inicio_1 = VALUES(hora_inicio_1), hora_fin_1 = VALUES(hora_fin_1), cantidad_2 = cantidad_2 + VALUES(cantidad_2), hora_inicio_2 = VALUES(hora_inicio_2), hora_fin_2 = VALUES(hora_fin_2), horas_porcentaje = VALUES(horas_porcentaje), horas_por_proceso = VALUES(horas_por_proceso), total_horas = VALUES(total_horas)`,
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
          ]
        ),
        15000
      );
      const [[fila]] = await conTimeout(
        pool.query('SELECT * FROM control_tiempos WHERE fecha_turno = ? LIMIT 1', [fechaTurno]),
        10000
      );
      return res.status(200).json({
        status: 'success',
        id: fila?.id || result.insertId,
        registro: fila || null,
        message: 'Control de tiempos guardado y consolidado en MySQL con éxito',
      });
    } catch (err) {
      console.error('❌ [POST /api/control-tiempos] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al guardar control de tiempos.' });
    }
  });

  router.post('/control-tiempos/ajustar-folios', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const delta = normalizarEntero(req.body?.delta, 0);
    const fechaReferencia = String(req.body?.fecha || '').trim();
    if (!delta) return res.status(200).json({ status: 'success', adjustedRows: 0 });

    try {
      let targetRows = [];
      if (fechaReferencia) {
        const [rowsFecha] = await conTimeout(
          pool.query('SELECT id, cantidad_2 FROM control_tiempos WHERE fecha_turno LIKE ? ORDER BY id DESC LIMIT 1', [`%${fechaReferencia}%`]),
          12000
        );
        targetRows = rowsFecha;
      }
      if (!targetRows.length) {
        const [rowsUltimo] = await conTimeout(
          pool.query('SELECT id, cantidad_2 FROM control_tiempos ORDER BY id DESC LIMIT 1'),
          12000
        );
        targetRows = rowsUltimo;
      }
      if (!targetRows.length) return res.status(200).json({ status: 'success', adjustedRows: 0 });
      const fila = targetRows[0];
      const nuevaCantidad2 = Math.max(0, normalizarEntero(fila.cantidad_2, 0) + delta);
      await conTimeout(pool.query('UPDATE control_tiempos SET cantidad_2 = ? WHERE id = ?', [nuevaCantidad2, fila.id]), 12000);
      return res.status(200).json({ status: 'success', id: fila.id, cantidad_2: nuevaCantidad2, adjustedRows: 1 });
    } catch (err) {
      console.error('❌ [POST /api/control-tiempos/ajustar-folios] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al ajustar cantidad_2.' });
    }
  });

  router.delete('/control-tiempos/por-fecha', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    const fechaTurno = String(req.body?.fechaTurno || '').trim();
    if (!fechaTurno) return res.status(400).json({ status: 'error', mensaje: 'Falta fechaTurno.' });
    try {
      const [result] = await conTimeout(pool.query('DELETE FROM control_tiempos WHERE fecha_turno = ?', [fechaTurno]), 12000);
      if (!result || result.affectedRows === 0) return res.status(404).json({ status: 'error', mensaje: 'No se encontró la fila.' });
      await registrarAuditoria(req, 'TIEMPOS_ELIMINAR_FECHA', fechaTurno, 'Eliminación por fecha');
      return res.status(200).json({ status: 'success', mensaje: 'Fila eliminada de MySQL correctamente.' });
    } catch (err) {
      console.error('❌ [DELETE /api/control-tiempos/por-fecha] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar control de tiempos.' });
    }
  });

  router.delete('/control-tiempos/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    const id = Number(req.params?.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ status: 'error', mensaje: 'ID inválido.' });
    try {
      const [result] = await conTimeout(pool.query('DELETE FROM control_tiempos WHERE id = ?', [id]), 12000);
      if (!result || result.affectedRows === 0) return res.status(404).json({ status: 'error', mensaje: 'Registro no encontrado.' });
      await registrarAuditoria(req, 'TIEMPOS_ELIMINAR', String(id), 'Eliminación por ID');
      return res.status(200).json({ status: 'success', mensaje: 'Control de tiempos eliminado.' });
    } catch (err) {
      console.error(`❌ [DELETE /api/control-tiempos/${id}] Error:`, err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar registro.' });
    }
  });

  return router;
}

module.exports = crearDocumentosRouter;