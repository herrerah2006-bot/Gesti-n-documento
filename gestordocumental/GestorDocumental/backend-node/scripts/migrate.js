const fs = require('node:fs');
const { pool } = require('../config/db');
async function migrate() {
  for (const name of ['01_base.sql', '02_seguridad.sql']) {
    const sql = fs.readFileSync(__dirname + '/../sql/' + name, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean))
      await pool.query(stmt);
  }
  // Nunca asignar la fecha de migración a documentos históricos.
  const [fecha] = await pool.query("SHOW COLUMNS FROM documentos WHERE Field='fecha_creacion'");
  if (!fecha.length) {
    await pool.query('ALTER TABLE documentos ADD COLUMN fecha_creacion DATETIME NULL DEFAULT NULL');
  }
  const [indices] = await pool.query('SHOW INDEX FROM usuarios WHERE Non_unique=0');
  const keys = indices.filter((row) => indices.filter((k) => k.Key_name === row.Key_name).length === 1);
  if (!['usuario_cedula', 'correo'].every((col) => keys.some((k) => k.Column_name === col)))
    throw Error('Faltan índices únicos en usuarios');
  const [[info]] = await pool.query(
    "SELECT COUNT(*) AS n FROM usuarios WHERE contrasena IS NULL OR LENGTH(contrasena)<>60 OR LEFT(contrasena,4) NOT IN ('$2b$','$2a$')",
  );
  console.log('Esquema preparado. Cuentas que requieren restablecimiento antes de ingresar:', info.n);
}
if (require.main === module)
  migrate()
    .catch((e) => {
      console.error(e.code || e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
module.exports = migrate;
