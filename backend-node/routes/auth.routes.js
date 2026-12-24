const express = require('express');
const { pool, transaction } = require('../config/db');
const { ROLES_VALIDOS } = require('../config/env');
const {
  randomToken,
  digest,
  csrf,
  passwordOK,
  hashearClaveParaBase,
  verificarClaveContraBase,
  segundoFactor,
} = require('../services/tokens');
const { registrarAuditoria } = require('../services/auditoria');
const {
  obtenerSesionDesdeBase,
  exigirSesionEnBase,
  limitar,
  clear,
  issue,
  cookie,
} = require('../middleware/seguridad');
const info = (s) => ({
  usuario: s.usuario,
  rol: s.rol,
  activo: 1,
  debeCambiarClave: s.debeCambiarClave,
  autenticado: true,
  status: 'success',
});
module.exports = function () {
  const router = express.Router();
  router.get('/health', async (req, res) => {
    await pool.query('SELECT sid FROM gd_sesiones LIMIT 0');
    res.json({ status: 'ok' });
  });
  router.get('/auth/csrf', (req, res) => res.json({ csrf: csrf(cookie(req)) }));
  router.post('/auth/actividad', exigirSesionEnBase, (req, res) => res.sendStatus(204));
  router.get('/auth/sesion', async (req, res) => {
    const s = await obtenerSesionDesdeBase(req);
    if (!s) return res.status(401).json({ autenticado: false });
    res.json(info(s));
  });
  router.post(['/auth/logout', '/usuarios/logout'], async (req, res) => {
    const s = await obtenerSesionDesdeBase(req);
    await pool.execute('DELETE FROM gd_sesiones WHERE sid=?', [digest(cookie(req))]);
    clear(res);
    if (s) {
      req.sesion = s;
      await registrarAuditoria(req, 'LOGOUT');
    }
    res.json({ status: 'success', autenticado: false });
  });
  router.post(
    ['/usuarios/login', '/login'],
    limitar('red', 80),
    limitar('cuenta', 10, (req) => String(req.body?.usuario || '').trim()),
    async (req, res) => {
      const id = String(req.body?.usuario || '')
        .trim()
        .slice(0, 255);
      const pw = req.body?.contrasena;
      const [[user]] = await pool.execute(
        'SELECT id,usuario_cedula,contrasena,activo,rol,debe_cambiar_clave FROM usuarios WHERE usuario_cedula=? OR correo=? LIMIT 1',
        [id, id],
      );
      const fail = async () => {
        await registrarAuditoria(req, 'LOGIN_DENEGADO');
        return res.status(401).json({
          status: 'error',
          mensaje: 'Verifica tus credenciales y, si corresponde, el código de administrador.',
        });
      };
      if (
        !(await verificarClaveContraBase(pw, user?.contrasena)) ||
        Number(user.activo) !== 1 ||
        !ROLES_VALIDOS.has(user.rol)
      )
        return fail();
      const step = segundoFactor(user, req.body?.codigo);
      if (step === false) return fail();
      const raw = randomToken();
      const cambio = Boolean(Number(user.debe_cambiar_clave) || !passwordOK(pw));
      try {
        const ok = await transaction(async (db) => {
          const [[actual]] = await db.execute('SELECT contrasena,rol,activo FROM usuarios WHERE id=? FOR UPDATE', [
            user.id,
          ]);
          if (Number(actual?.activo) !== 1 || actual.contrasena !== user.contrasena || actual.rol !== user.rol)
            return false;
          if (step !== null) await db.execute('INSERT INTO gd_mfa(uid,paso) VALUES (?,?)', [user.id, step]);
          await db.execute('DELETE FROM gd_sesiones WHERE sid=?', [digest(cookie(req))]);
          await db.execute(
            'INSERT INTO gd_sesiones (sid,uid,vence,ultimo,cambio) VALUES (?,?,UTC_TIMESTAMP()+INTERVAL 8 HOUR,UTC_TIMESTAMP(),?)',
            [digest(raw), user.id, Number(cambio)],
          );
          await db.execute('DELETE FROM gd_limites WHERE clave=?', [req.limite]);
          return true;
        });
        if (!ok) return fail();
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') return fail();
        throw e;
      }
      issue(res, raw);
      req.sesion = { usuario: user.usuario_cedula, rol: user.rol, debeCambiarClave: cambio };
      await registrarAuditoria(req, 'LOGIN_OK');
      res.json(info(req.sesion));
    },
  );
  router.post(
    '/usuarios/cambiar-clave',
    exigirSesionEnBase,
    limitar('clave', 8, (r) => r.sesion.uid),
    async (req, res) => {
      const { claveActual, nuevaClave } = req.body || {};
      const { uid } = req.sesion;
      const [[user]] = await pool.execute('SELECT contrasena FROM usuarios WHERE id=? AND activo=1', [uid]);
      if (
        !passwordOK(nuevaClave) ||
        nuevaClave === claveActual ||
        !(await verificarClaveContraBase(claveActual, user?.contrasena))
      )
        return res.status(400).json({
          status: 'error',
          mensaje: 'Verifica la clave actual y elige una diferente, de 15 caracteres o más y hasta 72 bytes.',
        });
      const hash = await hashearClaveParaBase(nuevaClave);
      await transaction(async (db) => {
        const [r] = await db.execute(
          'UPDATE usuarios SET contrasena=?,debe_cambiar_clave=0 WHERE id=? AND BINARY contrasena=?',
          [hash, uid, user.contrasena],
        );
        if (!r.affectedRows) throw Object.assign(new Error(), { status: 409 });
        await db.execute('DELETE FROM gd_sesiones WHERE uid=?', [uid]);
      });
      clear(res);
      await registrarAuditoria(req, 'CAMBIO_CLAVE');
      res.json({ status: 'success', mensaje: 'Clave actualizada. Vuelve a iniciar sesión.' });
    },
  );
  return router;
};
