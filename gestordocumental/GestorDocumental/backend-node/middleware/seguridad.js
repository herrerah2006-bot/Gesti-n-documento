'use strict';
const { pool } = require('../config/db');
const { SECURE, FRONTEND_URL, NOMBRE_COOKIE_SESION: name, ROLES_VALIDOS } = require('../config/env');
const { csrf, digest } = require('../services/tokens');
const { registrarAuditoria } = require('../services/auditoria');
const cookieOptions = { httpOnly: true, secure: SECURE, sameSite: 'lax', path: '/' };
function cookie(req) {
  const value = (req.get('cookie') || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + '='))
    ?.slice(name.length + 1);
  return /^[\w-]{43}$/.test(value || '') ? value : '';
}
function clear(res) {
  res.clearCookie(name, cookieOptions);
}
function issue(res, raw) {
  res.cookie(name, raw, { ...cookieOptions, maxAge: 8 * 3600000 });
}
function cabecerasSeguridad(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: data:; frame-src 'self' blob: data:; object-src 'self' blob: data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  });
  if (SECURE) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}
function protegerEscritura(req, res, next) {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  if (
    req.get('origin') !== FRONTEND_URL ||
    req.get('x-gd-csrf') !== csrf(cookie(req)) ||
    (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')
  ) {
    return res.status(403).json({ status: 'error', mensaje: 'Origen o sesión no válidos. Actualiza la página.' });
  }
  if ((req.get('transfer-encoding') || Number(req.get('content-length')) > 0) && !req.is('application/json'))
    return res.status(415).json({ status: 'error', mensaje: 'Se requiere JSON.' });
  next();
}
async function obtenerSesionDesdeBase(req) {
  const raw = cookie(req);
  if (!raw) return null;
  const sid = digest(raw);
  const [[row]] = await pool.execute(
    'SELECT s.uid,s.cambio,u.usuario_cedula,u.rol,u.debe_cambiar_clave FROM gd_sesiones s JOIN usuarios u ON u.id=s.uid WHERE s.sid=? AND u.activo=1 AND s.vence>UTC_TIMESTAMP() AND s.ultimo>UTC_TIMESTAMP()-INTERVAL 30 MINUTE',
    [sid],
  );
  if (!row || !ROLES_VALIDOS.has(row.rol)) return null;
  // Las consultas de estado en segundo plano no prolongan una sesión.
  if (req.get('x-gd-activity') === '1' && req.path !== '/auth/sesion')
    await pool.execute('UPDATE gd_sesiones SET ultimo=UTC_TIMESTAMP() WHERE sid=?', [sid]);
  return {
    uid: row.uid,
    sid,
    usuario: row.usuario_cedula,
    rol: row.rol,
    activo: 1,
    debeCambiarClave: Boolean(Number(row.cambio) || Number(row.debe_cambiar_clave)),
  };
}
async function exigirSesionEnBase(req, res, next) {
  const s = await obtenerSesionDesdeBase(req);
  if (!s)
    return res.status(401).json({ status: 'error', autenticado: false, mensaje: 'Inicia sesión nuevamente.' });
  req.sesion = s;
  if (s.debeCambiarClave && req.path !== '/usuarios/cambiar-clave')
    return res
      .status(403)
      .json({ status: 'error', debeCambiarClave: true, mensaje: 'Actualiza la contraseña antes de continuar.' });
  next();
}
function exigirRol(roles) {
  return async (req, res, next) => {
    if (roles.includes(req.sesion?.rol)) return next();
    await registrarAuditoria(req, 'ACCESO_DENEGADO', req.route?.path || '');
    res.status(403).json({ status: 'error', mensaje: 'No tienes permiso para realizar esta acción.' });
  };
}
function limitar(tipo, max, key = (req) => req.ip) {
  return async (req, res, next) => {
    const clave = digest(tipo + ':' + String(key(req)).toLowerCase());
    await pool.execute(
      'INSERT INTO gd_limites(clave,n,vence) VALUES (?,1,UTC_TIMESTAMP()+INTERVAL 10 MINUTE) ON DUPLICATE KEY UPDATE n=IF(vence<=UTC_TIMESTAMP(),1,n+1),vence=IF(vence<=UTC_TIMESTAMP(),UTC_TIMESTAMP()+INTERVAL 10 MINUTE,vence)',
      [clave],
    );
    const [[row]] = await pool.execute('SELECT n FROM gd_limites WHERE clave=?', [clave]);
    if (!row || row.n > max)
      return res
        .set('Retry-After', '600')
        .status(429)
        .json({ status: 'error', mensaje: 'Demasiados intentos. Espera diez minutos.' });
    req.limite = clave;
    next();
  };
}
async function purgar() {
  await pool.query(
    'DELETE FROM gd_sesiones WHERE vence<=UTC_TIMESTAMP() OR ultimo<=UTC_TIMESTAMP()-INTERVAL 30 MINUTE',
  );
  for (const table of ['gd_cola', 'gd_envios', 'gd_invitaciones', 'gd_limites'])
    await pool.query('DELETE FROM ' + table + ' WHERE vence<=UTC_TIMESTAMP()');
  await pool.query('DELETE FROM gd_mfa WHERE paso<FLOOR(UNIX_TIMESTAMP()/30)-3');
}
module.exports = {
  cabecerasSeguridad,
  protegerEscritura,
  obtenerSesionDesdeBase,
  exigirSesionEnBase,
  exigirRol,
  limitar,
  purgar,
  clear,
  issue,
  cookie,
};
