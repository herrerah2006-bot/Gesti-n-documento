const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const OTP = require('otpauth');
const secret = new OTP.Secret({ size: 20 });
Object.assign(process.env, {
  NODE_ENV: 'test',
  FRONTEND_URL: 'http://localhost:3000',
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  DB_HOST: 'localhost',
  DB_USER: 'simulado',
  DB_PASSWORD: crypto.randomUUID(),
  DB_NAME: 'simulado',
  DB_SSL: 'false',
  ADMIN_TOTP_JSON: JSON.stringify({ admin: secret.base32 }),
});
const t = require('../services/tokens');
const { cola, validarPDF } = require('../services/archivos');
const { autorizar } = require('../routes/drive.routes');
const sample = Buffer.from('%PDF-1.7\nsimulacion\n%%EOF');
const clave = 'Frase ilustrativa de prueba 821';
test('Límites de contraseña y hash', async () => {
  assert(!t.passwordOK('corta'));
  assert(!t.passwordOK('abcdef'.repeat(15)));
  const hash = await t.hashearClaveParaBase(clave);
  assert(await t.verificarClaveContraBase(clave, hash));
  assert(!(await t.verificarClaveContraBase(clave, clave)));
});
test('Segundo factor de administrador', () => {
  const admin = { usuario_cedula: 'admin', rol: 'administrador' };
  assert.equal(t.segundoFactor(admin, ''), false);
  assert.equal(typeof t.segundoFactor(admin, new OTP.TOTP({ secret }).generate()), 'number');
});
test('Sesiones y CSRF independientes', () => {
  const a = t.randomToken(),
    b = t.randomToken();
  assert.notEqual(t.digest(a), t.digest(b));
  assert.notEqual(t.csrf(a), t.csrf(b));
});
test('PDF, formato, tamaño y límite de cola', () => {
  assert.equal(validarPDF(sample), sample);
  assert.throws(() => validarPDF(Buffer.from('sin formato')));
  assert.throws(() => validarPDF(Buffer.alloc(8 * 1024 * 1024 + 1)));
  assert.throws(() => cola({ cola: Array(81).fill({ nombre: 'a.pdf' }) }, {}));
  const data = 'data:application/pdf;base64,' + sample.toString('base64');
  const state = cola({ cola: [{ nombre: 'f.pdf', pdfDataUrl: data, url: 'externa' }] }, {});
  assert.equal(state.cola[0].url, '');
  assert.equal(state.cola[0].pdfDataUrl, data);
});
test('Drive simulado exige una carpeta verificable', async () => {
  const drive = {
    files: {
      get: async () => ({
        data: { id: 'ejemplo', trashed: false, parents: [], size: 20, mimeType: 'application/pdf' },
      }),
    },
  };
  await assert.rejects(autorizar(drive, 'ejemplo'), { status: 403 });
});
test('Plantillas sin scripts remotos ni código JS incrustado', () => {
  const fs = require('node:fs');
  for (const f of ['inicio', 'login', 'reporte', 'control-tiempos', 'busqueda']) {
    const html = fs.readFileSync(__dirname + '/../../frontend_web/' + f + '.html', 'utf8');
    assert(!/<script\s*>|<script[^>]+https?:/.test(html));
    assert(html.includes('cliente-seguro.js'));
  }
});
