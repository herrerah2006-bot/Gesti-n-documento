const COLA_PENDIENTES_IDX = "cola_envios_pendientes_idx";
const ENVIOS_CONFIRMADOS_IDX = "envios_confirmados_idx";

function leerMapaPendientesIdx() {
    const raw = leerMemoriaIdx(COLA_PENDIENTES_IDX, {});
    return raw && typeof raw === "object" ? raw : {};
}

function guardarMapaPendientesIdx(mapa) {
    guardarMemoriaIdx(COLA_PENDIENTES_IDX, mapa);
}

function leerSetConfirmadosIdx() {
    const raw = leerMemoriaIdx(ENVIOS_CONFIRMADOS_IDX, []);
    return new Set(Array.isArray(raw) ? raw : []);
}

function marcarEnvioConfirmado(claveDedupe) {
    if (!claveDedupe) return;
    const set = leerSetConfirmadosIdx();
    set.add(String(claveDedupe));
    guardarMemoriaIdx(ENVIOS_CONFIRMADOS_IDX, Array.from(set));

    const mapa = leerMapaPendientesIdx();
    if (mapa[claveDedupe]) {
        delete mapa[claveDedupe];
        guardarMapaPendientesIdx(mapa);
    }
}

function encolarEnvioPendiente(ruta, payload, idUnico = "") {
    const clave = idUnico ? `${ruta}::${idUnico}` : `${ruta}::${payload?.archivo || ""}::${payload?.nroContrato || ""}`;
    const mapa = leerMapaPendientesIdx();
    mapa[clave] = {
        ruta,
        payload,
        idUnico,
        actualizadoEn: Date.now()
    };
    guardarMapaPendientesIdx(mapa);
    return clave;
}

async function enviarJsonConConfirmacion(ruta, payload, intentos = 2) {
    const baseUrl = obtenerUrlBaseApiIdx();
    const url = ruta.startsWith("http") ? ruta : `${baseUrl}${ruta.startsWith("/") ? "" : "/"}${ruta}`;
    let ultimoError = null;

    for (let i = 0; i < intentos; i++) {
        try {
            const resp = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify(payload)
            });

            const data = await resp.json().catch(() => ({}));
            if (resp.status === 401 || resp.status === 403) {
                throw new Error(`Sesión no autorizada (${resp.status})`);
            }
            if (!resp.ok || data?.status === "error" || data?.ok === false) {
                throw new Error(data?.mensaje || data?.error || `HTTP ${resp.status}`);
            }
            return data;
        } catch (err) {
            ultimoError = err;
            if (i < intentos - 1) await pausaBreve(350);
        }
    }
    throw ultimoError || new Error("No se pudo confirmar el envío con el servidor.");
}

async function prepararPdfParaViaje(doc, usuarioClave) {
    let url = doc?.pdfDataUrl || doc?.url || "";
    if ((!url || url.startsWith("blob:")) && doc?.nombre && st?.obtenerUrlPdfCuartoUsuario) {
        url = (await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave).catch(() => "")) || url;
    }
    if (!url || url.startsWith("data:application/pdf")) return url || "";
    try {
        const resp = await fetch(url, { credentials: "include" });
        const blob = await resp.blob();
        return blob?.size ? await archivoBlobADataUrl(blob) : (url.startsWith("blob:") ? "" : url);
    } catch (_) {
        return url.startsWith("blob:") ? "" : url;
    }
}

async function guardarMetadataEnServidor(nombreArchivoParam = "", usuarioIndexoParam = "", idUnicoFilaParam = "", datosExtra = null) {
    const nro = document.getElementById("nroContrato")?.value.trim() || datosExtra?.nroContrato || "";
    const cli = document.getElementById("nombreCliente")?.value.trim() || datosExtra?.nombreCliente || "";
    const docAct = obtenerDocumentoActivoEnPantalla();
    const archivo = nombreArchivoParam || estadoIdx.ultimoNombreArchivo || (nro && cli ? `${nro}_${cli}.pdf` : "") || docAct?.nombre || estadoIdx.listaDeArchivos[0]?.nombre || "Sin nombre";
    const usuario = String(usuarioIndexoParam || st?.obtenerUsuarioIndexadorActual?.() || obtenerClaveUsuarioSiActual() || "").trim();

    const data = {
        idUnicoFila: idUnicoFilaParam || datosExtra?.idUnicoFila || "",
        fechaProceso: document.getElementById("fechaProceso")?.value || datosExtra?.fechaProceso || obtenerFechaFormateada("iso"),
        fechaContrato: document.getElementById("fechaContrato")?.value || datosExtra?.fechaContrato || "",
        nroDistribuidor: document.getElementById("nroDistribuidor")?.value || datosExtra?.nroDistribuidor || "",
        nroContrato: nro,
        nombreCliente: cli,
        observaciones: document.getElementById("obsHojas")?.value.trim() || document.getElementById("observaciones")?.value.trim() || datosExtra?.observaciones || "",
        nombreEmpresa: document.getElementById("nombreEmpresa")?.value || datosExtra?.nombreEmpresa || "",
        codigoEmpresa: document.getElementById("codigoEmpresa")?.value || datosExtra?.codigoEmpresa || "",
        areaEmpresa: document.getElementById("areaEmpresa")?.value || datosExtra?.areaEmpresa || "",
        corte: datosExtra?.corte || st?.obtenerCorteActualEtiqueta?.() || "",
        documentoOrigen: datosExtra?.documentoOrigen || docAct?.nombre || "",
        archivo,
        usuarioIndexo: usuario,
        usuario_indexo: usuario
    };

    const claveDedupe = idUnicoFilaParam ? `/api/clientes::${idUnicoFilaParam}` : `/api/clientes::${archivo}::${nro}`;
    encolarEnvioPendiente("/api/clientes", data, idUnicoFilaParam || "");

    try {
        await enviarJsonConConfirmacion("/api/clientes", data);
        marcarEnvioConfirmado(claveDedupe);
        return true;
    } catch (err) {
        console.warn("[Indexamiento] Falló guardarMetadataEnServidor:", err?.message || err);
        return false;
    }
}

async function guardarControlTiemposEnServidor(fechaStr, corte) {
    const id = `${fechaStr}::${corte?.corte || ""}`;
    const payload = {
        idUnicoFila: id,
        fechaTurno: fechaStr,
        cantidad1: 1,
        horaInicio1: "10:00 a. m.",
        horaFin1: "11:30 a. m.",
        cantidad2: 1,
        horaInicio2: "11:00 a. m.",
        horaFin2: "17:00 p. m.",
        horasPorcentaje: "2:00",
        horasPorProceso: "6:00",
        totalHoras: "8:00",
        fechaCreacion: obtenerFechaFormateada("sql", new Date())
    };
    encolarEnvioPendiente("/api/control-tiempos", payload, id);
    try {
        await enviarJsonConConfirmacion("/api/control-tiempos", payload);
        marcarEnvioConfirmado(`/api/control-tiempos::${id}`);
        return true;
    } catch (_) {
        return false;
    }
}

function enlazarEnvioIndexacion() {
    let enCurso = false;
    const lock = new Set();
    const botones = [document.getElementById("btnIndexadoSuperior"), document.getElementById("btnIndexadoPanel")].filter(Boolean);
    const setBloqueo = (b) => botones.forEach((btn) => {
        btn.disabled = b;
        btn.setAttribute("aria-disabled", String(b));
        btn.classList.toggle("opacity-50", b);
        btn.classList.toggle("cursor-not-allowed", b);
    });

    botones.forEach((el) => el.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (enCurso || !estadoIdx.listaDeArchivos.length) {
            if (!estadoIdx.listaDeArchivos.length) alert("⚠ Error: No hay documentos pendientes en tu cuarto.");
            return;
        }
        const idxAct = obtenerIndiceDocumentoActivo();
        const doc = idxAct !== -1 ? estadoIdx.listaDeArchivos[idxAct] : null;
        if (!doc) return alert("⚠ Error: Debe seleccionar el documento que desea indexar en su cuarto.");

        ponerFechaActualHoy(false);
        const vals = ["fechaContrato", "nroDistribuidor", "nroContrato", "nombreCliente", "nombreEmpresa", "codigoEmpresa", "areaEmpresa"]
            .map((id) => document.getElementById(id)?.value.trim() || "");
        if (vals.some((v) => !v)) {
            return alert("⚠ Error: Todos los apartados y campos de la metadata deben estar llenos antes de indexar el contrato.");
        }

        const clave = `${normNombre(doc.nombre)}::${vals[2].toLowerCase()}`;
        if (lock.has(clave)) return;
        enCurso = true;
        lock.add(clave);
        setBloqueo(true);

        try {
            const idFila = generarIdUnicoFila();
            const nombreGenerado = `${vals[2]}_${vals[3]}.pdf`;
            estadoIdx.ultimoNombreArchivo = nombreGenerado;
            const usuarioIdx = st?.obtenerUsuarioIndexadorActual?.() || obtenerClaveUsuarioSiActual() || "";
            const usuarioClave = obtenerClaveUsuarioSiActual();
            const ahora = new Date();
            const fechaLatam = obtenerFechaFormateada("latam", ahora);
            const corteTag = st?.obtenerCorteActualEtiqueta?.() || "";

            await st?.guardarPdfLoteReporte?.(nombreGenerado, doc, usuarioClave);
            const pdfViajero = await prepararPdfParaViaje(doc, usuarioClave);

            const datos = {
                idUnicoFila: idFila,
                fechaProceso: document.getElementById("fechaProceso")?.value || obtenerFechaFormateada("iso"),
                fechaContrato: vals[0],
                nroDistribuidor: vals[1],
                nroContrato: vals[2],
                nombreCliente: vals[3],
                observaciones: document.getElementById("obsHojas")?.value.trim() || document.getElementById("observaciones")?.value.trim() || "",
                nombreEmpresa: vals[4],
                codigoEmpresa: vals[5],
                areaEmpresa: vals[6],
                corte: corteTag,
                archivo: nombreGenerado,
                documentoOrigen: doc.nombre || "",
                pdfUrl: pdfViajero,
                pdfDataUrl: pdfViajero,
                cuentaSi: 1,
                usuarioIndexo: usuarioIdx,
                usuario_indexo: usuarioIdx,
                fechaRegistro: ahora.toLocaleString(),
                horaRegistro: `${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`
            };

            const guardadoOk = await guardarMetadataEnServidor(nombreGenerado, usuarioIdx, idFila, datos);
            if (!guardadoOk) {
                alert("⚠ No se pudo guardar en MySQL. El documento se mantiene en tu cola para reintentar.");
                return;
            }

            if (typeof window.incrementarContadorSi === "function") {
                await window.incrementarContadorSi(usuarioIdx, 1, corteTag);
            } else {
                await fetch(`${obtenerUrlBaseApiIdx()}/api/usuarios/contador-si/sumar`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify({ usuario: usuarioIdx, cantidad: 1, idFila, corte: corteTag })
                }).catch(() => null);
            }

            window.registrarTicketSiFila?.(idFila, usuarioIdx, nombreGenerado);
            guardarRespaldoPdfEnDetalle([idFila, nombreGenerado, doc.nombre], pdfViajero, datos);
            st?.acumularDocumentoEnLoteReporte?.(datos, nombreGenerado, corteTag);
            await sincronizarContadorSiDesdeServidor(usuarioClave);

            const contratos = [...(leerMemoriaIdx("contratos_indexados", []) || []), datos];
            guardarMemoriaIdx("contratos_indexados", contratos);
            window.__CONTRATOS_INDEXADOS__ = contratos;

            const tiempos = [...(leerMemoriaIdx("control_tiempos", []) || [])];
            let hoy = tiempos.find((c) => c.fechaTurno?.includes(fechaLatam) && c.corte === corteTag);
            if (hoy) {
                hoy.totalContratos = (hoy.totalContratos || 0) + 1;
                hoy.cantidadFolios = hoy.totalContratos;
            } else {
                hoy = {
                    fechaTurno: `${fechaLatam} - ${corteTag}`,
                    corte: corteTag,
                    turno: corteTag.startsWith("AM") ? "AM" : "PM",
                    totalContratos: 1,
                    cantidadFolios: 1
                };
                tiempos.push(hoy);
            }
            guardarMemoriaIdx("control_tiempos", tiempos);

            marcarDocumentoComoIndexado(doc.nombre);
            const iReal = estadoIdx.listaDeArchivos.findIndex((d) => d === doc || d?.nombre === doc.nombre);
            if (iReal !== -1) estadoIdx.listaDeArchivos.splice(iReal, 1);
            revocarUrlSiEsBlob(doc.url);
            estadoIdx.listaDeArchivos = window.listaDeArchivos = filtrarDocumentosNoRetirados(estadoIdx.listaDeArchivos);
            st?.guardarListaArchivosSegura?.(estadoIdx.listaDeArchivos, usuarioClave);

            limpiarBorradorFormulario(usuarioClave);
            vaciarCamposFormularioEstricto();

            if (estadoIdx.listaDeArchivos.length) {
                estadoIdx.indiceDocumentoActivo = Math.max(0, Math.min(iReal !== -1 ? iReal : idxAct, estadoIdx.listaDeArchivos.length - 1));
                const sig = estadoIdx.listaDeArchivos[estadoIdx.indiceDocumentoActivo];
                st?.guardarDocumentoActivoEnCuarto?.(sig.nombre, usuarioClave);
                actualizarListaDocumentos();
                await sincronizarEstadoConServidorAhora();
                await mostrarEnVisor(sig);
            } else {
                estadoIdx.indiceDocumentoActivo = 0;
                if (st?.claveDocActivoUsuario) borrarMemoriaIdx(st.claveDocActivoUsuario(usuarioClave));
                actualizarListaDocumentos();
                await limpiarEstadoEnServidor();
                limpiarVisorCuartoVacio();
            }

            guardarControlTiemposEnServidor(fechaLatam, hoy).catch(() => {});
        } finally {
            lock.delete(clave);
            enCurso = false;
            setBloqueo(false);
        }
    }));
}