const express = require('express');
const { CARPETA_DRIVE_POR_DEFECTO: root } = require('../config/env');
const { crearClienteDrive, ejecutarConLimiteDrive, listarTodosLosArchivosDrive } = require('../services/drive');
const { exigirSesionEnBase, exigirRol, limitar } = require('../middleware/seguridad');
const { registrarAuditoria } = require('../services/auditoria');
const { exigir, leerPDF, max } = require('../services/archivos');
const folder = 'application/vnd.google-apps.folder';
const pdf = 'application/pdf';
const shortcut = 'application/vnd.google-apps.shortcut';
const valid = (id) => typeof id === 'string' && /^[\w-]{1,160}$/.test(id);
async function metadata(drive, id) {
  exigir(valid(id));
  const { data } = await drive.files.get(
    { fileId: id, fields: 'id,mimeType,parents,trashed,size,shortcutDetails', supportsAllDrives: true },
    { timeout: 12000 },
  );
  exigir(data?.id === id && data.trashed === false && data.parents?.length === 1, 403);
  return data;
}
async function carpeta(drive, id) {
  if (id === root) return;
  const f = await metadata(drive, id);
  exigir(f.mimeType === folder && f.parents[0] === root, 403);
}
async function autorizar(drive, id) {
  let f = await metadata(drive, id);
  await carpeta(drive, f.parents[0]);
  if (f.mimeType === shortcut) {
    f = await metadata(drive, f.shortcutDetails?.targetId);
    await carpeta(drive, f.parents[0]);
  }
  exigir(f.mimeType === pdf, 415);
  exigir(Number(f.size) > 0 && Number(f.size) <= max, 413);
  return f.id;
}
module.exports = function () {
  const r = express.Router();
  r.use(
    exigirSesionEnBase,
    exigirRol(['administrador', 'usuario']),
    limitar('drive', 240, (q) => q.sesion.uid),
  );
  r.use((req, res, next) => {
    exigir(valid(root), 503);
    next();
  });
  r.get(['/listar', '/pdfs'], async (req, res) => {
    const drive = crearClienteDrive();
    const id = req.query.folder || root;
    await ejecutarConLimiteDrive(() => carpeta(drive, id));
    const list = await listarTodosLosArchivosDrive(
      drive,
      "'" + id + "' in parents and trashed=false",
      'files(id,name,mimeType,shortcutDetails)',
    );
    const files = [];
    for (const item of list) {
      if (item.mimeType === pdf || (id === root && req.path === '/listar' && item.mimeType === folder))
        files.push({ id: item.id, name: item.name, mimeType: item.mimeType });
      if (item.mimeType === shortcut && item.shortcutDetails?.targetMimeType === pdf) {
        try {
          await ejecutarConLimiteDrive(() => autorizar(drive, item.id));
          files.push({ id: item.id, name: item.name, mimeType: pdf });
        } catch {
          await registrarAuditoria(req, 'DRIVE_ENLACE_OMITIDO', item.id);
        }
      }
    }
    await registrarAuditoria(req, 'DRIVE_LISTAR', id);
    res.json({ status: 'success', files });
  });
  r.get('/archivo/:id', async (req, res) => {
    const drive = crearClienteDrive();
    try {
      const result = await ejecutarConLimiteDrive(async () => {
        const id = await autorizar(drive, req.params.id);
        const { data } = await drive.files.get(
          { fileId: id, alt: 'media', supportsAllDrives: true },
          { responseType: 'stream', timeout: 20000 },
        );
        return { id, buf: await leerPDF(data) };
      });
      await registrarAuditoria(req, 'DRIVE_DESCARGA', result.id);
      res
        .set({
          'Content-Disposition': 'inline; filename="documento.pdf"',
          'X-Frame-Options': 'SAMEORIGIN',
          'Content-Security-Policy': "frame-ancestors 'self'",
        })
        .type('application/pdf')
        .send(result.buf);
    } catch (e) {
      await registrarAuditoria(req, 'DRIVE_RECHAZO');
      throw e;
    }
  });
  return r;
};
module.exports.autorizar = autorizar;
