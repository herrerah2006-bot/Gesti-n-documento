const almacenPdfContratoMemoria = new Map();
const mapaPdfPorFolioMemoria = new Map();

function escaparHtmlPdf(valor) {
    return String(valor ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function esUrlPdfSegura(url) {
    const raw = String(url || "").trim();
    if (!raw) return false;
    if (raw.startsWith("/")) return true;
    if (raw.startsWith("blob:") || raw.startsWith("data:application/pdf")) return true;
    try {
        const parsed = new URL(raw, window.location.origin);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch (_) {
        return false;
    }
}

class GestorPdfContrato {
    static guardarPdfAlIndexar(nroContrato, nombreCliente, listaDeArchivos) {
        if (Array.isArray(listaDeArchivos) && listaDeArchivos.length > 0) {
            const idxActivo = typeof window.indiceDocumentoActivo === "number" &&
                window.indiceDocumentoActivo >= 0 &&
                window.indiceDocumentoActivo < listaDeArchivos.length
                ? window.indiceDocumentoActivo
                : 0;
            const docActual = listaDeArchivos[idxActivo] || listaDeArchivos[0];

            if (docActual && docActual.url && esUrlPdfSegura(docActual.url)) {
                const folioLimpio = nroContrato ? String(nroContrato).trim() : "S_N";
                const claveUnica = `pdf_contrato_${folioLimpio}`;
                const nombreReporte = `${folioLimpio} ${nombreCliente || "Cliente"}.pdf`;

                mapaPdfPorFolioMemoria.set(claveUnica, docActual.url);
                window.__PDF_CONTRATO_POR_FOLIO__ = Object.fromEntries(mapaPdfPorFolioMemoria.entries());

                almacenPdfContratoMemoria.set("pdf_para_reporte", docActual.url);
                almacenPdfContratoMemoria.set("nombre_archivo_reporte", nombreReporte);
                window.__PDF_REPORTE_ACTUAL__ = {
                    url: docActual.url,
                    nombreArchivo: nombreReporte
                };

                console.log("✔ PDF del contrato guardado correctamente para el folio:", folioLimpio);
            }
        }
    }

    static abrirVisorReporte(registros) {
        if (!Array.isArray(registros) || registros.length === 0) {
            alert("⚠ No hay registros indexados para generar el documento.");
            return;
        }

        const primerReg = registros[0];
        const folio = primerReg.nroContrato || "S/N";
        const cliente = primerReg.nombreCliente || "Cliente";
        const nombreArchivoFinal = `${folio} ${cliente}`;
        const claveFolio = `pdf_contrato_${String(folio).trim()}`;

        const pdfUrl =
            mapaPdfPorFolioMemoria.get(claveFolio) ||
            window.__PDF_CONTRATO_POR_FOLIO__?.[claveFolio] ||
            almacenPdfContratoMemoria.get("pdf_para_reporte") ||
            window.__PDF_REPORTE_ACTUAL__?.url ||
            primerReg.pdfUrl ||
            primerReg.pdfDataUrl ||
            "";

        const ventanaImpresion = window.open("", "_blank", "noopener,noreferrer");
        if (!ventanaImpresion) return;

        const tituloSeguro = escaparHtmlPdf(nombreArchivoFinal);
        const urlSegura = esUrlPdfSegura(pdfUrl) ? escaparHtmlPdf(`${pdfUrl}#toolbar=1`) : "";

        let html = '<!doctype html><html lang="es"><head><meta charset="utf-8">';
        html += `<title>${tituloSeguro}</title>`;
        html += "<style>";
        html += "body, html { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #525659; }";
        html += "#visor-pdf { width: 100%; height: 100%; border: none; }";
        html += ".barra-superior { position: absolute; top: 0; left: 0; right: 0; background: #1e293b; color: white; padding: 10px; font-family: Arial; font-size: 14px; display: flex; justify-content: space-between; align-items: center; z-index: 10; }";
        html += ".btn-guardar { background: #3b82f6; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-weight: bold; }";
        html += "</style></head><body>";

        if (urlSegura) {
            html += '<div class="barra-superior">';
            html += `<span><b>Documento:</b> ${tituloSeguro}</span>`;
            html += '<button type="button" class="btn-guardar" id="btnImprimirPdf">Imprimir / Guardar PDF</button>';
            html += "</div>";
            html += `<embed id="visor-pdf" src="${urlSegura}" type="application/pdf" />`;
        } else {
            html += '<div style="color: white; text-align: center; margin-top: 100px; font-family: Arial;">';
            html += "<h2>⚠ No se encontró el archivo PDF para este contrato</h2>";
            html += "<p>Por favor verifica que el documento haya sido importado e indexado correctamente.</p>";
            html += "</div>";
        }

        html += "</body></html>";
        ventanaImpresion.document.write(html);
        ventanaImpresion.document.close();

        const btnPrint = ventanaImpresion.document.getElementById("btnImprimirPdf");
        if (btnPrint) {
            btnPrint.addEventListener("click", () => ventanaImpresion.print());
        }
    }
}

window.GestorPdfContrato = GestorPdfContrato;