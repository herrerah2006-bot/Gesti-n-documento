const max = 8 * 1024 * 1024;
function exigir(ok, status = 400) {
  if (!ok) throw Object.assign(new Error('Valor no válido'), { status });
}
function validarPDF(buf) {
  exigir(buf.length <= max, 413);
  exigir(
    /^%PDF-(1\.[0-7]|2\.0)/.test(buf.subarray(0, 10).toString('ascii')) &&
      /%%EOF[\s\0]*$/.test(buf.subarray(-1024).toString('latin1')),
    415,
  );
  return buf;
}
function cola(body, anterior) {
  exigir(Array.isArray(body.cola) && body.cola.length <= 80);
  const prev = new Map((anterior.cola || []).map((doc) => [doc.nombre, doc]));
  const borrador = Object.create(null);
  for (const [key, v] of Object.entries(body.borrador || {})) {
    exigir(
      /^[\w-]{1,80}$/.test(key) &&
        !['__proto__', 'constructor', 'prototype'].includes(key) &&
        typeof v === 'string' &&
        v.length <= 4000,
    );
    borrador[key] = v;
  }
  let total = 0;
  const docs = body.cola.map((d) => {
    exigir(
      typeof d?.nombre === 'string' && d.nombre.length <= 255 && d.nombre.trim() && !/[\x00-\x1f]/.test(d.nombre),
    );
    const nombre = d.nombre.trim();
    const pdf = d.pdfDataUrl || prev.get(nombre)?.pdfDataUrl || '';
    if (pdf) {
      const header = 'data:application/pdf;base64,';
      exigir(typeof pdf === 'string' && pdf.startsWith(header), 415);
      const raw = pdf.slice(header.length);
      total += raw.length;
      exigir(total <= Math.ceil(max / 3) * 4, 413);
      const buf = Buffer.from(raw, 'base64');
      exigir(buf.toString('base64') === raw, 415);
      validarPDF(buf);
    }
    const driveId = String(d.driveId || '');
    exigir(!driveId || /^[\w-]{1,160}$/.test(driveId));
    return {
      nombre,
      driveId,
      origen: driveId ? 'drive' : 'local',
      url: driveId ? '/api/drive/archivo/' + driveId : '',
      pdfDataUrl: pdf,
    };
  });
  return {
    cola: docs,
    borrador,
    documentoActivo: String(body.documentoActivo || '').slice(0, 255),
    actualizadoEn: Date.now(),
  };
}
async function leerPDF(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    exigir(size <= max, 413);
    chunks.push(chunk);
  }
  return validarPDF(Buffer.concat(chunks));
}
module.exports = { max, exigir, validarPDF, cola, leerPDF };
