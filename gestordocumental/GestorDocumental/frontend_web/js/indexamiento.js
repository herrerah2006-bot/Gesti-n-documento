window.actualizarListaDocumentos = function (documentosEntrantes) {
    if (typeof window.importarDocumentosDesdeDrive === "function") {
        return window.importarDocumentosDesdeDrive(documentosEntrantes);
    }
    return undefined;
};

if (typeof actualizarListaDocumentos === "function" && actualizarListaDocumentos !== window.actualizarListaDocumentos) {
    const actualizarListaDocumentosOriginal = actualizarListaDocumentos;
    window.actualizarListaDocumentos = function (...args) {
        return actualizarListaDocumentosOriginal.apply(this, args);
    };
}

function resolverUrlRelativaApi(baseUrl, ruta) {
    const limpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
    const base = String(baseUrl || "").trim().replace(/\/+$/, "");
    return base ? `${base}${limpia}` : limpia;
}

let promesaImportacionDriveActiva = null;
let firmaUltimoLoteDrive = "";
let tsUltimoLoteDrive = 0;

function construirFirmaLoteDrive(lista) {
    return lista
        .map((item) => {
            const id = String(item?.id || item?.fileId || "").trim();
            const nombre = String(item?.nombre || item?.name || "").trim().toLowerCase();
            const size = Number(item?.blob?.size || item?.size || 0);
            return `${id}|${nombre}|${size}`;
        })
        .sort()
        .join(";");
}

window.importarDocumentosDesdeDrive = async function (documentosEntrantes) {
    const lista = Array.isArray(documentosEntrantes)
        ? documentosEntrantes
        : (documentosEntrantes ? [documentosEntrantes] : []);
    if (!lista.length) return;

    const firma = construirFirmaLoteDrive(lista);
    const ahora = Date.now();
    if (firma && firma === firmaUltimoLoteDrive && ahora - tsUltimoLoteDrive < 1200) {
        return promesaImportacionDriveActiva;
    }
    if (promesaImportacionDriveActiva) {
        await promesaImportacionDriveActiva.catch(() => {});
    }

    firmaUltimoLoteDrive = firma;
    tsUltimoLoteDrive = ahora;

    const ejecutar = async () => {
        const token = typeof siguienteTokenCarga === "function" ? siguienteTokenCarga() : 0;
        const primer = String(lista[0]?.nombre || lista[0]?.name || "documento_drive.pdf").trim();
        window.iniciarCargaDocumento?.(
            lista.length > 1 ? `${lista.length} documentos (${primer})` : primer
        );

        const baseUrl = typeof obtenerUrlBaseApiIdx === "function" ? obtenerUrlBaseApiIdx() : "";
        const st = window.IndexamientoStorage || null;

        try {
            if (typeof agregarArchivosALaCola === "function") {
                await agregarArchivosALaCola(lista, async (item, u) => {
                    if (!item) return null;
                    if (typeof esTokenVigente === "function" && token && !esTokenVigente(token)) return null;

                    const nombre = String(item.nombre || item.name || "documento_drive.pdf").trim();
                    if (typeof permitirDocumentoReimportado === "function") {
                        permitirDocumentoReimportado(nombre);
                    }
                    const driveId = item.id || item.fileId || "";
                    let url = item.url || item.downloadUrl || item.webContentLink || "";
                    let pdfDataUrl = "";

                    if (item.blob instanceof Blob) {
                        await st?.guardarPdfCuartoUsuario?.(
                            new File([item.blob], nombre, { type: item.blob.type || "application/pdf" }),
                            u
                        );
                        if (
                            typeof MAX_PDF_BYTES_ESTADO === "number" &&
                            typeof archivoBlobADataUrl === "function" &&
                            item.blob.size <= MAX_PDF_BYTES_ESTADO
                        ) {
                            pdfDataUrl = await archivoBlobADataUrl(item.blob);
                        }
                        url = URL.createObjectURL(item.blob);
                    } else if (!url && driveId) {
                        url = resolverUrlRelativaApi(baseUrl, `/api/drive/archivo/${encodeURIComponent(driveId)}`);
                    }

                    return (url || pdfDataUrl)
                        ? {
                            nombre,
                            url,
                            pdfDataUrl: pdfDataUrl || undefined,
                            origen: "drive",
                            driveId: driveId || undefined
                        }
                        : null;
                });
            }
        } finally {
            await window.terminarCargaDocumento?.();
        }
    };

    promesaImportacionDriveActiva = ejecutar().finally(() => {
        promesaImportacionDriveActiva = null;
    });
    return promesaImportacionDriveActiva;
};

window.addEventListener("drive:documentos-importados", (e) => {
    const d = e?.detail?.documentos || e?.detail?.files || e?.detail;
    if (d) window.importarDocumentosDesdeDrive(d);
});

document.addEventListener("DOMContentLoaded", async () => {
    const st = window.IndexamientoStorage || null;
    let rehidratandoCuarto = false;

    const rehidratarSeguro = async (usuarioClave) => {
        if (rehidratandoCuarto || typeof cargarCuartoDeUsuario !== "function") return;
        if (typeof estadoIdx === "object" && estadoIdx.sincronizandoEstadoServidor) return;
        rehidratandoCuarto = true;
        try {
            await cargarCuartoDeUsuario(usuarioClave);
        } finally {
            rehidratandoCuarto = false;
        }
    };

    if (typeof inicializarAvatarInteractivo === "function") inicializarAvatarInteractivo();
    if (typeof configurarControlesColaDocumentos === "function") configurarControlesColaDocumentos();

    const usuarioInicial = typeof obtenerClaveUsuarioSiActual === "function"
        ? obtenerClaveUsuarioSiActual()
        : "";

    window.procesarEventosBorradoReportes?.();
    window.renderizarContadorSiCuarto?.(usuarioInicial);

    await rehidratarSeguro(usuarioInicial);
    if (typeof procesarColaEnviosPendientes === "function") await procesarColaEnviosPendientes();
    if (typeof enlazarEnvioIndexacion === "function") enlazarEnvioIndexacion();

    window.addEventListener("online", () => {
        if (typeof procesarColaEnviosPendientes === "function") procesarColaEnviosPendientes();
        if (typeof programarSincronizacionEstadoServidor === "function") programarSincronizacionEstadoServidor(200);
    });

    window.addEventListener("reportes:fila-eliminada", async (e) => {
        const d = e?.detail || {};
        if (typeof aplicarRestaSiSoloAlDueno === "function") {
            await aplicarRestaSiSoloAlDueno({
                idFila: d.idUnicoFila || d.filaId || d.idRegistro || "",
                autorIndexador: d.usuarioIndexo || d.usuario_indexo || "",
                cantidad: Math.max(1, parseInt(d.cantidad ?? 1, 10) || 1)
            });
        }
        if (typeof sincronizarContadorSiDesdeServidor === "function") {
            await sincronizarContadorSiDesdeServidor(obtenerClaveUsuarioSiActual(), { permitirBajar: true });
        }
    });

    window.addEventListener("reportes:limpieza-total", async (e) => {
        await window.limpiarTicketsSiPorLimpiezaTotal?.(e?.detail?.idsUnicosFila, e?.detail?.borradosPorUsuario);
        if (typeof sincronizarContadorSiDesdeServidor === "function") {
            await sincronizarContadorSiDesdeServidor(obtenerClaveUsuarioSiActual(), { permitirBajar: true });
        }
    });

    window.addEventListener("seguridad:sesion-actualizada", async () => {
        if (typeof inicializarAvatarInteractivo === "function") inicializarAvatarInteractivo();
        await rehidratarSeguro(obtenerClaveUsuarioSiActual());
    });

    if (typeof SELECTOR_CAMPOS_FORM === "string") {
        document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((el) => {
            if (!el.id || el.id === "fechaProceso") return;
            el.addEventListener("input", () => {
                const u = typeof obtenerClaveUsuarioSiActual === "function" ? obtenerClaveUsuarioSiActual() : "";
                if (st?.guardarBorradorInput) {
                    st.guardarBorradorInput(el.id, el.value, u);
                } else if (typeof guardarMemoriaIdx === "function") {
                    guardarMemoriaIdx(`borrador_${u}_${el.id}`, el.value);
                }
                if (typeof programarSincronizacionEstadoServidor === "function") {
                    programarSincronizacionEstadoServidor(500);
                }
            });
        });
    }

    document.getElementById("inputArchivoPdf")?.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return void (await window.terminarCargaDocumento?.());
        try {
            if (typeof agregarArchivosALaCola === "function") {
                await agregarArchivosALaCola(files, async (archivo, u) => {
                    if (typeof permitirDocumentoReimportado === "function") {
                        permitirDocumentoReimportado(archivo.name);
                    }
                    await st?.guardarPdfCuartoUsuario?.(archivo, u);
                    const dataUrl = (
                        typeof MAX_PDF_BYTES_ESTADO === "number" &&
                        typeof archivoBlobADataUrl === "function" &&
                        archivo.size <= MAX_PDF_BYTES_ESTADO
                    )
                        ? await archivoBlobADataUrl(archivo)
                        : "";
                    return {
                        nombre: archivo.name,
                        url: URL.createObjectURL(archivo),
                        pdfDataUrl: dataUrl || undefined,
                        origen: "local"
                    };
                });
            }
        } finally {
            await window.terminarCargaDocumento?.();
            e.target.value = "";
        }
    });

    const btnGuardar = document.getElementById("btnGuardar");
    btnGuardar?.addEventListener("click", async () => {
        if (typeof guardarMetadataEnServidor !== "function" || btnGuardar.disabled) return;
        btnGuardar.disabled = true;
        try {
            await guardarMetadataEnServidor();
        } finally {
            btnGuardar.disabled = false;
        }
    });

    document.getElementById("btnAnterior")?.addEventListener("click", () => {
        if (typeof estadoIdx === "object" && estadoIdx.paginaActual > 1) {
            estadoIdx.paginaActual--;
            if (typeof actualizarVisorPagina === "function") actualizarVisorPagina();
        }
    });

    document.getElementById("btnSiguiente")?.addEventListener("click", () => {
        if (typeof estadoIdx === "object" && estadoIdx.paginaActual < estadoIdx.totalPaginas) {
            estadoIdx.paginaActual++;
            if (typeof actualizarVisorPagina === "function") actualizarVisorPagina();
        }
    });

    const alVolverVisible = async () => {
        if (document.visibilityState === "hidden") return;
        if (typeof ponerFechaActualHoy === "function") ponerFechaActualHoy(false);
        const u = typeof obtenerClaveUsuarioSiActual === "function" ? obtenerClaveUsuarioSiActual() : "";
        await rehidratarSeguro(u);
        if (typeof procesarColaEnviosPendientes === "function") await procesarColaEnviosPendientes();
    };

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") alVolverVisible();
    });

    window.addEventListener("pageshow", (e) => {
        if (e.persisted) alVolverVisible();
    });

    window.addEventListener("pagehide", (e) => {
        const sesionOk = typeof exigirSesionIdx === "function" ? exigirSesionIdx() : true;
        if (
            sesionOk &&
            typeof estadoIdx === "object" &&
            !estadoIdx.sincronizandoEstadoServidor &&
            (
                estadoIdx.listaDeArchivos.length ||
                (typeof recolectarBorradorFormularioActual === "function" && Object.values(recolectarBorradorFormularioActual()).some(Boolean))
            )
        ) {
            const baseUrl = typeof obtenerUrlBaseApiIdx === "function" ? obtenerUrlBaseApiIdx() : "";
            const payload = typeof construirPayloadEstadoServidor === "function" ? construirPayloadEstadoServidor() : null;
            if (payload) {
                fetch(resolverUrlRelativaApi(baseUrl, "/api/indexamiento/estado"), {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    keepalive: true,
                    body: JSON.stringify(payload)
                }).catch(() => {});
            }
        }
        if (!e.persisted && typeof estadoIdx === "object" && Array.isArray(estadoIdx.listaDeArchivos)) {
            estadoIdx.listaDeArchivos.forEach((d) => {
                if (typeof revocarUrlSiEsBlob === "function") revocarUrlSiEsBlob(d?.url);
            });
        }
    });
});