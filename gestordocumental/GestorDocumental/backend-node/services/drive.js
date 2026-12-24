const path = require('path');
const { google } = require('googleapis');
const { conTimeout } = require('../config/db');

let clienteDriveCache = null;

let activosDrive = 0;
const colaDrive = [];
const MAX_CONCURRENCIA_DRIVE = Math.min(8, Math.max(1, Number(process.env.DRIVE_CONCURRENCY) || 3));

function ejecutarConLimiteDrive(fn) {
  return new Promise((resolve, reject) => {
    const tarea = async () => {
      activosDrive += 1;
      try {
        resolve(await fn());
      } catch (err) {
        reject(err);
      } finally {
        activosDrive -= 1;
        const siguiente = colaDrive.shift();
        if (siguiente) siguiente();
      }
    };

    if (activosDrive < MAX_CONCURRENCIA_DRIVE) {
      tarea();
    } else {
      if (colaDrive.length >= 40) return reject(Object.assign(new Error(), { status: 503 }));
      colaDrive.push(tarea);
    }
  });
}

function crearClienteDrive() {
  if (clienteDriveCache) return clienteDriveCache;
  const scopes = ['https://www.googleapis.com/auth/drive.readonly'];

  if (process.env.GOOGLE_CREDENTIALS_JSON) {
    const credentials = JSON.parse(String(process.env.GOOGLE_CREDENTIALS_JSON).trim());
    if (credentials.type !== 'service_account') throw Object.assign(new Error(), { status: 503 });
    if (typeof credentials.private_key === 'string') {
      credentials.private_key = credentials.private_key.replace(/\\n/g, '\n');
    }
    const auth = new google.auth.GoogleAuth({ credentials, scopes });
    clienteDriveCache = google.drive({ version: 'v3', auth });
    return clienteDriveCache;
  }

  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : null;

  if (!keyFile) throw Object.assign(new Error(), { status: 503 });
  const auth = new google.auth.GoogleAuth({ keyFile, scopes });
  clienteDriveCache = google.drive({ version: 'v3', auth });
  return clienteDriveCache;
}

async function listarTodosLosArchivosDrive(drive, q, fields) {
  return ejecutarConLimiteDrive(async () => {
    const todos = [];
    let pageToken;
    do {
      const resp = await conTimeout(
        drive.files.list({
          q,
          fields: `nextPageToken, ${fields}`,
          orderBy: 'folder,name',
          pageSize: 100,
          pageToken,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        }),
        15000,
        'Timeout al consultar Google Drive.',
      );
      if (Array.isArray(resp.data?.files)) todos.push(...resp.data.files);
      pageToken = resp.data?.nextPageToken || undefined;
      if (todos.length > 5000) throw Object.assign(new Error('Divide la carpeta'), { status: 413 });
    } while (pageToken);
    return todos;
  });
}

module.exports = { crearClienteDrive, ejecutarConLimiteDrive, listarTodosLosArchivosDrive };
