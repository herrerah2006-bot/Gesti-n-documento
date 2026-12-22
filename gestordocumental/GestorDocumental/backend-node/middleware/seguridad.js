const cors = require('cors');
const { pool, conTimeout } = require('../config/db');
const {
  FRONTEND_URL,
  TTL_SOLICITUD_MS,
  TTL_CACHE_SESION_MS,
  NOMBRE_COOKIE_SESION,
  ES_PRODUCCION,
  MAX_INTENTOS_TOKEN_ACTIVACION,
  ROLES_VALIDOS,
} = require('../config/env');
const { firmarTokenSesion, verificarTokenSesion } = require('../services/tokens');
const { obtenerClaveIp } = require('../services/auditoria');

const SOLICITUDES_PENDIENTES = new Map();
const CACHE_SESIONES = new Map();
const ESTADO_INDEX_POR_USUARIO = new Map();
const INTENTOS_LOGIN = new Map();
const INTENTOS_REGISTRO = new Map();
const INTENTOS_ACTIVACION = new Map();
const TTL_CACHE_SESION_EFECTIVO_MS = Math.min(Math.max(Number(TTL_CACHE_SESION_MS) || 0, 0), 2000);

const VISTAS_PROTEGIDAS = new Set([
  '/inicio.html',
  '/reporte.html',
  '/busqueda.html',
  '/control-tiempos.html',
]);

function limpiarSolicitudesVencidas() {
  const ahora = Date.now();
  for (const [clave, valor] of SOLICITUDES_PENDIENTES.entries()) {
    const expiraEn = Number(valor?.expiraEn || ((valor?.aprobadoEn || valor?.creadoEn || 0) + TTL_SOLICITUD_MS));
    if (ahora > expiraEn) SOLICITUDES_PENDIENTES.delete(clave);
  }
  for (const [clave, entry] of CACHE_SESIONES.entries()) {
    if (ahora - entry.ts > TTL_CACHE_SESION_EFECTIVO_MS) CACHE_SESIONES.delete(clave);
  }
  for (const [clave, entry] of INTENTOS_LOGIN.entries()) {
    if (ahora > entry.bloqueadoHasta && ahora - entry.ultimoIntento > 15 * 60 * 1000) {
      INTENTOS_LOGIN.delete(clave);
    }
  }
  for (const [clave, entry] of INTENTOS_REGISTRO.entries()) {
    if (ahora > entry.resetEn) INTENTOS_REGISTRO.delete(clave);
  }
  for (const [clave, entry] of INTENTOS_ACTIVACION.entries()) {
    if (ahora > entry.bloqueadoHasta && ahora - entry.ultimoIntento > 15 * 60 * 1000) {
      INTENTOS_ACTIVACION.delete(clave);
    }
  }
}

setInterval(limpiarSolicitudesVencidas, 15 * 60 * 1000).unref();

const origenesPermitidos = [
  FRONTEND_URL.replace(/\/+$/, ''),
  'https://gestor-documental-teal.vercel.app',
  'http://localhost:3000',
];

const middlewareCors = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const limpio = origin.replace(/\/+$/, '');
    if (origenesPermitidos.includes(limpio)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
});

function cabecerasSeguridad(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://gestor-documental-teal.vercel.app http://localhost:3000; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  return next();
}

function esNavegacionDocumento(req) {
  const destino = String(req.get('sec-fetch-dest') || '').toLowerCase();
  const modo = String(req.get('sec-fetch-mode') || '').toLowerCase();
  const sitio = String(req.get('sec-fetch-site') || '').toLowerCase();
  const accept = String(req.get('accept') || '').toLowerCase();

  return (
    destino === 'document' ||
    modo === 'navigate' ||
    (sitio === 'none' && accept.includes('text/html'))
  );
}

function blindarRutasApiDirectas(req, res, next) {
  const ruta = String(req.path || '').toLowerCase();
  const metodo = String(req.method || '').toUpperCase();

  if (ruta.startsWith('/js/') || ruta.endsWith('.js')) {
    return res.status(403).type('html').send('<h1>Error: Vista no permitida</h1>');
  }

  if (VISTAS_PROTEGIDAS.has(ruta) && metodo === 'GET' && esNavegacionDocumento(req)) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }

  if (ruta.startsWith('/api/') && metodo === 'GET' && ruta !== '/api/health') {
    if (esNavegacionDocumento(req)) {
      return res.status(403).type('html').send('<h1>Error: Vista no permitida</h1>');
    }
  }

  return next();
}

function parsearCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  if (!header) return cookies;
  header.split(';').forEach((parte) => {
    const idx = parte.indexOf('=');
    if (idx > -1) {
      const clave = parte.slice(0, idx).trim();
      const valor = parte.slice(idx + 1).trim();
      try {
        cookies[clave] = decodeURIComponent(valor);
      } catch (_) {
        cookies[clave] = valor;
      }
    }
  });
  return cookies;
}

function esPeticionSegura(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https' || ES_PRODUCCION;
}

function obtenerOpcionesCookieSesion(req) {
  const segura = esPeticionSegura(req);
  return {
    httpOnly: true,
    sameSite: segura ? 'none' : 'lax',
    secure: segura,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  };
}

function establecerCookieSesion(req, res, usuarioFila) {
  const token = firmarTokenSesion({
    usuario: String(usuarioFila.usuario_cedula).trim(),
    rol: String(usuarioFila.rol || '').trim().toLowerCase(),
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });
  res.cookie(NOMBRE_COOKIE_SESION, token, obtenerOpcionesCookieSesion(req));
}

function limpiarCookieSesion(req, res) {
  const { maxAge, ...opcionesLimpieza } = obtenerOpcionesCookieSesion(req);
  res.clearCookie(NOMBRE_COOKIE_SESION, opcionesLimpieza);
}

function invalidarCacheSesionUsuario(usuario) {
  if (!usuario) return;
  CACHE_SESIONES.delete(String(usuario).trim());
}

async function obtenerSesionDesdeBase(req) {
  const cookies = parsearCookies(req);
  const tokenCrudo = cookies[NOMBRE_COOKIE_SESION];
  if (!tokenCrudo) return null;

  const payload = verificarTokenSesion(tokenCrudo);
  if (!payload || !payload.usuario) return null;
  if (payload.exp && Date.now() > Number(payload.exp)) return null;

  const claveUsuario = String(payload.usuario).trim();
  const cached = CACHE_SESIONES.get(claveUsuario);
  if (
    TTL_CACHE_SESION_EFECTIVO_MS > 0 &&
    cached &&
    cached.token === tokenCrudo &&
    Date.now() - cached.ts <= TTL_CACHE_SESION_EFECTIVO_MS
  ) {
    return cached.sesion;
  }

  const [rows] = await conTimeout(
    pool.query(
      'SELECT usuario_cedula, rol, activo, debe_cambiar_clave FROM usuarios WHERE usuario_cedula = ? LIMIT 1',
      [claveUsuario]
    ),
    10000,
    'Timeout al verificar sesión activa en MySQL.'
  );

  if (!rows.length) {
    CACHE_SESIONES.delete(claveUsuario);
    return null;
  }

  const fila = rows[0];
  const rolLimpio = String(fila.rol || '').trim().toLowerCase();
  const activoNum = Number(fila.activo);
  if (activoNum !== 1 || !ROLES_VALIDOS.has(rolLimpio)) {
    CACHE_SESIONES.delete(claveUsuario);
    return null;
  }

  const sesion = {
    usuario: String(fila.usuario_cedula).trim(),
    rol: rolLimpio,
    activo: activoNum,
    debeCambiarClave: Number(fila.debe_cambiar_clave) === 1,
  };

  if (TTL_CACHE_SESION_EFECTIVO_MS > 0) {
    CACHE_SESIONES.set(claveUsuario, { ts: Date.now(), token: tokenCrudo, sesion });
  }
  return sesion;
}

async function exigirSesionEnBase(req, res, next) {
  try {
    const sesion = await obtenerSesionDesdeBase(req);
    if (!sesion || Number(sesion.activo) !== 1) {
      limpiarCookieSesion(req, res);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');

      const ruta = String(req.path || '').toLowerCase();
      if (VISTAS_PROTEGIDAS.has(ruta) || esNavegacionDocumento(req)) {
        return res.status(403).type('html').send('<h1>Error: Vista no permitida</h1>');
      }

      return res.status(401).json({
        autenticado: false,
        status: 'error',
        mensaje: 'Sesión no válida o inactiva en base de datos.',
      });
    }
    req.sesion = sesion;
    return next();
  } catch (err) {
    console.error('❌ [AUTH] Error verificando sesión en MySQL:', err.message);
    return res.status(500).json({
      autenticado: false,
      status: 'error',
      mensaje: 'Error al validar sesión en base de datos.',
    });
  }
}

function exigirRol(rolesPermitidos) {
  const permitidos = new Set(rolesPermitidos.map((r) => String(r).toLowerCase()));
  return (req, res, next) => {
    if (!req.sesion || !permitidos.has(String(req.sesion.rol || '').toLowerCase())) {
      return res.status(403).json({ status: 'error', mensaje: 'No tienes permisos para realizar esta acción.' });
    }
    return next();
  };
}

function controlarRateLimitLogin(req, res, next) {
  const clave = `${obtenerClaveIp(req)}:${String(req.body?.usuario || '').trim().toLowerCase()}`;
  const ahora = Date.now();
  const entry = INTENTOS_LOGIN.get(clave);
  if (entry && ahora < entry.bloqueadoHasta) {
    const segundos = Math.ceil((entry.bloqueadoHasta - ahora) / 1000);
    return res.status(429).json({ status: 'error', motivo: 'bloqueado', mensaje: `Demasiados intentos fallidos. Espera ${segundos}s.` });
  }
  req.claveRateLimitLogin = clave;
  return next();
}

function registrarFalloLogin(clave) {
  if (!clave) return;
  const ahora = Date.now();
  const actual = INTENTOS_LOGIN.get(clave) || { fallos: 0, bloqueadoHasta: 0, ultimoIntento: ahora };
  actual.fallos += 1;
  actual.ultimoIntento = ahora;
  if (actual.fallos >= 5) actual.bloqueadoHasta = ahora + 5 * 60 * 1000;
  INTENTOS_LOGIN.set(clave, actual);
}

function limpiarRateLimitLogin(clave) {
  if (clave) INTENTOS_LOGIN.delete(clave);
}

function controlarRateLimitRegistro(req, res, next) {
  const ip = obtenerClaveIp(req);
  const ahora = Date.now();
  const actual = INTENTOS_REGISTRO.get(ip);
  if (!actual || ahora > actual.resetEn) {
    INTENTOS_REGISTRO.set(ip, { count: 1, resetEn: ahora + 15 * 60 * 1000 });
    return next();
  }
  actual.count += 1;
  if (actual.count > 8) {
    return res.status(429).json({ status: 'error', mensaje: 'Demasiadas solicitudes de registro. Intenta en unos minutos.' });
  }
  return next();
}

function controlarRateLimitActivacion(req, res, next) {
  const clave = `${obtenerClaveIp(req)}:${String(req.body?.token || '').trim()}`;
  const ahora = Date.now();
  const actual = INTENTOS_ACTIVACION.get(clave);
  if (actual && ahora < actual.bloqueadoHasta) {
    const segundos = Math.ceil((actual.bloqueadoHasta - ahora) / 1000);
    return res.status(429).json({ status: 'error', mensaje: `Demasiados intentos de activación. Espera ${segundos}s.` });
  }
  req.claveRateLimitActivacion = clave;
  return next();
}

function registrarFalloActivacion(clave) {
  if (!clave) return;
  const ahora = Date.now();
  const actual = INTENTOS_ACTIVACION.get(clave) || { fallos: 0, bloqueadoHasta: 0, ultimoIntento: ahora };
  actual.fallos += 1;
  actual.ultimoIntento = ahora;
  if (actual.fallos >= MAX_INTENTOS_TOKEN_ACTIVACION) actual.bloqueadoHasta = ahora + 10 * 60 * 1000;
  INTENTOS_ACTIVACION.set(clave, actual);
}

module.exports = {
  SOLICITUDES_PENDIENTES,
  ESTADO_INDEX_POR_USUARIO,
  INTENTOS_ACTIVACION,
  limpiarSolicitudesVencidas,
  middlewareCors,
  cabecerasSeguridad,
  blindarRutasApiDirectas,
  parsearCookies,
  establecerCookieSesion,
  limpiarCookieSesion,
  invalidarCacheSesionUsuario,
  obtenerSesionDesdeBase,
  exigirSesionEnBase,
  exigirRol,
  controlarRateLimitLogin,
  registrarFalloLogin,
  limpiarRateLimitLogin,
  controlarRateLimitRegistro,
  controlarRateLimitActivacion,
  registrarFalloActivacion,
};