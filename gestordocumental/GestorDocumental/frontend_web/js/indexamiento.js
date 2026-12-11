let paginaActual = 1;
const totalPaginas = 6;
let listaDeArchivos = [];
let indiceDocumentoActivo = 0;
let ultimoNombreArchivo = "";
let contadorSiActual = 0;
let reintentandoEnvios = false;

const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";
const URL_LOGO_APP = ""; // Opcional: pon aquí la ruta de tu imagen de logo, ej. "img/logo.png"
const CLAVE_RESPALDO_PDF_REPORTES = "respaldo_pdf_reportes";
const CLAVE_SI_POR_FILA = "si_por_fila";
const CLAVE_ENVIOS_PENDIENTES = "envios_pendientes_backend";
const MAX_CHARS_PDF_LOCALSTORAGE = 800000;
const st = window.IndexamientoStorage;

function obtenerUrlBaseBackend() {
    if (URL_BACKEND_EXTERNO.trim()) {
        return URL_BACKEND_EXTERNO.trim().replace(/\/+$/, "");
    }
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        return window.location.origin;
    }
    return "http://192.168.168.64:8080";
}

function generarIdUnicoFila() {
    return `fila_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function leerColaEnviosPendientes() {
    try {
        const raw = JSON.parse(localStorage.getItem(CLAVE_ENVIOS_PENDIENTES) || "[]");
        return Array.isArray(raw) ? raw : [];
    } catch (_) {
        return [];
    }
}

function guardarColaEnviosPendientes(cola) {
    try {
        localStorage.setItem(CLAVE_ENVIOS_PENDIENTES, JSON.stringify(cola));
    } catch (_) {}
}

function encolarEnvioPendiente(endpoint, payload, idUnicoFila = "") {
    const cola = leerColaEnviosPendientes();
    const claveDedupe = idUnicoFila
        ? `${endpoint}::${idUnicoFila}`
        : `${endpoint}::${payload.archivo || ""}::${payload.nroContrato || ""}`;

    const existe = cola.some(item => item.claveDedupe === claveDedupe && item.estado === "pendiente");
    if (existe) return;

    cola.push({
        idEnvio: `env_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        claveDedupe,
        endpoint,
        payload,
        estado: "pendiente",
        intentos: 0,
        ultimoError: "",
        creadoEn: Date.now(),
        actualizadoEn: Date.now()
    });
    guardarColaEnviosPendientes(cola);
}

function marcarEnvioConfirmado(claveDedupe) {
    const cola = leerColaEnviosPendientes();
    const filtrada = cola.filter(item => item.claveDedupe !== claveDedupe);
    guardarColaEnviosPendientes(filtrada);
}

function actualizarEstadoIntentoEnvio(idEnvio, errorMsg = "") {
    const cola = leerColaEnviosPendientes();
    const idx = cola.findIndex(item => item.idEnvio === idEnvio);
    if (idx === -1) return;
    cola[idx].intentos = (cola[idx].intentos || 0) + 1;
    cola[idx].ultimoError = String(errorMsg || "");
    cola[idx].actualizadoEn = Date.now();
    guardarColaEnviosPendientes(cola);
}

async function enviarJsonConConfirmacion(endpoint, payload, timeoutMs = 12000) {
    const baseUrl = obtenerUrlBaseBackend();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(`${baseUrl}${endpoint}`, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }

        const texto = await res.text();
        let dataJson = null;
        if (texto) {
            try {
                dataJson = JSON.parse(texto);
            } catch (_) {
                dataJson = { ok: true };
            }
        }

        if (dataJson && (dataJson.ok === false || dataJson.success === false || dataJson.error)) {
            throw new Error(dataJson.error || "Respuesta rechazada por el servidor");
        }

        return dataJson || { ok: true };
    } finally {
        clearTimeout(timer);
    }
}

async function procesarColaEnviosPendientes() {
    if (reintentandoEnvios) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    const cola = leerColaEnviosPendientes();
    const pendientes = cola.filter(item => item.estado === "pendiente");
    if (pendientes.length === 0) return;

    reintentandoEnvios = true;
    try {
        for (let i = 0; i < pendientes.length; i++) {
            const item = pendientes[i];
            try {
                await enviarJsonConConfirmacion(item.endpoint, item.payload);
                marcarEnvioConfirmado(item.claveDedupe);
                console.log(`Envío confirmado (${item.endpoint}):`, item.idEnvio);
            } catch (err) {
                actualizarEstadoIntentoEnvio(item.idEnvio, err?.message || err);
                break;
            }
        }
    } finally {
        reintentandoEnvios = false;
    }
}

function leerMapaSiPorFila() {
    try {
        const raw = JSON.parse(localStorage.getItem(CLAVE_SI_POR_FILA) || "{}");
        return raw && typeof raw === "object" ? raw : {};
    } catch (_) {
        return {};
    }
}

function guardarMapaSiPorFila(mapa) {
    try {
        localStorage.setItem(CLAVE_SI_POR_FILA, JSON.stringify(mapa));
    } catch (_) {}
}

function registrarTicketSiFila(idUnicoFila, usuarioIndexo, archivo) {
    if (!idUnicoFila) return;
    const mapa = leerMapaSiPorFila();
    mapa[idUnicoFila] = {
        idUnicoFila,
        usuarioIndexo: String(usuarioIndexo || "").trim().toLowerCase(),
        archivo: archivo || "",
        cuentaSi: 1,
        creadoEn: Date.now()
    };
    guardarMapaSiPorFila(mapa);
}

function aplicarRestaDirectaSi(usuarioOrClave, cantidad = 1) {
    const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioOrClave);
    const actualCuarto = Math.max(0, parseInt(st.obtenerContadorSiCuarto(claveObjetivo), 10) || 0);
    const nuevoValor = Math.max(0, actualCuarto - descuento);
    st.guardarContadorSiCuarto(nuevoValor, claveObjetivo);

    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        contadorSiActual = nuevoValor;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = String(contadorSiActual);
        }
    }
    return nuevoValor;
}

function consumirTicketSiPorFila(idUnicoFila, actorFallback, cantidadFallback = 1) {
    const mapa = leerMapaSiPorFila();
    if (idUnicoFila && mapa[idUnicoFila]) {
        const ticket = mapa[idUnicoFila];
        const qty = Math.max(0, parseInt(ticket.cuentaSi ?? 0, 10) || 0);
        const actor = ticket.usuarioIndexo || actorFallback;
        ticket.cuentaSi = 0;
        ticket.eliminadoEn = Date.now();
        mapa[idUnicoFila] = ticket;
        guardarMapaSiPorFila(mapa);

        if (qty > 0 && actor) {
            aplicarRestaDirectaSi(actor, qty);
        }
        return qty > 0;
    }

    if (actorFallback) {
        const qty = Math.max(1, parseInt(cantidadFallback, 10) || 1);
        aplicarRestaDirectaSi(actorFallback, qty);
        return true;
    }
    return false;
}

function limpiarTicketsSiPorLimpiezaTotal(idsUnicosFila = [], borradosPorUsuario = {}) {
    const mapa = leerMapaSiPorFila();
    const setIds = new Set(
        (Array.isArray(idsUnicosFila) ? idsUnicosFila : [])
            .map((id) => String(id || "").trim())
            .filter(Boolean)
    );

    let huboTickets = false;
    for (const [claveId, ticket] of Object.entries(mapa)) {
        if (!ticket || typeof ticket !== "object") continue;
        const coincideId = setIds.size === 0 || setIds.has(claveId);
        if (coincideId && (parseInt(ticket.cuentaSi ?? 0, 10) || 0) > 0) {
            ticket.cuentaSi = 0;
            ticket.eliminadoEn = Date.now();
            mapa[claveId] = ticket;
            huboTickets = true;
        }
    }
    guardarMapaSiPorFila(mapa);

    const claveActual = st.obtenerClaveUsuarioActual();
    const usuarioActualSanitizado = st.sanitizarClaveUsuario(st.obtenerUsuarioIndexadorActual());

    if (borradosPorUsuario && typeof borradosPorUsuario === "object" && Object.keys(borradosPorUsuario).length > 0) {
        for (const [actorRaw, qtyRaw] of Object.entries(borradosPorUsuario)) {
            const actorSanitizado = st.sanitizarClaveUsuario(actorRaw);
            const qty = Math.max(0, parseInt(qtyRaw, 10) || 0);
            if (!actorSanitizado || qty <= 0) continue;

            const claveActor = actorSanitizado === usuarioActualSanitizado
                ? claveActual
                : resolverClaveCuartoParaActor(actorRaw);
            const actualCuarto = Math.max(0, parseInt(st.obtenerContadorSiCuarto(claveActor), 10) || 0);
            const nuevoValor = Math.max(0, actualCuarto - qty);
            st.guardarContadorSiCuarto(nuevoValor, claveActor);

            if (claveActor === claveActual) {
                contadorSiActual = nuevoValor;
                const spanSi = document.getElementById("contadorSi");
                if (spanSi) spanSi.innerText = String(contadorSiActual);
            }
        }
    } else if (!huboTickets) {
        st.guardarContadorSiCuarto(0, claveActual);
        contadorSiActual = 0;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) spanSi.innerText = "0";
    }

    renderizarContadorSiCuarto(claveActual);
}

function inicializarAvatarInteractivo() {
    const avatarEl = document.getElementById("headerInicialAvatar");
    if (!avatarEl) return;

    const usuarioTextoEl = document.getElementById("headerUsuarioTexto");
    let sesion = null;
    try {
        sesion = JSON.parse(localStorage.getItem("sesion_usuario"));
    } catch {
        sesion = null;
    }

    const nombreUsuario =
        (sesion && (sesion.user || sesion.usuario)) ||
        (usuarioTextoEl && usuarioTextoEl.textContent && usuarioTextoEl.textContent.trim() !== "Usuario"
            ? usuarioTextoEl.textContent.trim()
            : "Usuario");

    const inicial = (String(nombreUsuario).trim().charAt(0) || "U").toUpperCase();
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
            avatarEl.title = `Inicial de ${nombreUsuario} (rotación automática cada 5 s)`;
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

function obtenerTotalReportesUsuarioActual() {
    const mapa = leerMapaSiPorFila();
    const usuarioActual = String(st.obtenerUsuarioIndexadorActual() || "").trim().toLowerCase();
    const entradas = Object.values(mapa);

    if (entradas.length > 0) {
        const activas = entradas.filter((t) => {
            const qty = Math.max(0, parseInt(t?.cuentaSi ?? 0, 10) || 0);
            if (qty <= 0) return false;
            if (!usuarioActual || usuarioActual === "desconocido") return true;
            const idxUser = String(t?.usuarioIndexo || "").trim().toLowerCase();
            return !idxUser || idxUser === usuarioActual;
        });
        return activas.reduce((acc, t) => acc + (parseInt(t?.cuentaSi ?? 0, 10) || 0), 0);
    }

    return null;
}

function renderizarContadorSiCuarto(usuarioClave = st.obtenerClaveUsuarioActual()) {
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioClave);
    const totalReportes = obtenerTotalReportesUsuarioActual();
    const valorCuarto = typeof totalReportes === "number"
        ? st.guardarContadorSiCuarto(totalReportes, claveObjetivo)
        : st.obtenerContadorSiCuarto(claveObjetivo);

    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        contadorSiActual = valorCuarto;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }
    }
}

function resolverClaveCuartoParaActor(usuarioOrClave) {
    const raw = String(usuarioOrClave || "").trim();
    const claveActual = st.obtenerClaveUsuarioActual();
    if (!raw) return claveActual;

    if (raw.includes("__")) {
        return raw;
    }

    const baseSanitizada = st.sanitizarClaveUsuario(raw);
    const baseActual = st.sanitizarClaveUsuario(st.obtenerUsuarioIndexadorActual());
    if (baseSanitizada && baseSanitizada === baseActual) {
        return claveActual;
    }

    return st.claveBaseRol(baseSanitizada, st.obtenerRolActual());
}

function decrementarContadorSiUsuario(usuarioOrClave = st.obtenerUsuarioIndexadorActual(), cantidad = 1) {
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioOrClave);
    const actualCuarto = st.obtenerContadorSiCuarto(claveObjetivo);
    const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
    const nuevoValor = st.guardarContadorSiCuarto(Math.max(0, actualCuarto - descuento), claveObjetivo);
    renderizarContadorSiCuarto(claveObjetivo);
    return nuevoValor;
}

window.decrementarContadorSiUsuario = decrementarContadorSiUsuario;

function procesarEventosBorradoReportes() {
    let eventos = [];
    try {
        eventos = JSON.parse(localStorage.getItem("eventos_borrado_reportes") || "[]");
    } catch {
        eventos = [];
    }
    if (!Array.isArray(eventos) || eventos.length === 0) return;

    const pendientes = [];
    let huboCambios = false;

    for (let i = 0; i < eventos.length; i++) {
        const ev = eventos[i];
        if (!ev || ev.procesadoEnIndexamiento) continue;
        if (ev.tipo === "limpieza_total" || ev.limpiezaTotal) {
            limpiarTicketsSiPorLimpiezaTotal(ev.idsUnicosFila, ev.borradosPorUsuario);
            huboCambios = true;
            continue;
        }
        const idFila = ev.idUnicoFila || ev.filaId || ev.idRegistro || "";
        const actor = ev.usuarioBorro || ev.usuario || ev.user || st.obtenerUsuarioIndexadorActual();
        const qty = Math.max(1, parseInt(ev.cantidad ?? ev.totalEliminados ?? 1, 10) || 1);
        if (idFila || actor) {
            consumirTicketSiPorFila(idFila, actor, qty);
            huboCambios = true;
        } else {
            pendientes.push(ev);
        }
    }

    try {
        localStorage.setItem("eventos_borrado_reportes", JSON.stringify(pendientes));
    } catch (_) {}

    if (huboCambios) {
        renderizarContadorSiCuarto(st.obtenerClaveUsuarioActual());
    }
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
    let urlOrigen = (doc && doc.url) ? String(doc.url) : "";
    if ((!urlOrigen || urlOrigen.startsWith("blob:")) && doc && doc.nombre && typeof st?.obtenerUrlPdfCuartoUsuario === "function") {
        try {
            const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (urlDb) urlOrigen = String(urlDb);
        } catch (_) {}
    }

    if (!urlOrigen) return "";
    if (urlOrigen.startsWith("data:application/pdf")) return urlOrigen;

    try {
        const resp = await fetch(urlOrigen);
        const blob = await resp.blob();
        if (!blob || blob.size === 0) {
            return urlOrigen.startsWith("blob:") ? "" : urlOrigen;
        }
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
            reader.onerror = () => resolve(urlOrigen.startsWith("blob:") ? "" : urlOrigen);
            reader.readAsDataURL(blob);
        });
    } catch (_) {
        return urlOrigen.startsWith("blob:") ? "" : urlOrigen;
    }
}

function guardarRespaldoPdfEnDetalle(clavesNombre, pdfPayload, metaRegistro = {}) {
    if (!pdfPayload) return;
    try {
        const mapa = JSON.parse(localStorage.getItem(CLAVE_RESPALDO_PDF_REPORTES) || "{}") || {};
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
        localStorage.setItem(CLAVE_RESPALDO_PDF_REPORTES, JSON.stringify(mapa));
    } catch (_) {}
}

function configurarControlesColaDocumentos() {
    const contenedorLista = document.getElementById("listaDocumentos");
    if (!contenedorLista) return;

    contenedorLista.classList.remove("max-h-28");
    contenedorLista.classList.add("max-h-44", "overflow-y-auto", "pr-1", "space-y-1.5");

    const cajaDocumentos = contenedorLista.parentElement;
    if (!cajaDocumentos) return;

    let barraCabecera = cajaDocumentos.querySelector(".cola-docs-header");
    if (!barraCabecera) {
        const tituloOriginal = cajaDocumentos.querySelector("p");
        barraCabecera = document.createElement("div");
        barraCabecera.className = "cola-docs-header flex items-center justify-between gap-2 mb-1.5";

        const spanTitulo = document.createElement("span");
        spanTitulo.className = "font-bold text-[11px] text-slate-100";
        spanTitulo.textContent = tituloOriginal ? tituloOriginal.textContent : "Documentos";

        const btnLimpiarCola = document.createElement("button");
        btnLimpiarCola.id = "btnBorrarColaDocumentos";
        btnLimpiarCola.type = "button";
        btnLimpiarCola.textContent = "Borrar cola";
        btnLimpiarCola.className = "px-2 py-0.5 bg-slate-700 hover:bg-blue-600 text-slate-100 hover:text-white border border-slate-600 rounded text-[10px] font-semibold cursor-pointer shrink-0 transition-colors";
        btnLimpiarCola.addEventListener("click", () => {
            borrarTodaLaColaDocumentos();
        });

        barraCabecera.appendChild(spanTitulo);
        barraCabecera.appendChild(btnLimpiarCola);

        if (tituloOriginal) {
            tituloOriginal.replaceWith(barraCabecera);
        } else {
            cajaDocumentos.prepend(barraCabecera);
        }
    }
}

function borrarTodaLaColaDocumentos() {
    if (!Array.isArray(listaDeArchivos) || listaDeArchivos.length === 0) {
        alert("No hay documentos en la cola para borrar.");
        return;
    }

    if (!confirm(`¿Borrar todos los documentos de la cola (${listaDeArchivos.length})?`)) {
        return;
    }

    for (let i = 0; i < listaDeArchivos.length; i++) {
        const doc = listaDeArchivos[i];
        if (doc && doc.url) {
            revocarUrlSiEsBlob(doc.url);
        }
    }

    listaDeArchivos.length = 0;
    window.listaDeArchivos = listaDeArchivos;
    indiceDocumentoActivo = 0;

    const usuarioClaveActual = st.obtenerClaveUsuarioActual();
    st.guardarListaArchivosSegura([], usuarioClaveActual);
    try {
        sessionStorage.removeItem(st.claveDocActivoUsuario(usuarioClaveActual));
    } catch (_) {}

    actualizarListaDocumentos();
    limpiarVisorCuartoVacio();
}

function eliminarDocumentoDeCola(indice) {
    if (!Array.isArray(listaDeArchivos) || indice < 0 || indice >= listaDeArchivos.length) {
        return;
    }

    const docEliminado = listaDeArchivos[indice];
    const eraActivo = indice === indiceDocumentoActivo;

    listaDeArchivos.splice(indice, 1);
    if (docEliminado && docEliminado.url) {
        revocarUrlSiEsBlob(docEliminado.url);
    }

    window.listaDeArchivos = listaDeArchivos;
    const usuarioClaveActual = st.obtenerClaveUsuarioActual();
    st.guardarListaArchivosSegura(listaDeArchivos, usuarioClaveActual);

    if (listaDeArchivos.length === 0) {
        indiceDocumentoActivo = 0;
        try {
            sessionStorage.removeItem(st.claveDocActivoUsuario(usuarioClaveActual));
        } catch (_) {}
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
    st.guardarDocumentoActivoEnCuarto(docSiguiente.nombre, usuarioClaveActual);
    actualizarListaDocumentos();

    if (eraActivo || !document.getElementById("nombreDocumentoVisor")?.innerText) {
        mostrarEnVisor(docSiguiente);
    }
}

async function cargarCuartoDeUsuario(usuarioClave = st.obtenerClaveUsuarioActual()) {
    inicializarAvatarInteractivo();
    configurarControlesColaDocumentos();
    procesarEventosBorradoReportes();

    const archivosGuardados = localStorage.getItem(st.claveSesionArchivos(usuarioClave));
    if (archivosGuardados) {
        try {
            listaDeArchivos = JSON.parse(archivosGuardados);
        } catch (e) {
            listaDeArchivos = [];
        }
    } else {
        listaDeArchivos = [];
    }

    for (let i = 0; i < listaDeArchivos.length; i++) {
        const doc = listaDeArchivos[i];
        if (!doc.url || doc.url.startsWith("blob:")) {
            const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (urlDb) {
                listaDeArchivos[i] = { ...doc, url: urlDb };
            }
        }
    }

    window.listaDeArchivos = listaDeArchivos;

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        const valorGuardado = localStorage.getItem(st.claveBorradorInput(input.id, usuarioClave));
        input.value = valorGuardado || "";
    });

    aplicarFechaProcesamientoAutomatica();
    renderizarContadorSiCuarto(usuarioClave);

    if (listaDeArchivos.length > 0) {
        const docActivoNombre = sessionStorage.getItem(st.claveDocActivoUsuario(usuarioClave));
        const idxEncontrado = listaDeArchivos.findIndex(d => d.nombre === docActivoNombre);
        indiceDocumentoActivo = idxEncontrado !== -1 ? idxEncontrado : 0;
        const objetivo = listaDeArchivos[indiceDocumentoActivo];
        actualizarListaDocumentos();
        if (objetivo) {
            mostrarEnVisor(objetivo);
        }
    } else {
        indiceDocumentoActivo = 0;
        actualizarListaDocumentos();
        limpiarVisorCuartoVacio();
    }
}

function limpiarVisorCuartoVacio() {
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");
    if (tituloVisor) tituloVisor.innerText = "Seleccione un documento";
    if (lienzoVisor) {
        lienzoVisor.innerHTML = `
            <div class="bg-white shadow-md border border-slate-300 p-8 max-w-xl w-full text-center rounded">
                <div class="border-2 border-dashed border-slate-300 p-16 rounded bg-slate-50">
                    <p class="text-slate-800 font-bold mb-1">Sin documento seleccionado</p>
                    <p class="text-xs text-slate-500">Cuarto personal vacio para este usuario.</p>
                </div>
            </div>
        `;
    }
}

window.importarDocumentosDesdeDrive = async function (documentosEntrantes) {
    const listaEntrante = Array.isArray(documentosEntrantes)
        ? documentosEntrantes
        : (documentosEntrantes ? [documentosEntrantes] : []);

    if (listaEntrante.length === 0) return;

    const usuarioActual = st.obtenerClaveUsuarioActual();
    const baseUrl = obtenerUrlBaseBackend();
    let ultimoDocCargado = null;

    const TAMANO_LOTE = 2;
    for (let i = 0; i < listaEntrante.length; i += TAMANO_LOTE) {
        const lote = listaEntrante.slice(i, i + TAMANO_LOTE);
        for (let j = 0; j < lote.length; j++) {
            const item = lote[j];
            if (!item) continue;

            const nombrePdf = String(item.nombre || item.name || "documento_drive.pdf").trim();
            const driveId = item.id || item.fileId || "";
            let urlDoc = item.url || item.downloadUrl || item.webContentLink || "";

            if (item.blob instanceof Blob) {
                const archivoFile = new File([item.blob], nombrePdf, {
                    type: item.blob.type || "application/pdf"
                });
                await st.guardarPdfCuartoUsuario(archivoFile, usuarioActual);
                urlDoc = URL.createObjectURL(item.blob);
            } else if (!urlDoc && driveId) {
                urlDoc = `${baseUrl}/api/drive/archivo/${encodeURIComponent(driveId)}`;
            }

            if (!urlDoc) continue;

            const nuevoDoc = {
                nombre: nombrePdf,
                url: urlDoc,
                origen: "drive",
                driveId: driveId || undefined
            };

            listaDeArchivos.push(nuevoDoc);
            ultimoDocCargado = nuevoDoc;
        }
        await new Promise((r) => setTimeout(r, 20));
    }

    if (!ultimoDocCargado) return;

    window.listaDeArchivos = listaDeArchivos;
    indiceDocumentoActivo = listaDeArchivos.length - 1;

    st.guardarDocumentoActivoEnCuarto(ultimoDocCargado.nombre, usuarioActual);
    st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);

    actualizarListaDocumentos();
    mostrarEnVisor(ultimoDocCargado);

    if (typeof window.actualizarBarraCargaVisor === "function") {
        setTimeout(() => window.actualizarBarraCargaVisor(0, false), 250);
    }
};

window.addEventListener("drive:documentos-importados", (e) => {
    const detalle = e && e.detail ? (e.detail.documentos || e.detail.files || e.detail) : null;
    if (detalle) {
        window.importarDocumentosDesdeDrive(detalle);
    }
});

document.addEventListener("DOMContentLoaded", async () => {
    localStorage.removeItem("contadorGlobalSi");
    inicializarAvatarInteractivo();
    configurarControlesColaDocumentos();

    const usuarioInicial = st.obtenerClaveUsuarioActual();
    procesarEventosBorradoReportes();
    renderizarContadorSiCuarto(usuarioInicial);
    await cargarCuartoDeUsuario(usuarioInicial);
    await procesarColaEnviosPendientes();

    window.addEventListener("online", () => {
        procesarColaEnviosPendientes();
    });

    setInterval(() => {
        procesarColaEnviosPendientes();
    }, 8000);

    window.addEventListener("storage", (e) => {
        if (
            e.key === "eventos_borrado_reportes" ||
            e.key === CLAVE_SI_POR_FILA ||
            e.key === "lote_reportes_pendientes"
        ) {
            procesarEventosBorradoReportes();
            renderizarContadorSiCuarto(st.obtenerClaveUsuarioActual());
        }
    });

    window.addEventListener("reportes:fila-eliminada", (e) => {
        const detalle = e && e.detail ? e.detail : {};
        const idFila = detalle.idUnicoFila || detalle.filaId || detalle.idRegistro || "";
        const actor = detalle.usuario || detalle.usuarioIndexo || st.obtenerUsuarioIndexadorActual();
        const qty = Math.max(1, parseInt(detalle.cantidad ?? 1, 10) || 1);
        consumirTicketSiPorFila(idFila, actor, qty);
    });

    window.addEventListener("reportes:limpieza-total", (e) => {
        const detalle = e && e.detail ? e.detail : {};
        limpiarTicketsSiPorLimpiezaTotal(detalle.idsUnicosFila, detalle.borradosPorUsuario);
    });

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        input.addEventListener("input", () => {
            try {
                localStorage.setItem(st.claveBorradorInput(input.id, st.obtenerClaveUsuarioActual()), input.value);
            } catch (e) {
                console.warn("No se pudo guardar borrador:", e);
            }
        });
    });

    window.actualizarListaDocumentos = actualizarListaDocumentos;

    const btnIndexadoSup = document.getElementById("btnIndexadoSuperior");
    const btnIndexadoPan = document.getElementById("btnIndexadoPanel");

    [btnIndexadoSup, btnIndexadoPan].forEach(el => {
        if (el) {
            el.addEventListener("click", async () => {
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

                aplicarFechaProcesamientoAutomatica();
                const fechaProceso = document.getElementById('fechaProceso')?.value.trim() || new Date().toISOString().split('T')[0];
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

                const idUnicoFila = generarIdUnicoFila();
                const nombreArchivoGenerado = `${nroContrato}_${nombreCliente}.pdf`;
                ultimoNombreArchivo = nombreArchivoGenerado;
                const usuarioQueIndexo = st.obtenerUsuarioIndexadorActual();
                const usuarioClaveActual = st.obtenerClaveUsuarioActual();

                const ahora = new Date();
                const horas = String(ahora.getHours()).padStart(2, '0');
                const minutos = String(ahora.getMinutes()).padStart(2, '0');
                const horaActualStr = `${horas}:${minutos}`;

                const hoy = new Date();
                const dia = String(hoy.getDate()).padStart(2, '0');
                const mes = String(hoy.getMonth() + 1).padStart(2, '0');
                const anio = hoy.getFullYear();
                const fechaActualStr = `${dia}/${mes}/${anio}`;
                const corteEtiqueta = st.obtenerCorteActualEtiqueta();

                await st.guardarPdfLoteReporte(nombreArchivoGenerado, docActual, usuarioClaveActual);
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

                registrarTicketSiFila(idUnicoFila, usuarioQueIndexo, nombreArchivoGenerado);
                guardarRespaldoPdfEnDetalle(
                    [idUnicoFila, nombreArchivoGenerado, docActual.nombre],
                    pdfViajero,
                    datosContrato
                );
                st.acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta);

                const envioClienteOk = await guardarMetadataEnServidor(nombreArchivoGenerado, usuarioQueIndexo, idUnicoFila);
                incrementarContadorSi(usuarioClaveActual);

                let registrosGuardados = JSON.parse(localStorage.getItem("contratos_indexados")) || [];
                registrosGuardados.push(datosContrato);
                try {
                    localStorage.setItem("contratos_indexados", JSON.stringify(registrosGuardados));
                } catch (_) {
                    const sinPdfPesado = { ...datosContrato, pdfUrl: "", pdfDataUrl: "" };
                    registrosGuardados[registrosGuardados.length - 1] = sinPdfPesado;
                    try { localStorage.setItem("contratos_indexados", JSON.stringify(registrosGuardados)); } catch (_) {}
                }

                let controlTiempos = JSON.parse(localStorage.getItem("control_tiempos")) || [];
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
                try {
                    localStorage.setItem("control_tiempos", JSON.stringify(controlTiempos));
                } catch (err) {
                    console.warn("No se pudo guardar control_tiempos en localStorage (cuota llena):", err);
                }
                await guardarControlTiemposEnServidor(fechaActualStr, registroHoy);

                const [eliminado] = listaDeArchivos.splice(idxActivo, 1);
                if (eliminado && eliminado.url) {
                    revocarUrlSiEsBlob(eliminado.url);
                }
                window.listaDeArchivos = listaDeArchivos;
                st.guardarListaArchivosSegura(listaDeArchivos, usuarioClaveActual);
                limpiarBorradorFormulario(usuarioClaveActual);

                const inputsFormLimpiar = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea");
                inputsFormLimpiar.forEach(input => {
                    if (input.id !== "fechaProceso") input.value = "";
                });
                aplicarFechaProcesamientoAutomatica();

                if (listaDeArchivos.length > 0) {
                    if (indiceDocumentoActivo >= listaDeArchivos.length) {
                        indiceDocumentoActivo = 0;
                    }
                    const siguienteDoc = listaDeArchivos[indiceDocumentoActivo];
                    st.guardarDocumentoActivoEnCuarto(siguienteDoc.nombre, usuarioClaveActual);
                    actualizarListaDocumentos();
                    mostrarEnVisor(siguienteDoc);
                } else {
                    indiceDocumentoActivo = 0;
                    try { sessionStorage.removeItem(st.claveDocActivoUsuario(usuarioClaveActual)); } catch (_) {}
                    actualizarListaDocumentos();
                    limpiarVisorCuartoVacio();
                }

                if (envioClienteOk) {
                    alert(`✔ Contrato indexado (${docActual.nombre}) y confirmado en servidor (${corteEtiqueta}).`);
                } else {
                    alert(`⚠ Contrato guardado localmente y en cola de reintento (${docActual.nombre}). Se enviará automáticamente al servidor.`);
                }
            });
        }
    });

    const inputArchivoPdf = document.getElementById("inputArchivoPdf");

    if (inputArchivoPdf) {
        inputArchivoPdf.addEventListener("change", async (e) => {
            const archivos = Array.from(e.target.files || []);
            if (archivos.length === 0) return;

            const usuarioActual = st.obtenerClaveUsuarioActual();
            let ultimoDocAgregado = null;

            const TAMANO_LOTE = 2;
            for (let i = 0; i < archivos.length; i += TAMANO_LOTE) {
                const lote = archivos.slice(i, i + TAMANO_LOTE);
                for (let j = 0; j < lote.length; j++) {
                    const archivo = lote[j];
                    await st.guardarPdfCuartoUsuario(archivo, usuarioActual);

                    const urlDoc = URL.createObjectURL(archivo);
                    const nuevoDoc = { nombre: archivo.name, url: urlDoc };
                    listaDeArchivos.push(nuevoDoc);
                    indiceDocumentoActivo = listaDeArchivos.length - 1;
                    st.guardarDocumentoActivoEnCuarto(nuevoDoc.nombre, usuarioActual);
                    ultimoDocAgregado = nuevoDoc;
                }
                await new Promise((r) => setTimeout(r, 20));
            }

            window.listaDeArchivos = listaDeArchivos;
            st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);
            actualizarListaDocumentos();

            if (ultimoDocAgregado) {
                mostrarEnVisor(ultimoDocAgregado);
            }

            if (typeof window.actualizarBarraCargaVisor === "function") {
                setTimeout(() => window.actualizarBarraCargaVisor(0, false), 300);
            }

            inputArchivoPdf.value = "";
        });
    }

    const btnGuardar = document.getElementById("btnGuardar");
    if (btnGuardar) {
        btnGuardar.addEventListener("click", () => guardarMetadataEnServidor());
    }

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
        const actual = st.obtenerClaveUsuarioActual();
        procesarEventosBorradoReportes();
        if (actual !== ultimoUsuarioDetectado) {
            ultimoUsuarioDetectado = actual;
            await cargarCuartoDeUsuario(actual);
        } else {
            renderizarContadorSiCuarto(actual);
        }
    }, 1500);

    aplicarFechaProcesamientoAutomatica();
    setInterval(aplicarFechaProcesamientoAutomatica, 5000);

    window.addEventListener("pageshow", async () => {
        const actual = st.obtenerClaveUsuarioActual();
        ultimoUsuarioDetectado = actual;
        await cargarCuartoDeUsuario(actual);
        await procesarColaEnviosPendientes();
    });

    window.addEventListener("pagehide", () => {
        for (let i = 0; i < listaDeArchivos.length; i++) {
            const doc = listaDeArchivos[i];
            if (doc && doc.url) {
                revocarUrlSiEsBlob(doc.url);
            }
        }
    });
});

function incrementarContadorSi(usuarioClave = st.obtenerClaveUsuarioActual()) {
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioClave);
    const actualCuarto = st.obtenerContadorSiCuarto(claveObjetivo);
    const nuevoValor = st.guardarContadorSiCuarto(actualCuarto + 1, claveObjetivo);
    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        contadorSiActual = nuevoValor;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }
    }
}

function actualizarListaDocumentos() {
    configurarControlesColaDocumentos();

    const contenedor = document.getElementById("listaDocumentos");
    if (!contenedor) return;

    const contadorNoEl = document.getElementById("contadorNo");
    if (contadorNoEl) {
        contadorNoEl.innerText = listaDeArchivos.length;
    }

    if (listaDeArchivos.length === 0) {
        contenedor.innerHTML = `<p class="text-[11px] text-slate-300 py-1.5">Sin documentos en la cola.</p>`;
        limpiarVisorCuartoVacio();
        return;
    }

    const idxActivo = obtenerIndiceDocumentoActivo();
    const frag = document.createDocumentFragment();

    for (let index = 0; index < listaDeArchivos.length; index++) {
        const doc = listaDeArchivos[index];
        const filaDoc = document.createElement("div");
        filaDoc.className = `flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[12px] transition ${
            index === idxActivo ? 'bg-blue-600 font-semibold text-white' : 'bg-slate-700/80 hover:bg-slate-700 text-slate-100'
        }`;

        const linkDoc = document.createElement("a");
        linkDoc.href = "#";
        linkDoc.className = "flex-1 truncate cursor-pointer";
        linkDoc.title = doc.nombre;
        linkDoc.textContent = `📄 ${doc.nombre}`;

        linkDoc.addEventListener("click", (e) => {
            e.preventDefault();
            indiceDocumentoActivo = index;
            st.guardarDocumentoActivoEnCuarto(doc.nombre, st.obtenerClaveUsuarioActual());
            actualizarListaDocumentos();
            mostrarEnVisor(doc);
        });

        const btnBorrarUno = document.createElement("button");
        btnBorrarUno.type = "button";
        btnBorrarUno.title = `Quitar ${doc.nombre} de la cola`;
        btnBorrarUno.textContent = "✕";
        btnBorrarUno.className = "px-1.5 py-0.5 text-[10px] text-slate-200 hover:text-white hover:bg-slate-600 rounded cursor-pointer shrink-0 transition-colors";
        btnBorrarUno.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            eliminarDocumentoDeCola(index);
        });

        filaDoc.appendChild(linkDoc);
        filaDoc.appendChild(btnBorrarUno);
        frag.appendChild(filaDoc);
    }

    contenedor.replaceChildren(frag);
}

function mostrarEnVisor(doc) {
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");

    const idxResuelto = obtenerIndiceDocumentoActivo(doc);
    if (idxResuelto !== -1) {
        indiceDocumentoActivo = idxResuelto;
    }

    if (doc && doc.nombre) {
        st.guardarDocumentoActivoEnCuarto(doc.nombre, st.obtenerClaveUsuarioActual());
    }

    if (tituloVisor) {
        tituloVisor.innerText = doc.nombre;
    }

    if (lienzoVisor) {
        if (doc.url) {
            lienzoVisor.innerHTML = `<iframe src="${doc.url}" class="w-full h-full border-0 rounded"></iframe>`;
        } else {
            lienzoVisor.innerHTML = `
                <div class="bg-white p-8 border border-slate-300 rounded shadow-md text-center max-w-md">
                    <p class="font-bold text-slate-800 mb-2">${doc.nombre}</p>
                    <p class="text-xs text-slate-500">Vuelve a importar este archivo si recargaste la página.</p>
                </div>
            `;
        }
    }

    if (typeof window.actualizarBarraCargaVisor === "function") {
        setTimeout(() => window.actualizarBarraCargaVisor(0, false), 250);
    }
}

function actualizarVisorPagina() {
    const indicador = document.getElementById("indicadorPagina");
    if (indicador) {
        indicador.innerText = `${paginaActual} / ${totalPaginas}`;
    }
}

async function guardarMetadataEnServidor(nombreArchivoParam = "", usuarioIndexoParam = "", idUnicoFilaParam = "") {
    const nroContratoActual = document.getElementById('nroContrato')?.value.trim() || '';
    const nombreClienteActual = document.getElementById('nombreCliente')?.value.trim() || '';
    const nombreCalculado = (nroContratoActual && nombreClienteActual)
        ? `${nroContratoActual}_${nombreClienteActual}.pdf`
        : '';
    const docActivo = obtenerDocumentoActivoEnPantalla();

    const archivoFinal = nombreArchivoParam || ultimoNombreArchivo || nombreCalculado || docActivo?.nombre || listaDeArchivos[0]?.nombre || 'Sin nombre';
    const usuarioFinal = String(usuarioIndexoParam || st.obtenerUsuarioIndexadorActual()).trim();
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
        const response = await enviarJsonConConfirmacion("/api/clientes", data);
        marcarEnvioConfirmado(claveDedupe);
        console.log("Metadata guardada y confirmada en MySQL:", response);
        return true;
    } catch (err) {
        console.warn("Metadata en cola de reintento:", err);
        return false;
    }
}

async function guardarControlTiemposEnServidor(fechaStr, corte) {
    const cantidadPm = corte?.totalContratos || 1;
    const ahora = new Date();
    const anio = ahora.getFullYear();
    const mes = String(ahora.getMonth() + 1).padStart(2, "0");
    const dia = String(ahora.getDate()).padStart(2, "0");
    const horas = String(ahora.getHours()).padStart(2, "0");
    const minutos = String(ahora.getMinutes()).padStart(2, "0");
    const segundos = String(ahora.getSeconds()).padStart(2, "0");

    const fechaCreacionSql = `${anio}-${mes}-${dia} ${horas}:${minutos}:${segundos}`;
    const corteTag = corte?.corte || "";
    const claveDedupe = `/api/control-tiempos::${fechaStr}::${corteTag}`;

    const payloadControlTiempos = {
        fechaTurno: fechaStr,
        cantidad1: 1,
        horaInicio1: "10:00 a. m.",
        horaFin1: "11:30 a. m.",
        cantidad2: cantidadPm,
        horaInicio2: "11:00 a. m.",
        horaFin2: "17:00 p. m.",
        horasPorcentaje: "2:00",
        horasPorProceso: "6:00",
        totalHoras: "8:00",
        fechaCreacion: fechaCreacionSql
    };

    encolarEnvioPendiente("/api/control-tiempos", payloadControlTiempos);

    try {
        const response = await enviarJsonConConfirmacion("/api/control-tiempos", payloadControlTiempos);
        marcarEnvioConfirmado(claveDedupe);
        console.log("Control de tiempos confirmado en MySQL:", response);
        return true;
    } catch (err) {
        console.warn("Control de tiempos en cola de reintento:", err);
        return false;
    }
}

function limpiarBorradorFormulario(usuarioActual = st.obtenerClaveUsuarioActual()) {
    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        localStorage.removeItem(st.claveBorradorInput(input.id, usuarioActual));
        input.value = "";
    });
    aplicarFechaProcesamientoAutomatica();
}

function obtenerSesionRol() {
    try {
        const s = JSON.parse(localStorage.getItem("sesion_usuario"));
        return s && s.rol ? s.rol : null;
    } catch {
        return null;
    }
}

function esAdminActual() {
    return obtenerSesionRol() === "administrador";
}

function registrarHistorialBorrado(tipo, detalle, datos) {
    const sesion = JSON.parse(localStorage.getItem("sesion_usuario")) || {};
    const hist = JSON.parse(localStorage.getItem("historial_borrados")) || [];
    hist.unshift({
        id: Date.now(),
        tipo,
        detalle,
        usuario: sesion.user || "desconocido",
        rol: sesion.rol || "sin_rol",
        fecha: new Date().toLocaleString(),
        datos
    });
    if (hist.length > 50) hist.length = 50;
    localStorage.setItem("historial_borrados", JSON.stringify(hist));
}

function borrarFilaStorage(claveStorage, indice, etiqueta = "registro") {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede borrar filas.");
        return false;
    }
    const lista = JSON.parse(localStorage.getItem(claveStorage)) || [];
    if (indice < 0 || indice >= lista.length) return false;
    const [eliminada] = lista.splice(indice, 1);
    registrarHistorialBorrado("fila", `Eliminada fila de ${etiqueta}`, eliminada);
    localStorage.setItem(claveStorage, JSON.stringify(lista));
    return true;
}

function borrarTablaStorage(claveStorage, etiqueta = "tabla") {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede borrar tablas completas.");
        return false;
    }
    const lista = JSON.parse(localStorage.getItem(claveStorage)) || [];
    if (lista.length === 0) {
        alert("No hay registros para borrar.");
        return false;
    }
    if (!confirm(`¿Seguro que deseas borrar TODOS los registros de ${etiqueta}? Quedarán en el historial de borrados.`)) {
        return false;
    }
    registrarHistorialBorrado("tabla", `Borrado completo de ${etiqueta} (${lista.length} registros)`, lista);
    localStorage.setItem(claveStorage, JSON.stringify([]));
    return true;
}

function restaurarBorradoAccidental(idRegistro) {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede restaurar registros.");
        return false;
    }
    const hist = JSON.parse(localStorage.getItem("historial_borrados")) || [];
    const idx = hist.findIndex(h => h.id === idRegistro);
    if (idx === -1) return false;

    const item = hist[idx];
    if (item.tipo === "fila" && item.datos) {
        const actuales = JSON.parse(localStorage.getItem("contratos_indexados")) || [];
        actuales.push(item.datos);
        localStorage.setItem("contratos_indexados", JSON.stringify(actuales));
    } else if (item.tipo === "tabla" && Array.isArray(item.datos)) {
        localStorage.setItem("contratos_indexados", JSON.stringify(item.datos));
    }

    hist.splice(idx, 1);
    localStorage.setItem("historial_borrados", JSON.stringify(hist));
    return true;
}

function obtenerFechaHoyIso() {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const dia = String(hoy.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function obtenerFechaHoyLatam() {
    const hoy = new Date();
    const dia = String(hoy.getDate()).padStart(2, "0");
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const anio = hoy.getFullYear();
    return `${dia}/${mes}/${anio}`;
}

function aplicarFechaProcesamientoAutomatica() {
    const campoFecha = document.getElementById("fechaProceso");
    if (!campoFecha) return;

    const valorSistema = campoFecha.type === "date"
        ? obtenerFechaHoyIso()
        : obtenerFechaHoyLatam();

    if (campoFecha.value !== valorSistema) {
        campoFecha.value = valorSistema;
    }
    campoFecha.readOnly = true;
    campoFecha.setAttribute("aria-readonly", "true");
}