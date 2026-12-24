const express = require('express');
const { pool, transaction } = require('../config/db');
const { FRONTEND_URL, CORREO_ADMIN_DESTINO, ROLES_VALIDOS, ES_PRODUCCION, TOTP } = require('../config/env');
const { randomToken, digest, hashearClaveParaBase, passwordOK } = require('../services/tokens');
const { registrarAuditoria } = require('../services/auditoria');
const { exigirSesionEnBase, exigirRol, limitar } = require('../middleware/seguridad');
const mail = require('../services/correo');
const validId = (s) => typeof s === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(s);
const validEmail = (s) => s.length <= 254 && /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
const error = (res, mensaje = 'Datos no válidos.', status = 400) =>
  res.status(status).json({ status: 'error', mensaje });
const admin = [exigirSesionEnBase, exigirRol(['administrador'])];
const pending = { status: 'pending', mensaje: 'Si procede, enviaremos la solicitud al administrador.' };
module.exports = function () {
  const router = express.Router();
  router.get('/usuarios/contador-si', exigirSesionEnBase, async (req, res) => {
    const user = req.sesion.usuario;
    const [[r]] = await pool.execute('SELECT COALESCE(contador_si,0) AS n FROM usuarios WHERE usuario_cedula=?', [
      user,
    ]);
    if (!r) return error(res, 'Usuario no encontrado.', 404);
    res.json({ status: 'success', usuario_cedula: user, contador_si: r.n, contadorSi: r.n });
  });
  router.get('/usuarios', exigirSesionEnBase, async (req, res) => {
    const all = req.sesion.rol === 'administrador';
    const [rows] = await pool.execute(
      'SELECT id,usuario_cedula,rol,activo,debe_cambiar_clave,contador_si,fecha_creacion FROM usuarios ' +
        (all ? 'ORDER BY id LIMIT 200' : 'WHERE id=?'),
      all ? [] : [req.sesion.uid],
    );
    res.json(rows);
  });
  async function guardar(req, res) {
    const edit = req.method === 'PUT';
    const id = Number(req.params.id);
    const b = req.body || {};
    const user = String(b.usuario_cedula || b.usuario || '').trim();
    const pw = b.contrasena ?? b.clave ?? '';
    const rol = b.rol || 'usuario';
    const activo = Number(b.activo ?? 1);
    if (
      !validId(user) ||
      !ROLES_VALIDOS.has(rol) ||
      ![0, 1].includes(activo) ||
      (edit && !Number.isSafeInteger(id))
    )
      return error(res);
    if ((!edit || pw !== '') && !passwordOK(pw))
      return error(
        res,
        'Usa una clave de al menos 15 caracteres, con al menos cinco diferentes, y como máximo 72 bytes.',
      );
    if (rol === 'administrador' && ES_PRODUCCION && !Object.hasOwn(TOTP, user))
      return error(res, 'Configura primero el segundo factor de esta cuenta.');
    if (rol === 'administrador' && activo) {
      const [[n]] = await pool.execute(
        "SELECT COUNT(*) AS total FROM usuarios WHERE rol='administrador' AND activo=1 AND id<>?",
        [edit ? id : 0],
      );
      if (n.total >= 3) return error(res, 'Máximo de tres administradores activos.');
    }
    const hash = pw ? await hashearClaveParaBase(pw) : null;
    let uid = id;
    if (edit) {
      if (id === req.sesion.uid && (rol !== 'administrador' || !activo || pw))
        return error(res, 'Para tu cuenta utiliza Cambiar contraseña.');
      const updated = await transaction(async (db) => {
        const [[old]] = await db.execute('SELECT usuario_cedula,rol,activo FROM usuarios WHERE id=? FOR UPDATE', [
          id,
        ]);
        if (!old || old.usuario_cedula !== user) return false;
        await db.execute(
          'UPDATE usuarios SET rol=?,activo=?' +
            (hash ? ',contrasena=?,debe_cambiar_clave=1' : '') +
            ' WHERE id=?',
          hash ? [rol, activo, hash, id] : [rol, activo, id],
        );
        if (hash || rol !== old.rol || activo !== old.activo)
          await db.execute('DELETE FROM gd_sesiones WHERE uid=?', [id]);
        return true;
      });
      if (!updated) return error(res, 'El identificador del propietario es permanente.');
    } else {
      const email = String(b.correo || user + '@gestor.local').toLowerCase();
      if (!validEmail(email)) return error(res);
      const [r] = await pool.execute(
        'INSERT INTO usuarios(usuario_cedula,correo,contrasena,rol,activo,debe_cambiar_clave,contador_si) VALUES(?,?,?,?,?,1,0)',
        [user, email, hash, rol, activo],
      );
      uid = r.insertId;
    }
    await registrarAuditoria(req, edit ? 'USUARIO_ACTUALIZAR' : 'USUARIO_CREAR', String(uid), rol);
    res.status(edit ? 200 : 201).json({ status: 'success', id: uid, usuario_cedula: user, activo, rol });
  }
  router.post('/usuarios', ...admin, guardar);
  router.put('/usuarios/:id', ...admin, guardar);
  router.delete('/usuarios/:id', ...admin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id === req.sesion.uid)
      return error(res, 'No se puede desactivar esta cuenta.');
    await transaction(async (db) => {
      await db.execute('UPDATE usuarios SET activo=0 WHERE id=?', [id]);
      await db.execute('DELETE FROM gd_sesiones WHERE uid=?', [id]);
    });
    await registrarAuditoria(req, 'USUARIO_DESACTIVAR', String(id));
    res.json({ status: 'success', mensaje: 'Cuenta desactivada. Se conserva la titularidad de los documentos.' });
  });
  router.post('/usuarios/registro', limitar('solicitudes', 5), async (req, res) => {
    const correo = String(req.body?.correo || '')
      .trim()
      .toLowerCase();
    const rol = req.body?.rol || 'usuario';
    if (!validEmail(correo) || !['usuario', 'lector'].includes(rol)) return error(res);
    if (!CORREO_ADMIN_DESTINO) return error(res, 'Registro por correo no configurado.', 503);
    const token = randomToken(),
      key = digest(token);
    const user =
      correo
        .split('@')[0]
        .replace(/[^a-z0-9._-]/g, '')
        .slice(0, 30) || 'usuario';
    await pool.execute('DELETE FROM gd_invitaciones WHERE correo=? AND vence<=UTC_TIMESTAMP()', [correo]);
    try {
      const [r] = await pool.execute(
        "INSERT INTO gd_invitaciones(token,correo,usuario,rol,estado,vence) SELECT ?,?,?,?,'pendiente',UTC_TIMESTAMP()+INTERVAL 24 HOUR WHERE NOT EXISTS (SELECT 1 FROM usuarios WHERE correo=?)",
        [key, correo, user, rol, correo],
      );
      if (!r.affectedRows) return res.json(pending);
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return res.json(pending);
      throw e;
    }
    const r = await mail.enviarCorreo(
      CORREO_ADMIN_DESTINO,
      'Solicitud de acceso',
      correo +
        ' solicita el rol ' +
        rol +
        '. Revisa la solicitud con tu cuenta de administrador en las próximas 24 horas.\n' +
        FRONTEND_URL +
        '/login.html#aprobarToken=' +
        token,
    );
    if (!r.ok) {
      await pool.execute('DELETE FROM gd_invitaciones WHERE token=?', [key]);
      return error(res, 'No se pudo notificar al administrador. Inténtalo más tarde.', 503);
    }
    res.json(pending);
  });
  router.post('/usuarios/solicitud', ...admin, async (req, res) => {
    const [[row]] = await pool.execute(
      "SELECT correo,rol,usuario AS usuarioAsignado FROM gd_invitaciones WHERE token=? AND estado='pendiente' AND vence>UTC_TIMESTAMP()",
      [digest(String(req.body?.token))],
    );
    if (!row) return error(res, 'Solicitud no disponible.', 404);
    res.json({ status: 'success', ...row });
  });
  router.post('/usuarios/aprobar', ...admin, async (req, res) => {
    const key = digest(String(req.body?.token));
    const user = req.body?.usuario;
    if (!validId(user)) return error(res);
    const [[row]] = await pool.execute(
      "SELECT correo,rol FROM gd_invitaciones WHERE token=? AND estado='pendiente' AND vence>UTC_TIMESTAMP()",
      [key],
    );
    if (!row) return error(res, 'Solicitud no disponible.', 404);
    const [[existing]] = await pool.execute('SELECT id FROM usuarios WHERE correo=? OR usuario_cedula=?', [
      row.correo,
      user,
    ]);
    if (existing) return error(res, 'Correo o usuario ya asignado.', 409);
    const token = randomToken(),
      next = digest(token);
    const [r] = await pool.execute(
      "UPDATE gd_invitaciones SET token=?,usuario=?,estado='aprobada',vence=UTC_TIMESTAMP()+INTERVAL 30 MINUTE WHERE token=? AND estado='pendiente' AND vence>UTC_TIMESTAMP()",
      [next, user, key],
    );
    if (!r.affectedRows) return error(res, 'Solicitud no disponible.', 409);
    const sent = await mail.enviarCorreo(
      row.correo,
      'Activa tu cuenta',
      'Tu usuario es ' +
        user +
        '. Elige tu contraseña antes de 30 minutos.\n' +
        FRONTEND_URL +
        '/login.html#activarToken=' +
        token,
    );
    if (!sent.ok) {
      await pool.execute("UPDATE gd_invitaciones SET token=?,estado='pendiente' WHERE token=?", [key, next]);
      return error(res, 'No se pudo enviar la invitación. Reintenta la aprobación.', 503);
    }
    await registrarAuditoria(req, 'SOLICITUD_APROBAR', user, row.rol);
    res.json({ status: 'success', mensaje: 'Invitación enviada. Caduca en 30 minutos.' });
  });
  router.post('/usuarios/activar', limitar('activar', 10), async (req, res) => {
    const key = digest(String(req.body?.token));
    const pw = req.body?.nuevaClave;
    if (!passwordOK(pw))
      return error(
        res,
        'Elige una frase de 15 caracteres o más, hasta 72 bytes, con al menos cinco caracteres diferentes.',
      );
    const hash = await hashearClaveParaBase(pw);
    const user = await transaction(async (db) => {
      const [[row]] = await db.execute(
        "SELECT usuario,correo,rol FROM gd_invitaciones WHERE token=? AND estado='aprobada' AND vence>UTC_TIMESTAMP() FOR UPDATE",
        [key],
      );
      if (!row || !['usuario', 'lector'].includes(row.rol)) return null;
      await db.execute(
        'INSERT INTO usuarios(usuario_cedula,correo,contrasena,rol,activo,debe_cambiar_clave,contador_si) VALUES(?,?,?,?,1,0,0)',
        [row.usuario, row.correo, hash, row.rol],
      );
      await db.execute('DELETE FROM gd_invitaciones WHERE token=?', [key]);
      return row.usuario;
    });
    if (!user) return error(res, 'Enlace vencido o ya utilizado.', 410);
    await registrarAuditoria(req, 'CUENTA_ACTIVADA', user);
    res.json({
      status: 'success',
      usuario: user,
      mensaje: 'Cuenta activada. Inicia sesión con tu nueva contraseña.',
    });
  });
  return router;
};
