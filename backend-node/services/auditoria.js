const { pool } = require('../config/db');

function obtenerClaveIp(req) {
  return req.ip || 'unknown';
}

async function registrarAuditoria(req, evento, objetivo = '', detalle = '') {
  try {
    const actor = req.sesion?.usuario || 'anonimo';
    const rol = req.sesion?.rol || 'sin_sesion';
    const ip = obtenerClaveIp(req).slice(0, 64);
    await pool.query(
      'INSERT INTO auditoria_seguridad (actor, rol, evento, objetivo, detalle, ip) VALUES (?, ?, ?, ?, ?, ?)',
      [actor, rol, String(evento).slice(0, 64), String(objetivo).slice(0, 128), String(detalle).slice(0, 255), ip],
    );
  } catch (_) {
    console.error(JSON.stringify({ nivel: 'ALERTA', evento: 'FALLO_AUDITORIA', operacion: evento }));
  }
}

async function ajustarContadorSiUsuario(db, usuario, delta) {
  await db.execute(
    'UPDATE usuarios SET contador_si=GREATEST(0,CAST(COALESCE(contador_si,0) AS SIGNED)+?) WHERE usuario_cedula=?',
    [delta, usuario],
  );
  const [[u]] = await db.execute('SELECT contador_si FROM usuarios WHERE usuario_cedula=?', [usuario]);
  return u?.contador_si ?? null;
}
module.exports = { registrarAuditoria, ajustarContadorSiUsuario };
