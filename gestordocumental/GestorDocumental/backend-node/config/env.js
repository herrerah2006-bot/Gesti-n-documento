'use strict';
require('dotenv').config({ quiet: true });
const required = (name) => {
  if (!process.env[name]?.trim()) throw new Error('Configura ' + name);
  return process.env[name];
};
const ES_PRODUCCION = !['test', 'development'].includes(process.env.NODE_ENV);
const PORT = Number(process.env.PORT || 3000);
const FRONTEND_URL = required('FRONTEND_URL').replace(/\/+$/, '');
const origin = new URL(FRONTEND_URL);
if (
  origin.origin !== FRONTEND_URL ||
  (origin.protocol !== 'https:' &&
    (ES_PRODUCCION || origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname)))
) {
  throw new Error('FRONTEND_URL requiere un origen HTTPS sin ruta. HTTP solo para desarrollo local.');
}
const SESSION_SECRET = required('SESSION_SECRET');
if (SESSION_SECRET.length < 43 || new Set(SESSION_SECRET).size < 12)
  throw new Error('Genera un SESSION_SECRET aleatorio de 32 bytes en base64url');
const TOTP = JSON.parse(process.env.ADMIN_TOTP_JSON || '{}');
if (
  !TOTP ||
  Array.isArray(TOTP) ||
  typeof TOTP !== 'object' ||
  Object.values(TOTP).some((v) => typeof v !== 'string' || !/^[A-Z2-7]{32}$/.test(v)) ||
  (ES_PRODUCCION && !Object.keys(TOTP).length)
)
  throw new Error('Configura ADMIN_TOTP_JSON con una semilla Base32 por administrador');
if (new Set(Object.values(TOTP)).size !== Object.values(TOTP).length)
  throw Error('Usa una semilla distinta para cada administrador');
if (process.env.RENDER && !ES_PRODUCCION) throw Error('En Render usa NODE_ENV=production');
const CORREO_ADMIN_DESTINO = process.env.ADMIN_EMAIL || '';
module.exports = {
  required,
  PORT,
  FRONTEND_URL,
  ES_PRODUCCION,
  SESSION_SECRET,
  TOTP,
  CORREO_ADMIN_DESTINO,
  SECURE: origin.protocol === 'https:',
  NOMBRE_COOKIE_SESION: origin.protocol === 'https:' ? '__Host-gd' : 'gd_dev',
  MAILJET_API_KEY: process.env.MAILJET_API_KEY,
  MAILJET_SECRET_KEY: process.env.MAILJET_SECRET_KEY,
  MAILJET_FROM_EMAIL: process.env.MAILJET_FROM_EMAIL || CORREO_ADMIN_DESTINO,
  MAILJET_FROM_NAME: process.env.MAILJET_FROM_NAME || 'Gestor Documental',
  CARPETA_DRIVE_POR_DEFECTO: (process.env.DRIVE_FOLDER_ID || '').trim(),
  ROLES_VALIDOS: new Set(['administrador', 'usuario', 'lector']),
  censurarValor: () => '***',
  normalizarEntero: (value, def = 0) => (Number.isSafeInteger(Number(value)) ? Number(value) : def),
};
