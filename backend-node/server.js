'use strict';
const express = require('express');
const path = require('node:path');
const { PORT } = require('./config/env');
const { pool } = require('./config/db');
const {
  cabecerasSeguridad,
  protegerEscritura,
  obtenerSesionDesdeBase,
  purgar,
} = require('./middleware/seguridad');
const app = express();
const root = path.resolve(__dirname, '../frontend_web');
app.disable('x-powered-by');
app.disable('etag');
const hops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (!Number.isInteger(hops) || hops < 0 || hops > 3) throw new Error('Verifica TRUST_PROXY_HOPS');
if (hops) app.set('trust proxy', hops);
app.use(cabecerasSeguridad);
app.use('/api', protegerEscritura);
app.put(
  '/api/indexamiento/estado',
  require('./middleware/seguridad').exigirSesionEnBase,
  require('./middleware/seguridad').exigirRol(['administrador', 'usuario']),
  express.json({ limit: '12mb', inflate: false }),
);
app.use('/api', express.json({ limit: '64kb', inflate: false }));
for (const route of ['auth', 'usuarios', 'documentos'])
  app.use('/api', require('./routes/' + route + '.routes')());
app.use('/api/drive', require('./routes/drive.routes')());
app.get(['/', '/index.html'], (req, res) => res.redirect('/login.html'));
const page = (res, file) => res.sendFile(file, { root, cacheControl: false, lastModified: false });
app.get('/login.html', (req, res) => page(res, 'login.html'));
for (const file of ['inicio.html', 'busqueda.html', 'reporte.html', 'control-tiempos.html', 'nav.html']) {
  app.get('/' + file, async (req, res) => {
    const s = await obtenerSesionDesdeBase(req);
    if (!s) return res.redirect(303, '/login.html');
    if (s.debeCambiarClave) return res.redirect(303, '/login.html#cambio');
    if (s.rol === 'lector' && ['inicio.html', 'control-tiempos.html'].includes(file))
      return res.redirect(303, '/busqueda.html');
    page(res, file);
  });
}
for (const folder of ['js', 'public']) {
  app.use(
    '/' + folder,
    express.static(path.join(root, folder), {
      index: false,
      redirect: false,
      dotfiles: 'deny',
      cacheControl: false,
    }),
  );
}
app.get('/vendor/purify.js', (req, res) =>
  res.sendFile(path.join(path.dirname(require.resolve('dompurify')), 'purify.min.js'), { cacheControl: false }),
);
app.use((req, res) => res.status(404).json({ status: 'error', mensaje: 'Recurso no disponible.' }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status =
    err.code === 'ER_DUP_ENTRY'
      ? 409
      : [400, 401, 403, 404, 409, 413, 415, 429, 503].includes(err.status)
        ? err.status
        : 500;
  if (status >= 500) console.error(JSON.stringify({ evento: 'ERROR_SERVICIO', codigo: err.code || status }));
  const mensajes = {
    400: 'Datos no válidos.',
    403: 'Acceso denegado.',
    409: 'Registro duplicado o modificado.',
    413: 'El tamaño supera el límite permitido.',
    415: 'Formato de archivo o solicitud no válido.',
    503: 'Servicio no configurado o no disponible.',
  };
  res.status(status).json({ status: 'error', mensaje: mensajes[status] || 'No se pudo completar la operación.' });
});
async function iniciar() {
  await purgar();
  await pool.query('SELECT actor,rol,evento,objetivo,detalle,ip FROM auditoria_seguridad LIMIT 0');
  const timer = setInterval(() => purgar().catch(() => console.error('ALERTA: limpieza pendiente')), 60000);
  timer.unref();
  const server = app.listen(PORT, () => console.log('Gestor documental en puerto', PORT));
  server.requestTimeout = 45000;
  server.headersTimeout = 20000;
  for (const sig of ['SIGTERM', 'SIGINT'])
    process.once(sig, () => {
      clearInterval(timer);
      server.close(() => pool.end());
    });
}
if (require.main === module)
  iniciar().catch(async (e) => {
    console.error('Comprueba la conexión y ejecuta npm run migrate.', e.code || 'DB');
    process.exitCode = 1;
    await pool.end();
  });
module.exports = app;
