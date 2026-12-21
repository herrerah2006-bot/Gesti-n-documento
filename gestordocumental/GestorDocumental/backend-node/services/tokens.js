const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { SESSION_SECRET, BCRYPT_ROUNDS } = require('../config/env');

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

module.exports = {
  esHashBcrypt,
  hashearClaveParaBase,
  verificarClaveContraBase,
  firmarTokenSesion,
  verificarTokenSesion,
};