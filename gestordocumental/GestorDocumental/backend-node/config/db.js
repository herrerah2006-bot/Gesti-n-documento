'use strict';
const { required, ES_PRODUCCION } = require('./env');
const fs = require('node:fs');
const mysql = require('mysql2/promise');
const host = required('DB_HOST');
const usarSsl = process.env.DB_SSL !== 'false';
if (!usarSsl && (ES_PRODUCCION || !['localhost', '127.0.0.1'].includes(host)))
  throw new Error('TLS obligatorio para MySQL');
if (usarSsl && require('node:net').isIP(host)) throw new Error('Usa el nombre DNS del certificado de MySQL');
const ca = process.env.DB_CA_FILE
  ? fs.readFileSync(process.env.DB_CA_FILE)
  : process.env.DB_CA_PEM?.replace(/\\n/g, '\n');
const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: required('DB_USER'),
  password: required('DB_PASSWORD'),
  database: required('DB_NAME'),
  charset: 'utf8mb4',
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 40,
  connectTimeout: 10000,
  enableKeepAlive: true,
  multipleStatements: false,
  ssl: usarSsl
    ? { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) }
    : undefined,
});
async function transaction(fn) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await fn(db);
    await db.commit();
    return result;
  } catch (e) {
    await db.rollback().catch(() => db.destroy());
    throw e;
  } finally {
    db.release();
  }
}
function conTimeout(p, ms, msg = 'Tiempo agotado') {
  let t;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      t = setTimeout(() => reject(new Error(msg)), ms);
    }),
  ]).finally(() => clearTimeout(t));
}
module.exports = { pool, usarSsl, transaction, conTimeout };
