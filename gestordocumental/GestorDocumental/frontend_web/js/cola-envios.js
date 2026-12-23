const CLAVE_ENVIOS_PENDIENTES = "envios_pendientes_backend";
const MAX_INTENTOS_ENVIO = 5;

let reintentandoEnvios = false;

function obtenerUrlBaseBackend() {
    if (window.baseSistema && typeof window.baseSistema.obtenerUrlBackend === "function") {
        return String(window.baseSistema.obtenerUrlBackend() || "").replace(/\/+$/, "");
    }
    if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
        return window.URL_BACKEND.trim().replace(/\/+$/, "");
    }
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
        return "http://localhost:3000";
    }
    return "";
}

function resolverUrlEnvio(endpoint) {
    if (/^https?:\/\//i.test(endpoint)) {
        return endpoint;
    }
    const base = obtenerUrlBaseBackend();
    const ruta = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    return base ? `${base}${ruta}` : ruta;
}

function leerColaEnviosPendientes() {
    if (window.baseSistema && typeof window.baseSistema.leerDato === "function") {
        const datos = window.baseSistema.leerDato(CLAVE_ENVIOS_PENDIENTES, []);
        return Array.isArray(datos) ? datos : [];
    }
    return [];
}

function guardarColaEnviosPendientes(cola) {
    if (window.baseSistema && typeof window.baseSistema.guardarDato === "function") {
        window.baseSistema.guardarDato(CLAVE_ENVIOS_PENDIENTES, Array.isArray(cola) ? cola : []);
    }
}

function encolarEnvioPendiente(endpoint, payload, idUnicoFila = "") {
    if (!endpoint || !payload || typeof payload !== "object") return;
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

function actualizarEstadoIntentoEnvio(idEnvio, errorMsg = "", esErrorCliente = false) {
    const cola = leerColaEnviosPendientes();
    const idx = cola.findIndex(item => item.idEnvio === idEnvio);
    if (idx === -1) return;

    const intentos = (cola[idx].intentos || 0) + 1;
    cola[idx].intentos = intentos;
    cola[idx].ultimoError = String(errorMsg || "");
    cola[idx].actualizadoEn = Date.now();

    if (esErrorCliente || intentos >= MAX_INTENTOS_ENVIO) {
        cola[idx].estado = "fallido";
    }
    guardarColaEnviosPendientes(cola);
}

async function enviarJsonConConfirmacion(endpoint, payload, timeoutMs = 12000) {
    const url = resolverUrlEnvio(endpoint);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers = { "Content-Type": "application/json; charset=UTF-8" };
    const token = window.baseSistema?.obtenerTokenSesion?.();
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    try {
        const res = await fetch(url, {
            method: "POST",
            headers,
            credentials: "include",
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const texto = await res.text().catch(() => "");
        let dataJson = null;
        if (texto) {
            try {
                dataJson = JSON.parse(texto);
            } catch (_) {
                dataJson = { ok: res.ok };
            }
        }

        if (!res.ok) {
            const err = new Error(dataJson?.error || dataJson?.mensaje || `HTTP ${res.status}`);
            err.status = res.status;
            err.esErrorCliente = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
            throw err;
        }

        if (dataJson && (dataJson.ok === false || dataJson.success === false || dataJson.error)) {
            const err = new Error(dataJson.error || "Respuesta rechazada por el servidor");
            err.status = res.status;
            err.esErrorCliente = false;
            throw err;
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
                actualizarEstadoIntentoEnvio(item.idEnvio, err?.message || err, Boolean(err?.esErrorCliente));
                if (!err?.esErrorCliente) {
                    break;
                }
            }
        }
    } finally {
        reintentandoEnvios = false;
    }
}

Object.assign(window, {
    obtenerUrlBaseBackend,
    resolverUrlEnvio,
    leerColaEnviosPendientes,
    guardarColaEnviosPendientes,
    encolarEnvioPendiente,
    marcarEnvioConfirmado,
    actualizarEstadoIntentoEnvio,
    enviarJsonConConfirmacion,
    procesarColaEnviosPendientes
});