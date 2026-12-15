const CLAVE_ENVIOS_PENDIENTES = "envios_pendientes_backend";
const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";

let reintentandoEnvios = false;

function obtenerUrlBaseBackend() {
    if (window.baseSistema && typeof window.baseSistema.obtenerUrlBackend === "function") {
        return window.baseSistema.obtenerUrlBackend();
    }
    if (URL_BACKEND_EXTERNO.trim()) {
        return URL_BACKEND_EXTERNO.trim().replace(/\/+$/, "");
    }
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        return window.location.origin;
    }
    return "http://192.168.168.64:8080";
}

function leerColaEnviosPendientes() {
    if (window.baseSistema && typeof window.baseSistema.leerDato === "function") {
        const datos = window.baseSistema.leerDato(CLAVE_ENVIOS_PENDIENTES, []);
        return Array.isArray(datos) ? datos : [];
    }
    try {
        const raw = JSON.parse(localStorage.getItem(CLAVE_ENVIOS_PENDIENTES) || "[]");
        return Array.isArray(raw) ? raw : [];
    } catch (_) {
        return [];
    }
}

function guardarColaEnviosPendientes(cola) {
    if (window.baseSistema && typeof window.baseSistema.guardarDato === "function") {
        window.baseSistema.guardarDato(CLAVE_ENVIOS_PENDIENTES, cola);
        return;
    }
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
    const url = endpoint.startsWith("http")
        ? endpoint
        : `${baseUrl}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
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
            } catch (err) {
                actualizarEstadoIntentoEnvio(item.idEnvio, err?.message || err);
                break;
            }
        }
    } finally {
        reintentandoEnvios = false;
    }
}

Object.assign(window, {
    obtenerUrlBaseBackend,
    leerColaEnviosPendientes,
    guardarColaEnviosPendientes,
    encolarEnvioPendiente,
    marcarEnvioConfirmado,
    actualizarEstadoIntentoEnvio,
    enviarJsonConConfirmacion,
    procesarColaEnviosPendientes
});