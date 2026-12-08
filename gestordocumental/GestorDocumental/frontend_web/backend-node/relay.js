const express = require('express');
const nodemailer = require('nodemailer');

const app = express();
app.use(express.json());

const RELAY_PORT = process.env.RELAY_PORT || 4000;
const RELAY_TOKEN = process.env.RELAY_TOKEN || '1234';
const GMAIL_USER = process.env.GMAIL_USER || 'ygx890@gmail.com';
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD || 'sqxvirbzdknmbiyy';

const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: {
    user: GMAIL_USER,
    pass: GMAIL_APP_PASSWORD,
  },
});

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
    await transporter.sendMail({
      from: `"Centro de Gestión Documental" <${GMAIL_USER}>`,
      to: para,
      subject: asunto,
      text: texto,
    });
    console.log(`✔ [RELAY SMTP 465] Correo enviado a ${para}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('❌ [RELAY SMTP 465] Error:', err.message);
    return res.status(500).json({ ok: false, motivo: err.message });
  }
});

app.listen(RELAY_PORT, () => {
  console.log(`Relay SMTP 465 escuchando en puerto ${RELAY_PORT}`);
});