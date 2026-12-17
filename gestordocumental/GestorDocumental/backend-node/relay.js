const express = require('express');
const nodemailer = require('nodemailer');

const app = express();
app.use(express.json());

const RELAY_PORT = process.env.RELAY_PORT || 4000;
const RELAY_TOKEN = process.env.RELAY_TOKEN || '1234';
const GMAIL_USER = process.env.GMAIL_USER || 'ygx890@gmail.com';
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD || 'sqxvirbzdknmbiyy';

function crearTransporter(puerto) {
  const esSeguro = puerto === 465;
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: puerto,
    secure: esSeguro,
    requireTLS: !esSeguro,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASSWORD,
    },
  });
}

async function enviarPorGmail(para, asunto, texto) {
  const puertos = [587, 465];
  let ultimoError = null;

  for (const puerto of puertos) {
    try {
      const transporter = crearTransporter(puerto);
      await transporter.sendMail({
        from: `"Centro de Gestión Documental" <${GMAIL_USER}>`,
        to: para,
        subject: asunto,
        text: texto,
      });
      console.log(`✔ [RELAY SMTP ${puerto}] Correo enviado a ${para}`);
      return { ok: true, puerto };
    } catch (err) {
      ultimoError = err;
      console.error(`❌ [RELAY SMTP ${puerto}] Error:`, err.message);
    }
  }

  throw ultimoError || new Error('No se pudo conectar a Gmail SMTP por los puertos 587 ni 465.');
}

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true, relay: 'activo' });
});

app.post('/enviar-correo', async (req, res) => {
  const tokenRecibido = req.headers['x-relay-token'] || '';
  if (RELAY_TOKEN && tokenRecibido !== RELAY_TOKEN) {
    return res.status(401).json({ ok: false, motivo: 'Token de relay no autorizado' });
  }

  const { para, asunto, texto } = req.body || {};
  if (!para || !asunto || !texto) {
    return res.status(400).json({ ok: false, motivo: 'Faltan para, asunto o texto' });
  }

  try {
    const resultado = await enviarPorGmail(para, asunto, texto);
    return res.status(200).json({ ok: true, puerto: resultado.puerto });
  } catch (err) {
    console.error('❌ [RELAY SMTP] Fallo definitivo:', err.message);
    return res.status(500).json({ ok: false, motivo: err.message });
  }
});

app.listen(RELAY_PORT, () => {
  console.log(`Relay SMTP escuchando en puerto ${RELAY_PORT}`);
});