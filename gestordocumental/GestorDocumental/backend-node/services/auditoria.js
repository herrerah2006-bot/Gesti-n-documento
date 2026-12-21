const { pool, conTimeout } = require('../config/db');
const { normalizarEntero } = require('../config/env');

function obtenerClaveIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.ip || 'unknown';
}

async function registrarAuditoria(req, evento, objetivo = '', detalle = '') {
  try {
    const actor = req.sesion?.usuario || 'anonimo';
    const rol = req.sesion?.rol || 'sin_sesion';
    const ip = obtenerClaveIp(req).slice(0, 64);
    await pool.query(
      'INSERT INTO auditoria_seguridad (actor, rol, evento, objetivo, detalle, ip) VALUES (?, ?, ?, ?, ?, ?)',
      [actor, rol, String(evento).slice(0, 64), String(objetivo).slice(0, 128), String(detalle).slice(0, 255), ip]
    );
  } catch (_) {
    // No interrumpe el flujo si la tabla opcional de auditoría no existe.
  }
}

async function ajustarContadorSiUsuario(usuarioCedula, delta) {
  const usuarioLimpio = String(usuarioCedula || '').trim();
  const paso = normalizarEntero(delta, 0);
  if (!usuarioLimpio || !paso) return null;

  if (paso > 0) {
    await conTimeout(
      pool.query(
        'UPDATE usuarios SET contador_si = COALESCE(contador_si, 0) + ? WHERE usuario_cedula = ?',
        [paso, usuarioLimpio]
      ),
      12000,
      'Timeout al incrementar contador_si en MySQL.'
    );
  } else {
    const resta = Math.abs(paso);
    await conTimeout(
      pool.query(
        'UPDATE usuarios SET contador_si = GREATEST(0, COALESCE(contador_si, 0) - ?) WHERE usuario_cedula = ?',
        [resta, usuarioLimpio]
      ),
      12000,
      'Timeout al descontar contador_si en MySQL.'
    );
  }

  const [rows] = await conTimeout(
    pool.query(
      'SELECT usuario_cedula, contador_si FROM usuarios WHERE usuario_cedula = ? LIMIT 1',
      [usuarioLimpio]
    ),
    10000,
    'Timeout al consultar contador_si actualizado.'
  );

  return rows[0] ? Number(rows[0].contador_si || 0) : null;
}

module.exports = { obtenerClaveIp, registrarAuditoria, ajustarContadorSiUsuario };