const CLAVE_RESPALDO_PDF_REPORTES = "respaldo_pdf_reportes";
window.CLAVE_SI_POR_FILA = window.CLAVE_SI_POR_FILA || "si_por_fila";
var CLAVE_SI_POR_FILA_LOCAL =
    typeof CLAVE_SI_POR_FILA_LOCAL !== "undefined"
        ? CLAVE_SI_POR_FILA_LOCAL
        : window.CLAVE_SI_POR_FILA;
const SELECTOR_CAMPOS_FORM = "#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']";
const MAX_PDF_BYTES_ESTADO = 8 * 1024 * 1024;
const st = window.IndexamientoStorage || null;
const ROLES_PERMITIDOS_IDX = new Set(["administrador", "usuario", "lector"]);

const estadoIdx = {
    paginaActual: 1,
    totalPaginas: 6,
    listaDeArchivos: [],
    indiceDocumentoActivo: 0,
    ultimoNombreArchivo: "",
    contadorSiActual: 0,
    tokenCargaVisor: 0,
    timerSyncEstadoServidor: null,
    sincronizandoEstadoServidor: false,
    almacenMemoria: new Map(),
    retirados: new Set(),
    indexados: new Set(),
};

const escaparHtmlIdx = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normNombre = (n) => String(n || "").trim().toLowerCase();
const esUrlVisorSegura = (url) => {
    const r = String(url || "").trim();
    if (!r || r.startsWith("/")) return Boolean(r);
    if (r.startsWith("blob:") || r.startsWith("data:application/pdf")) return true;
    try { const p = new URL(r, window.location.origin); return p.protocol === "https:" || p.protocol === "http:"; } catch (_) { return false; }
};

function marcarDocumentoComoRetirado(n) { const k = normNombre(n); if (k) estadoIdx.retirados.add(k); }
function marcarDocumentoComoIndexado(n) { const k = normNombre(n); if (k) { estadoIdx.indexados.add(k); estadoIdx.retirados.add(k); } }
function esDocumentoBloqueadoPorIndexacion(n) { const k = normNombre(n); return Boolean(k && (estadoIdx.indexados.has(k) || estadoIdx.retirados.has(k))); }
function permitirDocumentoReimportado(n) { const k = normNombre(n); if (k) { estadoIdx.retirados.delete(k); estadoIdx.indexados.delete(k); } }
const filtrarDocumentosNoRetirados = (docs) => Array.isArray(docs) ? docs.filter((d) => d?.nombre && !esDocumentoBloqueadoPorIndexacion(d.nombre)) : [];

const obtenerUrlBaseApiIdx = () => {
    if (typeof obtenerUrlBaseBackend === "function") {
        return String(obtenerUrlBaseBackend() || "").replace(/\/+$/, "");
    }
    if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
        return window.URL_BACKEND.trim().replace(/\/+$/, "");
    }
    if (["localhost", "127.0.0.1"].includes(window.location.hostname)) {
        return "http://localhost:3000";
    }
    return "";
};

const construirUrlApiIdx = (ruta) => {
    const base = obtenerUrlBaseApiIdx();
    const limpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
    return `${base}${limpia}`;
};

const leerMemoriaIdx = (k, d = null) => (estadoIdx.almacenMemoria.has(k) ? estadoIdx.almacenMemoria.get(k) : d);
const guardarMemoriaIdx = (k, v) => { estadoIdx.almacenMemoria.set(k, v); return true; };
const borrarMemoriaIdx = (k) => estadoIdx.almacenMemoria.delete(k);
const siguienteTokenCarga = () => ++estadoIdx.tokenCargaVisor;
const esTokenVigente = (t) => t === estadoIdx.tokenCargaVisor;
const pausaBreve = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const generarIdUnicoFila = () => `fila_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const revocarUrlSiEsBlob = (u) => { if (typeof u === "string" && u.startsWith("blob:")) try { URL.revokeObjectURL(u); } catch (_) {} };

function archivoBlobADataUrl(blob) {
    return new Promise((resolve) => {
        if (!(blob instanceof Blob)) return resolve("");
        const r = new FileReader();
        r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
        r.onerror = () => resolve("");
        r.readAsDataURL(blob);
    });
}

function obtenerSesionActivaIdx() {
    const seg = window.seguridadCentral;
    const desdeSeg = seg?.obtenerSesion?.() || seg?.sesionActual || null;
    const candidata = desdeSeg || window.GestorPermisos?.obtenerSesion?.() || window.sesionActivaServidor || window.__SESION_ACTIVA__ || null;
    if (!candidata || candidata.autenticado === false) return null;
    if (seg?.bloqueadoPorSeguridad && !desdeSeg) return null;
    return candidata;
}

function obtenerRolValidoIdx() {
    const rolGestor = window.GestorPermisos?.obtenerRol?.();
    const ses = obtenerSesionActivaIdx();
    const rol = String(rolGestor || ses?.rol || ses?.role || "").trim().toLowerCase();
    const normalizado = rol === "admin" ? "administrador" : rol;
    return ROLES_PERMITIDOS_IDX.has(normalizado) ? normalizado : "";
}

function exigirSesionIdx({ redirigir = false } = {}) {
    const ses = obtenerSesionActivaIdx();
    const rol = obtenerRolValidoIdx();
    const usuario = String(ses?.usuario || ses?.usuario_cedula || ses?.user || "").trim();
    const valida = Boolean(ses && ses.autenticado === true && rol && usuario);
    if (!valida && redirigir) {
        window.location.replace("login.html");
    }
    return valida;
}

function normalizarClaveActorSi(raw) {
    if (!exigirSesionIdx()) return "";
    const l = String(raw || "").trim();
    return l && typeof window.resolverClaveCuartoParaActor === "function" ? String(window.resolverClaveCuartoParaActor(l) || l).trim() : l;
}

function obtenerClaveUsuarioSiActual() {
    if (!exigirSesionIdx()) return "";
    const s = st?.obtenerClaveUsuarioActual?.();
    if (s) return String(s).trim();
    const ses = obtenerSesionActivaIdx();
    return String(ses?.usuario || ses?.usuario_cedula || ses?.user || "").trim();
}

function obtenerFechaFormateada(fmt = "iso", ref = new Date()) {
    const y = ref.getFullYear(), m = String(ref.getMonth() + 1).padStart(2, "0"), d = String(ref.getDate()).padStart(2, "0");
    if (fmt === "latam") return `${d}/${m}/${y}`;
    if (fmt === "sql") return `${y}-${m}-${d} ${String(ref.getHours()).padStart(2, "0")}:${String(ref.getMinutes()).padStart(2, "0")}:${String(ref.getSeconds()).padStart(2, "0")}`;
    return `${y}-${m}-${d}`;
}

function ponerFechaActualHoy(forzar = false) {
    const el = document.getElementById("fechaProceso");
    if (!el) return;
    const hoy = new Date();
    const val = el.type === "date" ? obtenerFechaFormateada("iso", hoy) : obtenerFechaFormateada("latam", hoy);
    if ((forzar || !el.value || el.readOnly) && el.value !== val) el.value = val;
}

function obtenerIndiceDocumentoActivo(ref = null) {
    if (!estadoIdx.listaDeArchivos.length) return (estadoIdx.indiceDocumentoActivo = 0, -1);
    if (ref) {
        const i = estadoIdx.listaDeArchivos.findIndex((d) => d === ref || (ref.nombre && d.nombre === ref.nombre && d.url === ref.url));
        if (i !== -1) return (estadoIdx.indiceDocumentoActivo = i);
    }
    if (estadoIdx.indiceDocumentoActivo < 0 || estadoIdx.indiceDocumentoActivo >= estadoIdx.listaDeArchivos.length) estadoIdx.indiceDocumentoActivo = 0;
    return estadoIdx.indiceDocumentoActivo;
}

const obtenerDocumentoActivoEnPantalla = () => { const i = obtenerIndiceDocumentoActivo(); return i === -1 ? null : estadoIdx.listaDeArchivos[i] || null; };

function recolectarBorradorFormularioActual() {
    const b = {};
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((el) => { if (el.id && el.id !== "fechaProceso") b[el.id] = String(el.value ?? ""); });
    return b;
}

function vaciarCamposFormularioEstricto() {
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((el) => {
        if (!el.id || el.id === "fechaProceso") return;
        el.value = "";
        el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    ponerFechaActualHoy(true);
}

function limpiarBorradorFormulario(usuarioActual = obtenerClaveUsuarioSiActual()) {
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((el) => {
        if (!el.id || el.id === "fechaProceso") return;
        st?.guardarBorradorInput?.(el.id, "", usuarioActual);
        borrarMemoriaIdx(st?.claveBorradorInput?.(el.id, usuarioActual) || `borrador_${usuarioActual}_${el.id}`);
        el.value = "";
    });
    ponerFechaActualHoy(true);
}

function construirPayloadEstadoServidor() {
    const activo = obtenerDocumentoActivoEnPantalla();
    const cola = filtrarDocumentosNoRetirados(estadoIdx.listaDeArchivos).map((doc) => {
        const pdf = typeof doc.pdfDataUrl === "string" && doc.pdfDataUrl.startsWith("data:application/pdf") ? doc.pdfDataUrl : (typeof doc.url === "string" && doc.url.startsWith("data:application/pdf") ? doc.url : "");
        return { nombre: String(doc.nombre).trim(), origen: String(doc.origen || (doc.driveId ? "drive" : "local")).trim(), driveId: doc.driveId ? String(doc.driveId).trim() : undefined, url: doc.url && !String(doc.url).startsWith("blob:") ? String(doc.url).trim() : "", pdfDataUrl: pdf || undefined };
    });
    const activoValido = activo?.nombre && !esDocumentoBloqueadoPorIndexacion(activo.nombre) ? String(activo.nombre).trim() : (cola[0]?.nombre || "");
    return { cola, documentoActivo: activoValido, borrador: recolectarBorradorFormularioActual() };
}

async function sincronizarEstadoConServidorAhora() {
    if (!exigirSesionIdx()) return null;
    try {
        estadoIdx.sincronizandoEstadoServidor = true;
        const resp = await fetch(construirUrlApiIdx("/api/indexamiento/estado"), { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(construirPayloadEstadoServidor()) });
        if (resp.status === 401 || resp.status === 403) return null;
        return resp.ok ? (await resp.json().catch(() => null))?.estado || null : null;
    } catch (_) { return null; } finally { estadoIdx.sincronizandoEstadoServidor = false; }
}

function programarSincronizacionEstadoServidor(delayMs = 450) {
    clearTimeout(estadoIdx.timerSyncEstadoServidor);
    estadoIdx.timerSyncEstadoServidor = setTimeout(() => { estadoIdx.timerSyncEstadoServidor = null; sincronizarEstadoConServidorAhora(); }, delayMs);
}

async function obtenerEstadoDesdeServidor() {
    if (!exigirSesionIdx()) return null;
    try {
        const resp = await fetch(construirUrlApiIdx("/api/indexamiento/estado"), { method: "GET", credentials: "include" });
        if (resp.status === 401 || resp.status === 403) return null;
        return resp.ok ? (await resp.json().catch(() => null))?.estado || null : null;
    } catch (_) { return null; }
}

async function limpiarEstadoEnServidor() {
    clearTimeout(estadoIdx.timerSyncEstadoServidor); estadoIdx.timerSyncEstadoServidor = null;
    try { return (await fetch(construirUrlApiIdx("/api/indexamiento/estado"), { method: "DELETE", credentials: "include" })).ok; } catch (_) { return false; }
}

function guardarContadorSiPorClave(_k, _v) {
    // Prohibido persistir el contador SI en RAM/Map/Store: MySQL es la unica fuente.
}

function leerContadorSiPorClave(_k) {
    return 0;
}

function aplicarValorContadorSiEnUi(usuarioClave, totalValor) {
    if (!exigirSesionIdx()) return;
    const clave = String(usuarioClave || obtenerClaveUsuarioSiActual() || "").trim();
    const norm = normalizarClaveActorSi(clave);
    const valorMySql = Math.max(0, Number(totalValor) || 0);

    estadoIdx.contadorSiActual = window.contadorSiActual = valorMySql;
    window.__CONTADORES_SI_POR_USUARIO__ = { [clave || norm]: valorMySql };

    const el = document.getElementById("contadorSi");
    if (el) el.textContent = String(valorMySql);
    window.renderizarContadorSiCuarto?.(clave || norm, valorMySql);
}

async function sincronizarContadorSiDesdeServidor(usuarioClave = obtenerClaveUsuarioSiActual()) {
    if (!exigirSesionIdx()) return null;
    const usuarioLimpio = String(usuarioClave || obtenerClaveUsuarioSiActual() || "").trim();
    const objetivo = normalizarClaveActorSi(usuarioLimpio).toLowerCase();
    if (!objetivo) return null;

    try {
        const r = await fetch(
            construirUrlApiIdx(`/api/usuarios/contador-si?usuario=${encodeURIComponent(usuarioLimpio)}`),
            { method: "GET", credentials: "include", cache: "no-store" }
        );
        if (r.status === 401 || r.status === 403 || !r.ok) return null;

        const d = await r.json().catch(() => null);
        const raw = d?.contador_si ?? d?.contadorSi ?? d?.usuario?.contador_si;
        if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) return null;

        const valorMySql = Math.max(0, Number(raw));
        aplicarValorContadorSiEnUi(usuarioLimpio, valorMySql);
        return valorMySql;
    } catch (_) {
        return null;
    }
}

async function aplicarRestaSiSoloAlDueno({ idFila = "", autorIndexador = "", cantidad = 1 }) {
    if (!exigirSesionIdx()) return false;
    const actual = normalizarClaveActorSi(obtenerClaveUsuarioSiActual());
    const dueno = normalizarClaveActorSi(autorIndexador || actual);
    if (!dueno || !actual || dueno !== actual) return false;

    const desc = Math.max(1, parseInt(cantidad ?? 1, 10) || 1);
    try {
        const resp = await fetch(construirUrlApiIdx("/api/usuarios/contador-si/restar"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ usuario: actual, idFila, cantidad: desc })
        });
        if (!resp.ok) return false;
        await sincronizarContadorSiDesdeServidor(actual);
        return true;
    } catch (_) {
        return false;
    }
}

function guardarRespaldoPdfEnDetalle(claves, pdfPayload, meta = {}) {
    if (!pdfPayload) return;
    const mapa = { ...(leerMemoriaIdx(CLAVE_RESPALDO_PDF_REPORTES, {}) || {}) };
    (Array.isArray(claves) ? claves : [claves]).forEach((raw) => {
        const k = String(raw || "").trim().toLowerCase();
        if (k) mapa[k] = { idUnicoFila: meta.idUnicoFila || "", pdfUrl: pdfPayload, pdfDataUrl: pdfPayload, archivo: meta.archivo || raw, documentoOrigen: meta.documentoOrigen || "", horaRegistro: meta.horaRegistro || "", usuarioIndexo: meta.usuarioIndexo || "", actualizadoEn: Date.now() };
    });
    guardarMemoriaIdx(CLAVE_RESPALDO_PDF_REPORTES, mapa);
    window.__RESPALDO_PDF_REPORTES__ = mapa;
}