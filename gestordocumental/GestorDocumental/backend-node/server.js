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

// Guardia de vistas privadas en servidor antes de servir estáticos.
app.use(async (req, res, next) => {
  const ruta = String(req.path || '').toLowerCase();
  if (!VISTAS_PRIVADAS.has(ruta)) return next();
  try {
    const sesion = await obtenerSesionDesdeBase(req);
    if (!sesion) {
      limpiarCookieSesion(req, res);
      return res.redirect(302, '/login.html');
    }
    return next();
  } catch (_) {
    return res.redirect(302, '/login.html');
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