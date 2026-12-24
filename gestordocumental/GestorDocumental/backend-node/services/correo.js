const { conTimeout } = require('../config/db');
const { MAILJET_API_KEY, MAILJET_SECRET_KEY, MAILJET_FROM_EMAIL, MAILJET_FROM_NAME } = require('../config/env');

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
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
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
      'Tiempo de espera agotado al contactar Mailjet.',
    );

    const data = await resp.json().catch(() => ({}));
    const mensajeEstado = data?.Messages?.[0]?.Status;

    if (resp.ok && mensajeEstado === 'success') {
      return { ok: true };
    }

    const motivo = data?.Messages?.[0]?.Errors?.[0]?.ErrorMessage || data?.ErrorMessage || `HTTP ${resp.status}`;
    console.error('No se pudo enviar la notificación.');
    return { ok: false, motivo };
  } catch (err) {
    console.error('No se pudo enviar la notificación.');
    return { ok: false, motivo: err.message };
  }
}

module.exports = { enviarCorreo };
