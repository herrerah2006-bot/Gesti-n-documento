const express = require('express');
const { pool, usarSsl, conTimeout } = require('../config/db');
const { censurarValor, ROLES_VALIDOS, NOMBRE_COOKIE_SESION } = require('../config/env');
const { esHashBcrypt, hashearClaveParaBase, verificarClaveContraBase, verificarTokenSesion } = require('../services/tokens');
const { registrarAuditoria } = require('../services/auditoria');
const {
  ESTADO_INDEX_POR_USUARIO,
  parsearCookies,
  establecerCookieSesion,
  limpiarCookieSesion,
  invalidarCacheSesionUsuario,
  obtenerSesionDesdeBase,
  exigirSesionEnBase,
  controlarRateLimitLogin,
  registrarFalloLogin,
  limpiarRateLimitLogin,
} = require('../middleware/seguridad');

function crearAuthRouter() {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    try {
      await conTimeout(pool.query('SELECT 1'), 8000, 'Timeout en consulta de salud a MySQL.');
      return res.status(200).json({ status: 'ok', db: 'conectada', database: censurarValor(), ssl: usarSsl });
    } catch (err) {
      console.error('❌ [GET /api/health] Fallo en MySQL:', err.message);
      return res.status(500).json({ status: 'error', db: 'desconectada', mensaje: 'Error de conexión con la base de datos.' });
    }
  });

  router.get('/auth/sesion', async (req, res) => {
    try {
      const sesion = await obtenerSesionDesdeBase(req);
      if (!sesion) {
        limpiarCookieSesion(req, res);
        return res.status(401).json({ autenticado: false, usuario: null, rol: null });
      }
      return res.status(200).json({
        autenticado: true,
        usuario: sesion.usuario,
        correo: censurarValor(),
        rol: sesion.rol,
        contrasena: censurarValor(),
        activo: sesion.activo,
        debeCambiarClave: sesion.debeCambiarClave,
      });
    } catch (err) {
      console.error('❌ [GET /api/auth/sesion] Error:', err.message);
      return res.status(500).json({ autenticado: false, usuario: null, rol: null });
    }
  });

  async function manejarLogout(req, res) {
    const cookies = parsearCookies(req);
    const payload = verificarTokenSesion(cookies[NOMBRE_COOKIE_SESION]);
    if (payload?.usuario) {
      const claveUsuario = String(payload.usuario).trim();
      invalidarCacheSesionUsuario(claveUsuario);
      ESTADO_INDEX_POR_USUARIO.delete(claveUsuario);
      req.sesion = { usuario: claveUsuario, rol: payload.rol || 'usuario' };
      await registrarAuditoria(req, 'LOGOUT', claveUsuario, 'Cierre de sesión');
    }
    limpiarCookieSesion(req, res);
    return res.status(200).json({ status: 'success', autenticado: false });
  }

  router.post('/auth/logout', manejarLogout);
  router.post('/usuarios/logout', manejarLogout);

  async function manejarLogin(req, res) {
    const usuarioIngresado = String(req.body?.usuario || '').trim();
    const contrasenaIngresada = String(req.body?.contrasena || '').trim();
    const claveRateLimit = req.claveRateLimitLogin;

    if (!usuarioIngresado || !contrasenaIngresada) {
      registrarFalloLogin(claveRateLimit);
      return res.status(400).json({ status: 'error', motivo: 'credenciales', mensaje: 'Credenciales incorrectas.' });
    }

    try {
      const [rows] = await conTimeout(
        pool.query(
          'SELECT usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave FROM usuarios WHERE usuario_cedula = ? OR LOWER(correo) = LOWER(?) LIMIT 1',
          [usuarioIngresado, usuarioIngresado]
        ),
        12000,
        'Timeout al validar credenciales en MySQL.'
      );

      const userRow = rows[0];
      if (!userRow || !(await verificarClaveContraBase(contrasenaIngresada, userRow.contrasena))) {
        registrarFalloLogin(claveRateLimit);
        return res.status(401).json({ status: 'error', motivo: 'credenciales', mensaje: 'Credenciales incorrectas.' });
      }

      if (!esHashBcrypt(userRow.contrasena)) {
        const hashMigrado = await hashearClaveParaBase(contrasenaIngresada);
        await conTimeout(
          pool.query('UPDATE usuarios SET contrasena = ? WHERE usuario_cedula = ?', [hashMigrado, userRow.usuario_cedula]),
          10000,
          'Timeout al actualizar clave a hash en MySQL.'
        );
      }

      const rolLimpio = String(userRow.rol || '').trim().toLowerCase();
      if (Number(userRow.activo) !== 1 || !ROLES_VALIDOS.has(rolLimpio)) {
        return res.status(403).json({ status: 'error', motivo: 'inactivo', mensaje: 'Usuario no activo o sin rol válido.' });
      }

      limpiarRateLimitLogin(claveRateLimit);
      invalidarCacheSesionUsuario(userRow.usuario_cedula);
      establecerCookieSesion(req, res, { ...userRow, rol: rolLimpio });

      const usuarioReal = String(userRow.usuario_cedula || '').trim();
      req.sesion = { usuario: usuarioReal, rol: rolLimpio };
      await registrarAuditoria(req, 'LOGIN_OK', usuarioReal, `rol=${rolLimpio}`);

      return res.status(200).json({
        status: 'success',
        autenticado: true,
        usuario: usuarioReal,
        correo: censurarValor(),
        rol: rolLimpio,
        contrasena: censurarValor(),
        activo: Number(userRow.activo),
        debeCambiarClave: Number(userRow.debe_cambiar_clave) === 1,
      });
    } catch (err) {
      console.error('❌ [LOGIN] Error:', err.message);
      return res.status(500).json({ status: 'error', motivo: 'servidor', mensaje: 'Error al validar credenciales.' });
    }
  }

  router.post('/usuarios/login', controlarRateLimitLogin, manejarLogin);
  router.post('/login', controlarRateLimitLogin, manejarLogin);

  router.post('/usuarios/cambiar-clave', exigirSesionEnBase, async (req, res) => {
    const usuario = String(req.sesion?.usuario || '').trim();
    const claveActual = String(req.body?.claveActual || '').trim();
    const nuevaClave = String(req.body?.nuevaClave || '').trim();

    if (!usuario || !claveActual || nuevaClave.length < 4) {
      return res.status(400).json({ status: 'error', mensaje: 'Datos incompletos o clave muy corta.' });
    }

    try {
      const [rows] = await conTimeout(
        pool.query('SELECT id, contrasena FROM usuarios WHERE usuario_cedula = ? AND activo = 1 LIMIT 1', [usuario]),
        12000,
        'Timeout al verificar contraseña actual.'
      );
      if (!rows.length || !(await verificarClaveContraBase(claveActual, rows[0].contrasena))) {
        return res.status(401).json({ status: 'error', mensaje: 'La contraseña actual no es correcta.' });
      }

      const nuevaClaveHasheada = await hashearClaveParaBase(nuevaClave);
      await conTimeout(
        pool.query('UPDATE usuarios SET contrasena = ?, debe_cambiar_clave = 0 WHERE id = ?', [nuevaClaveHasheada, rows[0].id]),
        12000,
        'Timeout al actualizar contraseña en MySQL.'
      );

      invalidarCacheSesionUsuario(usuario);
      await registrarAuditoria(req, 'CAMBIO_CLAVE', usuario, 'Contraseña actualizada');
      return res.status(200).json({ status: 'success', mensaje: 'Contraseña actualizada correctamente.' });
    } catch (err) {
      console.error('❌ [CAMBIAR-CLAVE] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al actualizar contraseña.' });
    }
  });

  // Bloqueo estático por petición en rutas de vistas (sin polling ni refresco automático)
  const vistasProtegidas = [
    '/inicio.html',
    '/reporte.html',
    '/busqueda.html',
    '/control-tiempos.html',
  ];

  router.get(vistasProtegidas, exigirSesionEnBase, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });

  return router;
}

module.exports = crearAuthRouter;