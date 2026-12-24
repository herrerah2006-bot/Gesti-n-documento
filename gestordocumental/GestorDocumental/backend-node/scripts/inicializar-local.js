const fs = require('node:fs');
const crypto = require('node:crypto');
const file = __dirname + '/../.env';
const secret = () => crypto.randomBytes(32).toString('base64url');
if (fs.existsSync(file)) throw Error('Ya existe .env. No se sobrescribió.');
const template = fs
  .readFileSync(file + '.example', 'utf8')
  .replace(/^SESSION_SECRET=$/m, 'SESSION_SECRET=' + secret())
  .replace(/^INITIAL_PASSWORD=$/m, 'INITIAL_PASSWORD=' + secret());
fs.writeFileSync(file, template, { mode: 0o600, flag: 'wx' });
console.log('Se creó .env con valores locales nuevos. Configura la conexión y el correo del administrador.');
