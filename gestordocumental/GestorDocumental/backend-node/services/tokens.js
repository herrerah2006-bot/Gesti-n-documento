'use strict';
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { TOTP } = require('otpauth');
const { SESSION_SECRET, TOTP: keys, ES_PRODUCCION } = require('../config/env');
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const digest = (s) => crypto.createHash('sha256').update(s).digest('hex');
const csrf = (s) =>
  crypto
    .createHmac('sha256', SESSION_SECRET)
    .update('csrf:' + s)
    .digest('base64url');
function passwordOK(s) {
  return (
    typeof s === 'string' &&
    [...s.trim()].length >= 15 &&
    Buffer.byteLength(s) <= 72 &&
    !s.includes('\0') &&
    new Set(s.toLowerCase()).size >= 5
  );
}
async function hashearClaveParaBase(s) {
  if (!passwordOK(s)) throw Object.assign(new Error('Contraseña no válida'), { status: 400 });
  return bcrypt.hash(s, 12);
}
const dummy = bcrypt.hashSync(randomToken(), 12);
async function verificarClaveContraBase(s, h) {
  const valid =
    typeof s === 'string' &&
    s.length > 0 &&
    Buffer.byteLength(s) <= 72 &&
    typeof h === 'string' &&
    /^\$2[ab]\$\d\d\$[./A-Za-z0-9]{53}$/.test(h);
  return (await bcrypt.compare(valid ? s : '', valid ? h : dummy)) && valid;
}
function segundoFactor(user, code) {
  const id = user.usuario_cedula;
  if (user.rol !== 'administrador') return null;
  if (!Object.hasOwn(keys, id)) return ES_PRODUCCION ? false : null;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  const totp = new TOTP({ secret: keys[id] });
  const timestamp = Date.now();
  const delta = totp.validate({ token: code, timestamp, window: 1 });
  return delta === null ? false : Math.floor(timestamp / 30000) + delta;
}
module.exports = {
  randomToken,
  digest,
  csrf,
  passwordOK,
  hashearClaveParaBase,
  verificarClaveContraBase,
  segundoFactor,
};
