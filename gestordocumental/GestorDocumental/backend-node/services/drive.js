const path = require('path');
const { google } = require('googleapis');
const { conTimeout } = require('../config/db');

let clienteDriveCache = null;
let cacheSubcarpetas = { ids: null, expiraEn: 0 };
let activosDrive = 0;
const colaDrive = [];
const MAX_CONCURRENCIA_DRIVE = Number(process.env.DRIVE_CONCURRENCY || 3);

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
      colaDrive.push(tarea);
    }
  });
}

function crearClienteDrive() {
  if (clienteDriveCache) return clienteDriveCache;
  const scopes = ['https://www.googleapis.com/auth/drive.readonly'];

  if (process.env.GOOGLE_CREDENTIALS_JSON) {
    const credentials = JSON.parse(String(process.env.GOOGLE_CREDENTIALS_JSON).trim());
    if (typeof credentials.private_key === 'string') {
      credentials.private_key = credentials.private_key.replace(/\\n/g, '\n');
    }
    const auth = new google.auth.GoogleAuth({ credentials, scopes });
    clienteDriveCache = google.drive({ version: 'v3', auth });
    return clienteDriveCache;
  }

  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    : path.join(__dirname, '../service-account.json');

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
        'Timeout al consultar Google Drive.'
      );
      if (Array.isArray(resp.data?.files)) todos.push(...resp.data.files);
      pageToken = resp.data?.nextPageToken || undefined;
    } while (pageToken);
    return todos;
  });
}

async function obtenerCarpetasPermitidas(drive, carpetaRaiz) {
  const ahora = Date.now();
  if (cacheSubcarpetas.ids && ahora < cacheSubcarpetas.expiraEn) {
    return cacheSubcarpetas.ids;
  }
  const escapada = carpetaRaiz.replace(/'/g, "\\'");
  const subcarpetas = await listarTodosLosArchivosDrive(
    drive,
    `'${escapada}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    'files(id)'
  );
  const ids = new Set([carpetaRaiz, ...subcarpetas.map((c) => c.id)].filter(Boolean));
  cacheSubcarpetas = { ids, expiraEn: ahora + 30000 };
  return ids;
}

function normalizarArchivosDrive(rawFiles) {
  return (rawFiles || []).map((f) => {
    if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId) {
      return {
        id: f.shortcutDetails.targetId,
        name: f.name,
        mimeType: f.shortcutDetails.targetMimeType || 'application/pdf',
      };
    }
    return { id: f.id, name: f.name, mimeType: f.mimeType };
  });
}

module.exports = {
  crearClienteDrive,
  ejecutarConLimiteDrive,
  listarTodosLosArchivosDrive,
  obtenerCarpetasPermitidas,
  normalizarArchivosDrive,
};