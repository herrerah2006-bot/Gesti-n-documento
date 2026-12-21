const dns = require('dns').promises;
const { conTimeout } = require('../config/db');
const {
  MAILJET_API_KEY,
  MAILJET_SECRET_KEY,
  MAILJET_FROM_EMAIL,
  MAILJET_FROM_NAME,
} = require('../config/env');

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
              To: [{ Email: para }],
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

module.exports = { verificarCorreoExistente, enviarCorreo };