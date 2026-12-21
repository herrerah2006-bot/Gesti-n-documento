const crypto = require('crypto');
const express = require('express');
const { conTimeout } = require('../config/db');
const { CARPETA_DRIVE_POR_DEFECTO, censurarValor } = require('../config/env');
const {
  crearClienteDrive,
  ejecutarConLimiteDrive,
  listarTodosLosArchivosDrive,
  obtenerCarpetasPermitidas,
  normalizarArchivosDrive,
} = require('../services/drive');
const { exigirSesionEnBase, exigirRol } = require('../middleware/seguridad');

function crearDriveRouter() {
  const router = express.Router();

  function exigirCarpeta(res) {
    if (!CARPETA_DRIVE_POR_DEFECTO) {
      res.status(500).json({ status: 'error', carpeta: censurarValor(), mensaje: 'Falta configurar DRIVE_FOLDER_ID en el servidor.' });
      return false;
    }
    return true;
  }

  router.get('/listar', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (_req, res) => {
    if (!exigirCarpeta(res)) return;
    try {
      const drive = crearClienteDrive();
      const folderId = CARPETA_DRIVE_POR_DEFECTO.replace(/'/g, "\\'");
      const raw = await listarTodosLosArchivosDrive(drive, `'${folderId}' in parents and trashed = false`, 'files(id, name, mimeType, shortcutDetails)');
      return res.status(200).json({ status: 'success', carpeta: censurarValor(), files: normalizarArchivosDrive(raw) });
    } catch (err) {
      console.error('❌ [GET /api/drive/listar]', err.message);
      return res.status(500).json({ status: 'error', carpeta: censurarValor(), mensaje: 'No se pudieron listar los elementos de Google Drive.' });
    }
  });

  router.get('/pdfs', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (_req, res) => {
    if (!exigirCarpeta(res)) return;
    try {
      const drive = crearClienteDrive();
      const folderId = CARPETA_DRIVE_POR_DEFECTO.replace(/'/g, "\\'");
      const raw = await listarTodosLosArchivosDrive(drive, `'${folderId}' in parents and trashed = false`, 'files(id, name, mimeType, shortcutDetails)');
      const files = normalizarArchivosDrive(raw).filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
      return res.status(200).json({ status: 'success', carpeta: censurarValor(), files });
    } catch (err) {
      console.error('❌ [GET /api/drive/pdfs]', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'No se pudieron obtener los PDFs.' });
    }
  });

  router.get('/archivo/:id', exigirSesionEnBase, exigirRol(['administrador', 'usuario']), async (req, res) => {
    if (!exigirCarpeta(res)) return;
    const fileId = String(req.params?.id || '').trim();
    if (!fileId) return res.status(400).json({ status: 'error', mensaje: 'Falta el ID del archivo.' });

    try {
      const drive = crearClienteDrive();
      const meta = await ejecutarConLimiteDrive(() =>
        conTimeout(drive.files.get({ fileId, fields: 'id, mimeType, parents, shortcutDetails', supportsAllDrives: true }), 12000)
      );

      const esShortcut = meta.data?.mimeType === 'application/vnd.google-apps.shortcut';
      const idDescarga = esShortcut && meta.data?.shortcutDetails?.targetId
        ? String(meta.data.shortcutDetails.targetId).trim()
        : fileId;

      const metaObjetivo = idDescarga !== fileId
        ? await ejecutarConLimiteDrive(() =>
            conTimeout(drive.files.get({ fileId: idDescarga, fields: 'id, mimeType, parents', supportsAllDrives: true }), 12000)
          )
        : meta;

      const padres = [
        ...(Array.isArray(meta.data?.parents) ? meta.data.parents : []),
        ...(Array.isArray(metaObjetivo.data?.parents) ? metaObjetivo.data.parents : []),
      ];

      const permitidas = await obtenerCarpetasPermitidas(drive, CARPETA_DRIVE_POR_DEFECTO);
      if (CARPETA_DRIVE_POR_DEFECTO) {
        permitidas.add(CARPETA_DRIVE_POR_DEFECTO);
      }

      const autorizado = padres.length === 0
        ? true
        : padres.some((p) => permitidas.has(p));

      if (!autorizado) {
        return res.status(403).json({ status: 'error', mensaje: 'Archivo fuera de la carpeta autorizada.' });
      }

      const mimeEfectivo = esShortcut
        ? (meta.data?.shortcutDetails?.targetMimeType || metaObjetivo.data?.mimeType)
        : meta.data?.mimeType;

      if (mimeEfectivo !== 'application/pdf') {
        return res.status(415).json({ status: 'error', mensaje: 'Solo se permite transmitir archivos PDF.' });
      }

      const streamResp = await ejecutarConLimiteDrive(() =>
        conTimeout(drive.files.get({ fileId: idDescarga, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' }), 15000)
      );

      const nombreSeguro = `documento_${crypto.randomBytes(3).toString('hex')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${nombreSeguro}"`);

      streamResp.data.on('error', (streamErr) => {
        console.error('❌ [GET /api/drive/archivo] Error en stream:', streamErr.message);
        if (!res.headersSent) res.status(500).json({ status: 'error', mensaje: 'Error al transmitir el PDF.' });
      });
      streamResp.data.pipe(res);
    } catch (err) {
      console.error('❌ [GET /api/drive/archivo]', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'No se pudo descargar el archivo PDF.' });
    }
  });

  return router;
}

module.exports = crearDriveRouter;