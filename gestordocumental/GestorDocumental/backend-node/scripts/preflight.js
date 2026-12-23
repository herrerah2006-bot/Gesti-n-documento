const { pool, usarSsl } = require('../config/db');
const { TOTP, ES_PRODUCCION, SECURE, FRONTEND_URL } = require('../config/env');
const fs = require('node:fs');
let errors = 0;
function check(ok, desc) {
  if (!ok) errors++;
  console.log(ok ? 'OK    ' : 'REVISAR', desc);
}
async function main() {
  check(ES_PRODUCCION && SECURE, 'Producción y HTTPS');
  const [[tls]] = await pool.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  check(usarSsl && Boolean(tls?.Value), 'Conexión cifrada con MySQL');
  const [[cfg]] = await pool.query('SELECT @@max_allowed_packet AS capacidad');
  check(Number(cfg.capacidad) >= 16777216, 'max_allowed_packet de al menos 16 MiB');
  const tables = [
    'usuarios',
    'documentos',
    'control_tiempos',
    'gd_sesiones',
    'gd_mfa',
    'gd_limites',
    'gd_invitaciones',
    'gd_envios',
    'gd_cola',
    'auditoria_seguridad',
  ];
  const [rows] = await pool.query(
    "SELECT TABLE_NAME AS nombre FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB'",
  );
  check(
    tables.every((n) => rows.some((r) => r.nombre === n)),
    'Tablas de aplicación y seguridad con InnoDB',
  );
  const [fecha] = await pool.query("SHOW COLUMNS FROM documentos WHERE Field='fecha_creacion'");
  check(fecha.length === 1, 'Fecha de creación disponible para reportes');
  const [admins] = await pool.execute(
    "SELECT usuario_cedula FROM usuarios WHERE rol='administrador' AND activo=1",
  );
  check(
    admins.length > 0 && admins.every((r) => Object.hasOwn(TOTP, r.usuario_cedula)),
    'Segundo factor para cada administrador activo',
  );
  const [[legacy]] = await pool.query(
    "SELECT COUNT(*) AS n FROM usuarios WHERE contrasena IS NULL OR LENGTH(contrasena)<>60 OR LEFT(contrasena,4) NOT IN ('$2b$','$2a$')",
  );
  check(Number(legacy.n) === 0, 'Todas las cuentas tienen formato bcrypt reconocido');
  const [columns] = await pool.query(
    'SELECT TABLE_NAME AS tabla,COLUMN_NAME AS campo FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND NON_UNIQUE=0 AND SEQ_IN_INDEX=1',
  );
  check(
    ['usuario_cedula', 'correo'].every((n) => columns.some((c) => c.tabla === 'usuarios' && c.campo === n)) &&
      columns.some((c) => c.tabla === 'control_tiempos' && c.campo === 'fecha_turno'),
    'Índices de usuario, correo y fecha de turno',
  );
  check(fs.existsSync(__dirname + '/../../frontend_web/public/css/tailwind.css'), 'Interfaz y CSS disponibles');
  console.log(
    'Correo (configuración):',
    ['ADMIN_EMAIL', 'MAILJET_API_KEY', 'MAILJET_SECRET_KEY'].every((k) => process.env[k])
      ? 'presente'
      : 'incompleta',
  );
  console.log(
    'Drive (configuración):',
    process.env.DRIVE_FOLDER_ID &&
      (process.env.GOOGLE_CREDENTIALS_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS)
      ? 'presente'
      : 'incompleta',
  );
  console.log(
    'Verifica manualmente el dominio público y el destino del proxy.',
    errors ? 'Hay puntos pendientes.' : 'Comprobaciones locales completas.',
  );
  process.exitCode = errors ? 1 : 0;
}
main()
  .catch((e) => {
    console.error('No se pudo verificar el entorno.', e.code || 'DB');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
