window.ReportesExportacion = (() => {
    function parsearFechaIsoLocal(fechaIsoStr) {
        const partes = String(fechaIsoStr || "").trim().split("-");
        if (partes.length !== 3) return null;
        const anio = parseInt(partes[0], 10);
        const mes = parseInt(partes[1], 10) - 1;
        const dia = parseInt(partes[2], 10);
        if ([anio, mes, dia].some(Number.isNaN)) return null;
        return new Date(anio, mes, dia);
    }

    function obtenerConfiguracionDia(fechaIsoStr) {
        const fechaObj = parsearFechaIsoLocal(fechaIsoStr) || new Date();
        const diaSemana = fechaObj.getDay();
        const diaMes = fechaObj.getDate();
        const diaCarpeta = String(diaMes).padStart(2, "0");
        const esPeriodoDia20AFinMes = diaMes >= 20;

        const esTresCortes = (diaSemana === 2 || diaSemana === 4);
        const cantidadCortes = esTresCortes ? 3 : 2;

        const nombresDias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
        const nombreDia = nombresDias[diaSemana] || "Día";

        return {
            nombreDia,
            diaMes,
            diaCarpeta,
            cantidadCortes,
            esPeriodoDia20AFinMes
        };
    }

    function convertirHoraAMinutos(horaStr) {
        const txt = String(horaStr || "").trim();
        if (!txt) return null;

        const matchAmPm = txt.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
        if (!matchAmPm) return null;

        let horas = parseInt(matchAmPm[1], 10);
        const minutos = parseInt(matchAmPm[2], 10);
        const meridiano = (matchAmPm[4] || "").toLowerCase();

        if (Number.isNaN(horas) || Number.isNaN(minutos) || minutos < 0 || minutos > 59) {
            return null;
        }

        if (meridiano === "pm" && horas < 12) horas += 12;
        if (meridiano === "am" && horas === 12) horas = 0;
        if (horas < 0 || horas > 23) return null;

        return (horas * 60) + minutos;
    }

    function clasificarCorteRegistro(registro, cfgDia) {
        const min = typeof registro.horaMinutos === "number" && !Number.isNaN(registro.horaMinutos)
            ? registro.horaMinutos
            : 0;

        if (cfgDia.cantidadCortes === 3) {
            if (min < 12 * 60) {
                return { orden: 1, carpeta: "01_Corte_1_Manana", etiqueta: "Corte 1 (Mañana)" };
            }
            if (min < 15 * 60) {
                return { orden: 2, carpeta: "02_Corte_2_Mediodia", etiqueta: "Corte 2 (Mediodía)" };
            }
            return { orden: 3, carpeta: "03_Corte_3_Tarde", etiqueta: "Corte 3 (Tarde)" };
        }

        if (min < 12 * 60) {
            return { orden: 1, carpeta: "01_Corte_1_Manana", etiqueta: "Corte 1 (Mañana)" };
        }
        return { orden: 2, carpeta: "02_Corte_2_Tarde", etiqueta: "Corte 2 (Tarde)" };
    }

    function ordenarCronologicamente(lista) {
        return [...lista].sort((a, b) => {
            const minA = typeof a.horaMinutos === "number" && !Number.isNaN(a.horaMinutos) ? a.horaMinutos : 99999;
            const minB = typeof b.horaMinutos === "number" && !Number.isNaN(b.horaMinutos) ? b.horaMinutos : 99999;
            return minA - minB;
        });
    }

    function obtenerCorteActualVentana(cfgDia) {
        const ahora = new Date();
        const minActual = (ahora.getHours() * 60) + ahora.getMinutes();
        return clasificarCorteRegistro({ horaMinutos: minActual }, cfgDia);
    }

    function resolverHoraRegistro(r, loteLocal) {
        const folio = String(r.nroContrato || "").trim();
        const cliente = String(r.nombreCliente || "").trim();
        const arch = String(r.archivo || "").trim();

        const matchLote = loteLocal.find(item =>
            (arch && item.nombreArchivo === arch) ||
            (folio && cliente && item.nombreArchivo === `${folio}_${cliente}.pdf`)
        );

        return String(r.horaRegistro || r.hora_registro || matchLote?.horaRegistro || "").trim();
    }

    async function obtenerPdfBufferDesdeIndexedDb(nombrePdf) {
        if (!window.indexedDB || !nombrePdf) return null;
        try {
            const db = await new Promise((resolve, reject) => {
                const req = indexedDB.open("CuartosIndexamientoDB", 1);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });

            return await new Promise((resolve) => {
                const tx = db.transaction("pdfs_por_usuario", "readonly");
                const req = tx.objectStore("pdfs_por_usuario").get(`lote_reporte::${nombrePdf}`);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
        }
    }

    async function guardarArchivoEnCarpetaFs(dirHandle, nombreArchivo, blob) {
        const fileHandle = await dirHandle.getFileHandle(nombreArchivo, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
    }

    function construirHtmlExcel(registrosFecha) {
        let tablaHtml = `
            <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
            <head>
                <meta charset="utf-8">
                <style>
                    th { background-color: #1e293b; color: #ffffff; font-weight: bold; text-align: center; border: 1px solid #000; padding: 8px; }
                    td { border: 1px solid #cccccc; padding: 6px; vertical-align: middle; mso-data-placement: same-cell; white-space: normal; }
                </style>
            </head>
            <body>
                <table>
                    <thead>
                        <tr>
                            <th>Fecha de Proceso</th>
                            <th>Fecha de Contrato</th>
                            <th>No. de Distribuidor</th>
                            <th>No. de Contrato</th>
                            <th>Cliente</th>
                            <th>Observaciones</th>
                            <th>Carpeta</th>
                            <th>Archivo</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        registrosFecha.forEach(r => {
            const f = r.nroContrato || "";
            const c = r.nombreCliente || "";
            const arch = r.archivo || (f ? `${f}_${c}.pdf` : c);

            tablaHtml += `
                <tr>
                    <td style="text-align: center;">${r.fechaProceso || ""}</td>
                    <td style="text-align: center;">${r.fechaContrato || ""}</td>
                    <td style="text-align: center;">${r.nroDistribuidor || ""}</td>
                    <td style="text-align: center;">${f}</td>
                    <td>${c}</td>
                    <td>${r.observaciones || ""}</td>
                    <td>${r.nombreEmpresa || ""}</td>
                    <td>${arch}</td>
                </tr>
            `;
        });

        tablaHtml += `</tbody></table></body></html>`;
        return tablaHtml;
    }

    async function exportarPaqueteOrganizado(registrosOrdenados, cfgDia, nombreExcel, htmlExcel, tieneRangoManual, unirCortes) {
        const blobExcel = new Blob([htmlExcel], { type: "application/vnd.ms-excel;charset=utf-8;" });
        const nombreArchivoExcel = `${nombreExcel}.xls`;

        const puedeUsarCarpetaSistema = typeof window.showDirectoryPicker === "function";
        let carpetaDiaHandle = null;

        if (puedeUsarCarpetaSistema) {
            try {
                const raizHandle = await window.showDirectoryPicker({ mode: "readwrite" });
                carpetaDiaHandle = await raizHandle.getDirectoryHandle(cfgDia.diaCarpeta, { create: true });
            } catch (err) {
                if (err && err.name === "AbortError") {
                    return;
                }
                carpetaDiaHandle = null;
            }
        }

        const gruposPorCorte = new Map();
        registrosOrdenados.forEach((reg) => {
            const infoCorte = clasificarCorteRegistro(reg, cfgDia);
            if (!gruposPorCorte.has(infoCorte.carpeta)) {
                gruposPorCorte.set(infoCorte.carpeta, {
                    ...infoCorte,
                    items: []
                });
            }
            gruposPorCorte.get(infoCorte.carpeta).items.push(reg);
        });

        const cortesOrdenados = Array.from(gruposPorCorte.values()).sort((a, b) => a.orden - b.orden);

        if (carpetaDiaHandle) {
            await guardarArchivoEnCarpetaFs(carpetaDiaHandle, nombreArchivoExcel, blobExcel);

            for (const grupo of cortesOrdenados) {
                const subCarpetaCorte = unirCortes
                    ? carpetaDiaHandle
                    : await carpetaDiaHandle.getDirectoryHandle(grupo.carpeta, { create: true });

                for (const reg of grupo.items) {
                    const folio = String(reg.nroContrato || "").trim();
                    const cliente = String(reg.nombreCliente || "").trim();
                    const basePdf = reg.archivo
                        ? String(reg.archivo).trim()
                        : ((folio && cliente) ? `${folio}_${cliente}.pdf` : "");
                    if (!basePdf) continue;

                    const itemDb = await obtenerPdfBufferDesdeIndexedDb(basePdf);
                    if (itemDb && itemDb.buffer) {
                        const blobPdf = new Blob([itemDb.buffer], { type: itemDb.tipo || "application/pdf" });
                        const nombreFinalPdf = basePdf.toLowerCase().endsWith(".pdf") ? basePdf : `${basePdf}.pdf`;
                        await guardarArchivoEnCarpetaFs(subCarpetaCorte, nombreFinalPdf, blobPdf);
                    }
                }
            }

            const detalleOrigen = tieneRangoManual ? "rango horario buscado" : "corte del día";
            alert(`✔ Exportado en carpeta "${cfgDia.diaCarpeta}" por cortes en orden (${detalleOrigen}).`);
            return;
        }

        const urlExcel = URL.createObjectURL(blobExcel);
        const linkExcel = document.createElement("a");
        linkExcel.href = urlExcel;
        linkExcel.download = `${cfgDia.diaCarpeta}_${nombreArchivoExcel}`;
        document.body.appendChild(linkExcel);
        linkExcel.click();
        document.body.removeChild(linkExcel);
        setTimeout(() => URL.revokeObjectURL(urlExcel), 1500);

        for (const grupo of cortesOrdenados) {
            for (const reg of grupo.items) {
                const folio = String(reg.nroContrato || "").trim();
                const cliente = String(reg.nombreCliente || "").trim();
                const basePdf = reg.archivo
                    ? String(reg.archivo).trim()
                    : ((folio && cliente) ? `${folio}_${cliente}.pdf` : "");
                if (!basePdf) continue;

                const itemDb = await obtenerPdfBufferDesdeIndexedDb(basePdf);
                if (itemDb && itemDb.buffer) {
                    const blobPdf = new Blob([itemDb.buffer], { type: itemDb.tipo || "application/pdf" });
                    const urlPdf = URL.createObjectURL(blobPdf);
                    const linkPdf = document.createElement("a");
                    linkPdf.href = urlPdf;
                    const nombreLimpio = basePdf.toLowerCase().endsWith(".pdf") ? basePdf : `${basePdf}.pdf`;
                    linkPdf.download = unirCortes
                        ? `${cfgDia.diaCarpeta}_${nombreLimpio}`
                        : `${cfgDia.diaCarpeta}_${grupo.carpeta}_${nombreLimpio}`;
                    document.body.appendChild(linkPdf);
                    linkPdf.click();
                    document.body.removeChild(linkPdf);
                    setTimeout(() => URL.revokeObjectURL(urlPdf), 1500);
                }
            }
        }
    }

    return {
        obtenerConfiguracionDia,
        convertirHoraAMinutos,
        clasificarCorteRegistro,
        ordenarCronologicamente,
        obtenerCorteActualVentana,
        resolverHoraRegistro,
        construirHtmlExcel,
        exportarPaqueteOrganizado
    };
})();