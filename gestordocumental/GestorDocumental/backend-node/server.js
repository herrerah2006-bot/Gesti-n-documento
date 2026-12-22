const express = require('express');
const path = require('path');
const fs = require('fs');
const { PORT, VISTAS_PRIVADAS } = require('./config/env');
const { pool, usarSsl } = require('./config/db');
const {
  middlewareCors,
  cabecerasSeguridad,
  blindarRutasApiDirectas,
  limpiarCookieSesion,
  obtenerSesionDesdeBase,
} = require('./middleware/seguridad');
const crearAuthRouter = require('./routes/auth.routes');
const crearUsuariosRouter = require('./routes/usuarios.routes');
const crearDocumentosRouter = require('./routes/documentos.routes');
const crearDriveRouter = require('./routes/drive.routes');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(middlewareCors);
app.use(cabecerasSeguridad);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(blindarRutasApiDirectas);

const VISTAS_PRIVADAS_MAP = {
  '/inicio.html': 'inicio.html',
  '/reporte.html': 'reporte.html',
  '/busqueda.html': 'busqueda.html',
  '/control-tiempos.html': 'control-tiempos.html',
};

const RUTAS_BLOQUEADAS = new Set([
  ...Object.keys(VISTAS_PRIVADAS_MAP),
  ...(VISTAS_PRIVADAS ? Array.from(VISTAS_PRIVADAS).map((r) => String(r).toLowerCase()) : []),
]);

function resolverCarpetaFrontend() {
  if (process.env.FRONTEND_DIR) return path.resolve(process.env.FRONTEND_DIR);
  const candidatos = [
    path.join(__dirname, '../GestorDocumental frontend_web'),
    path.join(__dirname, '../../GestorDocumental frontend_web'),
    path.join(__dirname, '../frontend_web'),
    path.join(__dirname, 'public'),
  ];
  for (const dir of candidatos) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
  }
  return null;
}

const carpetaFrontend = resolverCarpetaFrontend();

function responderVistaNoPermitida(res, mensaje, codigo = 403) {
  return res
    .status(codigo)
    .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
    .set('Pragma', 'no-cache')
    .type('html')
    .send(`<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Vista no permitida</title></head>
<body style="display:flex;min-height:100vh;margin:0;font-family:sans-serif;background:#f8fafc;">
  <main style="margin:auto;max-width:420px;width:100%;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:24px;text-align:center;">
    <h1 style="margin:0 0 8px;font-size:18px;color:#0f172a;">Vista no permitida</h1>
    <p style="margin:0 0 16px;font-size:13px;color:#475569;">${mensaje}</p>
    <a href="/login.html" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:8px 16px;border-radius:6px;font-size:13px;font-weight:600;">Ir a iniciar sesión</a>
  </main>
</body>
</html>`);
}

app.use(async (req, res, next) => {
  const ruta = String(req.path || '').toLowerCase();
  if (!RUTAS_BLOQUEADAS.has(ruta)) return next();

  try {
    const sesion = await obtenerSesionDesdeBase(req);
    if (!sesion || Number(sesion.activo) !== 1) {
      limpiarCookieSesion(req, res);
      return responderVistaNoPermitida(
        res,
        'No tienes una sesión activa o tu cuenta está inactiva.',
        403
      );
    }

    req.sesion = sesion;
    const archivo = VISTAS_PRIVADAS_MAP[ruta];
    if (!archivo) return next();

    if (!carpetaFrontend) {
      return responderVistaNoPermitida(res, 'No se encontró la carpeta de vistas.', 404);
    }

    const rutaArchivo = path.join(carpetaFrontend, archivo);
    if (!fs.existsSync(rutaArchivo)) {
      return responderVistaNoPermitida(res, 'Vista no disponible.', 404);
    }

    return res
      .set('Cache-Control', 'no-store, no-cache, must-revalidate, private')
      .set('Pragma', 'no-cache')
      .sendFile(rutaArchivo);
  } catch (err) {
    console.error('❌ [GUARDIA VISTAS]:', err);
    return responderVistaNoPermitida(res, 'No se pudo validar la sesión.', 503);
  }
});

if (carpetaFrontend) {
  app.use(express.static(carpetaFrontend, { index: false }));
}

app.use('/api', crearAuthRouter());
app.use('/api', crearUsuariosRouter());
app.use('/api', crearDocumentosRouter());
app.use('/api/drive', crearDriveRouter());

app.get('/', (_req, res) => {
  if (carpetaFrontend && fs.existsSync(path.join(carpetaFrontend, 'login.html'))) {
    return res.sendFile(path.join(carpetaFrontend, 'login.html'));
  }
  return res.status(200).json({ status: 'ok', servicio: 'GestorDocumental API' });
});

process.on('unhandledRejection', (reason) => console.error('❌ [UNHANDLED REJECTION]:', reason));
process.on('uncaughtException', (err) => console.error('❌ [UNCAUGHT EXCEPTION]:', err));

if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
    console.log(`Base configurada en ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 3306} | SSL: ${usarSsl}`);
  });
  server.requestTimeout = 90000;
  server.headersTimeout = 95000;
  server.keepAliveTimeout = 65000;

  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      server.close(async () => {
        await pool.end().catch(() => {});
        process.exit(0);
      });
    });
  }
}

module.exports = app;