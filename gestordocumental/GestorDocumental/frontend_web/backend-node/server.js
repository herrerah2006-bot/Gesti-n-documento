const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const dns = require('dns').promises;
const path = require('path');
const fs = require('fs');
const { google } = require('googleapis');

const app = express();
const PORT = process.env.PORT || 3000;

const FRONTEND_URL = process.env.FRONTEND_URL || 'https://gestor-documental-teal.vercel.app';
const CORREO_ADMIN_DESTINO = process.env.ADMIN_EMAIL || 'ygx890@gmail.com';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const MAX_ADMINISTRADORES = 3;
const CARPETA_DRIVE_POR_DEFECTO = process.env.DRIVE_FOLDER_ID || '1Jh8kqtIvOgTnOJJusxYhpiw8Ttu_cFVn';

const SOLICITUDES_PENDIENTES = new Map();

app.use(
  cors({
    origin: [
      FRONTEND_URL,
      'https://gestor-documental-teal.vercel.app',
      'http://localhost:3000',
      'http://localhost:5500',
      'http://127.0.0.1:5500',
    ],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Pool de conexiones a MySQL usando variables de entorno
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_gestor_documental',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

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

async function verificarCorreoExistente(correo) {
  const email = String(correo || '').trim().toLowerCase();
  const formatoValido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  if (!formatoValido) {
    return { existe: false, motivo: 'Formato de correo inválido.' };
  }

  const dominio = email.split('@')[1];
  try {
    const mxRecords = await dns.resolveMx(dominio);
    if (!mxRecords || !mxRecords.length) {
      return { existe: false, motivo: `El dominio "${dominio}" no tiene registros MX.` };
    }
  } catch {
    return { existe: false, motivo: `No se encontró el dominio o servidor de correo para "${dominio}".` };
  }

  return { existe: true };
}

async function enviarCorreoConResultado(para, asunto, texto) {
  if (!SMTP_USER || !SMTP_PASS) {
    console.log('=== [AVISO CORREO - SMTP NO CONFIGURADO] ===');
    console.log('Para:', para);
    console.log('Asunto:', asunto);
    console.log(texto);
    console.log('==========================================');
    return { ok: false, motivo: 'SMTP no configurado' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: SMTP_USER,
      to: para,
      subject: asunto,
      text: texto,
    });
    console.log(`✔ [SMTP] Correo enviado a ${para} | Asunto: "${asunto}"`);
    return { ok: true };
  } catch (err) {
    console.error(`❌ [SMTP] Correo no encontrado / error al enviar a ${para}:`, err.message);
    return { ok: false, motivo: err.message };
  }
}

function enviarCorreoAsync(para, asunto, texto) {
  enviarCorreoConResultado(para, asunto, texto);
}

function normalizarEntero(valor, porDefecto = 0) {
  const num = parseInt(valor, 10);
  return Number.isNaN(num) ? porDefecto : num;
}

function crearClienteDrive() {
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : path.join(__dirname, 'service-account.json');

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });

  return google.drive({ version: 'v3', auth });
}

// 1. Registro / Solicitud de usuario (valida correo antes de enviar al administrador)
app.post('/api/usuarios/registro', async (req, res) => {
  const correo = String(req.body?.correo || '').trim().toLowerCase();
  const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
  console.log(`📩 [REGISTRO] Solicitud recibida -> correo: "${correo}", rol: "${rol}"`);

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
      console.log(`❌ [REGISTRO] Correo no válido al solicitar: "${correo}" (${verificacion.motivo}). No se envía al administrador.`);
      return res.status(400).json({
        status: 'error',
        mensaje: `Correo no válido (${verificacion.motivo}). Corrígelo antes de solicitar acceso.`,
      });
    }

    const [existeRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM usuarios WHERE LOWER(correo) = LOWER(?)',
      [correo]
    );
    if (existeRows[0].total > 0) {
      console.log(`⚠ [REGISTRO] Correo ya registrado en MySQL: ${correo}`);
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ya existe un usuario registrado con ese correo electrónico.',
      });
    }

    if (rol === 'administrador') {
      const [adminRows] = await pool.query(
        "SELECT COUNT(*) AS total FROM usuarios WHERE rol = 'administrador'"
      );
      if (adminRows[0].total >= MAX_ADMINISTRADORES) {
        console.log('⚠ [REGISTRO] Límite máximo de administradores alcanzado.');
        return res.status(400).json({
          status: 'error',
          mensaje: 'Ya se alcanzó el límite máximo de administradores.',
        });
      }
    }

    const token = crypto.randomUUID();
    const contrasenaTemporal = generarContrasenaSistema();
    SOLICITUDES_PENDIENTES.set(token, {
      token,
      correo,
      rol,
      contrasenaTemporal,
      estado: 'pendiente_aprobacion',
      creadoEn: Date.now(),
    });

    const enlaceAprobacion = `${FRONTEND_URL}/login.html?aprobarToken=${encodeURIComponent(token)}`;
    const cuerpoAdmin =
      `Nueva solicitud de acceso al Centro de Gestión Documental:\n\n` +
      `Correo solicitante: ${correo}\n` +
      `Rol solicitado: ${rol}\n\n` +
      `Aprobar solicitud aquí:\n${enlaceAprobacion}\n`;

    enviarCorreoAsync(CORREO_ADMIN_DESTINO, `Nueva solicitud de acceso - ${rol}`, cuerpoAdmin);
    console.log(`✔ [REGISTRO] Correo válido. Solicitud pendiente creada (${correo} -> ${rol}) y enviada a ${CORREO_ADMIN_DESTINO}`);

    return res.status(200).json({
      status: 'pending',
      mensaje: 'Solicitud enviada al administrador para aprobación.',
    });
  } catch (err) {
    console.error('❌ [REGISTRO] Error en /api/usuarios/registro:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error en base de datos al procesar la solicitud.',
    });
  }
});

// 2. Consultar solicitud pendiente por token
app.get('/api/usuarios/solicitud', (req, res) => {
  const token = String(req.query?.token || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  console.log(`🔍 [SOLICITUD] Consulta de token: ${token || '(vacío)'} -> ${solicitud ? 'ENCONTRADA' : 'NO ENCONTRADA'}`);

  if (!solicitud) {
    return res.status(404).json({
      status: 'error',
      mensaje: 'Solicitud no encontrada o ya aprobada.',
    });
  }

  return res.status(200).json({
    status: 'success',
    estado: solicitud.estado || 'pendiente_aprobacion',
    correo: solicitud.correo,
    rol: solicitud.rol,
    usuarioAsignado: solicitud.usuarioAsignado || '',
    contrasenaTemporal: solicitud.contrasenaTemporal,
  });
});

// 3. Aprobar solicitud: NO inserta en MySQL todavía; envía enlace de activación al correo del usuario
app.post('/api/usuarios/aprobar', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const usuarioAsignado = String(req.body?.usuario || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  console.log(`✅ [APROBAR] Intento de aprobación -> usuario: "${usuarioAsignado}", token: ${token || '(vacío)'}`);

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
    const [correoRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM usuarios WHERE LOWER(correo) = LOWER(?)',
      [solicitud.correo]
    );
    if (correoRows[0].total > 0) {
      SOLICITUDES_PENDIENTES.delete(token);
      console.log(`⚠ [APROBAR] Correo ya existe en MySQL: ${solicitud.correo}`);
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ese correo ya fue registrado en MySQL.',
      });
    }

    const [userRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM usuarios WHERE LOWER(usuario_cedula) = LOWER(?)',
      [usuarioAsignado]
    );
    if (userRows[0].total > 0) {
      console.log(`⚠ [APROBAR] Nombre de usuario ya en uso: ${usuarioAsignado}`);
      return res.status(409).json({
        status: 'error',
        mensaje: 'Ese nombre de usuario ya está en uso. Elige otro.',
      });
    }

    if (solicitud.rol === 'administrador') {
      const [adminRows] = await pool.query(
        "SELECT COUNT(*) AS total FROM usuarios WHERE rol = 'administrador'"
      );
      if (adminRows[0].total >= MAX_ADMINISTRADORES) {
        console.log('⚠ [APROBAR] Límite máximo de administradores alcanzado.');
        return res.status(400).json({
          status: 'error',
          mensaje: 'Ya se alcanzó el límite máximo de administradores.',
        });
      }
    }

    const tokenActivacion = crypto.randomUUID();
    const enlaceActivacion = `${FRONTEND_URL}/login.html?activarToken=${encodeURIComponent(tokenActivacion)}`;

    const cuerpoUsuario =
      `Tu solicitud de acceso al Centro de Gestión Documental ha sido aprobada.\n\n` +
      `Usuario: ${usuarioAsignado}\n` +
      `Contraseña inicial: ${solicitud.contrasenaTemporal}\n` +
      `Rol: ${solicitud.rol}\n\n` +
      `Para activar tu cuenta y guardar tus datos en el sistema, abre este enlace e ingresa:\n` +
      `${enlaceActivacion}\n\n` +
      `Si no abres este enlace desde tu correo, el usuario no se registrará en MySQL.`;

    const envio = await enviarCorreoConResultado(
      solicitud.correo,
      'Activa tu cuenta - Centro de Gestión Documental',
      cuerpoUsuario
    );

    if (!envio.ok) {
      console.log(`❌ [APROBAR] Error al enviar correo de activación a "${solicitud.correo}". No se guarda en MySQL.`);
      return res.status(502).json({
        status: 'error',
        mensaje: 'No se pudo enviar el correo de activación. No se guardó el usuario en MySQL.',
      });
    }

    SOLICITUDES_PENDIENTES.delete(token);
    SOLICITUDES_PENDIENTES.set(tokenActivacion, {
      ...solicitud,
      token: tokenActivacion,
      usuarioAsignado,
      estado: 'esperando_activacion',
      aprobadoEn: Date.now(),
    });

    console.log(`⏳ [APROBAR] Enlace de activación enviado a "${solicitud.correo}". Aún NO insertado en MySQL hasta que abra el enlace.`);

    return res.status(200).json({
      status: 'success',
      mensaje: 'Enlace de activación enviado por correo. Se guardará en MySQL cuando el usuario abra el enlace e ingrese.',
    });
  } catch (err) {
    console.error('❌ [APROBAR] Error en /api/usuarios/aprobar:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error en base de datos al aprobar la solicitud.',
    });
  }
});

// 3b. Activar usuario en MySQL cuando el usuario abre el enlace de su correo
app.post('/api/usuarios/activar', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
  console.log(`🔗 [ACTIVAR] Intento de activación con token: ${token || '(vacío)'}`);

  if (!solicitud || solicitud.estado !== 'esperando_activacion') {
    console.log('⚠ [ACTIVAR] Enlace inválido, vencido o ya activado.');
    return res.status(404).json({
      status: 'error',
      mensaje: 'El enlace de activación no es válido o ya fue utilizado.',
    });
  }

  try {
    const [correoRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM usuarios WHERE LOWER(correo) = LOWER(?)',
      [solicitud.correo]
    );
    if (correoRows[0].total > 0) {
      SOLICITUDES_PENDIENTES.delete(token);
      return res.status(200).json({
        status: 'success',
        usuario: solicitud.usuarioAsignado,
        correo: solicitud.correo,
        rol: solicitud.rol,
        debeCambiarClave: true,
        mensaje: 'Cuenta ya activa en MySQL.',
      });
    }

    await pool.query(
      'INSERT INTO usuarios (usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave) VALUES (?, ?, ?, ?, 1, 1)',
      [solicitud.usuarioAsignado, solicitud.correo, solicitud.contrasenaTemporal, solicitud.rol]
    );

    SOLICITUDES_PENDIENTES.delete(token);
    console.log(`✔ [ACTIVAR] Usuario "${solicitud.usuarioAsignado}" (${solicitud.correo}, rol: ${solicitud.rol}) guardado en MySQL tras abrir el enlace.`);

    return res.status(200).json({
      status: 'success',
      usuario: solicitud.usuarioAsignado,
      correo: solicitud.correo,
      rol: solicitud.rol,
      debeCambiarClave: true,
      mensaje: 'Cuenta activada y guardada en MySQL correctamente.',
    });
  } catch (err) {
    console.error('❌ [ACTIVAR] Error al insertar usuario en MySQL:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error en base de datos al activar la cuenta.',
    });
  }
});

// 4. Login de usuario
async function manejarLogin(req, res) {
  const usuarioIngresado = String(req.body?.usuario || '').trim();
  const contrasenaIngresada = String(req.body?.contrasena || '').trim();
  console.log(`🔐 [LOGIN] Intento de inicio de sesión -> usuario/correo: "${usuarioIngresado}"`);

  if (!usuarioIngresado || !contrasenaIngresada) {
    console.log('⚠ [LOGIN] Campos vacíos.');
    return res.status(400).json({
      status: 'error',
      motivo: 'credenciales',
      mensaje: 'Credenciales incorrectas.',
    });
  }

  try {
    const [rows] = await pool.query(
      'SELECT usuario_cedula, correo, rol, activo, debe_cambiar_clave FROM usuarios WHERE (usuario_cedula = ? OR LOWER(correo) = LOWER(?)) AND contrasena = ? LIMIT 1',
      [usuarioIngresado, usuarioIngresado, contrasenaIngresada]
    );

    if (!rows.length) {
      console.log(`❌ [LOGIN] Credenciales inválidas para "${usuarioIngresado}".`);
      return res.status(401).json({
        status: 'error',
        motivo: 'credenciales',
        mensaje: 'Credenciales incorrectas.',
      });
    }

    const userRow = rows[0];
    if (Number(userRow.activo) !== 1) {
      console.log(`⚠ [LOGIN] Usuario inactivo: ${userRow.usuario_cedula}`);
      return res.status(403).json({
        status: 'error',
        motivo: 'inactivo',
        activo: Number(userRow.activo),
        mensaje: 'Usuario no activo.',
      });
    }

    console.log(`✔ [LOGIN] Acceso concedido a "${userRow.usuario_cedula}" (rol: ${userRow.rol})`);
    return res.status(200).json({
      status: 'success',
      usuario: userRow.usuario_cedula,
      correo: userRow.correo,
      rol: userRow.rol,
      activo: Number(userRow.activo),
      debeCambiarClave: Number(userRow.debe_cambiar_clave) === 1,
    });
  } catch (err) {
    console.error('❌ [LOGIN] Error en login:', err);
    return res.status(500).json({
      status: 'error',
      motivo: 'servidor',
      mensaje: 'Error al validar credenciales.',
    });
  }
}

app.post('/api/usuarios/login', manejarLogin);
app.post('/api/login', manejarLogin);

// 5. Cambiar contraseña
app.post('/api/usuarios/cambiar-clave', async (req, res) => {
  const usuario = String(req.body?.usuario || '').trim();
  const claveActual = String(req.body?.claveActual || '').trim();
  const nuevaClave = String(req.body?.nuevaClave || '').trim();
  console.log(`🔑 [CAMBIAR-CLAVE] Solicitud para usuario: "${usuario}"`);

  if (!usuario || !claveActual || nuevaClave.length < 4) {
    console.log('⚠ [CAMBIAR-CLAVE] Datos incompletos o clave muy corta.');
    return res.status(400).json({
      status: 'error',
      mensaje: 'Complete todos los campos. La nueva contraseña debe tener al menos 4 caracteres.',
    });
  }

  try {
    const [rows] = await pool.query(
      'SELECT id FROM usuarios WHERE usuario_cedula = ? AND contrasena = ? AND activo = 1 LIMIT 1',
      [usuario, claveActual]
    );

    if (!rows.length) {
      console.log(`❌ [CAMBIAR-CLAVE] Clave actual incorrecta para "${usuario}".`);
      return res.status(401).json({
        status: 'error',
        mensaje: 'La contraseña actual no es correcta.',
      });
    }

    await pool.query(
      'UPDATE usuarios SET contrasena = ?, debe_cambiar_clave = 0 WHERE id = ?',
      [nuevaClave, rows[0].id]
    );

    console.log(`✔ [CAMBIAR-CLAVE] Contraseña actualizada en MySQL para "${usuario}".`);
    return res.status(200).json({
      status: 'success',
      mensaje: 'Contraseña actualizada correctamente.',
    });
  } catch (err) {
    console.error('❌ [CAMBIAR-CLAVE] Error en /api/usuarios/cambiar-clave:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error en base de datos al actualizar contraseña.',
    });
  }
});

// 6. Documentos / Contratos indexados
app.get('/api/clientes', async (req, res) => {
  console.log('📄 [GET /api/clientes] Consultando documentos en MySQL...');
  try {
    const [rows] = await pool.query(
      `SELECT no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id,
              observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, drive_url
       FROM documentos ORDER BY id DESC`
    );

    const data = rows.map((r) => ({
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
      driveUrl: r.drive_url || '',
    }));

    console.log(`✔ [GET /api/clientes] Devueltos ${data.length} registros.`);
    return res.status(200).json(data);
  } catch (err) {
    console.error('❌ [GET /api/clientes] Error al consultar documentos en MySQL:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar documentos en MySQL.',
    });
  }
});

app.post('/api/clientes', async (req, res) => {
  const body = req.body || {};
  console.log('📥 [POST /api/clientes] Metadata recibida:', {
    nroContrato: body.nroContrato,
    nombreCliente: body.nombreCliente,
    nroDistribuidor: body.nroDistribuidor,
    archivo: body.archivo,
  });

  try {
    await pool.query(
      `INSERT INTO documentos
        (no_folio, fecha_proceso, fecha_contrato, distribuidor_id, cliente_id, observaciones, nombre_empresa, codigo_empresa, area_empresa, archivo, drive_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ]
    );

    console.log(`✔ [POST /api/clientes] Documento "${body.nroContrato || ''}" guardado en MySQL.`);
    return res.status(200).json({
      status: 'success',
      message: 'Documento indexado y guardado en MySQL con éxito',
    });
  } catch (err) {
    console.error('❌ [POST /api/clientes] Error en POST /api/clientes:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al guardar documento en MySQL.',
    });
  }
});

// 7. Control de tiempos
app.get('/api/control-tiempos', async (req, res) => {
  console.log('⏱ [GET /api/control-tiempos] Consultando control de tiempos...');
  try {
    const [rows] = await pool.query(
      `SELECT fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2,
              hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion
       FROM control_tiempos ORDER BY id DESC`
    );
    console.log(`✔ [GET /api/control-tiempos] Devueltos ${rows.length} registros.`);
    return res.status(200).json(rows);
  } catch (err) {
    console.error('❌ [GET /api/control-tiempos] Error al consultar control de tiempos:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar control de tiempos.',
    });
  }
});

app.post('/api/control-tiempos', async (req, res) => {
  const body = req.body || {};
  console.log('⏱ [POST /api/control-tiempos] Corte recibido:', {
    fechaTurno: body.fechaTurno,
    cantidad1: body.cantidad1,
    cantidad2: body.cantidad2,
    totalHoras: body.totalHoras,
  });

  try {
    await pool.query(
      `INSERT INTO control_tiempos
        (fecha_turno, cantidad_1, hora_inicio_1, hora_fin_1, cantidad_2, hora_inicio_2, hora_fin_2, horas_porcentaje, horas_por_proceso, total_horas, fecha_creacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(body.fechaTurno || '').trim(),
        normalizarEntero(body.cantidad1, 0),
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
    );

    console.log(`✔ [POST /api/control-tiempos] Corte "${body.fechaTurno || ''}" guardado en MySQL.`);
    return res.status(200).json({
      status: 'success',
      message: 'Control de tiempos guardado en MySQL con éxito',
    });
  } catch (err) {
    console.error('❌ [POST /api/control-tiempos] Error en POST /api/control-tiempos:', err);
    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al guardar control de tiempos en MySQL.',
    });
  }
});

// 8. Google Drive (carpetas y PDFs desde el servidor)
app.get('/api/drive/listar', async (req, res) => {
  const folderId = String(req.query?.folderId || CARPETA_DRIVE_POR_DEFECTO).trim();

  try {
    const drive = crearClienteDrive();
    const q = `'${folderId}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/pdf')`;

    const respuesta = await drive.files.list({
      q,
      fields: 'files(id, name, mimeType)',
      orderBy: 'folder,name',
      pageSize: 100,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    return res.status(200).json({
      status: 'success',
      files: respuesta.data.files || [],
    });
  } catch (err) {
    console.error('❌ [GET /api/drive/listar] Error:', err.message);
    return res.status(500).json({
      status: 'error',
      mensaje: 'No se pudieron listar los elementos de Google Drive.',
    });
  }
});

app.get('/api/drive/pdfs', async (req, res) => {
  const folderId = String(req.query?.folderId || CARPETA_DRIVE_POR_DEFECTO).trim();

  try {
    const drive = crearClienteDrive();
    const q = `'${folderId}' in parents and mimeType = 'application/pdf' and trashed = false`;

    const respuesta = await drive.files.list({
      q,
      fields: 'files(id, name, mimeType)',
      pageSize: 100,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    return res.status(200).json({
      status: 'success',
      files: respuesta.data.files || [],
    });
  } catch (err) {
    console.error('❌ [GET /api/drive/pdfs] Error:', err.message);
    return res.status(500).json({
      status: 'error',
      mensaje: 'No se pudieron obtener los PDFs de la carpeta.',
    });
  }
});

app.get('/api/drive/archivo/:id', async (req, res) => {
  const fileId = String(req.params?.id || '').trim();

  if (!fileId) {
    return res.status(400).json({
      status: 'error',
      mensaje: 'Falta el ID del archivo.',
    });
  }

  try {
    const drive = crearClienteDrive();
    const meta = await drive.files.get({
      fileId,
      fields: 'name, mimeType',
      supportsAllDrives: true,
    });

    const streamResp = await drive.files.get(
      {
        fileId,
        alt: 'media',
        supportsAllDrives: true,
      },
      { responseType: 'stream' }
    );

    const nombreArchivo = (meta.data?.name || `${fileId}.pdf`).replace(/"/g, '');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${nombreArchivo}"`);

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
      mensaje: 'No se pudo descargar el archivo PDF desde Google Drive.',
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

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
  });
}

module.exports = app;