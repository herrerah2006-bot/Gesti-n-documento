const mysql = require('mysql2/promise');

const usarSsl =
  process.env.DB_SSL === 'true' ||
  Boolean(process.env.DB_HOST && process.env.DB_HOST.includes('aivencloud.com'));

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql-3d88aef6-herrerah2006-afc9.j.aivencloud.com',
  port: Number(process.env.DB_PORT || 16809),
  user: process.env.DB_USER || 'avnadmin',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'defaultdb',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_LIMIT || 8),
  queueLimit: Number(process.env.DB_QUEUE_LIMIT || 40),
  connectTimeout: 15000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  ssl: usarSsl ? { rejectUnauthorized: false } : undefined,
});

function conTimeout(promesa, ms, mensajeError = 'La operación tardó demasiado tiempo.') {
  let timer;
  const timeoutPromesa = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(mensajeError)), ms);
  });
  return Promise.race([promesa, timeoutPromesa]).finally(() => clearTimeout(timer));
}

module.exports = { pool, usarSsl, conTimeout };