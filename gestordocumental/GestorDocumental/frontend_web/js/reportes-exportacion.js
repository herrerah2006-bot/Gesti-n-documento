window.ReportesExportacion = (() => {
    function escaparHtmlExport(valor) {
        return String(valor ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function parsearFechaIsoLocal(fechaIsoStr) {
        const partes = String(fechaIsoStr || "").trim().split("-");
        if (partes.length !== 3) return null;
        const anio = parseInt(partes[0], 10);
        const mes = parseInt(partes[1], 10) - 1;
        const dia = parseInt(partes[2], 10);
        if ([anio, mes, dia].some(Number.isNaN)) return null;
        return new Date(anio, mes, dia);
    }

    function obtenerFechaCarpetaCompleta(fechaIsoStr) {
        const fechaObj = parsearFechaIsoLocal(fechaIsoStr) || new Date();
        const yyyy = fechaObj.getFullYear();
        const mm = String(fechaObj.getMonth() + 1).padStart(2, "0");
        const dd = String(fechaObj.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    }

    function obtenerConfiguracionDia(fechaIsoStr) {
        const fechaObj = parsearFechaIsoLocal(fechaIsoStr) || new Date();
        const diaSemana = fechaObj.getDay();
        const diaMes = fechaObj.getDate();
        const diaCarpeta = String(diaMes).padStart(2, "0");
        const fechaCompletaCarpeta = obtenerFechaCarpetaCompleta(fechaIsoStr);
        const esPeriodoDia20AFinMes = diaMes >= 20;

        const esTresCortes = (diaSemana === 2 || diaSemana === 4);
        const cantidadCortes = esTresCortes ? 3 : 2;

        const nombresDias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
        const nombreDia = nombresDias[diaSemana] || "Día";

        return {
            nombreDia,
            diaMes,
            diaCarpeta,
            fechaCompletaCarpeta,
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

        const matchLote = (Array.isArray(loteLocal) ? loteLocal : []).find((item) =>
            (arch && item.nombreArchivo === arch) ||
            (folio && cliente && item.nombreArchivo === `${folio}_${cliente}.pdf`)
        );

        return String(r.horaRegistro || r.hora_registro || matchLote?.horaRegistro || "").trim();
    }

    function obtenerNombrePdfLimpio(reg) {
        const folio = String(reg?.nroContrato || "").trim();
        const cliente = String(reg?.nombreCliente || "").trim();
        const basePdf = reg?.archivo
            ? String(reg.archivo).trim()
            : ((folio && cliente) ? `${folio}_${cliente}.pdf` : "");
        if (!basePdf) return "";
        return basePdf.toLowerCase().endsWith(".pdf") ? basePdf : `${basePdf}.pdf`;
    }

    function obtenerClaveUnicaPdfEnCorte(reg, nombreFinalPdf) {
        const idUnico = String(
            reg?.idUnicoFila ?? reg?.id_unico_fila ?? reg?.id ?? ""
        ).trim().toLowerCase();
        const nombreNorm = String(nombreFinalPdf || "").trim().toLowerCase();
        return idUnico ? `${idUnico}::${nombreNorm}` : nombreNorm;
    }

    async function obtenerPdfBufferDesdeIndexedDb(nombrePdf) {
        if (!window.indexedDB || !nombrePdf) return null;
        let db = null;
        try {
            db = await new Promise((resolve, reject) => {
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
        } finally {
            try { db?.close(); } catch (_) {}
        }
    }

    async function existeArchivoEnCarpetaFs(dirHandle, nombreArchivo) {
        try {
            await dirHandle.getFileHandle(nombreArchivo, { create: false });
            return true;
        } catch (err) {
            if (err && err.name === "NotFoundError") {
                return false;
            }
            return false;
        }
    }

    async function guardarArchivoEnCarpetaFs(dirHandle, nombreArchivo, blob, { omitirSiExiste = false } = {}) {
        if (omitirSiExiste && await existeArchivoEnCarpetaFs(dirHandle, nombreArchivo)) {
            return false;
        }
        const fileHandle = await dirHandle.getFileHandle(nombreArchivo, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        return true;
    }

    function construirFilaHtmlExcel(r) {
        const f = r.nroContrato ?? r.no_folio ?? r.folio ?? "";
        const c = r.nombreCliente ?? r.cliente_id ?? r.cliente ?? "";
        const carpeta = r.carpeta || r.nombreEmpresa || "";
        const arch = r.archivo || (f ? `${f}_${c}.pdf` : c);

        return `
            <tr>
                <td style="text-align: center;">${escaparHtmlExport(r.fechaProceso ?? r.fecha_proceso ?? "")}</td>
                <td style="text-align: center;">${escaparHtmlExport(r.fechaContrato ?? r.fecha_contrato ?? "")}</td>
                <td style="text-align: center;">${escaparHtmlExport(r.nroDistribuidor ?? r.distribuidor_id ?? r.distribuidor ?? "")}</td>
                <td style="text-align: center;">${escaparHtmlExport(f)}</td>
                <td>${escaparHtmlExport(c)}</td>
                <td>${escaparHtmlExport(r.observaciones ?? r.obsHojas ?? "")}</td>
                <td>${escaparHtmlExport(carpeta)}</td>
                <td>${escaparHtmlExport(arch)}</td>
            </tr>
        `;
    }

    function obtenerClaveFilaRegistro(reg) {
        const folio = String(reg?.nroContrato ?? reg?.no_folio ?? reg?.folio ?? "").trim().toLowerCase();
        const cliente = String(reg?.nombreCliente ?? reg?.cliente_id ?? reg?.cliente ?? "").trim().toLowerCase();
        const fechaProc = String(reg?.fechaProceso ?? reg?.fecha_proceso ?? "").trim().toLowerCase();
        return `${folio}||${cliente}||${fechaProc}`;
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

        registrosFecha.forEach((r) => {
            tablaHtml += construirFilaHtmlExcel(r);
        });

        tablaHtml += `</tbody></table></body></html>`;
        return tablaHtml;
    }

    function construirNombreExcelEstable(nombreExcel, cfgDia, cortesOrdenados, tieneRangoManual, unirCortes) {
        const fechaCarpeta = cfgDia.fechaCompletaCarpeta || obtenerFechaCarpetaCompleta();
        if (unirCortes) {
            return `reporte_diario_${fechaCarpeta}_CORTES_UNIDOS${cfgDia.esPeriodoDia20AFinMes ? "_cierre_20_fin_mes" : ""}`;
        }
        if (tieneRangoManual) {
            return nombreExcel;
        }
        if (cortesOrdenados.length === 1) {
            return `reporte_diario_${fechaCarpeta}_${cortesOrdenados[0].carpeta}`;
        }
        return nombreExcel;
    }

    async function agregarFilaAExcelExistenteFs(dirHandle, nombreArchivoExcel, registro) {
        const claveNueva = obtenerClaveFilaRegistro(registro);
        let htmlActual = "";

        try {
            const fileHandle = await dirHandle.getFileHandle(nombreArchivoExcel, { create: false });
            const archivo = await fileHandle.getFile();
            htmlActual = await archivo.text();
        } catch (err) {
            if (!err || err.name !== "NotFoundError") {
                throw err;
            }
        }

        if (!htmlActual.trim()) {
            const nuevoHtml = construirHtmlExcel([registro]);
            const blobNuevo = new Blob([nuevoHtml], { type: "application/vnd.ms-excel;charset=utf-8;" });
            await guardarArchivoEnCarpetaFs(dirHandle, nombreArchivoExcel, blobNuevo);
            return { agregado: true, duplicado: false };
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlActual, "text/html");
        const tbody = doc.querySelector("tbody");

        if (!tbody) {
            const nuevoHtml = construirHtmlExcel([registro]);
            const blobNuevo = new Blob([nuevoHtml], { type: "application/vnd.ms-excel;charset=utf-8;" });
            await guardarArchivoEnCarpetaFs(dirHandle, nombreArchivoExcel, blobNuevo);
            return { agregado: true, duplicado: false };
        }

        const filasExistentes = Array.from(tbody.querySelectorAll("tr"));
        const yaExiste = filasExistentes.some((tr) => {
            const celdas = Array.from(tr.querySelectorAll("td")).map((td) => td.textContent.trim().toLowerCase());
            const fechaProc = celdas[0] || "";
            const folio = celdas[3] || "";
            const cliente = celdas[4] || "";
            return `${folio}||${cliente}||${fechaProc}` === claveNueva;
        });

        if (yaExiste) {
            return { agregado: false, duplicado: true };
        }

        const f = registro.nroContrato ?? registro.no_folio ?? registro.folio ?? "";
        const c = registro.nombreCliente ?? registro.cliente_id ?? registro.cliente ?? "";
        const carpeta = registro.carpeta || registro.nombreEmpresa || "";
        const arch = registro.archivo || (f ? `${f}_${c}.pdf` : c);
        const valoresCelda = [
            { val: registro.fechaProceso ?? registro.fecha_proceso ?? "", centrar: true },
            { val: registro.fechaContrato ?? registro.fecha_contrato ?? "", centrar: true },
            { val: registro.nroDistribuidor ?? registro.distribuidor_id ?? registro.distribuidor ?? "", centrar: true },
            { val: f, centrar: true },
            { val: c, centrar: false },
            { val: registro.observaciones ?? registro.obsHojas ?? "", centrar: false },
            { val: carpeta, centrar: false },
            { val: arch, centrar: false }
        ];

        const nuevaTr = doc.createElement("tr");
        valoresCelda.forEach(({ val, centrar }) => {
            const td = doc.createElement("td");
            if (centrar) td.setAttribute("style", "text-align: center;");
            td.textContent = String(val ?? "");
            nuevaTr.appendChild(td);
        });
        tbody.appendChild(nuevaTr);

        const htmlFinal = "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
        const blobActualizado = new Blob([htmlFinal], { type: "application/vnd.ms-excel;charset=utf-8;" });
        await guardarArchivoEnCarpetaFs(dirHandle, nombreArchivoExcel, blobActualizado);
        return { agregado: true, duplicado: false };
    }

    async function exportarFilaAExcelExistente(registro, cfgDia, nombreExcelBase) {
        if (!registro) return;
        const fechaCarpeta = cfgDia?.fechaCompletaCarpeta || obtenerFechaCarpetaCompleta(registro.fechaProceso);
        const infoCorte = clasificarCorteRegistro(registro, cfgDia || obtenerConfiguracionDia(registro.fechaProceso));
        const nombreBase = nombreExcelBase || `reporte_diario_${fechaCarpeta}_${infoCorte.carpeta}`;
        const nombreArchivoExcel = `${nombreBase}.xls`;

        const puedeUsarCarpetaSistema = typeof window.showDirectoryPicker === "function";
        if (!puedeUsarCarpetaSistema) return;

        try {
            const raizHandle = await window.showDirectoryPicker({ mode: "readwrite" });
            let carpetaFechaHandle = null;
            let subCarpetaCorte = null;

            if (raizHandle.name === infoCorte.carpeta) {
                subCarpetaCorte = raizHandle;
                carpetaFechaHandle = raizHandle;
            } else if (raizHandle.name === fechaCarpeta) {
                carpetaFechaHandle = raizHandle;
                subCarpetaCorte = await carpetaFechaHandle.getDirectoryHandle(infoCorte.carpeta, { create: true });
            } else {
                carpetaFechaHandle = await raizHandle.getDirectoryHandle(fechaCarpeta, { create: true });
                subCarpetaCorte = await carpetaFechaHandle.getDirectoryHandle(infoCorte.carpeta, { create: true });
            }

            const resExcel = await agregarFilaAExcelExistenteFs(carpetaFechaHandle, nombreArchivoExcel, registro);

            const nombreFinalPdf = obtenerNombrePdfLimpio(registro);
            let pdfGuardado = false;
            if (nombreFinalPdf) {
                const itemDb = await obtenerPdfBufferDesdeIndexedDb(nombreFinalPdf);
                if (itemDb && itemDb.buffer) {
                    const blobPdf = new Blob([itemDb.buffer], { type: itemDb.tipo || "application/pdf" });
                    pdfGuardado = await guardarArchivoEnCarpetaFs(subCarpetaCorte, nombreFinalPdf, blobPdf, { omitirSiExiste: true });
                }
            }

            if (resExcel.duplicado && !pdfGuardado) {
                alert(`ℹ La fila y el PDF ya existían en "${nombreArchivoExcel}" y "${infoCorte.carpeta}". No se duplicaron.`);
            } else if (resExcel.duplicado) {
                alert(`ℹ La fila ya estaba en "${nombreArchivoExcel}" (no se duplicó). PDF verificado en "${infoCorte.carpeta}".`);
            } else {
                alert(`✔ Fila agregada a "${nombreArchivoExcel}" y PDF verificado en "${infoCorte.carpeta}".`);
            }
        } catch (err) {
            if (err && err.name === "AbortError") {
                return;
            }
            console.error("Error exportando fila al Excel existente:", err);
        }
    }

    async function guardarPdfsDeGrupoEnCarpeta(grupo, dirHandle, { omitirSiExiste = true } = {}) {
        if (!grupo) return;
        const pdfsVistosEnCorte = new Set();

        for (const reg of grupo.items) {
            const nombreFinalPdf = obtenerNombrePdfLimpio(reg);
            if (!nombreFinalPdf) continue;

            const claveUnica = obtenerClaveUnicaPdfEnCorte(reg, nombreFinalPdf);
            if (pdfsVistosEnCorte.has(claveUnica)) continue;
            pdfsVistosEnCorte.add(claveUnica);

            const itemDb = await obtenerPdfBufferDesdeIndexedDb(nombreFinalPdf);
            if (itemDb && itemDb.buffer) {
                const blobPdf = new Blob([itemDb.buffer], { type: itemDb.tipo || "application/pdf" });
                await guardarArchivoEnCarpetaFs(dirHandle, nombreFinalPdf, blobPdf, { omitirSiExiste });
            }
        }
    }

    async function exportarPaqueteOrganizado(registrosOrdenados, cfgDia, nombreExcel, htmlExcel, tieneRangoManual, unirCortes) {
        const fechaCarpeta = cfgDia.fechaCompletaCarpeta || obtenerFechaCarpetaCompleta();
        const blobExcel = new Blob([htmlExcel], { type: "application/vnd.ms-excel;charset=utf-8;" });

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
        const nombreBaseEstable = construirNombreExcelEstable(
            nombreExcel,
            cfgDia,
            cortesOrdenados,
            tieneRangoManual,
            unirCortes
        );
        const nombreArchivoExcel = `${nombreBaseEstable}.xls`;

        const puedeUsarCarpetaSistema = typeof window.showDirectoryPicker === "function";
        let carpetaFechaHandle = null;
        let carpetaCorteDirecta = null;

        if (puedeUsarCarpetaSistema) {
            try {
                const raizHandle = await window.showDirectoryPicker({ mode: "readwrite" });
                const corteCoincidente = cortesOrdenados.find((g) => g.carpeta === raizHandle.name);

                if (corteCoincidente && !unirCortes) {
                    carpetaCorteDirecta = {
                        carpeta: corteCoincidente.carpeta,
                        handle: raizHandle
                    };
                } else if (raizHandle.name === fechaCarpeta) {
                    carpetaFechaHandle = raizHandle;
                } else {
                    carpetaFechaHandle = await raizHandle.getDirectoryHandle(fechaCarpeta, { create: true });
                }
            } catch (err) {
                if (err && err.name === "AbortError") {
                    return;
                }
                carpetaFechaHandle = null;
                carpetaCorteDirecta = null;
            }
        }

        if (carpetaCorteDirecta) {
            const grupo = cortesOrdenados.find((g) => g.carpeta === carpetaCorteDirecta.carpeta);
            await guardarPdfsDeGrupoEnCarpeta(grupo, carpetaCorteDirecta.handle, { omitirSiExiste: true });
            alert(`✔ PDFs verificados en "${carpetaCorteDirecta.carpeta}" (los ya existentes no se duplicaron).`);
            return;
        }

        if (carpetaFechaHandle) {
            await guardarArchivoEnCarpetaFs(carpetaFechaHandle, nombreArchivoExcel, blobExcel);

            for (const grupo of cortesOrdenados) {
                const subCarpetaCorte = unirCortes
                    ? carpetaFechaHandle
                    : await carpetaFechaHandle.getDirectoryHandle(grupo.carpeta, { create: true });
                await guardarPdfsDeGrupoEnCarpeta(grupo, subCarpetaCorte, { omitirSiExiste: true });
            }

            const detalleOrigen = tieneRangoManual ? "rango horario buscado" : "corte del día";
            alert(`✔ Exportado en carpeta "${fechaCarpeta}" (${detalleOrigen}) y archivo "${nombreArchivoExcel}".`);
            return;
        }

        const urlExcel = URL.createObjectURL(blobExcel);
        const linkExcel = document.createElement("a");
        linkExcel.href = urlExcel;
        linkExcel.download = `${fechaCarpeta}_${nombreArchivoExcel}`;
        document.body.appendChild(linkExcel);
        linkExcel.click();
        document.body.removeChild(linkExcel);
        setTimeout(() => URL.revokeObjectURL(urlExcel), 1500);

        for (const grupo of cortesOrdenados) {
            const pdfsVistosEnCorte = new Set();
            for (const reg of grupo.items) {
                const nombreLimpio = obtenerNombrePdfLimpio(reg);
                if (!nombreLimpio) continue;

                const claveUnica = obtenerClaveUnicaPdfEnCorte(reg, nombreLimpio);
                if (pdfsVistosEnCorte.has(claveUnica)) continue;
                pdfsVistosEnCorte.add(claveUnica);

                const itemDb = await obtenerPdfBufferDesdeIndexedDb(nombreLimpio);
                if (itemDb && itemDb.buffer) {
                    const blobPdf = new Blob([itemDb.buffer], { type: itemDb.tipo || "application/pdf" });
                    const urlPdf = URL.createObjectURL(blobPdf);
                    const linkPdf = document.createElement("a");
                    linkPdf.href = urlPdf;
                    linkPdf.download = unirCortes
                        ? `${fechaCarpeta}_${nombreLimpio}`
                        : `${fechaCarpeta}_${grupo.carpeta}_${nombreLimpio}`;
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
        exportarFilaAExcelExistente,
        exportarPaqueteOrganizado
    };
})();