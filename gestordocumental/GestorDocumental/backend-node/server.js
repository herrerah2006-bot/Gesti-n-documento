const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const dns = require('dns').promises;
const path = require('path');
const fs = require('fs');
const { google } = require('googleapis');
const bcrypt = require('bcrypt');

const app = express();
const PORT = process.env.PORT || 3000;

const FRONTEND_URL = process.env.FRONTEND_URL || 'https://gestor-documental-teal.vercel.app';
const CORREO_ADMIN_DESTINO = process.env.ADMIN_EMAIL || 'ygx890@gmail.com';
const MAILJET_API_KEY = process.env.MAILJET_API_KEY || '';
const MAILJET_SECRET_KEY = process.env.MAILJET_SECRET_KEY || '';
const MAILJET_FROM_EMAIL = process.env.MAILJET_FROM_EMAIL || CORREO_ADMIN_DESTINO;
const MAILJET_FROM_NAME = process.env.MAILJET_FROM_NAME || 'Centro de Gestión Documental';
const MAX_ADMINISTRADORES = 3;
const CARPETA_DRIVE_POR_DEFECTO = process.env.DRIVE_FOLDER_ID || '1Jh8kqtIvOgTnOJJusxYhpiw8Ttu_cFVn';
const TTL_SOLICITUD_MS = 24 * 60 * 60 * 1000;
const TTL_CACHE_SESION_MS = 5000;
const NOMBRE_COOKIE_SESION = 'gd_session';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(`${CORREO_ADMIN_DESTINO}|${process.env.DB_PASSWORD || 'gd_secret_key'}`).digest('hex');
const ROLES_VALIDOS = new Set(['administrador', 'usuario', 'lector']);
const BCRYPT_ROUNDS = 10;
const MAX_PDF_DATA_URL_CHARS = 12_000_000;

const SOLICITUDES_PENDIENTES = new Map();
const CACHE_SESIONES = new Map();
const ESTADO_INDEX_POR_USUARIO = new Map();
let clienteDriveCache = null;

function limpiarSolicitudesVencidas() {
  const ahora = Date.now();
  for (const [clave, valor] of SOLICITUDES_PENDIENTES.entries()) {
    const referencia = valor?.aprobadoEn || valor?.creadoEn || 0;
    if (ahora - referencia > TTL_SOLICITUD_MS) {
      SOLICITUDES_PENDIENTES.delete(clave);
    }
  }
  for (const [clave, entry] of CACHE_SESIONES.entries()) {
    if (ahora - entry.ts > TTL_CACHE_SESION_MS) {
      CACHE_SESIONES.delete(clave);
    }
  }
}

setInterval(limpiarSolicitudesVencidas, 15 * 60 * 1000).unref();

function conTimeout(promesa, ms, mensajeError = 'La operación tardó demasiado tiempo.') {
  let timer;
  const timeoutPromesa = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(mensajeError)), ms);
  });
  return Promise.race([promesa, timeoutPromesa]).finally(() => clearTimeout(timer));
}

const origenesPermitidos = new Set([
  FRONTEND_URL.replace(/\/+$/, ''),
  'https://gestor-documental-teal.vercel.app',
  'http://localhost:3000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
]);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const limpio = origin.replace(/\/+$/, '');
    if (
      origenesPermitidos.has(limpio) ||
      /^https:\/\/gestor-documental-[a-z0-9-]+-dom-40dc\.vercel\.app$/i.test(limpio)
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

const usarSsl = process.env.DB_SSL === 'true' || Boolean(process.env.DB_HOST && process.env.DB_HOST.includes('aivencloud.com'));

// Pool de conexiones a MySQL usando variables de entorno (compatible con local y Aiven)
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql-3d88aef6-herrerah2006-afc9.j.aivencloud.com',
  port: Number(process.env.DB_PORT || 16809),
  user: process.env.DB_USER || 'avnadmin',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'defaultdb',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  connectTimeout: 15000,
  ssl: usarSsl ? { rejectUnauthorized: false } : undefined,
});

function censurarValor() {
  return '***';
}

function esHashBcrypt(valor) {
  return typeof valor === 'string' && /^\$2[aby]\$\d{2}\$/.test(valor);
}

async function hashearClaveParaBase(claveTextoPlano) {
  return bcrypt.hash(String(claveTextoPlano), BCRYPT_ROUNDS);
}

async function verificarClaveContraBase(claveIngresada, claveGuardada) {
  if (!claveIngresada || !claveGuardada) return false;
  const guardadaStr = String(claveGuardada);
  if (esHashBcrypt(guardadaStr)) {
    return bcrypt.compare(String(claveIngresada), guardadaStr);
  }
  return String(claveIngresada) === guardadaStr;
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
      cookies[clave] = decodeURIComponent(valor);
    }
  });
  return cookies;
}

function firmarTokenSesion(payload) {
  const dataB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const firma = crypto.createHmac('sha256', SESSION_SECRET).update(dataB64).digest('base64url');
  return `${dataB64}.${firma}`;
}

function verificarTokenSesion(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [dataB64, firma] = token.split('.');
  if (!dataB64 || !firma) return null;

  const firmaEsperada = crypto.createHmac('sha256', SESSION_SECRET).update(dataB64).digest('base64url');
  const bufFirma = Buffer.from(firma);
  const bufEsperada = Buffer.from(firmaEsperada);
  if (bufFirma.length !== bufEsperada.length || !crypto.timingSafeEqual(bufFirma, bufEsperada)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(dataB64, 'base64url').toString('utf8'));
    if (!payload || !payload.exp || Date.now() > Number(payload.exp)) {
      return null;
    }
    return payload;
  } catch (_) {
    return null;
  }
}

function esPeticionSegura(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
}

function establecerCookieSesion(req, res, usuarioFila) {
  const token = firmarTokenSesion({
    usuario: String(usuarioFila.usuario_cedula).trim(),
    rol: String(usuarioFila.rol || '').trim().toLowerCase(),
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });

  const segura = esPeticionSegura(req);
  res.cookie(NOMBRE_COOKIE_SESION, token, {
    httpOnly: true,
    sameSite: segura ? 'none' : 'lax',
    secure: segura,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
}

function limpiarCookieSesion(req, res) {
  const segura = esPeticionSegura(req);
  res.clearCookie(NOMBRE_COOKIE_SESION, {
    httpOnly: true,
    sameSite: segura ? 'none' : 'lax',
    secure: segura,
    path: '/',
  });
}

function invalidarCacheSesionUsuario(usuario) {
  if (!usuario) return;
  CACHE_SESIONES.delete(String(usuario).trim());
}

async function obtenerSesionDesdeBase(req) {
  const cookies = parsearCookies(req);
  const payload = verificarTokenSesion(cookies[NOMBRE_COOKIE_SESION]);
  if (!payload || !payload.usuario) {
    return null;
  }

  const claveUsuario = String(payload.usuario).trim();
  const cached = CACHE_SESIONES.get(claveUsuario);
  if (cached && Date.now() - cached.ts <= TTL_CACHE_SESION_MS) {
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
  if (Number(fila.activo) !== 1 || !ROLES_VALIDOS.has(rolLimpio)) {
    CACHE_SESIONES.delete(claveUsuario);
    return null;
  }

  const sesion = {
    usuario: String(fila.usuario_cedula).trim(),
    rol: rolLimpio,
    activo: Number(fila.activo),
    debeCambiarClave: Number(fila.debe_cambiar_clave) === 1,
  };

  CACHE_SESIONES.set(claveUsuario, { ts: Date.now(), sesion });
  return sesion;
}

async function exigirSesionEnBase(req, res, next) {
  try {
    const sesion = await obtenerSesionDesdeBase(req);
    if (!sesion) {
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
      return res.status(403).json({
        status: 'error',
        mensaje: 'No tienes permisos para realizar esta acción.',
      });
    }
    return next();
  };
}

function resolverCarpetaFrontend() {
  if (process.env.FRONTEND_DIR) {
    return path.resolve(process.env.FRONTEND_DIR);
  }

  const candidatos = [
    path.join(__dirname, '../GestorDocumental frontend_web'),
    path.join(__dirname, '../../GestorDocumental frontend_web'),
    path.join(__dirname, '../frontend_web'),
    path.join(__dirname, 'public'),
  ];

  for (const dir of candidatos) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return null;
}

const carpetaFrontend = resolverCarpetaFrontend();
if (carpetaFrontend) {
  app.use(express.static(carpetaFrontend));
}

function generarContrasenaSistema() {
  return 'Sys#' + crypto.randomBytes(4).toString('hex');
}

function generarUsuarioDesdeCorreo(correo) {
  const parteLocal = String(correo || '').split('@')[0] || 'usuario';
  const limpio = parteLocal.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  return limpio || `user_${crypto.randomBytes(2).toString('hex')}`;
}

async function resolverUsuarioUnico(correo) {
  const base = generarUsuarioDesdeCorreo(correo);
  let candidato = base;
  for (let i = 0; i < 20; i++) {
    const [rows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(usuario_cedula) = LOWER(?) LIMIT 1', [candidato]),
      10000,
      'Timeout al verificar disponibilidad de usuario.'
    );
    if (!rows.length) {
      return candidato;
    }
    candidato = `${base.slice(0, 25)}${Math.floor(10 + Math.random() * 89)}`;
  }
  return `${base.slice(0, 22)}_${crypto.randomBytes(2).toString('hex')}`;
}

async function verificarCorreoExistente(correo) {
  const email = String(correo || '').trim().toLowerCase();
  const formatoValido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  if (!formatoValido) {
    return { existe: false, motivo: 'Formato de correo inválido.' };
  }

  const dominio = email.split('@')[1];
  try {
    const mxRecords = await conTimeout(dns.resolveMx(dominio), 2500, 'Timeout al consultar DNS MX.');
    if (!mxRecords || !mxRecords.length) {
      return { existe: false, motivo: `El dominio "${dominio}" no tiene registros MX.` };
    }
  } catch {
    return { existe: false, motivo: `No se pudo verificar el dominio "${dominio}" a tiempo.` };
  }

  return { existe: true };
}

async function enviarCorreo(para, asunto, texto) {
  if (!MAILJET_API_KEY || !MAILJET_SECRET_KEY) {
    console.warn('⚠ [MAILJET] Faltan MAILJET_API_KEY o MAILJET_SECRET_KEY en Render.');
    return { ok: false, motivo: 'Faltan credenciales de Mailjet' };
  }

  const authHeader = 'Basic ' + Buffer.from(`${MAILJET_API_KEY}:${MAILJET_SECRET_KEY}`).toString('base64');

  try {
    const resp = await conTimeout(
      fetch('https://api.mailjet.com/v3.1/send', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          Messages: [
            {
              From: {
                Email: MAILJET_FROM_EMAIL,
                Name: MAILJET_FROM_NAME,
              },
              To: [
                {
                  Email: para,
                },
              ],
              Subject: asunto,
              TextPart: texto,
            },
          ],
        }),
      }),
      20000,
      'Tiempo de espera agotado al contactar Mailjet.'
    );

    const data = await resp.json().catch(() => ({}));
    const mensajeEstado = data?.Messages?.[0]?.Status;

    if (resp.ok && mensajeEstado === 'success') {
      console.log(`✔ [MAILJET] Correo enviado a ${para} | Asunto: "${asunto}"`);
      return { ok: true };
    }

    const motivo =
      data?.Messages?.[0]?.Errors?.[0]?.ErrorMessage ||
      data?.ErrorMessage ||
      `HTTP ${resp.status}`;
    console.error(`❌ [MAILJET] Error enviando a ${para}:`, motivo);
    return { ok: false, motivo };
  } catch (err) {
    console.error(`❌ [MAILJET] Error de red enviando a ${para}:`, err.message);
    return { ok: false, motivo: err.message };
  }
}

function normalizarEntero(valor, porDefecto = 0) {
  const num = parseInt(valor, 10);
  return Number.isNaN(num) ? porDefecto : num;
}

async function ajustarContadorSiUsuario(usuarioCedula, delta) {
  const usuarioLimpio = String(usuarioCedula || '').trim();
  const paso = normalizarEntero(delta, 0);
  if (!usuarioLimpio || !paso) return null;

  if (paso > 0) {
    await conTimeout(
      pool.query(
        'UPDATE usuarios SET contador_si = COALESCE(contador_si, 0) + ? WHERE usuario_cedula = ?',
        [paso, usuarioLimpio]
      ),
      12000,
      'Timeout al incrementar contador_si en MySQL.'
    );
  } else {
    const resta = Math.abs(paso);
    await conTimeout(
      pool.query(
        'UPDATE usuarios SET contador_si = GREATEST(0, COALESCE(contador_si, 0) - ?) WHERE usuario_cedula = ?',
        [resta, usuarioLimpio]
      ),
      12000,
      'Timeout al descontar contador_si en MySQL.'
    );
  }

  const [rows] = await conTimeout(
    pool.query(
      'SELECT usuario_cedula, contador_si FROM usuarios WHERE usuario_cedula = ? LIMIT 1',
      [usuarioLimpio]
    ),
    10000,
    'Timeout al consultar contador_si actualizado.'
  );

  return rows[0] ? Number(rows[0].contador_si || 0) : null;
}

// Soporta GOOGLE_CREDENTIALS_JSON (ideal para nube) o archivo service-account.json
function crearClienteDrive() {
  if (clienteDriveCache) {
    return clienteDriveCache;
  }

  const scopes = ['https://www.googleapis.com/auth/drive.readonly'];

  if (process.env.GOOGLE_CREDENTIALS_JSON) {
    const credentials = JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON);
    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes,
    });
    clienteDriveCache = google.drive({ version: 'v3', auth });
    return clienteDriveCache;
  }

  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : path.join(__dirname, 'service-account.json');

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes,
  });

  clienteDriveCache = google.drive({ version: 'v3', auth });
  return clienteDriveCache;
}

// Endpoint de salud para verificar conexión a MySQL en la nube
app.get('/api/health', async (req, res) => {
  try {
    await conTimeout(pool.query('SELECT 1'), 8000, 'Timeout en consulta de salud a MySQL.');
    return res.status(200).json({
      status: 'ok',
      db: 'conectada',
      database: censurarValor(),
      ssl: usarSsl,
    });
  } catch (err) {
    console.error('❌ [GET /api/health] Fallo en MySQL:', err.message);
    return res.status(500).json({
      status: 'error',
      db: 'desconectada',
      mensaje: 'Error de conexión con la base de datos.',
    });
  }
});

// Endpoint de sesión verificada contra MySQL (usuario y rol visibles para la vista)
app.get('/api/auth/sesion', async (req, res) => {
  try {
    const sesion = await obtenerSesionDesdeBase(req);
    if (!sesion) {
      limpiarCookieSesion(req, res);
      return res.status(401).json({
        autenticado: false,
        usuario: null,
        rol: null,
      });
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
    return res.status(500).json({
      autenticado: false,
      usuario: null,
      rol: null,
    });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const cookies = parsearCookies(req);
  const payload = verificarTokenSesion(cookies[NOMBRE_COOKIE_SESION]);
  if (payload?.usuario) {
    const claveUsuario = String(payload.usuario).trim();
    invalidarCacheSesionUsuario(claveUsuario);
    ESTADO_INDEX_POR_USUARIO.delete(claveUsuario);
  }
  limpiarCookieSesion(req, res);
  return res.status(200).json({
    status: 'success',
    autenticado: false,
  });
});

// Estado temporal de Indexamiento en memoria del servidor por usuario (sin guardar en navegador)
app.get('/api/indexamiento/estado', exigirSesionEnBase, (req, res) => {
  const usuario = String(req.sesion?.usuario || '').trim();
  const actual = ESTADO_INDEX_POR_USUARIO.get(usuario) || {
    cola: [],
    documentoActivo: '',
    borrador: {},
    actualizadoEn: Date.now(),
  };

  return res.status(200).json({
    status: 'success',
    estado: actual,
  });
});

app.put('/api/indexamiento/estado', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), (req, res) => {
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
          const urlRaw = doc?.url && !String(doc.url).startsWith('blob:')
            ? String(doc.url).trim()
            : (previo?.url && !String(previo.url).startsWith('blob:') ? String(previo.url).trim() : '');

          const pdfCandidato = typeof doc?.pdfDataUrl === 'string' && doc.pdfDataUrl.startsWith('data:application/pdf')
            ? doc.pdfDataUrl
            : (typeof previo?.pdfDataUrl === 'string' && previo.pdfDataUrl.startsWith('data:application/pdf')
                ? previo.pdfDataUrl
                : '');

          const pdfSeguro = pdfCandidato.length <= MAX_PDF_DATA_URL_CHARS ? pdfCandidato : '';

          return {
            nombre,
            origen: String(doc?.origen || previo?.origen || 'local').trim(),
            driveId: doc?.driveId ? String(doc.driveId).trim() : previo?.driveId,
            url: urlRaw,
            pdfDataUrl: pdfSeguro,
          };
        })
        .filter((d) => d.nombre)
    : [];

  const borradorLimpio = body.borrador && typeof body.borrador === 'object' ? body.borrador : {};
  const documentoActivo = String(body.documentoActivo || '').trim();

  const guardado = {
    cola: colaLimpia,
    documentoActivo,
    borrador: borradorLimpio,
    actualizadoEn: Date.now(),
  };

  ESTADO_INDEX_POR_USUARIO.set(usuario, guardado);

  return res.status(200).json({
    status: 'success',
    estado: guardado,
  });
});

app.delete('/api/indexamiento/estado', exigirSesionEnBase, (req, res) => {
  const usuario = String(req.sesion?.usuario || '').trim();
  ESTADO_INDEX_POR_USUARIO.delete(usuario);
  return res.status(200).json({
    status: 'success',
  });
});

// Consulta directa del contador SI persistido en MySQL para el usuario en sesión
app.get('/api/usuarios/contador-si', exigirSesionEnBase, async (req, res) => {
  const solicitado = String(req.query?.usuario || '').trim();
  const esAdmin = String(req.sesion?.rol || '').toLowerCase() === 'administrador';
  const objetivo = esAdmin && solicitado ? solicitado : String(req.sesion?.usuario || '').trim();

  if (!objetivo) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Usuario no especificado.',
    });
  }

  try {
    const [rows] = await conTimeout(
      pool.query(
        'SELECT usuario_cedula, COALESCE(contador_si, 0) AS contador_si FROM usuarios WHERE usuario_cedula = ? LIMIT 1',
        [objetivo]
      ),
      10000,
      'Timeout al consultar contador_si en MySQL.'
    );

    if (!rows.length) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Usuario no encontrado.',
      });
    }

    const valor = Math.max(0, normalizarEntero(rows[0].contador_si, 0));
    return res.status(200).json({
      status: 'success',
      usuario_cedula: String(rows[0].usuario_cedula || '').trim(),
      contador_si: valor,
      contadorSi: valor,
    });
  } catch (err) {
    console.error('❌ [GET /api/usuarios/contador-si] Error:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar contador_si en MySQL.',
    });
  }
});

// 0. Usuarios: devuelve el usuario y rol de la sesión activa para la vista
app.get('/api/usuarios', exigirSesionEnBase, async (req, res) => {
  console.log('👥 [GET /api/usuarios] Consultando usuario de sesión activa en MySQL...');
  try {
    const [rows] = await conTimeout(
      pool.query(
        'SELECT id, usuario_cedula, rol, activo, debe_cambiar_clave, COALESCE(contador_si, 0) AS contador_si, fecha_creacion FROM usuarios WHERE usuario_cedula = ? LIMIT 1',
        [req.sesion.usuario]
      ),
      12000,
      'Timeout al consultar usuario en MySQL.'
    );

    if (!rows.length) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Usuario no encontrado.',
      });
    }

    const fila = rows[0];
    const registroCensurado = {
      id: Number(fila.id),
      usuario_cedula: String(fila.usuario_cedula || '').trim(),
      correo: censurarValor(),
      contrasena: censurarValor(),
      rol: String(fila.rol || '').trim().toLowerCase(),
      activo: Number(fila.activo),
      debe_cambiar_clave: Number(fila.debe_cambiar_clave),
      contador_si: Math.max(0, normalizarEntero(fila.contador_si, 0)),
      fecha_creacion: fila.fecha_creacion,
    };

    console.log('✔ [GET /api/usuarios] Devuelto registro del usuario en sesión.');
    return res.status(200).json([registroCensurado]);
  } catch (err) {
    console.error('❌ [GET /api/usuarios] Error al consultar usuario:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error o lentitud al consultar usuario en MySQL.',
    });
  }
});

app.post('/api/usuarios', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
  const usuarioCedula = String(req.body?.usuario_cedula || req.body?.usuario || '').trim();
  const correo = String(req.body?.correo || '').trim().toLowerCase();
  const contrasena = String(req.body?.contrasena || req.body?.clave || '').trim();
  const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
  const activo = req.body?.activo !== undefined ? normalizarEntero(req.body.activo, 1) : 1;

  console.log('➕ [POST /api/usuarios] Creando usuario -> datos sensibles censurados en log');

  if (!usuarioCedula || !contrasena || !ROLES_VALIDOS.has(rol)) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Faltan usuario_cedula, contrasena o rol válido.',
    });
  }

  try {
    const correoFinal = correo || `${usuarioCedula.toLowerCase().replace(/\s+/g, '')}@gestor.local`;
    const hashClave = await hashearClaveParaBase(contrasena);

    const [result] = await conTimeout(
      pool.query(
        'INSERT INTO usuarios (usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave, contador_si) VALUES (?, ?, ?, ?, ?, 0, 0)',
        [usuarioCedula, correoFinal, hashClave, rol, activo]
      ),
      12000,
      'Timeout al crear usuario en MySQL.'
    );
    invalidarCacheSesionUsuario(usuarioCedula);
    console.log(`✔ [POST /api/usuarios] Usuario creado con ID ${result.insertId} y clave hasheada.`);
    return res.status(201).json({
      status: 'success',
      id: result.insertId,
      usuario_cedula: usuarioCedula,
      correo: censurarValor(),
      contrasena: censurarValor(),
      rol,
      activo,
      contador_si: 0,
    });
  } catch (err) {
    console.error('❌ [POST /api/usuarios] Error al crear usuario:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error o lentitud al crear usuario en MySQL.',
    });
  }
});

app.put('/api/usuarios/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
  const id = Number(req.params?.id);
  const usuarioCedula = String(req.body?.usuario_cedula || req.body?.usuario || '').trim();
  const correo = String(req.body?.correo || '').trim().toLowerCase();
  const contrasena = String(req.body?.contrasena || req.body?.clave || '').trim();
  const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
  const activo = req.body?.activo !== undefined ? normalizarEntero(req.body.activo, 1) : 1;

  console.log(`🔑 [ADMIN CAMBIO CLAVE / USUARIO] ID: ${id} -> Enviando a MySQL...`);

  if (!id || !usuarioCedula || !ROLES_VALIDOS.has(rol)) {
    console.log(`❌ [PUT /api/usuarios/${id}] Fallo: ID, nombre de usuario o rol inválido.`);
    return res.status(400).json({
      status: 'error',
      mensaje: 'ID, nombre de usuario o rol inválido.',
    });
  }

  try {
    const [actualRows] = await conTimeout(
      pool.query('SELECT usuario_cedula, correo, contrasena FROM usuarios WHERE id = ? LIMIT 1', [id]),
      12000,
      'Timeout al consultar usuario actual en MySQL.'
    );

    if (!actualRows.length) {
      console.log(`⚠ [PUT /api/usuarios/${id}] No se encontró ningún registro en MySQL con ID ${id}.`);
      return res.status(404).json({
        status: 'error',
        mensaje: `No se encontró el usuario con ID ${id} en MySQL.`,
      });
    }

    const correoFinal = correo || actualRows[0].correo || `${usuarioCedula.toLowerCase().replace(/\s+/g, '')}@gestor.local`;
    const claveParaGuardar = contrasena
      ? (esHashBcrypt(contrasena) ? contrasena : await hashearClaveParaBase(contrasena))
      : actualRows[0].contrasena;

    const [result] = await conTimeout(
      pool.query(
        'UPDATE usuarios SET usuario_cedula = ?, correo = ?, contrasena = ?, rol = ?, activo = ? WHERE id = ?',
        [usuarioCedula, correoFinal, claveParaGuardar, rol, activo, id]
      ),
      12000,
      'Timeout al actualizar usuario en MySQL.'
    );

    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: `No se encontró el usuario con ID ${id} en MySQL.`,
      });
    }

    invalidarCacheSesionUsuario(actualRows[0].usuario_cedula);
    invalidarCacheSesionUsuario(usuarioCedula);
    console.log(`✔ [PUT /api/usuarios/${id}] Datos y clave hasheada guardados en MySQL.`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Usuario y contraseña actualizados en MySQL correctamente.',
    });
  } catch (err) {
    console.error(`❌ [PUT /api/usuarios/${id}] FALLO DE CONEXIÓN O CONSULTA A MYSQL:`, {
      codigo: err.code,
      errno: err.errno,
      mensaje: err.sqlMessage || err.message,
    });
    return res.status(500).json({
      status: 'error',
      mensaje: `Falló la conexión o actualización en MySQL (${err.code || err.message}).`,
    });
  }
});

app.delete('/api/usuarios/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
  const id = Number(req.params?.id);
  console.log(`🗑 [DELETE /api/usuarios/${id}] Eliminando usuario...`);

  if (!id) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'ID inválido.',
    });
  }

  try {
    const [targetRows] = await conTimeout(
      pool.query('SELECT usuario_cedula FROM usuarios WHERE id = ? LIMIT 1', [id]),
      12000,
      'Timeout al consultar usuario antes de eliminar.'
    );
    const [result] = await conTimeout(
      pool.query('DELETE FROM usuarios WHERE id = ?', [id]),
      12000,
      'Timeout al eliminar usuario en MySQL.'
    );
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: `No se encontró el usuario con ID ${id} en MySQL.`,
      });
    }
    if (targetRows[0]?.usuario_cedula) {
      invalidarCacheSesionUsuario(targetRows[0].usuario_cedula);
    }
    console.log(`✔ [DELETE /api/usuarios/${id}] Usuario eliminado de MySQL.`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Usuario eliminado correctamente.',
    });
  } catch (err) {
    console.error(`❌ [DELETE /api/usuarios/${id}] Error al eliminar usuario:`, err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error o lentitud al eliminar usuario en MySQL.',
    });
  }
});

// 1. Registro / Solicitud de usuario (valida correo y envía enlace de aprobación al administrador)
app.post('/api/usuarios/registro', async (req, res) => {
  limpiarSolicitudesVencidas();
  const correo = String(req.body?.correo || '').trim().toLowerCase();
  const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
  console.log(`📩 [REGISTRO] Solicitud recibida -> rol: ${rol}`);

  if (!correo || !['administrador', 'usuario', 'lector'].includes(rol)) {
    console.log('⚠ [REGISTRO] Solicitud rechazada: datos inválidos.');
    return res.status(400).json({
      status: 'error',
      mensaje: 'Datos de solicitud inválidos.',
    });
  }

  try {
    const verificacion = await verificarCorreoExistente(correo);
    if (!verificacion.existe) {
      console.log(`❌ [REGISTRO] Correo no válido al solicitar (${verificacion.motivo}).`);
      return res.status(400).json({
        status: 'error',
        mensaje: `Correo no válido (${verificacion.motivo}). Corrígelo antes de solicitar acceso.`,
      });
    }

    const [existeRows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [correo]),
      12000,
      'Timeout al consultar correo en MySQL.'
    );
    if (existeRows.length > 0) {
      console.log('⚠ [REGISTRO] Correo ya registrado en MySQL.');
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ya existe un usuario registrado con ese correo electrónico.',
      });
    }

    if (rol === 'administrador') {
      const [adminRows] = await conTimeout(
        pool.query("SELECT 1 FROM usuarios WHERE rol = 'administrador' LIMIT ?", [MAX_ADMINISTRADORES]),
        12000,
        'Timeout al consultar administradores en MySQL.'
      );
      if (adminRows.length >= MAX_ADMINISTRADORES) {
        console.log('⚠ [REGISTRO] Límite máximo de administradores alcanzado.');
        return res.status(400).json({
          status: 'error',
          mensaje: 'Ya se alcanzó el límite máximo de administradores.',
        });
      }
    }

    const token = crypto.randomUUID();
    const usuarioGenerado = await resolverUsuarioUnico(correo);
    const contrasenaTemporal = generarContrasenaSistema();
    const enlaceAprobacion = `${FRONTEND_URL}/login.html?aprobarToken=${encodeURIComponent(token)}`;

    SOLICITUDES_PENDIENTES.set(token, {
      token,
      correo,
      rol,
      usuarioAsignado: usuarioGenerado,
      contrasenaTemporal,
      enlaceAprobacion,
      estado: 'pendiente_aprobacion',
      creadoEn: Date.now(),
    });

    const cuerpoAdmin =
      `Nueva solicitud de acceso al Centro de Gestión Documental:\n\n` +
      `Correo solicitante: ${correo}\n` +
      `Rol solicitado: ${rol}\n` +
      `Usuario sugerido: ${usuarioGenerado}\n` +
      `Contraseña temporal asignada: ${contrasenaTemporal}\n\n` +
      `Aprobar solicitud aquí:\n${enlaceAprobacion}\n`;

    setImmediate(() => {
      enviarCorreo(
        CORREO_ADMIN_DESTINO,
        `Nueva solicitud de acceso - ${rol}`,
        cuerpoAdmin
      ).catch((err) => {
        console.error('❌ [REGISTRO] Error enviando correo al admin:', err.message);
      });
    });

    console.log('✔ [REGISTRO] Solicitud pendiente creada (datos sensibles censurados).');

    return res.status(200).json({
      status: 'pending',
      token,
      usuarioAsignado: usuarioGenerado,
      contrasenaTemporal: censurarValor(),
      rol,
      correo: censurarValor(),
      enlaceAprobacion,
      correoAdminEnviado: true,
      mensaje: 'Solicitud registrada para aprobación.',
    });
  } catch (err) {
    console.error('❌ [REGISTRO] Error en /api/usuarios/registro:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al procesar la solicitud.',
    });
  }
});

// 2. Consultar solicitud pendiente por token
app.get('/api/usuarios/solicitud', (req, res) => {
  limpiarSolicitudesVencidas();
  const token = String(req.query?.token || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  console.log(`🔍 [SOLICITUD] Consulta de token -> ${solicitud ? 'ENCONTRADA' : 'NO ENCONTRADA'}`);

  if (!solicitud) {
    return res.status(404).json({
      status: 'error',
      mensaje: 'Solicitud no encontrada o ya aprobada.',
    });
  }

  return res.status(200).json({
    status: 'success',
    estado: solicitud.estado || 'pendiente_aprobacion',
    correo: censurarValor(),
    rol: solicitud.rol,
    usuarioAsignado: solicitud.usuarioAsignado || generarUsuarioDesdeCorreo(solicitud.correo),
    contrasenaTemporal: censurarValor(),
    enlaceActivacion: solicitud.enlaceActivacion || '',
  });
});

// 3. Aprobar solicitud: genera enlace de activación y envía credenciales al correo del solicitante
app.post('/api/usuarios/aprobar', async (req, res) => {
  limpiarSolicitudesVencidas();
  const token = String(req.body?.token || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  const usuarioAsignado =
    String(req.body?.usuario || solicitud?.usuarioAsignado || (solicitud ? generarUsuarioDesdeCorreo(solicitud.correo) : '')).trim();
  console.log('✅ [APROBAR] Intento de aprobación de solicitud.');

  if (!solicitud) {
    console.log('⚠ [APROBAR] Token inválido o ya procesado.');
    return res.status(404).json({
      status: 'error',
      mensaje: 'Solicitud no encontrada o ya procesada.',
    });
  }

  if (!usuarioAsignado) {
    console.log('⚠ [APROBAR] Falta nombre de usuario.');
    return res.status(400).json({
      status: 'error',
      mensaje: 'Debe ingresar un nombre de usuario.',
    });
  }

  try {
    const [correoRows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [solicitud.correo]),
      12000,
      'Timeout al verificar correo en MySQL.'
    );
    if (correoRows.length > 0) {
      SOLICITUDES_PENDIENTES.delete(token);
      console.log('⚠ [APROBAR] Correo ya existe en MySQL.');
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ese correo ya fue registrado en MySQL.',
      });
    }

    const [userRows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(usuario_cedula) = LOWER(?) LIMIT 1', [usuarioAsignado]),
      12000,
      'Timeout al verificar usuario en MySQL.'
    );
    if (userRows.length > 0) {
      console.log('⚠ [APROBAR] Nombre de usuario ya en uso.');
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ese nombre de usuario ya está en uso. Elige otro.',
      });
    }

    if (solicitud.rol === 'administrador') {
      const [adminRows] = await conTimeout(
        pool.query("SELECT 1 FROM usuarios WHERE rol = 'administrador' LIMIT ?", [MAX_ADMINISTRADORES]),
        12000,
        'Timeout al verificar límite de administradores.'
      );
      if (adminRows.length >= MAX_ADMINISTRADORES) {
        console.log('⚠ [APROBAR] Límite máximo de administradores alcanzado.');
        return res.status(400).json({
          status: 'error',
          mensaje: 'Ya se alcanzó el límite máximo de administradores.',
        });
      }
    }

    const tokenActivacion = crypto.randomUUID();
    const enlaceActivacion = `${FRONTEND_URL}/login.html?activarToken=${encodeURIComponent(tokenActivacion)}`;

    SOLICITUDES_PENDIENTES.delete(token);
    SOLICITUDES_PENDIENTES.set(tokenActivacion, {
      ...solicitud,
      token: tokenActivacion,
      usuarioAsignado,
      enlaceActivacion,
      estado: 'esperando_activacion',
      aprobadoEn: Date.now(),
    });

    const cuerpoUsuario =
      `Tu solicitud de acceso al Centro de Gestión Documental ha sido aprobada.\n\n` +
      `Usuario: ${usuarioAsignado}\n` +
      `Contraseña temporal: ${solicitud.contrasenaTemporal}\n` +
      `Rol asignado: ${solicitud.rol}\n\n` +
      `Activa tu cuenta e ingresa desde este enlace:\n${enlaceActivacion}\n`;

    setImmediate(() => {
      enviarCorreo(
        solicitud.correo,
        'Acceso aprobado - Centro de Gestión Documental',
        cuerpoUsuario
      ).catch((err) => {
        console.error('❌ [APROBAR] Error enviando correo al usuario:', err.message);
      });
    });

    console.log('⏳ [APROBAR] Solicitud aprobada. Enlace listo.');

    return res.status(200).json({
      status: 'success',
      usuario: usuarioAsignado,
      contrasenaTemporal: censurarValor(),
      correo: censurarValor(),
      rol: solicitud.rol,
      tokenActivacion,
      enlaceActivacion,
      mensaje: 'Solicitud aprobada. Se guardará en MySQL cuando se abra el enlace de activación.',
    });
  } catch (err) {
    console.error('❌ [APROBAR] Error en /api/usuarios/aprobar:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al aprobar la solicitud.',
    });
  }
});

// 3b. Activar usuario en MySQL cuando se abre el enlace de activación (guardando clave hasheada)
app.post('/api/usuarios/activar', async (req, res) => {
  limpiarSolicitudesVencidas();
  const token = String(req.body?.token || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  console.log('🔗 [ACTIVAR] Intento de activación de cuenta.');

  if (!solicitud || solicitud.estado !== 'esperando_activacion') {
    console.log('⚠ [ACTIVAR] Enlace inválido, vencido o ya activado.');
    return res.status(404).json({
      status: 'error',
      mensaje: 'El enlace de activación no es válido o ya fue utilizado.',
    });
  }

  try {
    const [correoRows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [solicitud.correo]),
      12000,
      'Timeout al verificar correo en MySQL.'
    );
    if (correoRows.length > 0) {
      SOLICITUDES_PENDIENTES.delete(token);
      return res.status(200).json({
        status: 'success',
        usuario: solicitud.usuarioAsignado,
        correo: censurarValor(),
        rol: solicitud.rol,
        debeCambiarClave: true,
        mensaje: 'Cuenta ya activa en MySQL.',
      });
    }

    const hashTemporal = await hashearClaveParaBase(solicitud.contrasenaTemporal);

    await conTimeout(
      pool.query(
        'INSERT INTO usuarios (usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave, contador_si) VALUES (?, ?, ?, ?, 1, 1, 0)',
        [solicitud.usuarioAsignado, solicitud.correo, hashTemporal, solicitud.rol]
      ),
      12000,
      'Timeout al activar usuario en MySQL.'
    );

    invalidarCacheSesionUsuario(solicitud.usuarioAsignado);
    SOLICITUDES_PENDIENTES.delete(token);
    console.log('✔ [ACTIVAR] Usuario guardado en MySQL con clave hasheada.');

    return res.status(200).json({
      status: 'success',
      usuario: solicitud.usuarioAsignado,
      correo: censurarValor(),
      rol: solicitud.rol,
      debeCambiarClave: true,
      mensaje: 'Cuenta activada y guardada en MySQL correctamente.',
    });
  } catch (err) {
    console.error('❌ [ACTIVAR] Error al insertar usuario en MySQL:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al activar la cuenta.',
    });
  }
});

// 4. Login de usuario (compara contra hash bcrypt, devuelve usuario y rol para la vista)
async function manejarLogin(req, res) {
  const usuarioIngresado = String(req.body?.usuario || '').trim();
  const contrasenaIngresada = String(req.body?.contrasena || '').trim();
  console.log('🔐 [LOGIN] Intento de inicio de sesión.');

  if (!usuarioIngresado || !contrasenaIngresada) {
    console.log('⚠ [LOGIN] Campos vacíos.');
    return res.status(400).json({
      status: 'error',
      motivo: 'credenciales',
      mensaje: 'Credenciales incorrectas.',
    });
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
    if (!userRow) {
      console.log('❌ [LOGIN] Credenciales inválidas.');
      return res.status(401).json({
        status: 'error',
        motivo: 'credenciales',
        mensaje: 'Credenciales incorrectas.',
      });
    }

    const claveValida = await verificarClaveContraBase(contrasenaIngresada, userRow.contrasena);
    if (!claveValida) {
      console.log('❌ [LOGIN] Credenciales inválidas.');
      return res.status(401).json({
        status: 'error',
        motivo: 'credenciales',
        mensaje: 'Credenciales incorrectas.',
      });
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
      console.log('⚠ [LOGIN] Usuario inactivo o sin rol válido.');
      return res.status(403).json({
        status: 'error',
        motivo: 'inactivo',
        activo: Number(userRow.activo),
        mensaje: 'Usuario no activo o sin rol válido.',
      });
    }

    invalidarCacheSesionUsuario(userRow.usuario_cedula);
    establecerCookieSesion(req, res, { ...userRow, rol: rolLimpio });

    console.log(`✔ [LOGIN] Acceso concedido -> rol: ${rolLimpio}`);
    return res.status(200).json({
      status: 'success',
      autenticado: true,
      usuario: String(userRow.usuario_cedula || '').trim(),
      correo: censurarValor(),
      rol: rolLimpio,
      contrasena: censurarValor(),
      activo: Number(userRow.activo),
      debeCambiarClave: Number(userRow.debe_cambiar_clave) === 1,
    });
  } catch (err) {
    console.error('❌ [LOGIN] Error en login:', err);
    return res.status(500).json({
      status: 'error',
      motivo: 'servidor',
      mensaje: err.message || 'Error o lentitud al validar credenciales.',
    });
  }
}

app.post('/api/usuarios/login', manejarLogin);
app.post('/api/login', manejarLogin);

// 5. Cambiar contraseña (verifica contra hash y guarda nuevo hash en MySQL)
app.post('/api/usuarios/cambiar-clave', exigirSesionEnBase, async (req, res) => {
  const usuario = String(req.body?.usuario || req.sesion?.usuario || '').trim();
  const claveActual = String(req.body?.claveActual || '').trim();
  const nuevaClave = String(req.body?.nuevaClave || '').trim();
  console.log('🔑 [CAMBIAR-CLAVE] Solicitud recibida.');

  if (!usuario || !claveActual || nuevaClave.length < 4) {
    console.log('⚠ [CAMBIAR-CLAVE] Datos incompletos o clave muy corta.');
    return res.status(400).json({
      status: 'error',
      mensaje: 'Complete todos los campos. La nueva contraseña debe tener al menos 4 caracteres.',
    });
  }

  try {
    const [rows] = await conTimeout(
      pool.query('SELECT id, contrasena FROM usuarios WHERE usuario_cedula = ? AND activo = 1 LIMIT 1', [
        usuario,
      ]),
      12000,
      'Timeout al verificar contraseña actual.'
    );

    if (!rows.length) {
      console.log('❌ [CAMBIAR-CLAVE] Usuario no encontrado o inactivo.');
      return res.status(401).json({
        status: 'error',
        mensaje: 'La contraseña actual no es correcta.',
      });
    }

    const claveActualValida = await verificarClaveContraBase(claveActual, rows[0].contrasena);
    if (!claveActualValida) {
      console.log('❌ [CAMBIAR-CLAVE] Clave actual incorrecta.');
      return res.status(401).json({
        status: 'error',
        mensaje: 'La contraseña actual no es correcta.',
      });
    }

    const nuevaClaveHasheada = await hashearClaveParaBase(nuevaClave);

    await conTimeout(
      pool.query('UPDATE usuarios SET contrasena = ?, debe_cambiar_clave = 0 WHERE id = ?', [nuevaClaveHasheada, rows[0].id]),
      12000,
      'Timeout al actualizar contraseña en MySQL.'
    );

    invalidarCacheSesionUsuario(usuario);
    console.log('✔ [CAMBIAR-CLAVE] Contraseña hasheada actualizada en MySQL.');
    return res.status(200).json({
      status: 'success',
      mensaje: 'Contraseña actualizada correctamente.',
    });
  } catch (err) {
    console.error('❌ [CAMBIAR-CLAVE] Error en /api/usuarios/cambiar-clave:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al actualizar contraseña.',
    });
  }
});

// 6. Documentos / Contratos indexados
app.get('/api/clientes', exigirSesionEnBase, async (req, res) => {
  const limiteSolicitado = normalizarEntero(req.query?.limit, 150);
  const limiteFinal = limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 150;
  console.log(`📄 [GET /api/clientes] Consultando hasta ${limiteFinal} documentos en MySQL...`);
  try {
    const [rows] = await conTimeout(
      pool.query(
        `SELECT id, no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id,
                observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, usuario_indexo
         FROM documentos ORDER BY id DESC LIMIT ?`,
        [limiteFinal]
      ),
      15000,
      'Timeout al consultar documentos en MySQL.'
    );

    const data = rows.map((r) => ({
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
    }));

    console.log(`✔ [GET /api/clientes] Devueltos ${data.length} registros.`);
    return res.status(200).json(data);
  } catch (err) {
    console.error('❌ [GET /api/clientes] Error al consultar documentos en MySQL:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al consultar documentos en MySQL.',
    });
  }
});

app.post('/api/clientes', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const body = req.body || {};
  const usuarioIndexo = String(body.usuarioIndexo || body.usuario_indexo || req.sesion?.usuario || '').trim();
  console.log('📥 [POST /api/clientes] Metadata recibida:', {
    nroContrato: body.nroContrato,
    nombreCliente: body.nombreCliente,
    nroDistribuidor: body.nroDistribuidor,
    archivo: body.archivo,
    usuarioIndexo,
  });

  try {
    const [result] = await conTimeout(
      pool.query(
        `INSERT INTO documentos
          (no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id, observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, drive_url, usuario_indexo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      15000,
      'Timeout al guardar documento en MySQL.'
    );

    const nuevoContadorSi = await ajustarContadorSiUsuario(usuarioIndexo, 1);

    console.log(`✔ [POST /api/clientes] Documento "${body.nroContrato || ''}" guardado en MySQL con ID ${result.insertId}.`);
    return res.status(200).json({
      status: 'success',
      id: result.insertId,
      contador_si: nuevoContadorSi,
      message: 'Documento indexado y guardado en MySQL con éxito',
    });
  } catch (err) {
    console.error('❌ [POST /api/clientes] Error en POST /api/clientes:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al guardar documento en MySQL.',
    });
  }
});

app.put('/api/clientes/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const id = Number(req.params?.id);
  const body = req.body || {};
  console.log(`✏ [PUT /api/clientes/${id}] Actualizando documento en MySQL...`);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'ID de documento inválido.',
    });
  }

  try {
    const [result] = await conTimeout(
      pool.query(
        `UPDATE documentos
         SET no_folio = ?, fecha_proceso = ?, fecha_contrato = ?, distribuidor_id = ?,
             cliente_id = ?, observaciones = ?, nombre_empresa = ?, codigo_empresa = ?,
             area_empresa = ?, archivo = ?, drive_url = ?
         WHERE id = ?`,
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
      15000,
      'Timeout al actualizar documento en MySQL.'
    );

    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: `No existe el documento con ID ${id} en MySQL.`,
      });
    }

    console.log(`✔ [PUT /api/clientes/${id}] Documento actualizado en MySQL.`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Documento actualizado en MySQL correctamente.',
    });
  } catch (err) {
    console.error(`❌ [PUT /api/clientes/${id}] Error al actualizar en MySQL:`, err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al actualizar documento en MySQL.',
    });
  }
});

app.delete('/api/clientes/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const id = Number(req.params?.id);
  console.log(`🗑 [DELETE /api/clientes/${id}] Eliminando documento de MySQL...`);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'ID de documento inválido.',
    });
  }

  try {
    const [docRows] = await conTimeout(
      pool.query('SELECT fecha_proceso, usuario_indexo FROM documentos WHERE id = ? LIMIT 1', [id]),
      12000,
      'Timeout al consultar documento antes de eliminar.'
    );
    const fechaDoc = docRows?.[0]?.fecha_proceso ? String(docRows[0].fecha_proceso).trim() : '';
    const usuarioDueno = docRows?.[0]?.usuario_indexo ? String(docRows[0].usuario_indexo).trim() : '';

    const [result] = await conTimeout(
      pool.query('DELETE FROM documentos WHERE id = ?', [id]),
      12000,
      'Timeout al eliminar documento en MySQL.'
    );
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: `No existe el documento con ID ${id} en MySQL.`,
      });
    }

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
        12000,
        'Timeout al consultar control_tiempos.'
      );
      targetRows = rowsFecha;
    }

    if (!targetRows.length) {
      const [rowsUltimo] = await conTimeout(
        pool.query('SELECT id, cantidad_2 FROM control_tiempos ORDER BY id DESC LIMIT 1'),
        12000,
        'Timeout al consultar último registro de control_tiempos.'
      );
      targetRows = rowsUltimo;
    }

    if (targetRows.length > 0) {
      const fila = targetRows[0];
      const nuevaCantidad2 = Math.max(0, normalizarEntero(fila.cantidad_2, 0) - 1);
      await conTimeout(
        pool.query('UPDATE control_tiempos SET cantidad_2 = ? WHERE id = ?', [nuevaCantidad2, fila.id]),
        12000,
        'Timeout al actualizar cantidad_2.'
      );
      console.log(`🔢 [DELETE /api/clientes/${id}] Descontado 1 en control_tiempos ID ${fila.id} -> cantidad_2: ${nuevaCantidad2}`);
    }

    console.log(`✔ [DELETE /api/clientes/${id}] Documento eliminado de MySQL.`);
    return res.status(200).json({
      status: 'success',
      contador_si: nuevoContadorSi,
      mensaje: 'Documento eliminado de MySQL y contador descontado correctamente.',
    });
  } catch (err) {
    console.error(`❌ [DELETE /api/clientes/${id}] Error al eliminar de MySQL:`, err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al eliminar documento en MySQL.',
    });
  }
});

// 7. Control de tiempos
app.get('/api/control-tiempos', exigirSesionEnBase, async (req, res) => {
  const limiteSolicitado = normalizarEntero(req.query?.limit, 150);
  const limiteFinal = limiteSolicitado > 0 ? Math.min(limiteSolicitado, 500) : 150;
  console.log(`⏱ [GET /api/control-tiempos] Consultando hasta ${limiteFinal} registros...`);
  try {
    const [rows] = await conTimeout(
      pool.query(
        `SELECT id, fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2,
                hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion
         FROM control_tiempos ORDER BY id DESC LIMIT ?`,
        [limiteFinal]
      ),
      15000,
      'Timeout al consultar control de tiempos.'
    );
    console.log(`✔ [GET /api/control-tiempos] Devueltos ${rows.length} registros.`);
    return res.status(200).json(rows);
  } catch (err) {
    console.error('❌ [GET /api/control-tiempos] Error al consultar control de tiempos:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al consultar control de tiempos.',
    });
  }
});

app.post('/api/control-tiempos', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const body = req.body || {};
  const fechaTurno = String(body.fechaTurno || body.fecha_turno || '').trim();

  if (!fechaTurno) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Falta fechaTurno.',
    });
  }

  const cantidad1 = normalizarEntero(body.cantidad1, 1);
  const horaInicio1 = String(body.horaInicio1 || '').trim();
  const horaFin1 = String(body.horaFin1 || '').trim();
  const cantidad2 = normalizarEntero(body.cantidad2, 0);
  const horaInicio2 = String(body.horaInicio2 || '').trim();
  const horaFin2 = String(body.horaFin2 || '').trim();
  const horasPorcentaje = String(body.horasPorcentaje || '').trim();
  const horasPorProceso = String(body.horasPorProceso || '').trim();
  const totalHoras = String(body.totalHoras || '').trim();
  const fechaCreacion = String(body.fechaCreacion || '').trim();

  console.log('⏱ [POST /api/control-tiempos] Corte recibido:', {
    fechaTurno,
    cantidad1,
    cantidad2,
    totalHoras,
  });

  try {
    const [result] = await conTimeout(
      pool.query(
        `INSERT INTO control_tiempos
          (fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          cantidad_1 = VALUES(cantidad_1),
          hora_inicio_1 = VALUES(hora_inicio_1),
          hora_fin_1 = VALUES(hora_inicio_1),
          cantidad_2 = cantidad_2 + VALUES(cantidad_2),
          hora_inicio_2 = VALUES(hora_inicio_2),
          hora_fin_2 = VALUES(hora_inicio_2),
          horas_porcentaje = VALUES(horas_porcentaje),
          horas_por_proceso = VALUES(horas_por_proceso),
          total_horas = VALUES(total_horas)`,
        [
          fechaTurno,
          cantidad1,
          horaInicio1,
          horaFin1,
          cantidad2,
          horaInicio2,
          horaFin2,
          horasPorcentaje,
          horasPorProceso,
          totalHoras,
          fechaCreacion,
        ]
      ),
      15000,
      'Timeout al guardar control de tiempos en MySQL.'
    );

    const [[fila]] = await conTimeout(
      pool.query('SELECT * FROM control_tiempos WHERE fecha_turno = ? LIMIT 1', [fechaTurno]),
      10000,
      'Timeout al consultar registro actualizado de control de tiempos.'
    );

    console.log(`✔ [POST /api/control-tiempos] Corte "${fechaTurno}" sincronizado en MySQL (cantidad_2: ${fila?.cantidad_2 ?? cantidad2}).`);
    return res.status(200).json({
      status: 'success',
      id: fila?.id || result.insertId,
      registro: fila || null,
      message: 'Control de tiempos guardado y consolidado en MySQL con éxito',
    });
  } catch (err) {
    console.error('❌ [POST /api/control-tiempos] Error en POST /api/control-tiempos:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al guardar control de tiempos en MySQL.',
    });
  }
});

app.post('/api/control-tiempos/ajustar-folios', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const delta = normalizarEntero(req.body?.delta, 0);
  const fechaReferencia = String(req.body?.fecha || '').trim();
  console.log(`🔢 [POST /api/control-tiempos/ajustar-folios] delta: ${delta} | fecha: "${fechaReferencia}"`);

  if (!delta) {
    return res.status(200).json({ status: 'success', adjustedRows: 0 });
  }

  try {
    let targetRows = [];
    if (fechaReferencia) {
      const [rowsFecha] = await conTimeout(
        pool.query('SELECT id, cantidad_2 FROM control_tiempos WHERE fecha_turno LIKE ? ORDER BY id DESC LIMIT 1', [
          `%${fechaReferencia}%`,
        ]),
        12000,
        'Timeout al buscar fecha en control_tiempos.'
      );
      targetRows = rowsFecha;
    }

    if (!targetRows.length) {
      const [rowsUltimo] = await conTimeout(
        pool.query('SELECT id, cantidad_2 FROM control_tiempos ORDER BY id DESC LIMIT 1'),
        12000,
        'Timeout al consultar último control_tiempos.'
      );
      targetRows = rowsUltimo;
    }

    if (!targetRows.length) {
      return res.status(200).json({ status: 'success', adjustedRows: 0 });
    }

    const fila = targetRows[0];
    const nuevaCantidad2 = Math.max(0, normalizarEntero(fila.cantidad_2, 0) + delta);
    await conTimeout(
      pool.query('UPDATE control_tiempos SET cantidad_2 = ? WHERE id = ?', [nuevaCantidad2, fila.id]),
      12000,
      'Timeout al ajustar cantidad_2.'
    );

    console.log(`✔ [POST /api/control-tiempos/ajustar-folios] ID ${fila.id}: cantidad_2 -> ${nuevaCantidad2} (delta ${delta})`);
    return res.status(200).json({
      status: 'success',
      id: fila.id,
      cantidad_2: nuevaCantidad2,
      adjustedRows: 1,
    });
  } catch (err) {
    console.error('❌ [POST /api/control-tiempos/ajustar-folios] Error:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al ajustar cantidad_2 en control_tiempos.',
    });
  }
});

app.delete('/api/control-tiempos/por-fecha', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const fechaTurno = String(req.body?.fechaTurno || '').trim();
  console.log(`🗑 [DELETE /api/control-tiempos/por-fecha] fechaTurno: "${fechaTurno}"`);

  if (!fechaTurno) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Falta fechaTurno.',
    });
  }

  try {
    const [result] = await conTimeout(
      pool.query('DELETE FROM control_tiempos WHERE fecha_turno = ?', [fechaTurno]),
      12000,
      'Timeout al eliminar fila por fecha.'
    );
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'No se encontró la fila en control_tiempos.',
      });
    }

    console.log(`✔ [DELETE /api/control-tiempos/por-fecha] Eliminadas ${result.affectedRows} filas.`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Fila eliminada de MySQL correctamente.',
    });
  } catch (err) {
    console.error('❌ [DELETE /api/control-tiempos/por-fecha] Error:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al eliminar control de tiempos en MySQL.',
    });
  }
});

app.delete('/api/control-tiempos/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
  const id = Number(req.params?.id);
  console.log(`🗑 [DELETE /api/control-tiempos/${id}] Eliminando corte de MySQL...`);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'ID de control de tiempos inválido.',
    });
  }

  try {
    const [result] = await conTimeout(
      pool.query('DELETE FROM control_tiempos WHERE id = ?', [id]),
      12000,
      'Timeout al eliminar registro de control_tiempos.'
    );
    if (!result || result.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: `No existe el registro con ID ${id} en control_tiempos.`,
      });
    }

    console.log(`✔ [DELETE /api/control-tiempos/${id}] Corte eliminado de MySQL.`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Control de tiempos eliminado de MySQL correctamente.',
    });
  } catch (err) {
    console.error(`❌ [DELETE /api/control-tiempos/${id}] Error al eliminar de MySQL:`, err);
    return res.status(500).json({
      status: 'error',
      mensaje: err.message || 'Error o lentitud al eliminar control de tiempos en MySQL.',
    });
  }
});

// 8. Google Drive (nombres y IDs reales para la vista; censura solo por detrás en logs/datos sensibles)
async function listarTodosLosArchivosDrive(drive, q, fields) {
  const todos = [];
  let pageToken = undefined;

  do {
    const respuesta = await conTimeout(
      drive.files.list({
        q,
        fields: `nextPageToken, ${fields}`,
        orderBy: 'folder,name',
        pageSize: 100,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
      15000,
      'Timeout al consultar Google Drive.'
    );

    if (Array.isArray(respuesta.data?.files)) {
      todos.push(...respuesta.data.files);
    }
    pageToken = respuesta.data?.nextPageToken || undefined;
  } while (pageToken);

  return todos;
}

function normalizarArchivosDrive(rawFiles) {
  return (rawFiles || []).map((f) => {
    if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId) {
      return {
        id: f.shortcutDetails.targetId,
        name: f.name,
        mimeType: f.shortcutDetails.targetMimeType || 'application/pdf',
      };
    }
    return {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
    };
  });
}

app.get('/api/drive/listar', exigirSesionEnBase, async (req, res) => {
  const folderId = CARPETA_DRIVE_POR_DEFECTO.trim().replace(/'/g, "\\'");

  try {
    const drive = crearClienteDrive();
    const q = `'${folderId}' in parents and trashed = false`;

    const rawFiles = await listarTodosLosArchivosDrive(
      drive,
      q,
      'files(id, name, mimeType, shortcutDetails)'
    );

    console.log(`✔ [GET /api/drive/listar] Listados ${rawFiles.length} elementos (carpeta/ID protegidos por detrás).`);

    return res.status(200).json({
      status: 'success',
      carpeta: censurarValor(),
      files: normalizarArchivosDrive(rawFiles),
    });
  } catch (err) {
    console.error('❌ [GET /api/drive/listar] Error:', err.message);
    return res.status(500).json({
      status: 'error',
      carpeta: censurarValor(),
      mensaje: 'No se pudieron listar los elementos de Google Drive a tiempo.',
    });
  }
});

app.get('/api/drive/pdfs', exigirSesionEnBase, async (req, res) => {
  const folderId = CARPETA_DRIVE_POR_DEFECTO.trim().replace(/'/g, "\\'");

  try {
    const drive = crearClienteDrive();
    const q = `'${folderId}' in parents and trashed = false`;

    const rawFiles = await listarTodosLosArchivosDrive(
      drive,
      q,
      'files(id, name, mimeType, shortcutDetails)'
    );

    const files = normalizarArchivosDrive(rawFiles).filter(
      (f) => f.mimeType !== 'application/vnd.google-apps.folder'
    );

    console.log(`✔ [GET /api/drive/pdfs] Devueltos ${files.length} PDFs (carpeta/ID protegidos por detrás).`);

    return res.status(200).json({
      status: 'success',
      carpeta: censurarValor(),
      files,
    });
  } catch (err) {
    console.error('❌ [GET /api/drive/pdfs] Error:', err.message);
    return res.status(500).json({
      status: 'error',
      carpeta: censurarValor(),
      mensaje: 'No se pudieron obtener los PDFs de la carpeta a tiempo.',
    });
  }
});

app.get('/api/drive/archivo/:id', exigirSesionEnBase, async (req, res) => {
  const fileId = String(req.params?.id || '').trim();

  if (!fileId) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Falta el ID del archivo.',
    });
  }

  try {
    const drive = crearClienteDrive();
    await conTimeout(
      drive.files.get({
        fileId,
        fields: 'id',
        supportsAllDrives: true,
      }),
      12000,
      'Timeout al verificar archivo en Drive.'
    );

    const streamResp = await conTimeout(
      drive.files.get(
        {
          fileId,
          alt: 'media',
          supportsAllDrives: true,
        },
        { responseType: 'stream' }
      ),
      15000,
      'Timeout al abrir stream del PDF en Drive.'
    );

    const nombreSeguro = `documento_${crypto.randomBytes(3).toString('hex')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${nombreSeguro}"`);

    streamResp.data.on('error', (streamErr) => {
      console.error('❌ [GET /api/drive/archivo] Error en stream:', streamErr.message);
      if (!res.headersSent) {
        res.status(500).json({ status: 'error', mensaje: 'Error al transmitir el PDF.' });
      }
    });

    streamResp.data.pipe(res);
  } catch (err) {
    console.error('❌ [GET /api/drive/archivo] Error:', err.message);
    return res.status(500).json({
      status: 'error',
      mensaje: 'No se pudo descargar el archivo PDF desde Google Drive a tiempo.',
    });
  }
});

// Ruta raíz fallback
app.get('/', (req, res) => {
  if (carpetaFrontend && fs.existsSync(path.join(carpetaFrontend, 'login.html'))) {
    return res.sendFile(path.join(carpetaFrontend, 'login.html'));
  }
  return res.status(200).json({ status: 'ok', servicio: 'GestorDocumental API' });
});

// Manejador de errores JSON (evita respuestas vacías o HTML en fallos)
app.use((err, req, res, next) => {
  console.error('❌ [EXPRESS ERROR]:', err?.message || err);
  if (res.headersSent) return next(err);
  return res.status(err?.status || 500).json({
    status: 'error',
    mensaje: err?.message || 'Error interno del servidor.',
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('❌ [UNHANDLED REJECTION]:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('❌ [UNCAUGHT EXCEPTION]:', err);
});

if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
    console.log(`Base configurada en ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 3306} | SSL: ${usarSsl}`);
  });
  server.requestTimeout = 90000;
  server.headersTimeout = 95000;
  server.keepAliveTimeout = 65000;
}

module.exports = app;

