const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://gestor-documental-teal.vercel.app';
const CORREO_ADMIN_DESTINO = process.env.ADMIN_EMAIL || 'ygx890@gmail.com';
const MAILJET_API_KEY = process.env.MAILJET_API_KEY || '';
const MAILJET_SECRET_KEY = process.env.MAILJET_SECRET_KEY || '';
const MAILJET_FROM_EMAIL = process.env.MAILJET_FROM_EMAIL || CORREO_ADMIN_DESTINO;
const MAILJET_FROM_NAME = process.env.MAILJET_FROM_NAME || 'Centro de Gestión Documental';
const MAX_ADMINISTRADORES = 3;
const CARPETA_DRIVE_POR_DEFECTO = String(process.env.DRIVE_FOLDER_ID || '').trim();
const TTL_SOLICITUD_MS = 24 * 60 * 60 * 1000;
const TTL_CACHE_SESION_MS = 5000;
const NOMBRE_COOKIE_SESION = 'gd_session';
const ES_PRODUCCION = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
const BCRYPT_ROUNDS = 10;
const MAX_PDF_DATA_URL_CHARS = 12_000_000;
const MAX_INTENTOS_TOKEN_ACTIVACION = 5;
const ROLES_VALIDOS = new Set(['administrador', 'usuario', 'lector']);

const VISTAS_PRIVADAS = new Set([
  '/reporte.html',
  '/inicio.html',
  '/busqueda.html',
  '/control-tiempos.html',
]);

function resolverSecretoSesion() {
  const secretoEnv = String(process.env.SESSION_SECRET || '').trim();
  if (secretoEnv.length >= 24) {
    return secretoEnv;
  }
  if (ES_PRODUCCION) {
    console.error('❌ [SEGURIDAD] SESSION_SECRET faltante o muy corto en producción (mínimo 24 caracteres).');
    process.exit(1);
  }
  return crypto
    .createHash('sha256')
    .update(`dev|${CORREO_ADMIN_DESTINO}|${process.env.DB_PASSWORD || 'gd_dev_secret'}`)
    .digest('hex');
}

const SESSION_SECRET = resolverSecretoSesion();

function censurarValor() {
  return '***';
}

function normalizarEntero(valor, porDefecto = 0) {
  const num = parseInt(valor, 10);
  return Number.isNaN(num) ? porDefecto : num;
}

module.exports = {
  PORT,
  FRONTEND_URL,
  CORREO_ADMIN_DESTINO,
  MAILJET_API_KEY,
  MAILJET_SECRET_KEY,
  MAILJET_FROM_EMAIL,
  MAILJET_FROM_NAME,
  MAX_ADMINISTRADORES,
  CARPETA_DRIVE_POR_DEFECTO,
  TTL_SOLICITUD_MS,
  TTL_CACHE_SESION_MS,
  NOMBRE_COOKIE_SESION,
  ES_PRODUCCION,
  BCRYPT_ROUNDS,
  MAX_PDF_DATA_URL_CHARS,
  MAX_INTENTOS_TOKEN_ACTIVACION,
  ROLES_VALIDOS,
  VISTAS_PRIVADAS,
  SESSION_SECRET,
  censurarValor,
  normalizarEntero,
};