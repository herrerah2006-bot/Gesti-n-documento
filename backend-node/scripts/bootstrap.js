const { pool } = require('../config/db');
const { required, TOTP, ES_PRODUCCION } = require('../config/env');
const { hashearClaveParaBase } = require('../services/tokens');
async function create() {
  const id = required('INITIAL_ADMIN');
  const email = required('ADMIN_EMAIL');
  if (!/^[\w.-]{1,64}$/.test(id) || (ES_PRODUCCION && !Object.hasOwn(TOTP, id)))
    throw Error('Revisa el identificador y su TOTP');
  const hash = await hashearClaveParaBase(required('INITIAL_PASSWORD'));
  const [r] = await pool.execute(
    "INSERT INTO usuarios(usuario_cedula,correo,contrasena,rol,activo,debe_cambiar_clave,contador_si) SELECT ?,?,?,'administrador',1,1,0 WHERE NOT EXISTS(SELECT 1 FROM usuarios WHERE rol='administrador')",
    [id, email, hash],
  );
  console.log(
    r.affectedRows
      ? 'Primera cuenta creada. Retira INITIAL_PASSWORD.'
      : 'Ya hay administrador. No se cambió ninguna cuenta.',
  );
}
create()
  .catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
