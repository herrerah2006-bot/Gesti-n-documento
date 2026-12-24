// Estas pruebas solo se ejecutan sobre una base local terminada en _test.
const assert = require('node:assert/strict');
const { test, after, before } = require('node:test');
const crypto = require('node:crypto');
const OTP = require('otpauth');
require('dotenv').config({ quiet: true });
assert(
  ['localhost', '127.0.0.1'].includes(process.env.DB_HOST) &&
    /_test$/.test(process.env.DB_NAME) &&
    process.env.NODE_ENV !== 'production',
  'Solo se admite MySQL local de prueba.',
);
const suffix = crypto.randomBytes(5).toString('hex');
const admin = 'a' + suffix,
  user = 'u' + suffix,
  lector = 'r' + suffix;
const password = crypto.randomBytes(24).toString('base64url');
const otp = new OTP.TOTP({ secret: new OTP.Secret({ size: 20 }) });
Object.assign(process.env, {
  NODE_ENV: 'test',
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  ADMIN_TOTP_JSON: JSON.stringify({ [admin]: otp.secret.base32 }),
  FRONTEND_URL: 'http://localhost:3000',
  ADMIN_EMAIL: 'admin@example.invalid',
  DRIVE_FOLDER_ID: 'simulada',
});
const { pool } = require('../config/db');
const mail = require('../services/correo');
const { autorizar } = require('../routes/drive.routes');
const messages = [];
mail.enviarCorreo = async (a, b, txt) => {
  messages.push(txt);
  return { ok: true };
};
const app = require('../server');
const hash = require('../services/tokens').hashearClaveParaBase;
let server, base;
const root = { cookie: '' },
  op = { cookie: '' },
  reader = { cookie: '' };
async function api(client, method, path, body, expected = 200, protect = true) {
  const headers = { cookie: client.cookie || '', origin: process.env.FRONTEND_URL };
  if (method !== 'GET' && protect) {
    headers['x-gd-csrf'] = (await (await fetch(base + '/api/auth/csrf', { headers })).json()).csrf;
  }
  if (body) headers['content-type'] = 'application/json';
  const resp = await fetch(base + path, {
    method,
    headers,
    redirect: 'manual',
    body: body ? JSON.stringify(body) : undefined,
  });
  if (resp.headers.has('set-cookie')) client.cookie = resp.headers.get('set-cookie').split(';')[0];
  const data = await resp.json().catch(() => ({}));
  assert.equal(resp.status, expected, method + ' ' + path + ' ' + (data.mensaje || ''));
  return data;
}
const login = (client, usuario, contrasena = password, codigo, expected = 200) =>
  api(client, 'POST', '/api/usuarios/login', { usuario, contrasena, codigo }, expected);
before(async () => {
  const h = await hash(password);
  await pool.execute(
    "INSERT INTO usuarios(usuario_cedula,correo,contrasena,rol,activo,debe_cambiar_clave) VALUES (?,?,?,'administrador',1,0)",
    [admin, admin + '@example.invalid', h],
  );
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) server.close();
  const ids = [user, admin, lector];
  await pool.query('DELETE FROM gd_sesiones WHERE uid IN(SELECT id FROM usuarios WHERE usuario_cedula IN (?))', [
    ids,
  ]);
  await pool.query('DELETE FROM documentos WHERE usuario_indexo IN (?)', [ids]);
  await pool.query('DELETE FROM gd_mfa WHERE uid IN(SELECT id FROM usuarios WHERE usuario_cedula IN (?))', [ids]);
  await pool.query('DELETE FROM usuarios WHERE usuario_cedula IN (?)', [ids]);
  await pool.query('DELETE FROM gd_invitaciones WHERE usuario IN (?)', [ids]);
  await pool.query('DELETE FROM control_tiempos WHERE fecha_turno=?', [suffix]);
  await pool.end();
});
test('Vistas privadas, origen y sesión anónima', async () => {
  for (const p of ['inicio', 'reporte', 'busqueda', 'control-tiempos'])
    await api({}, 'GET', '/' + p + '.html', null, 303);
  await api({}, 'GET', '/api/clientes', null, 401);
  await api({}, 'POST', '/api/auth/logout', {}, 403, false);
  const token = await api({}, 'GET', '/api/auth/csrf');
  const resp = await fetch(base + '/api/auth/logout', {
    method: 'POST',
    headers: { origin: 'https://example.invalid', 'x-gd-csrf': token.csrf },
  });
  assert.equal(resp.status, 403);
});
test('Segundo factor obligatorio y código de un uso', async () => {
  await login({}, admin, password, '', 401);
  const code = otp.generate();
  await login(root, admin, password, code);
  await login({}, admin, password, code, 401);
  for (const p of ['inicio', 'reporte', 'busqueda', 'control-tiempos']) await api(root, 'GET', '/' + p + '.html');
});
test('Alta, primer ingreso y revocación después de cambiar la clave', async () => {
  await api(root, 'POST', '/api/usuarios', { usuario: user, contrasena: password, rol: 'usuario' }, 201);
  const initial = await login(op, user);
  assert(initial.debeCambiarClave);
  await api(op, 'GET', '/api/clientes', null, 403);
  const previous = { ...op };
  await api(op, 'POST', '/api/usuarios/cambiar-clave', { claveActual: password, nuevaClave: password + '-2' });
  await api(previous, 'GET', '/api/auth/sesion', null, 401);
  await login(op, user, password + '-2');
});
test('Registro, aprobación y activación sin enviar claves', async () => {
  const body = { correo: lector + '@example.invalid', rol: 'lector' };
  const pending = await api({}, 'POST', '/api/usuarios/registro', body);
  assert(!pending.token);
  const token = messages[0].split('#aprobarToken=')[1];
  await api(root, 'POST', '/api/usuarios/solicitud', { token });
  await api(root, 'POST', '/api/usuarios/aprobar', { token, usuario: lector });
  const activation = { token: messages[1].split('#activarToken=')[1], nuevaClave: password };
  await api({}, 'POST', '/api/usuarios/activar', activation);
  await api({}, 'POST', '/api/usuarios/activar', activation, 410);
  assert(!messages.join('').includes(password));
  await login(reader, lector);
});
test('Separación por propietario, control de lectura y contador', async () => {
  const doc = { nombreCliente: 'Ejemplo ficticio', nroContrato: suffix, usuarioIndexo: admin };
  const r = await api(op, 'POST', '/api/clientes', doc);
  assert.equal(r.contador_si, 1);
  const entries = await api(op, 'GET', '/api/clientes');
  assert.equal(entries[0].usuarioIndexo, user);
  assert.match(entries[0].horaRegistro, /^\d{2}:\d{2}:\d{2}$/);
  assert.equal(entries[0].hora_registro, entries[0].horaRegistro);
  assert.equal(entries[0].fechaCreacion, entries[0].fecha_creacion);
  assert.equal(entries[0].fechaCreacion.slice(11, 19), entries[0].horaRegistro);
  assert.deepEqual(await api(reader, 'GET', '/api/clientes'), []);
  await api(reader, 'GET', '/api/control-tiempos', null, 403);
  await api(reader, 'GET', '/inicio.html', null, 303);
  await api(reader, 'POST', '/api/clientes', doc, 403);
  await api(op, 'PUT', '/api/clientes/' + r.id, doc);
  await api(op, 'DELETE', '/api/clientes/' + r.id);
  assert.equal((await api(op, 'GET', '/api/usuarios/contador-si')).contador_si, 0);
});
test('Tiempos compartidos, solo el administrador elimina', async () => {
  const data = { fechaTurno: suffix, cantidad2: 1 };
  await api(op, 'POST', '/api/control-tiempos', data);
  const r = await api(op, 'POST', '/api/control-tiempos', data);
  assert.equal(r.registro.cantidad_2, 2);
  await api(op, 'DELETE', '/api/control-tiempos/por-fecha', data, 403);
  await api(root, 'DELETE', '/api/control-tiempos/por-fecha', data);
});
test('Drive simulado permite PDF de la raíz y exige destino autorizado', async () => {
  const files = {
    doc: { parents: ['simulada'], mimeType: 'application/pdf', size: 12 },
    link: {
      parents: ['simulada'],
      mimeType: 'application/vnd.google-apps.shortcut',
      shortcutDetails: { targetId: 'doc' },
    },
  };
  const drive = {
    files: { get: async ({ fileId }) => ({ data: { id: fileId, trashed: false, ...files[fileId] } }) },
  };
  assert.equal(await autorizar(drive, 'link'), 'doc');
  files.doc.parents = [];
  await assert.rejects(autorizar(drive, 'link'), { status: 403 });
});
test('Aislamiento de la cola, purga en cierre y caducidad', async () => {
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  const path = '/api/indexamiento/estado';
  await api(op, 'PUT', path, { cola: [{ nombre: 'prueba.pdf', pdfDataUrl: pdf }] });
  assert.equal((await api(op, 'GET', path)).estado.cola.length, 1);
  assert.equal((await api(root, 'GET', path)).estado.cola.length, 0);
  const doc = {
    nombreCliente: 'Temporal',
    nroContrato: suffix,
    idUnicoFila: suffix,
    documentoOrigen: 'prueba.pdf',
  };
  const result = await api(op, 'POST', '/api/clientes', doc);
  assert(result.vista);
  assert.equal((await api(op, 'POST', '/api/clientes', doc)).id, result.id);
  await api(op, 'GET', '/api/reportes/' + result.id + '/pdf');
  await api(root, 'GET', '/api/reportes/' + result.id + '/pdf', null, 404);
  const prev = { ...op };
  await api(op, 'POST', '/api/auth/logout');
  await api(prev, 'GET', path, null, 401);
  const [[r]] = await pool.execute('SELECT count(*) AS n FROM gd_cola WHERE sid=?', [
    require('../services/tokens').digest(prev.cookie.split('=')[1]),
  ]);
  assert.equal(r.n, 0);
  await pool.execute(
    'UPDATE gd_sesiones SET ultimo=UTC_TIMESTAMP()-INTERVAL 31 MINUTE WHERE uid=(SELECT id FROM usuarios WHERE usuario_cedula=?)',
    [lector],
  );
  await api(reader, 'GET', '/api/auth/sesion', null, 401);
});
