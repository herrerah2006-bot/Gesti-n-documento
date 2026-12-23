window.ReportesModales = (() => {
    const { extraerIdRegistro, extraerIdUnicoFila, listarClientes, actualizarCliente, crearCliente } = window.ReportesApi;
    const {
        CLAVE_HISTORIAL,
        CLAVE_RESPALDO_PDF,
        obtenerCandidatosBusqueda,
        buscarIdEnSiPorFila,
        buscarRespaldoLocalPorFila,
        buscarPdfEnIndexedDbEstricto,
        resolverUrlPdfDeRegistro
    } = window.ReportesRespaldos;

    const CLAVE_EVENTOS_BORRADO = "eventos_borrado_reportes";
    const almacenModalesMemoria = new Map();

    function escaparHtmlModal(valor) {
        return String(valor ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function esUrlSeguraModal(url) {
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

    function leerMemoriaModal(clave, defecto = null) {
        if (almacenModalesMemoria.has(clave)) {
            return almacenModalesMemoria.get(clave);
        }
        if (clave === CLAVE_HISTORIAL && Array.isArray(window.__HISTORIAL_BORRADOS__)) {
            return window.__HISTORIAL_BORRADOS__;
        }
        if (clave === CLAVE_RESPALDO_PDF && window.__RESPALDO_PDF_REPORTES__ && typeof window.__RESPALDO_PDF_REPORTES__ === "object") {
            return window.__RESPALDO_PDF_REPORTES__;
        }
        if (clave === CLAVE_EVENTOS_BORRADO && Array.isArray(window.__EVENTOS_BORRADO_REPORTES__)) {
            return window.__EVENTOS_BORRADO_REPORTES__;
        }
        return defecto;
    }

    function guardarMemoriaModal(clave, valor) {
        almacenModalesMemoria.set(clave, valor);
        if (clave === CLAVE_HISTORIAL) {
            window.__HISTORIAL_BORRADOS__ = valor;
        } else if (clave === CLAVE_RESPALDO_PDF) {
            window.__RESPALDO_PDF_REPORTES__ = valor;
        } else if (clave === CLAVE_EVENTOS_BORRADO) {
            window.__EVENTOS_BORRADO_REPORTES__ = valor;
        }
        return true;
    }

    let colaEdicion = [];
    let indiceColaEdicion = 0;
    let registroEnEdicion = null;
    let registroDetalleActual = null;
    let blobUrlActivoEditor = null;

    function liberarBlobEditor() {
        if (blobUrlActivoEditor) {
            try { URL.revokeObjectURL(blobUrlActivoEditor); } catch (_) {}
            blobUrlActivoEditor = null;
        }
    }

    function extraerCuartoDeRegistro(reg) {
        if (!reg || typeof reg !== "object") return "";
        return String(
            reg.cuarto ??
            reg.nroCuarto ??
            reg.nro_cuarto ??
            reg.sala ??
            reg.carpeta ??
            ""
        ).trim();
    }

    function registrarEventoRestauracionSi(reg, usuarioFallback = "") {
        const origen = reg?.datos?.datos || reg?.datos || reg || {};
        const usuario = String(
            origen.usuarioIndexo ||
            origen.usuario_indexo ||
            reg?.usuarioIndexo ||
            reg?.usuario ||
            usuarioFallback ||
            ""
        ).trim();
        const cuarto = extraerCuartoDeRegistro(origen) || extraerCuartoDeRegistro(reg);
        const idFila = extraerIdUnicoFila(origen) || String(origen.id || "").trim();

        const detalle = {
            id: `ev_restaurar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            tipo: "restaurar_borrado",
            idUnicoFila: idFila,
            usuario,
            usuarioIndexo: usuario,
            cuarto,
            cantidad: 1,
            procesadoEnIndexamiento: false,
            fecha: Date.now()
        };

        const actuales = leerMemoriaModal(CLAVE_EVENTOS_BORRADO, []);
        const lista = Array.isArray(actuales) ? [...actuales, detalle] : [detalle];
        guardarMemoriaModal(CLAVE_EVENTOS_BORRADO, lista);

        window.dispatchEvent(new CustomEvent("reportes:fila-restaurada", { detail: detalle }));
        return detalle;
    }

    function resolverUrlPdfConFallbackId(reg) {
        const directa = resolverUrlPdfDeRegistro(reg);
        if (directa && esUrlSeguraModal(directa)) return directa;
        const idMysql = extraerIdRegistro(reg) ?? reg?.id;
        if (idMysql !== null && idMysql !== undefined && String(idMysql).trim() !== "") {
            return `/api/reportes/${encodeURIComponent(idMysql)}/pdf`;
        }
        return "";
    }

    async function montarIframePdfSeguro(contenedor, urlPdf) {
        liberarBlobEditor();
        contenedor.innerHTML = "";
        let srcFinal = urlPdf;

        if (urlPdf.startsWith("/api/") || (urlPdf.startsWith("http") && !urlPdf.startsWith("blob:"))) {
            try {
                const resp = await fetch(urlPdf, { credentials: "include" });
                if (resp.ok && (resp.headers.get("content-type") || "").includes("pdf")) {
                    const blob = await resp.blob();
                    if (blob.size > 0) {
                        blobUrlActivoEditor = URL.createObjectURL(blob);
                        srcFinal = blobUrlActivoEditor;
                    }
                }
            } catch (_) {}
        }

        const iframe = document.createElement("iframe");
        iframe.src = srcFinal;
        iframe.className = "w-full h-full border-0 rounded bg-white";
        contenedor.appendChild(iframe);
    }

    async function refrescarPdfEstrictoEnEdicion(reg, btnRefrescar = null) {
        const visorPdf = document.getElementById("visorPdfEdicion");
        if (!visorPdf) return "";

        const textoPrevio = btnRefrescar ? btnRefrescar.textContent : "";
        if (btnRefrescar) {
            btnRefrescar.disabled = true;
            btnRefrescar.textContent = "Buscando...";
        }

        try {
            let urlPdf = resolverUrlPdfConFallbackId(reg);
            const { nombres } = obtenerCandidatosBusqueda(reg || {});
            if (!urlPdf && nombres.length > 0) {
                urlPdf = await buscarPdfEnIndexedDbEstricto(nombres);
            }
            if (urlPdf && esUrlSeguraModal(urlPdf)) {
                if (reg && typeof reg === "object") {
                    reg.pdfUrl = urlPdf;
                    reg.pdfDataUrl = urlPdf;
                }
                await montarIframePdfSeguro(visorPdf, urlPdf);
                return urlPdf;
            }
            await renderizarVisorPdf(reg);
            if (btnRefrescar) {
                alert(`⚠ No se encontró PDF respaldado para (${nombres.join(", ") || "este registro"}) en servidor, memoria ni IndexedDB.`);
            }
            return "";
        } finally {
            if (btnRefrescar) {
                btnRefrescar.disabled = false;
                btnRefrescar.textContent = textoPrevio || "Refrescar PDF";
            }
        }
    }

    function asegurarBotonRefrescarEnEditor() {
        const visorPdf = document.getElementById("visorPdfEdicion");
        if (!visorPdf) return null;

        let btn = document.getElementById("btnRefrescarPdfEdicion");
        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.id = "btnRefrescarPdfEdicion";
            btn.textContent = "Refrescar PDF";
            btn.className = "px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-semibold cursor-pointer transition-colors";
            btn.addEventListener("click", async (e) => {
                e.preventDefault();
                e.stopPropagation();
                await refrescarPdfEstrictoEnEdicion(registroEnEdicion, btn);
            });

            const headerModal = document.getElementById("modalEditarReporte")?.querySelector(".bg-slate-800");
            if (headerModal) {
                headerModal.appendChild(btn);
            } else if (visorPdf.parentElement) {
                const barra = document.createElement("div");
                barra.className = "w-full flex items-center justify-end mb-2";
                barra.appendChild(btn);
                visorPdf.parentElement.insertBefore(barra, visorPdf);
            }
        }
        return btn;
    }

    async function renderizarVisorPdf(reg) {
        const visorPdf = document.getElementById("visorPdfEdicion");
        if (!visorPdf) return;
        asegurarBotonRefrescarEnEditor();

        const urlPdf = resolverUrlPdfConFallbackId(reg);
        if (urlPdf && esUrlSeguraModal(urlPdf)) {
            await montarIframePdfSeguro(visorPdf, urlPdf);
        } else {
            const nombreArch = escaparHtmlModal(reg?.archivo || reg?.documentoOrigen || "Sin nombre");
            visorPdf.innerHTML = `
                <div class="h-full flex flex-col items-center justify-center p-4 text-center text-xs text-slate-600 bg-slate-50 rounded border border-dashed border-slate-300">
                    <p class="font-semibold text-slate-800 mb-1">PDF no adjunto en este registro</p>
                    <p>Archivo: <span class="font-medium">${nombreArch}</span></p>
                    <p class="mt-1 text-[11px] text-slate-500">Usa <strong>Refrescar PDF</strong> o revisa el botón <strong>Detalle</strong>.</p>
                </div>
            `;
        }
    }

    function cargarFormularioEdicion(item, textoCola = "", esUltimoDeCola = true) {
        registroEnEdicion = { ...item };
        const modalEditar = document.getElementById("modalEditarReporte");
        const subtituloCola = document.getElementById("subtituloColaEdicion");
        const btnSubmitEditar = document.getElementById("btnSubmitEditarReporte");
        const idResuelto = extraerIdRegistro(item);

        document.getElementById("editIdMysql").value = idResuelto !== null ? String(idResuelto) : "";
        document.getElementById("editRepFechaProceso").value = item.fechaProceso || "";
        document.getElementById("editRepFechaContrato").value = item.fechaContrato || "";
        document.getElementById("editRepDistribuidor").value = item.nroDistribuidor || "";
        document.getElementById("editRepFolio").value = item.nroContrato || "";
        document.getElementById("editRepCliente").value = item.nombreCliente || "";
        document.getElementById("editRepObservaciones").value = item.observaciones || "";

        renderizarVisorPdf(registroEnEdicion);

        if (textoCola) {
            subtituloCola.textContent = textoCola;
            subtituloCola.classList.remove("hidden");
            btnSubmitEditar.textContent = esUltimoDeCola ? "Guardar y finalizar" : "Guardar y siguiente";
        } else {
            subtituloCola.textContent = "";
            subtituloCola.classList.add("hidden");
            btnSubmitEditar.textContent = "Guardar Cambios";
        }

        modalEditar.classList.remove("hidden");
        modalEditar.classList.add("flex");
    }

    function abrirEdicionIndividual(item, puedeGestionarFilas) {
        if (!puedeGestionarFilas || !item) return;
        colaEdicion = [];
        indiceColaEdicion = 0;
        cargarFormularioEdicion(item, "", true);
    }

    function iniciarEdicionSecuencial(filas, puedeGestionarFilas) {
        if (!puedeGestionarFilas || !Array.isArray(filas) || filas.length === 0) return;
        colaEdicion = [...filas];
        indiceColaEdicion = 0;
        const actual = colaEdicion[0];
        cargarFormularioEdicion(
            actual,
            `Editando fila 1 de ${colaEdicion.length} (ID MySQL: ${extraerIdRegistro(actual) ?? "sin ID"})`,
            colaEdicion.length === 1
        );
    }

    function cerrarEdicion() {
        liberarBlobEditor();
        colaEdicion = [];
        indiceColaEdicion = 0;
        registroEnEdicion = null;
        const modalEditar = document.getElementById("modalEditarReporte");
        modalEditar.classList.add("hidden");
        modalEditar.classList.remove("flex");
    }

    async function forzarRefrescoEmergenciaDetalle(regBase, btnRefrescar, onSincronizar) {
        if (!regBase) return null;
        const textoOriginal = btnRefrescar ? btnRefrescar.textContent : "Refrescar";
        if (btnRefrescar) {
            btnRefrescar.disabled = true;
            btnRefrescar.textContent = "Forzando...";
        }

        try {
            let regForzado = { ...regBase };
            const matchLocal = buscarRespaldoLocalPorFila(regForzado);
            if (matchLocal) {
                regForzado = {
                    ...regForzado,
                    idUnicoFila: extraerIdUnicoFila(regForzado) || extraerIdUnicoFila(matchLocal) || "",
                    pdfUrl: regForzado.pdfUrl || matchLocal.pdfUrl || "",
                    pdfDataUrl: regForzado.pdfDataUrl || matchLocal.pdfDataUrl || "",
                    horaRegistro: regForzado.horaRegistro || matchLocal.horaRegistro || "",
                    usuarioIndexo: regForzado.usuarioIndexo || matchLocal.usuarioIndexo || ""
                };
            }

            try {
                const lista = await listarClientes();
                const idMysqlObj = extraerIdRegistro(regForzado);
                const idFilaObj = extraerIdUnicoFila(regForzado);
                const matchApi = lista.find((r) =>
                    (idMysqlObj !== null && String(extraerIdRegistro(r)) === String(idMysqlObj)) ||
                    (idFilaObj && extraerIdUnicoFila(r) === idFilaObj) ||
                    (regForzado.archivo && r.archivo && String(r.archivo).trim() === String(regForzado.archivo).trim()) ||
                    (regForzado.nroContrato && regForzado.nombreCliente &&
                        String(r.nroContrato || "").trim() === String(regForzado.nroContrato).trim() &&
                        String(r.nombreCliente || "").trim() === String(regForzado.nombreCliente).trim())
                );
                if (matchApi) {
                    regForzado = {
                        ...regForzado,
                        id: extraerIdRegistro(matchApi) ?? regForzado.id,
                        idUnicoFila: extraerIdUnicoFila(matchApi) || extraerIdUnicoFila(regForzado) || "",
                        archivo: matchApi.archivo ?? regForzado.archivo,
                        observaciones: matchApi.observaciones ?? matchApi.obsHojas ?? regForzado.observaciones,
                        nombreEmpresa: matchApi.nombreEmpresa ?? matchApi.nombre_empresa ?? regForzado.nombreEmpresa,
                        codigoEmpresa: matchApi.codigoEmpresa ?? matchApi.codigo_empresa ?? regForzado.codigoEmpresa,
                        areaEmpresa: matchApi.areaEmpresa ?? matchApi.area_empresa ?? regForzado.areaEmpresa,
                        usuarioIndexo: matchApi.usuarioIndexo ?? matchApi.usuario_indexo ?? regForzado.usuarioIndexo,
                        horaRegistro: matchApi.horaRegistro ?? matchApi.hora_registro ?? regForzado.horaRegistro,
                        pdfUrl: matchApi.pdfUrl ?? matchApi.pdf_url ?? regForzado.pdfUrl,
                        pdfDataUrl: matchApi.pdfDataUrl ?? matchApi.pdf_data_url ?? regForzado.pdfDataUrl
                    };
                }
            } catch (_) {}

            if (!extraerIdUnicoFila(regForzado)) {
                const idSi = buscarIdEnSiPorFila(regForzado);
                if (idSi) regForzado.idUnicoFila = idSi;
            }

            if (!extraerIdUnicoFila(regForzado) && confirm("El ID único no llegó desde el backend ni en respaldos. ¿Forzar un ID local de emergencia para este registro?")) {
                regForzado.idUnicoFila = `fila_emergencia_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const prevRespaldo = leerMemoriaModal(CLAVE_RESPALDO_PDF, {});
                const respaldo = prevRespaldo && typeof prevRespaldo === "object" ? { ...prevRespaldo } : {};
                const claveResp = String(regForzado.archivo || regForzado.idUnicoFila).trim().toLowerCase();
                if (claveResp) {
                    respaldo[claveResp] = {
                        ...(respaldo[claveResp] || {}),
                        idUnicoFila: regForzado.idUnicoFila,
                        archivo: regForzado.archivo || "",
                        usuarioIndexo: regForzado.usuarioIndexo || "",
                        horaRegistro: regForzado.horaRegistro || "",
                        actualizadoEn: Date.now()
                    };
                    guardarMemoriaModal(CLAVE_RESPALDO_PDF, respaldo);
                }
            }

            if (typeof onSincronizar === "function") onSincronizar(regForzado);
            registroDetalleActual = regForzado;
            return regForzado;
        } finally {
            if (btnRefrescar) {
                btnRefrescar.disabled = false;
                btnRefrescar.textContent = textoOriginal;
            }
        }
    }

    function pintarContenidoDetalle(reg, onSincronizar) {
        const contenidoDetalle = document.getElementById("contenidoDetalleRegistro");
        if (!contenidoDetalle || !reg) return;

        const usuarioIndexo = reg.usuarioIndexo && String(reg.usuarioIndexo).trim() ? String(reg.usuarioIndexo).trim() : "No registrado";
        const horaMostrar = reg.horaRegistro && String(reg.horaRegistro).trim() ? String(reg.horaRegistro).trim() : "No registrada";
        const idFilaUnico = extraerIdUnicoFila(reg) || "No asignado";
        const urlPdfRespaldo = resolverUrlPdfConFallbackId(reg);
        const enlaceSeguro = urlPdfRespaldo && esUrlSeguraModal(urlPdfRespaldo)
            ? `<a href="${escaparHtmlModal(urlPdfRespaldo)}" target="_blank" rel="noopener noreferrer" class="text-indigo-700 underline font-medium">Abrir PDF</a>`
            : `<span class="text-slate-600 font-medium">Sin PDF adjunto (respaldo de registro)</span>`;

        contenidoDetalle.innerHTML = `
            <div class="flex items-center justify-between gap-2 pb-1">
                <span class="text-[11px] text-slate-500">ID MySQL: <strong class="font-mono text-slate-700">${escaparHtmlModal(extraerIdRegistro(reg) ?? "-")}</strong></span>
                <button type="button" id="btnRefrescarDetalleRegistro"
                    class="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-semibold cursor-pointer transition-colors">
                    Refrescar
                </button>
            </div>
            <div class="p-2.5 rounded bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-indigo-900">Usuario que indexó:</span>
                <span class="font-bold text-indigo-800">${escaparHtmlModal(usuarioIndexo)}</span>
            </div>
            <div class="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-800">ID Único de Fila:</span>
                <span class="font-mono text-[11px] text-slate-700">${escaparHtmlModal(idFilaUnico)}</span>
            </div>
            <div class="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-800">Hora de corte / registro:</span>
                <span class="font-medium text-slate-700">${escaparHtmlModal(horaMostrar)}</span>
            </div>
            <div class="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-800">Respaldo PDF:</span>
                ${enlaceSeguro}
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
                <div><span class="font-semibold">Fecha Proceso:</span> ${escaparHtmlModal(reg.fechaProceso || "-")}</div>
                <div><span class="font-semibold">Fecha Contrato:</span> ${escaparHtmlModal(reg.fechaContrato || "-")}</div>
                <div><span class="font-semibold">No. Distribuidor:</span> ${escaparHtmlModal(reg.nroDistribuidor || "-")}</div>
                <div><span class="font-semibold">No. Folio:</span> ${escaparHtmlModal(reg.nroContrato || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Cliente:</span> ${escaparHtmlModal(reg.nombreCliente || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Nombre Empresa:</span> ${escaparHtmlModal(reg.nombreEmpresa || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Área Empresa:</span> ${escaparHtmlModal(reg.areaEmpresa || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Carpeta:</span> ${escaparHtmlModal(reg.carpeta || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Archivo:</span> ${escaparHtmlModal(reg.archivo || "-")}</div>
                <div class="col-span-2"><span class="font-semibold">Observaciones:</span> ${escaparHtmlModal(reg.observaciones || "-")}</div>
            </div>
        `;

        document.getElementById("btnRefrescarDetalleRegistro")?.addEventListener("click", async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const btn = e.currentTarget;
            const actualizado = await forzarRefrescoEmergenciaDetalle(registroDetalleActual, btn, onSincronizar);
            if (actualizado) pintarContenidoDetalle(actualizado, onSincronizar);
        });
    }

    function abrirDetalle(reg, onSincronizar) {
        const modalDetalle = document.getElementById("modalDetalleRegistro");
        if (!modalDetalle || !reg) return;
        registroDetalleActual = { ...reg };
        pintarContenidoDetalle(registroDetalleActual, onSincronizar);
        modalDetalle.classList.remove("hidden");
        modalDetalle.classList.add("flex");
    }

    function cerrarDetalle() {
        registroDetalleActual = null;
        const modalDetalle = document.getElementById("modalDetalleRegistro");
        modalDetalle?.classList.add("hidden");
        modalDetalle?.classList.remove("flex");
    }

    function renderizarHistorial(puedeGestionarFilas, onRecargar) {
        const cont = document.getElementById("listaHistorialReporte");
        if (!cont) return;
        const histRaw = leerMemoriaModal(CLAVE_HISTORIAL, []);
        const hist = Array.isArray(histRaw) ? histRaw : [];
        if (hist.length === 0) {
            cont.innerHTML = `<p class="text-center text-gray-500 py-6">No hay registros eliminados en el historial.</p>`;
            return;
        }
        cont.innerHTML = hist.map((item) => `
            <div class="border rounded p-2.5 bg-slate-50 flex items-center justify-between gap-2">
                <div>
                    <div class="font-bold text-slate-800">[${escaparHtmlModal(String(item.tipo || "").toUpperCase())}] ${escaparHtmlModal(item.detalle)}</div>
                    <div class="text-[10px] text-gray-500">Por: ${escaparHtmlModal(item.usuario)} (${escaparHtmlModal(item.rol)}) — ${escaparHtmlModal(item.fecha)}</div>
                </div>
                <button type="button" data-restaurar-id="${escaparHtmlModal(item.id)}"
                    class="btn-restaurar-hist px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold hover:bg-emerald-500 cursor-pointer shrink-0">
                    Restaurar
                </button>
            </div>
        `).join("");

        cont.querySelectorAll(".btn-restaurar-hist").forEach((btn) => {
            btn.addEventListener("click", async () => {
                if (!puedeGestionarFilas) return;
                const idHistorial = btn.getAttribute("data-restaurar-id");
                const listaActualRaw = leerMemoriaModal(CLAVE_HISTORIAL, []);
                const listaActual = Array.isArray(listaActualRaw) ? listaActualRaw : [];
                const entrada = listaActual.find((h) => String(h.id) === String(idHistorial));
                if (!entrada?.datos) {
                    alert("⚠ No se encontraron los datos del registro para restaurar.");
                    return;
                }
                const registros = entrada.tipo === "tabla" && Array.isArray(entrada.datos) ? entrada.datos : [entrada.datos];
                try {
                    for (const reg of registros) {
                        await crearCliente({
                            nroContrato: reg.nroContrato || "",
                            fechaProceso: reg.fechaProceso || "",
                            fechaContrato: reg.fechaContrato || "",
                            nroDistribuidor: reg.nroDistribuidor || "",
                            nombreCliente: reg.nombreCliente || "",
                            observaciones: reg.observaciones || "",
                            nombreEmpresa: reg.nombreEmpresa || "",
                            codigoEmpresa: reg.codigoEmpresa || "",
                            areaEmpresa: reg.areaEmpresa || "",
                            archivo: reg.archivo || "",
                            carpeta: reg.carpeta || "",
                            driveUrl: reg.driveUrl || "",
                            pdfUrl: reg.pdfUrl || "",
                            pdfDataUrl: reg.pdfDataUrl || "",
                            horaRegistro: reg.horaRegistro || "",
                            hora_registro: reg.horaRegistro || "",
                            usuarioIndexo: reg.usuarioIndexo || ""
                        });
                    }
                } catch (err) {
                    console.error("Error al restaurar registro en MySQL:", err);
                    alert(`⚠ No se pudo restaurar en MySQL: ${err.message}`);
                    return;
                }

                for (const reg of registros) {
                    registrarEventoRestauracionSi(reg, entrada.usuario || "");
                }

                window.dispatchEvent(new CustomEvent("reportes_restaurado", {
                    detail: {
                        cantidad: registros.length,
                        registros
                    }
                }));

                guardarMemoriaModal(CLAVE_HISTORIAL, listaActual.filter((h) => String(h.id) !== String(idHistorial)));
                renderizarHistorial(puedeGestionarFilas, onRecargar);
                if (typeof onRecargar === "function") await onRecargar();
                alert("✔ Registro restaurado en MySQL.");
            });
        });
    }

    function inicializarEventosModales({ puedeGestionarFilas, onGuardadoEdicion, onRecargar }) {
        document.getElementById("btnCerrarDetalleRegistro")?.addEventListener("click", cerrarDetalle);
        document.getElementById("btnAceptarDetalleRegistro")?.addEventListener("click", cerrarDetalle);
        document.getElementById("btnCerrarEditarReporte")?.addEventListener("click", cerrarEdicion);
        document.getElementById("btnCancelarEditarReporte")?.addEventListener("click", cerrarEdicion);

        document.getElementById("formEditarReporte")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (!puedeGestionarFilas) return;

            const base = registroEnEdicion || {};
            const idInput = document.getElementById("editIdMysql")?.value;
            const idMysql = extraerIdRegistro(base) ?? (idInput && String(idInput).trim() !== "" ? idInput : null);
            if (idMysql === null) {
                alert("⚠ Este registro no tiene ID en MySQL para actualizar.");
                return;
            }

            const nuevoFolio = document.getElementById("editRepFolio").value.trim();
            const nuevoCliente = document.getElementById("editRepCliente").value.trim();
            const payload = {
                ...base,
                id: idMysql,
                fechaProceso: document.getElementById("editRepFechaProceso").value.trim(),
                fechaContrato: document.getElementById("editRepFechaContrato").value.trim(),
                nroDistribuidor: document.getElementById("editRepDistribuidor").value.trim(),
                nroContrato: nuevoFolio,
                nombreCliente: nuevoCliente,
                observaciones: document.getElementById("editRepObservaciones").value.trim(),
                archivo: (nuevoFolio && nuevoCliente) ? `${nuevoFolio}_${nuevoCliente}.pdf` : (base.archivo || "")
            };

            try {
                await actualizarCliente(idMysql, payload);
            } catch (err) {
                console.error("Error al actualizar en MySQL:", err);
                alert(`⚠ No se pudo guardar en MySQL: ${err.message}`);
                return;
            }

            if (colaEdicion.length > 0 && indiceColaEdicion + 1 < colaEdicion.length) {
                indiceColaEdicion++;
                const siguiente = colaEdicion[indiceColaEdicion];
                cargarFormularioEdicion(
                    siguiente,
                    `Editando fila ${indiceColaEdicion + 1} de ${colaEdicion.length} (ID MySQL: ${extraerIdRegistro(siguiente) ?? "sin ID"})`,
                    indiceColaEdicion + 1 === colaEdicion.length
                );
            } else {
                cerrarEdicion();
                if (typeof onGuardadoEdicion === "function") await onGuardadoEdicion();
                alert("✔ Cambios guardados en MySQL.");
            }
        });

        const modalHist = document.getElementById("modalHistorialReporte");
        document.getElementById("btnHistorialReporte")?.addEventListener("click", () => {
            if (!puedeGestionarFilas || !modalHist) return;
            renderizarHistorial(puedeGestionarFilas, onRecargar);
            modalHist.classList.remove("hidden");
            modalHist.classList.add("flex");
        });
        document.getElementById("btnCerrarHistorialReporte")?.addEventListener("click", () => {
            modalHist?.classList.add("hidden");
            modalHist?.classList.remove("flex");
        });
    }

    return {
        abrirDetalle,
        abrirEdicionIndividual,
        iniciarEdicionSecuencial,
        inicializarEventosModales
    };
})();