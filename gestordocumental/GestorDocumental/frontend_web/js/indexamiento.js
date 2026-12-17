let paginaActual = 1;
const totalPaginas = 6;
let listaDeArchivos = [];
let indiceDocumentoActivo = 0;
let ultimoNombreArchivo = "";
let contadorSiActual = 0;
let tokenCargaVisor = 0;
let timerSyncEstadoServidor = null;
let sincronizandoEstadoServidor = false;

const CLAVE_RESPALDO_PDF_REPORTES = "respaldo_pdf_reportes";
window.CLAVE_SI_POR_FILA = window.CLAVE_SI_POR_FILA || "si_por_fila";
const CLAVE_SI_POR_FILA_LOCAL = window.CLAVE_SI_POR_FILA;
const SELECTOR_CAMPOS_FORM = "#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']";
const MAX_PDF_BYTES_ESTADO = 8 * 1024 * 1024;
const st = window.IndexamientoStorage;
const almacenIndexamientoMemoria = new Map();
const documentosRetiradosEnSesion = new Set();
const documentosIndexadosEnSesion = new Set();

function normalizarNombreDocIdx(nombre) {
    return String(nombre || "").trim().toLowerCase();
}

function marcarDocumentoComoRetirado(nombreDoc) {
    const clave = normalizarNombreDocIdx(nombreDoc);
    if (clave) {
        documentosRetiradosEnSesion.add(clave);
    }
}

function marcarDocumentoComoIndexado(nombreDoc) {
    const clave = normalizarNombreDocIdx(nombreDoc);
    if (clave) {
        documentosIndexadosEnSesion.add(clave);
        documentosRetiradosEnSesion.add(clave);
    }
}

function esDocumentoBloqueadoPorIndexacion(nombreDoc) {
    const clave = normalizarNombreDocIdx(nombreDoc);
    if (!clave) return false;
    return documentosIndexadosEnSesion.has(clave) || documentosRetiradosEnSesion.has(clave);
}

function permitirDocumentoReimportado(nombreDoc) {
    const clave = normalizarNombreDocIdx(nombreDoc);
    if (clave) {
        documentosRetiradosEnSesion.delete(clave);
        documentosIndexadosEnSesion.delete(clave);
    }
}

function filtrarDocumentosNoRetirados(docs) {
    if (!Array.isArray(docs)) return [];
    return docs.filter((doc) => {
        if (!doc || !doc.nombre) return false;
        return !esDocumentoBloqueadoPorIndexacion(doc.nombre);
    });
}

function obtenerUrlBaseApiIdx() {
    if (typeof obtenerUrlBaseBackend === "function") {
        return String(obtenerUrlBaseBackend() || "").replace(/\/+$/, "");
    }
    if (window.CONFIG_API && window.CONFIG_API.BACKEND_URL) {
        return String(window.CONFIG_API.BACKEND_URL).replace(/\/+$/, "");
    }
    return "https://gesti-n-documento.onrender.com";
}

function leerMemoriaIdx(clave, defecto = null) {
    return almacenIndexamientoMemoria.has(clave) ? almacenIndexamientoMemoria.get(clave) : defecto;
}

function guardarMemoriaIdx(clave, valor) {
    almacenIndexamientoMemoria.set(clave, valor);
    return true;
}

function borrarMemoriaIdx(clave) {
    return almacenIndexamientoMemoria.delete(clave);
}

function archivoBlobADataUrl(blob) {
    return new Promise((resolve) => {
        if (!(blob instanceof Blob)) return resolve("");
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
    });
}

function obtenerSesionActivaIdx() {
    const seg = window.SeguridadCentral || window.seguridadCentral || null;
    if (seg) {
        if (typeof seg.obtenerSesion === "function") {
            const s = seg.obtenerSesion();
            if (s) return s;
        }
        if (seg.sesionActual) return seg.sesionActual;
        if (seg.sesion) return seg.sesion;
    }
    if (window.GestorPermisos && typeof window.GestorPermisos.obtenerSesion === "function") {
        const s = window.GestorPermisos.obtenerSesion();
        if (s) return s;
    }
    return window.sesionActivaServidor || window.__SESION_ACTIVA__ || null;
}

function normalizarClaveActorSi(actorRaw) {
    const limpio = String(actorRaw || "").trim();
    if (!limpio) return "";
    if (typeof window.resolverClaveCuartoParaActor === "function") {
        return String(window.resolverClaveCuartoParaActor(limpio) || limpio).trim();
    }
    return limpio;
}

function obtenerClaveUsuarioSiActual() {
    if (st && typeof st.obtenerClaveUsuarioActual === "function") {
        const claveSt = String(st.obtenerClaveUsuarioActual() || "").trim();
        if (claveSt) return claveSt;
    }
    const sesion = obtenerSesionActivaIdx();
    const usuarioSesion = String(
        sesion?.usuario || sesion?.usuario_cedula || sesion?.user || ""
    ).trim();
    if (usuarioSesion) return usuarioSesion;

    const headerUsuarioEl = document.getElementById("headerUsuarioTexto");
    const textoHeader = headerUsuarioEl?.textContent ? String(headerUsuarioEl.textContent).trim() : "";
    return textoHeader;
}

function recolectarBorradorFormularioActual() {
    const borrador = {};
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((input) => {
        if (!input.id || input.id === "fechaProceso") return;
        borrador[input.id] = String(input.value ?? "");
    });
    return borrador;
}

function vaciarCamposFormularioEstricto() {
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((input) => {
        if (!input.id || input.id === "fechaProceso") return;
        input.value = "";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    ponerFechaActualHoy(true);
}

function construirPayloadEstadoServidor() {
    const docActivo = obtenerDocumentoActivoEnPantalla();
    const colaSerializada = filtrarDocumentosNoRetirados(listaDeArchivos)
        .map((doc) => {
            const pdfData = typeof doc.pdfDataUrl === "string" && doc.pdfDataUrl.startsWith("data:application/pdf")
                ? doc.pdfDataUrl
                : (typeof doc.url === "string" && doc.url.startsWith("data:application/pdf") ? doc.url : "");
            return {
                nombre: String(doc.nombre).trim(),
                origen: String(doc.origen || (doc.driveId ? "drive" : "local")).trim(),
                driveId: doc.driveId ? String(doc.driveId).trim() : undefined,
                url: doc.url && !String(doc.url).startsWith("blob:") ? String(doc.url).trim() : "",
                pdfDataUrl: pdfData || undefined,
            };
        });

    const activoValido = docActivo && docActivo.nombre && !esDocumentoBloqueadoPorIndexacion(docActivo.nombre)
        ? String(docActivo.nombre).trim()
        : (colaSerializada[0]?.nombre || "");

    return {
        cola: colaSerializada,
        documentoActivo: activoValido,
        borrador: recolectarBorradorFormularioActual(),
    };
}

async function sincronizarEstadoConServidorAhora() {
    const baseUrl = obtenerUrlBaseApiIdx();
    if (!baseUrl) return null;

    try {
        sincronizandoEstadoServidor = true;
        const payload = construirPayloadEstadoServidor();
        const resp = await fetch(`${baseUrl}/api/indexamiento/estado`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(payload),
        });
        if (!resp.ok) return null;
        const data = await resp.json().catch(() => null);
        return data?.estado || null;
    } catch (_) {
        return null;
    } finally {
        sincronizandoEstadoServidor = false;
    }
}

function programarSincronizacionEstadoServidor(delayMs = 250) {
    if (timerSyncEstadoServidor) {
        clearTimeout(timerSyncEstadoServidor);
    }
    timerSyncEstadoServidor = setTimeout(() => {
        timerSyncEstadoServidor = null;
        sincronizarEstadoConServidorAhora();
    }, delayMs);
}

async function obtenerEstadoDesdeServidor() {
    const baseUrl = obtenerUrlBaseApiIdx();
    if (!baseUrl) return null;

    try {
        const resp = await fetch(`${baseUrl}/api/indexamiento/estado`, {
            method: "GET",
            credentials: "include",
        });
        if (!resp.ok) return null;
        const data = await resp.json().catch(() => null);
        return data?.estado || null;
    } catch (_) {
        return null;
    }
}

async function limpiarEstadoEnServidor() {
    if (timerSyncEstadoServidor) {
        clearTimeout(timerSyncEstadoServidor);
        timerSyncEstadoServidor = null;
    }
    const baseUrl = obtenerUrlBaseApiIdx();
    if (!baseUrl) return false;

    try {
        const resp = await fetch(`${baseUrl}/api/indexamiento/estado`, {
            method: "DELETE",
            credentials: "include",
        });
        return resp.ok;
    } catch (_) {
        return false;
    }
}

function aplicarValorContadorSiEnUi(usuarioClave, totalValor, { permitirBajar = true } = {}) {
    const entrante = Math.max(0, Number(totalValor) || 0);
    const seguro = permitirBajar ? entrante : Math.max(entrante, contadorSiActual, Number(window.contadorSiActual) || 0);
    const claveLimpia = String(usuarioClave || obtenerClaveUsuarioSiActual() || "").trim();
    const claveNormalizada = normalizarClaveActorSi(claveLimpia);

    contadorSiActual = seguro;
    window.contadorSiActual = seguro;

    if (claveLimpia) guardarContadorSiPorClave(claveLimpia, seguro);
    if (claveNormalizada && claveNormalizada !== claveLimpia) {
        guardarContadorSiPorClave(claveNormalizada, seguro);
    }

    const contadorSiEl = document.getElementById("contadorSi");
    if (contadorSiEl) {
        contadorSiEl.innerText = String(seguro);
    }
    if (typeof window.renderizarContadorSiCuarto === "function") {
        window.renderizarContadorSiCuarto(claveLimpia || claveNormalizada);
    }
}

async function sincronizarContadorSiDesdeServidor(usuarioClave = obtenerClaveUsuarioSiActual(), { permitirBajar = true } = {}) {
    const baseUrl = obtenerUrlBaseApiIdx();
    const usuarioLimpio = String(usuarioClave || "").trim();
    const claveObjetivo = normalizarClaveActorSi(usuarioLimpio).toLowerCase();
    if (!baseUrl || !claveObjetivo) return;

    try {
        const respUsuario = await fetch(
            `${baseUrl}/api/usuarios/contador-si?usuario=${encodeURIComponent(usuarioLimpio)}`,
            {
                method: "GET",
                credentials: "include",
            }
        );
        if (respUsuario.ok) {
            const dataUsuario = await respUsuario.json().catch(() => null);
            const rawContador = dataUsuario?.contador_si ?? dataUsuario?.contadorSi ?? dataUsuario?.usuario?.contador_si;
            if (rawContador !== undefined && rawContador !== null && Number.isFinite(Number(rawContador))) {
                aplicarValorContadorSiEnUi(usuarioLimpio, Number(rawContador), { permitirBajar });
                return;
            }
        }
    } catch (_) {}

    try {
        const resp = await fetch(`${baseUrl}/api/clientes?limit=500`, {
            method: "GET",
            credentials: "include",
        });
        if (!resp.ok) return;
        const registros = await resp.json().catch(() => null);
        if (!Array.isArray(registros)) return;

        const totalUsuario = registros.filter((fila) => {
            const autor = normalizarClaveActorSi(
                fila?.usuarioIndexo || fila?.usuario_indexo || ""
            ).toLowerCase();
            return autor && autor === claveObjetivo;
        }).length;

        aplicarValorContadorSiEnUi(usuarioLimpio, totalUsuario, { permitirBajar });
    } catch (_) {}
}

function leerContadorSiPorClave(claveUsuario) {
    if (!claveUsuario) return 0;
    if (typeof window.obtenerContadorSiCuarto === "function") {
        const val = Number(window.obtenerContadorSiCuarto(claveUsuario));
        return Number.isFinite(val) ? Math.max(0, val) : 0;
    }
    const raw = leerMemoriaIdx(`contador_si_cuarto_${claveUsuario}`, 0);
    const num = parseInt(raw ?? "0", 10);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function guardarContadorSiPorClave(claveUsuario, nuevoValor) {
    if (!claveUsuario) return;
    const seguro = Math.max(0, Number(nuevoValor) || 0);
    if (typeof window.guardarContadorSiCuarto === "function") {
        window.guardarContadorSiCuarto(seguro, claveUsuario);
        return;
    }
    guardarMemoriaIdx(`contador_si_cuarto_${claveUsuario}`, seguro);
}

function leerMapaSiFilasLocal() {
    if (typeof window.leerMapaSiPorFila === "function") {
        const mapa = window.leerMapaSiPorFila();
        return mapa && typeof mapa === "object" ? mapa : {};
    }
    const parsed = leerMemoriaIdx(CLAVE_SI_POR_FILA_LOCAL, {});
    return parsed && typeof parsed === "object" ? parsed : {};
}

function guardarMapaSiFilasLocal(mapa) {
    if (typeof window.guardarMapaSiPorFila === "function") {
        window.guardarMapaSiPorFila(mapa);
        return;
    }
    guardarMemoriaIdx(CLAVE_SI_POR_FILA_LOCAL, mapa && typeof mapa === "object" ? mapa : {});
}

function aplicarRestaSiSoloAlDueno({ idFila = "", autorIndexador = "", cantidad = 1 }) {
    const mapa = leerMapaSiFilasLocal();
    const ticket = idFila && mapa[idFila] ? mapa[idFila] : null;

    const autorEfectivo =
        autorIndexador ||
        ticket?.usuarioIndexo ||
        ticket?.usuario_indexo ||
        ticket?.usuarioClave ||
        "";

    const claveDueno = normalizarClaveActorSi(autorEfectivo);
    const claveActual = normalizarClaveActorSi(obtenerClaveUsuarioSiActual());

    if (!claveDueno || !claveActual || claveDueno !== claveActual) {
        if (idFila && ticket) {
            delete mapa[idFila];
            guardarMapaSiFilasLocal(mapa);
        }
        return false;
    }

    if (idFila && !ticket) {
        return false;
    }

    const qtySolicitada = Math.max(1, parseInt(cantidad ?? 1, 10) || 1);
    const qtyDisponible = ticket && ticket.cantidad != null
        ? Math.max(1, parseInt(ticket.cantidad, 10) || 1)
        : qtySolicitada;
    const descuento = Math.min(qtySolicitada, qtyDisponible);

    const actualContador = leerContadorSiPorClave(claveDueno);
    guardarContadorSiPorClave(claveDueno, actualContador - descuento);

    if (idFila && ticket) {
        delete mapa[idFila];
        guardarMapaSiFilasLocal(mapa);
    }

    if (typeof window.renderizarContadorSiCuarto === "function") {
        window.renderizarContadorSiCuarto(claveActual);
    }
    return true;
}

function siguienteTokenCarga() {
    tokenCargaVisor += 1;
    return tokenCargaVisor;
}

function esTokenVigente(token) {
    return token === tokenCargaVisor;
}

function pausaBreve(ms = 90) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function generarIdUnicoFila() {
    return `fila_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function obtenerFechaFormateada(formato = "iso", fechaRef = new Date()) {
    const anio = fechaRef.getFullYear();
    const mes = String(fechaRef.getMonth() + 1).padStart(2, "0");
    const dia = String(fechaRef.getDate()).padStart(2, "0");
    if (formato === "latam") return `${dia}/${mes}/${anio}`;
    if (formato === "sql") {
        const horas = String(fechaRef.getHours()).padStart(2, "0");
        const minutos = String(fechaRef.getMinutes()).padStart(2, "0");
        const segundos = String(fechaRef.getSeconds()).padStart(2, "0");
        return `${anio}-${mes}-${dia} ${horas}:${minutos}:${segundos}`;
    }
    return `${anio}-${mes}-${dia}`;
}

function ponerFechaActualHoy(forzarActualizacion = false) {
    const campo = document.getElementById("fechaProceso");
    if (!campo) return;

    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const dia = String(hoy.getDate()).padStart(2, "0");

    const valorHoy = campo.type === "date"
        ? `${anio}-${mes}-${dia}`
        : `${dia}/${mes}/${anio}`;

    if (forzarActualizacion || !campo.value || campo.readOnly) {
        campo.value = valorHoy;
    }
}

window.ponerFechaActualHoy = ponerFechaActualHoy;

function inicializarAvatarInteractivo() {
    const avatarEl = document.getElementById("headerInicialAvatar");
    if (!avatarEl) return;

    const usuarioTextoEl = document.getElementById("headerUsuarioTexto");
    const sesion = obtenerSesionActivaIdx();

    const nombreUsuario =
        (sesion && (sesion.user || sesion.usuario || sesion.nombre)) ||
        (usuarioTextoEl && usuarioTextoEl.textContent && usuarioTextoEl.textContent.trim()
            ? usuarioTextoEl.textContent.trim()
            : "");

    const inicial = nombreUsuario ? String(nombreUsuario).trim().charAt(0).toUpperCase() : "";
    const urlLogo = "https://tse2.mm.bing.net/th/id/OIP.IWp2V_gPBVBZ0mD1gQvPfgAAAA?r=0&rs=1&pid=ImgDetMain&o=7&rm=3";
    let mostrarLogo = false;

    avatarEl.style.display = "flex";
    avatarEl.style.alignItems = "center";
    avatarEl.style.justifyContent = "center";
    avatarEl.style.overflow = "hidden";
    avatarEl.style.position = "relative";

    function renderizar() {
        avatarEl.innerHTML = "";
        avatarEl.textContent = "";

        if (mostrarLogo) {
            const img = document.createElement("img");
            img.src = urlLogo;
            img.alt = "Logo";
            img.style.width = "16px";
            img.style.height = "16px";
            img.style.objectFit = "contain";
            img.style.display = "block";
            img.style.margin = "0 auto";
            img.style.flexShrink = "0";
            img.onerror = () => {
                img.remove();
                avatarEl.textContent = inicial;
            };
            avatarEl.appendChild(img);
            avatarEl.title = "Logo de la aplicación (rotación automática cada 5 s)";
        } else {
            const letra = document.createElement("span");
            letra.textContent = inicial;
            letra.style.lineHeight = "1";
            letra.style.display = "block";
            letra.style.margin = "0 auto";
            letra.style.flexShrink = "0";
            avatarEl.appendChild(letra);
            avatarEl.title = nombreUsuario
                ? `Inicial de ${nombreUsuario} (rotación automática cada 5 s)`
                : "Rotación automática cada 5 s";
        }
    }

    renderizar();

    if (avatarEl.dataset.avatarIntervalId) {
        clearInterval(Number(avatarEl.dataset.avatarIntervalId));
    }

    const intervalId = setInterval(() => {
        mostrarLogo = !mostrarLogo;
        renderizar();
    }, 5000);

    avatarEl.dataset.avatarIntervalId = String(intervalId);
}

function obtenerIndiceDocumentoActivo(docReferencia = null) {
    if (!Array.isArray(listaDeArchivos) || listaDeArchivos.length === 0) {
        indiceDocumentoActivo = 0;
        return -1;
    }

    if (docReferencia) {
        const idxRef = listaDeArchivos.findIndex(d =>
            d === docReferencia ||
            (docReferencia.nombre && d.nombre === docReferencia.nombre && d.url === docReferencia.url)
        );
        if (idxRef !== -1) {
            indiceDocumentoActivo = idxRef;
            return indiceDocumentoActivo;
        }
    }

    if (indiceDocumentoActivo < 0 || indiceDocumentoActivo >= listaDeArchivos.length) {
        indiceDocumentoActivo = 0;
    }
    return indiceDocumentoActivo;
}

function obtenerDocumentoActivoEnPantalla() {
    const idx = obtenerIndiceDocumentoActivo();
    if (idx === -1) return null;
    return listaDeArchivos[idx] || null;
}

function revocarUrlSiEsBlob(url) {
    if (typeof url === "string" && url.startsWith("blob:")) {
        try { URL.revokeObjectURL(url); } catch (_) {}
    }
}

async function prepararPdfParaViaje(doc, usuarioClave) {
    let urlOrigen = (doc && doc.pdfDataUrl)
        ? String(doc.pdfDataUrl)
        : ((doc && doc.url) ? String(doc.url) : "");

    if ((!urlOrigen || urlOrigen.startsWith("blob:")) && doc && doc.nombre && typeof st?.obtenerUrlPdfCuartoUsuario === "function") {
        try {
            const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (urlDb) urlOrigen = String(urlDb);
        } catch (_) {}
    }

    if (!urlOrigen) return "";
    if (urlOrigen.startsWith("data:application/pdf")) return urlOrigen;

    try {
        const resp = await fetch(urlOrigen, { credentials: "include" });
        const blob = await resp.blob();
        if (!blob || blob.size === 0) {
            return urlOrigen.startsWith("blob:") ? "" : urlOrigen;
        }
        return await archivoBlobADataUrl(blob);
    } catch (_) {
        return urlOrigen.startsWith("blob:") ? "" : urlOrigen;
    }
}

function guardarRespaldoPdfEnDetalle(clavesNombre, pdfPayload, metaRegistro = {}) {
    if (!pdfPayload) return;
    const prev = leerMemoriaIdx(CLAVE_RESPALDO_PDF_REPORTES, {});
    const mapa = prev && typeof prev === "object" ? { ...prev } : {};
    const listaClaves = Array.isArray(clavesNombre) ? clavesNombre : [clavesNombre];
    for (const claveRaw of listaClaves) {
        const clave = String(claveRaw || "").trim().toLowerCase();
        if (!clave) continue;
        mapa[clave] = {
            idUnicoFila: metaRegistro.idUnicoFila || "",
            pdfUrl: pdfPayload,
            pdfDataUrl: pdfPayload,
            archivo: metaRegistro.archivo || claveRaw,
            documentoOrigen: metaRegistro.documentoOrigen || "",
            horaRegistro: metaRegistro.horaRegistro || "",
            usuarioIndexo: metaRegistro.usuarioIndexo || "",
            actualizadoEn: Date.now()
        };
    }
    guardarMemoriaIdx(CLAVE_RESPALDO_PDF_REPORTES, mapa);
    window.__RESPALDO_PDF_REPORTES__ = mapa;
}

function configurarControlesColaDocumentos() {
    const contenedorLista = document.getElementById("listaDocumentos");
    if (!contenedorLista) return;

    contenedorLista.classList.remove("max-h-28");
    contenedorLista.classList.add("max-h-44", "overflow-y-auto", "pr-1", "space-y-1.5");

    const cajaDocumentos = contenedorLista.parentElement;
    if (!cajaDocumentos) return;

    if (!cajaDocumentos.querySelector(".cola-docs-header")) {
        const tituloOriginal = cajaDocumentos.querySelector("p");
        const barraCabecera = document.createElement("div");
        barraCabecera.className = "cola-docs-header flex items-center justify-between gap-2 mb-1.5";

        const spanTitulo = document.createElement("span");
        spanTitulo.className = "font-bold text-[11px] text-slate-100";
        spanTitulo.textContent = tituloOriginal ? tituloOriginal.textContent : "Documentos";

        const btnLimpiarCola = document.createElement("button");
        btnLimpiarCola.id = "btnBorrarColaDocumentos";
        btnLimpiarCola.type = "button";
        btnLimpiarCola.textContent = "Borrar cola";
        btnLimpiarCola.className = "px-2 py-0.5 bg-slate-700 hover:bg-blue-600 text-slate-100 hover:text-white border border-slate-600 rounded text-[10px] font-semibold cursor-pointer shrink-0 transition-colors";
        btnLimpiarCola.addEventListener("click", borrarTodaLaColaDocumentos);

        barraCabecera.appendChild(spanTitulo);
        barraCabecera.appendChild(btnLimpiarCola);

        if (tituloOriginal) {
            tituloOriginal.replaceWith(barraCabecera);
        } else {
            cajaDocumentos.prepend(barraCabecera);
        }
    }
}

async function borrarTodaLaColaDocumentos() {
    if (!Array.isArray(listaDeArchivos) || listaDeArchivos.length === 0) {
        alert("No hay documentos en la cola para borrar.");
        return;
    }

    if (!confirm(`¿Borrar todos los documentos de la cola (${listaDeArchivos.length})?`)) {
        return;
    }

    listaDeArchivos.forEach(doc => {
        if (doc && doc.nombre) marcarDocumentoComoRetirado(doc.nombre);
        if (doc && doc.url) revocarUrlSiEsBlob(doc.url);
    });

    listaDeArchivos.length = 0;
    window.listaDeArchivos = listaDeArchivos;
    indiceDocumentoActivo = 0;

    const usuarioClaveActual = obtenerClaveUsuarioSiActual();
    if (st && typeof st.guardarListaArchivosSegura === "function") {
        st.guardarListaArchivosSegura([], usuarioClaveActual);
    }
    if (st && typeof st.claveDocActivoUsuario === "function") {
        borrarMemoriaIdx(st.claveDocActivoUsuario(usuarioClaveActual));
    }

    await limpiarEstadoEnServidor();
    actualizarListaDocumentos();
    limpiarVisorCuartoVacio();
}

async function eliminarDocumentoDeCola(indice) {
    if (!Array.isArray(listaDeArchivos) || indice < 0 || indice >= listaDeArchivos.length) {
        return;
    }

    const docEliminado = listaDeArchivos[indice];
    const eraActivo = indice === indiceDocumentoActivo;

    if (docEliminado && docEliminado.nombre) {
        marcarDocumentoComoRetirado(docEliminado.nombre);
    }

    listaDeArchivos.splice(indice, 1);
    if (docEliminado && docEliminado.url) {
        revocarUrlSiEsBlob(docEliminado.url);
    }

    window.listaDeArchivos = filtrarDocumentosNoRetirados(listaDeArchivos);
    listaDeArchivos = window.listaDeArchivos;

    const usuarioClaveActual = obtenerClaveUsuarioSiActual();
    if (st && typeof st.guardarListaArchivosSegura === "function") {
        st.guardarListaArchivosSegura(listaDeArchivos, usuarioClaveActual);
    }

    if (listaDeArchivos.length === 0) {
        indiceDocumentoActivo = 0;
        if (st && typeof st.claveDocActivoUsuario === "function") {
            borrarMemoriaIdx(st.claveDocActivoUsuario(usuarioClaveActual));
        }
        await limpiarEstadoEnServidor();
        actualizarListaDocumentos();
        limpiarVisorCuartoVacio();
        return;
    }

    if (indice < indiceDocumentoActivo) {
        indiceDocumentoActivo--;
    } else if (indiceDocumentoActivo >= listaDeArchivos.length) {
        indiceDocumentoActivo = listaDeArchivos.length - 1;
    }

    const docSiguiente = listaDeArchivos[indiceDocumentoActivo] || listaDeArchivos[0];
    if (st && typeof st.guardarDocumentoActivoEnCuarto === "function") {
        st.guardarDocumentoActivoEnCuarto(docSiguiente.nombre, usuarioClaveActual);
    }
    actualizarListaDocumentos();
    await sincronizarEstadoConServidorAhora();

    if (eraActivo || !document.getElementById("nombreDocumentoVisor")?.innerText) {
        await mostrarEnVisor(docSiguiente);
    }
}

async function cargarCuartoDeUsuario(usuarioClave = obtenerClaveUsuarioSiActual()) {
    inicializarAvatarInteractivo();
    configurarControlesColaDocumentos();
    if (typeof window.procesarEventosBorradoReportes === "function") {
        window.procesarEventosBorradoReportes();
    }

    const estadoServidor = await obtenerEstadoDesdeServidor();
    const baseUrl = obtenerUrlBaseApiIdx();

    const archivosGuardados = st && typeof st.obtenerListaArchivosSegura === "function"
        ? st.obtenerListaArchivosSegura(usuarioClave)
        : leerMemoriaIdx(
            st && typeof st.claveSesionArchivos === "function"
                ? st.claveSesionArchivos(usuarioClave)
                : `archivos_${usuarioClave}`,
            []
        );

    let candidatosCola = Array.isArray(archivosGuardados) ? [...archivosGuardados] : [];

    if (estadoServidor && Array.isArray(estadoServidor.cola)) {
        const colaSrvFiltrada = filtrarDocumentosNoRetirados(estadoServidor.cola);
        const mapaLocalPorNombre = new Map(
            filtrarDocumentosNoRetirados(candidatosCola).map((d) => [String(d?.nombre || "").trim(), d])
        );

        if (colaSrvFiltrada.length > 0) {
            candidatosCola = colaSrvFiltrada.map((itemSrv) => {
                const nombre = String(itemSrv?.nombre || "").trim();
                const local = mapaLocalPorNombre.get(nombre) || {};
                const pdfSrv = typeof itemSrv.pdfDataUrl === "string" && itemSrv.pdfDataUrl.startsWith("data:application/pdf")
                    ? itemSrv.pdfDataUrl
                    : "";
                let urlResuelta = pdfSrv || (local.url && !String(local.url).startsWith("blob:") ? local.url : "") || itemSrv.url || "";
                if (!urlResuelta && itemSrv.driveId) {
                    urlResuelta = `${baseUrl}/api/drive/archivo/${encodeURIComponent(itemSrv.driveId)}`;
                }
                return {
                    ...local,
                    nombre,
                    origen: itemSrv.origen || local.origen || "local",
                    driveId: itemSrv.driveId || local.driveId,
                    pdfDataUrl: pdfSrv || local.pdfDataUrl || undefined,
                    url: urlResuelta,
                };
            });
        } else if (estadoServidor.cola.length === 0) {
            candidatosCola = [];
        }
    }

    listaDeArchivos = filtrarDocumentosNoRetirados(candidatosCola);

    for (let i = 0; i < listaDeArchivos.length; i++) {
        const doc = listaDeArchivos[i];
        if (!doc.url || doc.url.startsWith("blob:")) {
            const urlDb = st && typeof st.obtenerUrlPdfCuartoUsuario === "function"
                ? await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave)
                : "";
            if (urlDb) {
                listaDeArchivos[i] = { ...doc, url: urlDb };
            } else if (doc.pdfDataUrl) {
                listaDeArchivos[i] = { ...doc, url: doc.pdfDataUrl };
            }
        }
    }

    window.listaDeArchivos = listaDeArchivos;
    if (st && typeof st.guardarListaArchivosSegura === "function") {
        st.guardarListaArchivosSegura(listaDeArchivos, usuarioClave);
    }

    const borradorServidor =
        estadoServidor && estadoServidor.borrador && typeof estadoServidor.borrador === "object"
            ? estadoServidor.borrador
            : {};

    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        const valorLocal = st && typeof st.obtenerBorradorInput === "function"
            ? st.obtenerBorradorInput(input.id, usuarioClave)
            : leerMemoriaIdx(
                st && typeof st.claveBorradorInput === "function"
                    ? st.claveBorradorInput(input.id, usuarioClave)
                    : `borrador_${usuarioClave}_${input.id}`,
                ""
            );
        const valorSrv = Object.prototype.hasOwnProperty.call(borradorServidor, input.id)
            ? String(borradorServidor[input.id] ?? "")
            : "";
        const valorFinal = valorSrv !== "" ? valorSrv : valorLocal;
        if (valorFinal !== "") {
            input.value = valorFinal;
        }
    });

    ponerFechaActualHoy(false);
    await sincronizarContadorSiDesdeServidor(usuarioClave, { permitirBajar: false });

    if (listaDeArchivos.length > 0) {
        const docActivoCandidato =
            (estadoServidor && estadoServidor.documentoActivo) ||
            (st && typeof st.obtenerDocumentoActivoEnCuarto === "function"
                ? st.obtenerDocumentoActivoEnCuarto(usuarioClave)
                : leerMemoriaIdx(
                    st && typeof st.claveDocActivoUsuario === "function"
                        ? st.claveDocActivoUsuario(usuarioClave)
                        : `doc_activo_${usuarioClave}`,
                    ""
                ));
        const docActivoNombre = esDocumentoBloqueadoPorIndexacion(docActivoCandidato)
            ? listaDeArchivos[0].nombre
            : docActivoCandidato;
        const idxEncontrado = listaDeArchivos.findIndex(d => d.nombre === docActivoNombre);
        indiceDocumentoActivo = idxEncontrado !== -1 ? idxEncontrado : 0;
        const objetivo = listaDeArchivos[indiceDocumentoActivo];
        actualizarListaDocumentos();
        if (objetivo) await mostrarEnVisor(objetivo);
    } else {
        indiceDocumentoActivo = 0;
        actualizarListaDocumentos();
        limpiarVisorCuartoVacio();
    }
}

function limpiarVisorCuartoVacio() {
    siguienteTokenCarga();
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");
    if (tituloVisor) tituloVisor.innerText = "Seleccione un documento";
    if (lienzoVisor) {
        const overlayActual = document.getElementById("overlayCargaDocumento");
        lienzoVisor.innerHTML = `
            <div id="estadoVacioVisor" class="bg-white shadow-md border border-slate-300 p-8 max-w-xl w-full text-center rounded">
                <div class="border-2 border-dashed border-slate-300 p-16 rounded bg-slate-50">
                    <p class="text-slate-800 font-bold mb-1">Sin documento seleccionado</p>
                    <p class="text-xs text-slate-500">Cuarto personal vacio para este usuario.</p>
                </div>
            </div>
        `;
        if (overlayActual) {
            lienzoVisor.appendChild(overlayActual);
        }
    }
    if (typeof window.ocultarOverlayCargaDocumento === "function") {
        window.ocultarOverlayCargaDocumento();
    } else if (typeof window.terminarCargaDocumento === "function") {
        window.terminarCargaDocumento();
    }
}

async function agregarArchivosALaCola(items, mapearItem) {
    const token = siguienteTokenCarga();
    const usuarioActual = obtenerClaveUsuarioSiActual();
    let ultimoDocCargado = null;
    const TAMANO_LOTE = 2;
    const totalItems = Array.isArray(items) ? items.length : 0;
    const primerNombre = totalItems > 0
        ? String(items[0]?.name || items[0]?.nombre || items[0]?.title || "documento.pdf").trim()
        : "documento.pdf";

    if (typeof window.iniciarCargaDocumento === "function") {
        window.iniciarCargaDocumento(
            totalItems > 1 ? `${totalItems} documentos (${primerNombre})` : primerNombre
        );
    }
    if (typeof window.setProgresoCargaDocumento === "function") {
        window.setProgresoCargaDocumento(15, `Recibiendo ${totalItems} documento(s)...`);
    }
    await pausaBreve(90);

    try {
        for (let i = 0; i < totalItems; i += TAMANO_LOTE) {
            if (!esTokenVigente(token)) return;
            const lote = items.slice(i, i + TAMANO_LOTE);
            for (let j = 0; j < lote.length; j++) {
                if (!esTokenVigente(token)) return;
                const idxActual = i + j;
                const itemActual = lote[j];
                const nombreActual = String(itemActual?.name || itemActual?.nombre || itemActual?.title || primerNombre).trim();

                if (typeof window.setProgresoCargaDocumento === "function") {
                    const pctProgreso = Math.min(55, Math.max(20, Math.round(((idxActual + 1) / totalItems) * 35) + 20));
                    window.setProgresoCargaDocumento(
                        pctProgreso,
                        `Importando ${idxActual + 1} de ${totalItems}: ${nombreActual}`
                    );
                }

                permitirDocumentoReimportado(nombreActual);
                const nuevoDoc = await mapearItem(itemActual, usuarioActual);
                if (!esTokenVigente(token)) return;
                if (!nuevoDoc) continue;
                permitirDocumentoReimportado(nuevoDoc.nombre);
                listaDeArchivos.push(nuevoDoc);
                indiceDocumentoActivo = listaDeArchivos.length - 1;
                if (st && typeof st.guardarDocumentoActivoEnCuarto === "function") {
                    st.guardarDocumentoActivoEnCuarto(nuevoDoc.nombre, usuarioActual);
                }
                ultimoDocCargado = nuevoDoc;
            }
            await pausaBreve(90);
        }

        if (!esTokenVigente(token)) return;

        if (!ultimoDocCargado) {
            if (typeof window.terminarCargaDocumento === "function") {
                await window.terminarCargaDocumento();
            }
            return;
        }

        if (typeof window.setProgresoCargaDocumento === "function") {
            window.setProgresoCargaDocumento(65, `Guardando en cola: ${ultimoDocCargado.nombre}`);
        }

        listaDeArchivos = filtrarDocumentosNoRetirados(listaDeArchivos);
        window.listaDeArchivos = listaDeArchivos;
        if (st && typeof st.guardarListaArchivosSegura === "function") {
            st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);
        }
        actualizarListaDocumentos();
        await sincronizarEstadoConServidorAhora();
        await pausaBreve(90);
        if (!esTokenVigente(token)) return;
        await mostrarEnVisor(ultimoDocCargado);
    } catch (err) {
        if (esTokenVigente(token) && typeof window.terminarCargaDocumento === "function") {
            await window.terminarCargaDocumento();
        }
        throw err;
    }
}

window.importarDocumentosDesdeDrive = async function (documentosEntrantes) {
    const listaEntrante = Array.isArray(documentosEntrantes)
        ? documentosEntrantes
        : (documentosEntrantes ? [documentosEntrantes] : []);
    if (listaEntrante.length === 0) return;

    siguienteTokenCarga();
    const primer = listaEntrante[0];
    const nombreInicial = primer
        ? String(primer.nombre || primer.name || primer.title || "documento_drive.pdf").trim()
        : "documento_drive.pdf";
    if (typeof window.iniciarCargaDocumento === "function") {
        window.iniciarCargaDocumento(
            listaEntrante.length > 1 ? `${listaEntrante.length} documentos (${nombreInicial})` : nombreInicial
        );
    }

    const baseUrl = obtenerUrlBaseApiIdx();

    await agregarArchivosALaCola(listaEntrante, async (item, usuarioActual) => {
        if (!item) return null;
        const nombrePdf = String(item.nombre || item.name || "documento_drive.pdf").trim();
        permitirDocumentoReimportado(nombrePdf);
        const driveId = item.id || item.fileId || "";
        let urlDoc = item.url || item.downloadUrl || item.webContentLink || "";
        let pdfDataUrl = "";

        if (item.blob instanceof Blob) {
            const archivoFile = new File([item.blob], nombrePdf, {
                type: item.blob.type || "application/pdf"
            });
            if (st && typeof st.guardarPdfCuartoUsuario === "function") {
                await st.guardarPdfCuartoUsuario(archivoFile, usuarioActual);
            }
            if (item.blob.size <= MAX_PDF_BYTES_ESTADO) {
                pdfDataUrl = await archivoBlobADataUrl(item.blob);
            }
            urlDoc = URL.createObjectURL(item.blob);
        } else if (!urlDoc && driveId) {
            urlDoc = `${baseUrl}/api/drive/archivo/${encodeURIComponent(driveId)}`;
        }

        if (!urlDoc && !pdfDataUrl) return null;
        return {
            nombre: nombrePdf,
            url: urlDoc,
            pdfDataUrl: pdfDataUrl || undefined,
            origen: "drive",
            driveId: driveId || undefined
        };
    });
};

window.addEventListener("drive:documentos-importados", (e) => {
    const detalle = e && e.detail ? (e.detail.documentos || e.detail.files || e.detail) : null;
    if (detalle) window.importarDocumentosDesdeDrive(detalle);
});

document.addEventListener("DOMContentLoaded", async () => {
    inicializarAvatarInteractivo();
    configurarControlesColaDocumentos();

    const usuarioInicial = obtenerClaveUsuarioSiActual();
    if (typeof window.procesarEventosBorradoReportes === "function") {
        window.procesarEventosBorradoReportes();
    }
    if (typeof window.renderizarContadorSiCuarto === "function") {
        window.renderizarContadorSiCuarto(usuarioInicial);
    }
    await cargarCuartoDeUsuario(usuarioInicial);
    await procesarColaEnviosPendientes();

    window.addEventListener("online", () => {
        procesarColaEnviosPendientes();
        programarSincronizacionEstadoServidor(150);
    });
    setInterval(() => procesarColaEnviosPendientes(), 8000);

    window.addEventListener("reportes:fila-eliminada", (e) => {
        const detalle = e && e.detail ? e.detail : {};
        const idFila = detalle.idUnicoFila || detalle.filaId || detalle.idRegistro || "";
        const autorIndexador = detalle.usuarioIndexo || detalle.usuario_indexo || "";
        const qty = Math.max(1, parseInt(detalle.cantidad ?? 1, 10) || 1);

        aplicarRestaSiSoloAlDueno({
            idFila,
            autorIndexador,
            cantidad: qty
        });
        sincronizarContadorSiDesdeServidor(obtenerClaveUsuarioSiActual(), { permitirBajar: true });
    });

    window.addEventListener("reportes:limpieza-total", (e) => {
        const detalle = e && e.detail ? e.detail : {};
        if (typeof window.limpiarTicketsSiPorLimpiezaTotal === "function") {
            window.limpiarTicketsSiPorLimpiezaTotal(detalle.idsUnicosFila, detalle.borradosPorUsuario);
        }
        sincronizarContadorSiDesdeServidor(obtenerClaveUsuarioSiActual(), { permitirBajar: true });
    });

    window.addEventListener("seguridad:sesion-actualizada", async () => {
        inicializarAvatarInteractivo();
        const actual = obtenerClaveUsuarioSiActual();
        await cargarCuartoDeUsuario(actual);
    });

    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        input.addEventListener("input", () => {
            const usuarioActual = obtenerClaveUsuarioSiActual();
            if (st && typeof st.guardarBorradorInput === "function") {
                st.guardarBorradorInput(input.id, input.value, usuarioActual);
            } else {
                guardarMemoriaIdx(`borrador_${usuarioActual}_${input.id}`, input.value);
            }
            programarSincronizacionEstadoServidor(450);
        });
    });

    window.actualizarListaDocumentos = actualizarListaDocumentos;

    let indexandoEnCurso = false;
    const enviosIndexacionEnCurso = new Set();

    const botonesIndexar = [
        document.getElementById("btnIndexadoSuperior"),
        document.getElementById("btnIndexadoPanel")
    ].filter(Boolean);

    function setEstadoBotonesIndexar(bloqueado) {
        botonesIndexar.forEach((btn) => {
            btn.disabled = bloqueado;
            btn.setAttribute("aria-disabled", bloqueado ? "true" : "false");
            btn.classList.toggle("opacity-50", bloqueado);
            btn.classList.toggle("cursor-not-allowed", bloqueado);
        });
    }

    botonesIndexar.forEach((el) => {
        el.addEventListener("click", async (e) => {
            e.preventDefault();
            e.stopPropagation();

            if (indexandoEnCurso) return;

            if (listaDeArchivos.length === 0) {
                alert("⚠ Error: No hay documentos pendientes en tu cuarto. Debe importar un documento primero.");
                return;
            }

            const idxActivo = obtenerIndiceDocumentoActivo();
            const docActual = idxActivo !== -1 ? listaDeArchivos[idxActivo] : null;
            if (!docActual) {
                alert("⚠ Error: Debe seleccionar el documento que desea indexar en su cuarto.");
                return;
            }

            ponerFechaActualHoy(false);
            const fechaProceso = document.getElementById('fechaProceso')?.value.trim() || obtenerFechaFormateada("iso");
            const fechaContrato = document.getElementById('fechaContrato')?.value.trim() || "";
            const nroDistribuidor = document.getElementById('nroDistribuidor')?.value.trim() || "";
            const nroContrato = document.getElementById('nroContrato')?.value.trim() || "";
            const nombreCliente = document.getElementById('nombreCliente')?.value.trim() || "";
            const observaciones = document.getElementById('observaciones')?.value.trim() || document.getElementById('obsHojas')?.value.trim() || "";
            const nombreEmpresa = document.getElementById('nombreEmpresa')?.value.trim() || "";
            const codigoEmpresa = document.getElementById('codigoEmpresa')?.value.trim() || "";
            const areaEmpresa = document.getElementById('areaEmpresa')?.value.trim() || "";

            if (!fechaContrato || !nroDistribuidor || !nroContrato || !nombreCliente || !nombreEmpresa || !codigoEmpresa || !areaEmpresa) {
                alert("⚠ Error: Todos los apartados y campos de la metadata deben estar llenos antes de indexar el contrato.");
                return;
            }

            const claveBloqueoDoc = `${normalizarNombreDocIdx(docActual.nombre)}::${nroContrato.trim().toLowerCase()}`;
            if (enviosIndexacionEnCurso.has(claveBloqueoDoc)) return;

            indexandoEnCurso = true;
            enviosIndexacionEnCurso.add(claveBloqueoDoc);
            setEstadoBotonesIndexar(true);

            try {
                const idUnicoFila = generarIdUnicoFila();
                const nombreArchivoGenerado = `${nroContrato}_${nombreCliente}.pdf`;
                ultimoNombreArchivo = nombreArchivoGenerado;
                const usuarioQueIndexo = st && typeof st.obtenerUsuarioIndexadorActual === "function"
                    ? st.obtenerUsuarioIndexadorActual()
                    : "";
                const usuarioClaveActual = obtenerClaveUsuarioSiActual();

                const ahora = new Date();
                const horaActualStr = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
                const fechaActualStr = obtenerFechaFormateada("latam", ahora);
                const corteEtiqueta = st && typeof st.obtenerCorteActualEtiqueta === "function"
                    ? st.obtenerCorteActualEtiqueta()
                    : "";

                if (st && typeof st.guardarPdfLoteReporte === "function") {
                    await st.guardarPdfLoteReporte(nombreArchivoGenerado, docActual, usuarioClaveActual);
                }
                const pdfViajero = await prepararPdfParaViaje(docActual, usuarioClaveActual);

                const datosContrato = {
                    idUnicoFila,
                    fechaProceso,
                    fechaContrato,
                    nroDistribuidor,
                    nroContrato,
                    nombreCliente,
                    observaciones,
                    nombreEmpresa,
                    codigoEmpresa,
                    areaEmpresa,
                    corte: corteEtiqueta,
                    archivo: nombreArchivoGenerado,
                    documentoOrigen: docActual.nombre || "",
                    pdfUrl: pdfViajero,
                    pdfDataUrl: pdfViajero,
                    cuentaSi: 1,
                    usuarioIndexo: usuarioQueIndexo,
                    usuario_indexo: usuarioQueIndexo,
                    fechaRegistro: ahora.toLocaleString(),
                    horaRegistro: horaActualStr
                };

                if (typeof window.registrarTicketSiFila === "function") {
                    window.registrarTicketSiFila(idUnicoFila, usuarioQueIndexo, nombreArchivoGenerado);
                }
                guardarRespaldoPdfEnDetalle(
                    [idUnicoFila, nombreArchivoGenerado, docActual.nombre],
                    pdfViajero,
                    datosContrato
                );
                if (st && typeof st.acumularDocumentoEnLoteReporte === "function") {
                    st.acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta);
                }

                const envioClienteOk = await guardarMetadataEnServidor(nombreArchivoGenerado, usuarioQueIndexo, idUnicoFila);
                await sincronizarContadorSiDesdeServidor(usuarioClaveActual, { permitirBajar: false });

                const contratosPrev = leerMemoriaIdx("contratos_indexados", []);
                const registrosGuardados = Array.isArray(contratosPrev) ? [...contratosPrev] : [];
                registrosGuardados.push(datosContrato);
                guardarMemoriaIdx("contratos_indexados", registrosGuardados);
                window.__CONTRATOS_INDEXADOS__ = registrosGuardados;

                const tiemposPrev = leerMemoriaIdx("control_tiempos", []);
                const controlTiempos = Array.isArray(tiemposPrev) ? [...tiemposPrev] : [];
                let registroHoy = controlTiempos.find(c => c.fechaTurno && c.fechaTurno.includes(fechaActualStr) && c.corte === corteEtiqueta);

                if (registroHoy) {
                    registroHoy.totalContratos = (registroHoy.totalContratos || 0) + 1;
                    registroHoy.cantidadFolios = registroHoy.totalContratos;
                } else {
                    registroHoy = {
                        fechaTurno: `${fechaActualStr} - ${corteEtiqueta}`,
                        corte: corteEtiqueta,
                        turno: corteEtiqueta.startsWith("AM") ? "AM" : "PM",
                        totalContratos: 1,
                        cantidadFolios: 1
                    };
                    controlTiempos.push(registroHoy);
                }
                guardarMemoriaIdx("control_tiempos", controlTiempos);

                if (docActual && docActual.nombre) {
                    marcarDocumentoComoIndexado(docActual.nombre);
                }
                const indiceRealActual = listaDeArchivos.findIndex(
                    d => d === docActual || (docActual?.nombre && d?.nombre === docActual.nombre)
                );
                if (indiceRealActual !== -1) {
                    listaDeArchivos.splice(indiceRealActual, 1);
                }
                if (docActual && docActual.url) revocarUrlSiEsBlob(docActual.url);
                listaDeArchivos = filtrarDocumentosNoRetirados(listaDeArchivos);
                window.listaDeArchivos = listaDeArchivos;
                if (st && typeof st.guardarListaArchivosSegura === "function") {
                    st.guardarListaArchivosSegura(listaDeArchivos, usuarioClaveActual);
                }
                limpiarBorradorFormulario(usuarioClaveActual);
                vaciarCamposFormularioEstricto();

                if (listaDeArchivos.length > 0) {
                    const baseIdx = indiceRealActual !== -1 ? indiceRealActual : idxActivo;
                    indiceDocumentoActivo = Math.max(0, Math.min(baseIdx, listaDeArchivos.length - 1));
                    const siguienteDoc = listaDeArchivos[indiceDocumentoActivo];
                    if (st && typeof st.guardarDocumentoActivoEnCuarto === "function") {
                        st.guardarDocumentoActivoEnCuarto(siguienteDoc.nombre, usuarioClaveActual);
                    }
                    actualizarListaDocumentos();
                    await sincronizarEstadoConServidorAhora();
                    await mostrarEnVisor(siguienteDoc);
                } else {
                    indiceDocumentoActivo = 0;
                    if (st && typeof st.claveDocActivoUsuario === "function") {
                        borrarMemoriaIdx(st.claveDocActivoUsuario(usuarioClaveActual));
                    }
                    actualizarListaDocumentos();
                    await limpiarEstadoEnServidor();
                    limpiarVisorCuartoVacio();
                }

                guardarControlTiemposEnServidor(fechaActualStr, registroHoy).catch(() => {});

                if (!envioClienteOk) {
                    console.warn(`⚠ Contrato en cola de reintento (${docActual.nombre}).`);
                }
            } finally {
                enviosIndexacionEnCurso.delete(claveBloqueoDoc);
                indexandoEnCurso = false;
                setEstadoBotonesIndexar(false);
            }
        });
    });

    const inputArchivoPdf = document.getElementById("inputArchivoPdf");
    if (inputArchivoPdf) {
        inputArchivoPdf.addEventListener("change", async (e) => {
            const archivos = Array.from(e.target.files || []);
            if (archivos.length === 0) {
                if (typeof window.terminarCargaDocumento === "function") {
                    await window.terminarCargaDocumento();
                }
                return;
            }

            await agregarArchivosALaCola(archivos, async (archivo, usuarioActual) => {
                permitirDocumentoReimportado(archivo.name);
                if (st && typeof st.guardarPdfCuartoUsuario === "function") {
                    await st.guardarPdfCuartoUsuario(archivo, usuarioActual);
                }
                const dataUrl = archivo.size <= MAX_PDF_BYTES_ESTADO ? await archivoBlobADataUrl(archivo) : "";
                return {
                    nombre: archivo.name,
                    url: URL.createObjectURL(archivo),
                    pdfDataUrl: dataUrl || undefined,
                    origen: "local",
                };
            });

            inputArchivoPdf.value = "";
        });
    }

    document.getElementById("btnGuardar")?.addEventListener("click", () => guardarMetadataEnServidor());

    const btnAnterior = document.getElementById("btnAnterior");
    const btnSiguiente = document.getElementById("btnSiguiente");
    if (btnAnterior && btnSiguiente) {
        btnAnterior.addEventListener("click", () => {
            if (paginaActual > 1) {
                paginaActual--;
                actualizarVisorPagina();
            }
        });
        btnSiguiente.addEventListener("click", () => {
            if (paginaActual < totalPaginas) {
                paginaActual++;
                actualizarVisorPagina();
            }
        });
    }

    let ultimoUsuarioDetectado = usuarioInicial;
    setInterval(async () => {
        const actual = obtenerClaveUsuarioSiActual();
        if (typeof window.procesarEventosBorradoReportes === "function") {
            window.procesarEventosBorradoReportes();
        }
        if (actual !== ultimoUsuarioDetectado) {
            ultimoUsuarioDetectado = actual;
            await cargarCuartoDeUsuario(actual);
        } else if (typeof window.renderizarContadorSiCuarto === "function") {
            window.renderizarContadorSiCuarto(actual);
        }
    }, 1500);

    ponerFechaActualHoy(false);
    setInterval(() => ponerFechaActualHoy(false), 5000);

    window.addEventListener("pageshow", async () => {
        const actual = obtenerClaveUsuarioSiActual();
        ultimoUsuarioDetectado = actual;
        await cargarCuartoDeUsuario(actual);
        await procesarColaEnviosPendientes();
    });

    window.addEventListener("pagehide", () => {
        if (!sincronizandoEstadoServidor && (listaDeArchivos.length > 0 || Object.values(recolectarBorradorFormularioActual()).some(Boolean))) {
            const baseUrl = obtenerUrlBaseApiIdx();
            const payload = JSON.stringify(construirPayloadEstadoServidor());
            try {
                fetch(`${baseUrl}/api/indexamiento/estado`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    keepalive: true,
                    body: payload,
                }).catch(() => {});
            } catch (_) {}
        }
        listaDeArchivos.forEach(doc => {
            if (doc && doc.url) revocarUrlSiEsBlob(doc.url);
        });
    });
});

function actualizarListaDocumentos() {
    configurarControlesColaDocumentos();

    const contenedor = document.getElementById("listaDocumentos");
    if (!contenedor) return;

    const contadorNoEl = document.getElementById("contadorNo");
    if (contadorNoEl) contadorNoEl.innerText = listaDeArchivos.length;

    if (listaDeArchivos.length === 0) {
        contenedor.innerHTML = `<p class="text-[11px] text-slate-300 py-1.5">Sin documentos en la cola.</p>`;
        limpiarVisorCuartoVacio();
        return;
    }

    const idxActivo = obtenerIndiceDocumentoActivo();
    const frag = document.createDocumentFragment();

    listaDeArchivos.forEach((doc, index) => {
        const filaDoc = document.createElement("div");
        filaDoc.className = `flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[12px] transition ${
            index === idxActivo ? 'bg-blue-600 font-semibold text-white' : 'bg-slate-700/80 hover:bg-slate-700 text-slate-100'
        }`;

        const linkDoc = document.createElement("a");
        linkDoc.href = "#";
        linkDoc.className = "flex-1 truncate cursor-pointer";
        linkDoc.title = doc.nombre;
        linkDoc.textContent = `📄 ${doc.nombre}`;
        linkDoc.addEventListener("click", async (e) => {
            e.preventDefault();
            siguienteTokenCarga();
            if (typeof window.iniciarCargaDocumento === "function") {
                window.iniciarCargaDocumento(doc.nombre);
            }
            indiceDocumentoActivo = index;
            if (st && typeof st.guardarDocumentoActivoEnCuarto === "function") {
                st.guardarDocumentoActivoEnCuarto(doc.nombre, obtenerClaveUsuarioSiActual());
            }
            actualizarListaDocumentos();
            programarSincronizacionEstadoServidor(100);
            await mostrarEnVisor(doc);
        });

        const btnBorrarUno = document.createElement("button");
        btnBorrarUno.type = "button";
        btnBorrarUno.title = `Quitar ${doc.nombre} de la cola`;
        btnBorrarUno.textContent = "✕";
        btnBorrarUno.className = "px-1.5 py-0.5 text-[10px] text-slate-200 hover:text-white hover:bg-slate-600 rounded cursor-pointer shrink-0 transition-colors";
        btnBorrarUno.addEventListener("click", async (e) => {
            e.preventDefault();
            e.stopPropagation();
            await eliminarDocumentoDeCola(index);
        });

        filaDoc.appendChild(linkDoc);
        filaDoc.appendChild(btnBorrarUno);
        frag.appendChild(filaDoc);
    });

    contenedor.replaceChildren(frag);
}

async function mostrarEnVisor(doc) {
    const token = siguienteTokenCarga();
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");
    if (!doc) return;

    const nombreDoc = doc.nombre || "documento";
    if (typeof window.iniciarCargaDocumento === "function") {
        window.iniciarCargaDocumento(nombreDoc);
    }

    const idxResuelto = obtenerIndiceDocumentoActivo(doc);
    if (idxResuelto !== -1) indiceDocumentoActivo = idxResuelto;

    const usuarioClave = obtenerClaveUsuarioSiActual();
    if (doc.nombre && st && typeof st.guardarDocumentoActivoEnCuarto === "function") {
        st.guardarDocumentoActivoEnCuarto(doc.nombre, usuarioClave);
    }
    if (tituloVisor) tituloVisor.innerText = doc.nombre;

    if (!esTokenVigente(token)) return;
    if (typeof window.setProgresoCargaDocumento === "function") {
        window.setProgresoCargaDocumento(35, `Preparando archivo: ${nombreDoc}`);
    }
    await pausaBreve(90);
    if (!esTokenVigente(token)) return;

    let urlVisor = doc.pdfDataUrl || doc.url || "";
    if ((!urlVisor || urlVisor.startsWith("blob:")) && doc.nombre && typeof st?.obtenerUrlPdfCuartoUsuario === "function") {
        try {
            const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (!esTokenVigente(token)) return;
            if (urlDb) {
                urlVisor = urlDb;
                doc.url = urlDb;
            }
        } catch (_) {}
    }
    if ((!urlVisor || urlVisor.startsWith("blob:")) && doc.driveId) {
        urlVisor = `${obtenerUrlBaseApiIdx()}/api/drive/archivo/${encodeURIComponent(doc.driveId)}`;
        doc.url = urlVisor;
    }

    if (!esTokenVigente(token)) return;
    if (typeof window.setProgresoCargaDocumento === "function") {
        window.setProgresoCargaDocumento(75, `Abriendo visor: ${nombreDoc}`);
    }
    await pausaBreve(90);
    if (!esTokenVigente(token)) return;

    if (lienzoVisor) {
        const overlayActual = document.getElementById("overlayCargaDocumento");
        lienzoVisor.innerHTML = urlVisor
            ? `<iframe id="iframeVisorDocumento" src="${urlVisor}" class="w-full h-full border-0 rounded"></iframe>`
            : `
                <div class="bg-white p-8 border border-slate-300 rounded shadow-md text-center max-w-md">
                    <p class="font-bold text-slate-800 mb-2">${doc.nombre}</p>
                    <p class="text-xs text-slate-500">Vuelve a importar este archivo si recargaste la página.</p>
                </div>
            `;
        if (overlayActual) {
            lienzoVisor.appendChild(overlayActual);
        }
    }

    const finalizarVista = async () => {
        if (!esTokenVigente(token)) return;
        if (typeof window.terminarCargaDocumento === "function") {
            await window.terminarCargaDocumento(nombreDoc);
        }
    };

    const iframeEl = document.getElementById("iframeVisorDocumento");
    if (iframeEl && urlVisor) {
        let yaFinalizo = false;
        const completarUnaVez = () => {
            if (yaFinalizo || !esTokenVigente(token)) return;
            yaFinalizo = true;
            clearTimeout(respaldoTimer);
            finalizarVista();
        };

        iframeEl.addEventListener("load", completarUnaVez, { once: true });
        const respaldoTimer = setTimeout(completarUnaVez, 700);
    } else {
        await pausaBreve(220);
        await finalizarVista();
    }
}

function actualizarVisorPagina() {
    const indicador = document.getElementById("indicadorPagina");
    if (indicador) indicador.innerText = `${paginaActual} / ${totalPaginas}`;
}

async function guardarMetadataEnServidor(nombreArchivoParam = "", usuarioIndexoParam = "", idUnicoFilaParam = "") {
    const nroContratoActual = document.getElementById('nroContrato')?.value.trim() || '';
    const nombreClienteActual = document.getElementById('nombreCliente')?.value.trim() || '';
    const nombreCalculado = (nroContratoActual && nombreClienteActual)
        ? `${nroContratoActual}_${nombreClienteActual}.pdf`
        : '';
    const docActivo = obtenerDocumentoActivoEnPantalla();

    const archivoFinal = nombreArchivoParam || ultimoNombreArchivo || nombreCalculado || docActivo?.nombre || listaDeArchivos[0]?.nombre || 'Sin nombre';
    const usuarioFinal = String(usuarioIndexoParam || (st && typeof st.obtenerUsuarioIndexadorActual === "function" ? st.obtenerUsuarioIndexadorActual() : "") || obtenerClaveUsuarioSiActual() || "").trim();
    const idFila = idUnicoFilaParam || "";

    const data = {
        idUnicoFila: idFila,
        fechaProceso: document.getElementById('fechaProceso')?.value || '',
        fechaContrato: document.getElementById('fechaContrato')?.value || '',
        nroDistribuidor: document.getElementById('nroDistribuidor')?.value || '',
        nroContrato: document.getElementById('nroContrato')?.value || '',
        nombreCliente: document.getElementById('nombreCliente')?.value || '',
        observaciones: document.getElementById('obsHojas')?.value.trim() || document.getElementById('observaciones')?.value.trim() || '',
        nombreEmpresa: document.getElementById('nombreEmpresa')?.value || '',
        codigoEmpresa: document.getElementById('codigoEmpresa')?.value || '',
        areaEmpresa: document.getElementById('areaEmpresa')?.value || '',
        archivo: archivoFinal,
        usuarioIndexo: usuarioFinal,
        usuario_indexo: usuarioFinal
    };

    const claveDedupe = idFila
        ? `/api/clientes::${idFila}`
        : `/api/clientes::${archivoFinal}::${data.nroContrato}`;

    encolarEnvioPendiente("/api/clientes", data, idFila);

    try {
        await enviarJsonConConfirmacion("/api/clientes", data);
        marcarEnvioConfirmado(claveDedupe);
        return true;
    } catch (err) {
        console.warn("Metadata en cola de reintento:", err);
        return false;
    }
}

async function guardarControlTiemposEnServidor(fechaStr, corte) {
    const ahora = new Date();
    const corteTag = corte?.corte || "";
    const idControlTiempo = `${fechaStr}::${corteTag}`;
    const claveDedupe = `/api/control-tiempos::${idControlTiempo}`;

    const payloadControlTiempos = {
        idUnicoFila: idControlTiempo,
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
        fechaCreacion: obtenerFechaFormateada("sql", ahora)
    };

    encolarEnvioPendiente("/api/control-tiempos", payloadControlTiempos, idControlTiempo);

    try {
        await enviarJsonConConfirmacion("/api/control-tiempos", payloadControlTiempos);
        marcarEnvioConfirmado(claveDedupe);
        return true;
    } catch (err) {
        console.warn("Control de tiempos en cola de reintento:", err);
        return false;
    }
}

function limpiarBorradorFormulario(usuarioActual = obtenerClaveUsuarioSiActual()) {
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        if (st && typeof st.guardarBorradorInput === "function") {
            st.guardarBorradorInput(input.id, "", usuarioActual);
        }
        const claveBorrador = st && typeof st.claveBorradorInput === "function"
            ? st.claveBorradorInput(input.id, usuarioActual)
            : `borrador_${usuarioActual}_${input.id}`;
        borrarMemoriaIdx(claveBorrador);
        input.value = "";
    });
    ponerFechaActualHoy(true);
}