class BaseSistema {
    static URL_BACKEND_DEFECTO = "https://gesti-n-documento.onrender.com";
    static TIEMPO_ESPERA_MS = 10000;

    constructor(nombreModulo = "modulo") {
        this.nombreModulo = nombreModulo;
    }

    obtenerUrlBackend() {
        try {
            if (typeof window.obtenerUrlBaseBackend === "function") {
                const u = window.obtenerUrlBaseBackend();
                if (u && String(u).trim()) return String(u).trim().replace(/\/+$/, "");
            }
        } catch (_) {}

        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }

        try {
            const guardada = localStorage.getItem("url_backend");
            if (guardada && guardada.trim()) return guardada.trim().replace(/\/+$/, "");
        } catch (_) {}

        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }

        return BaseSistema.URL_BACKEND_DEFECTO;
    }

    async pedirJson(ruta, opciones = {}) {
        const base = this.obtenerUrlBackend();
        const url = ruta.startsWith("http")
            ? ruta
            : `${base}${ruta.startsWith("/") ? "" : "/"}${ruta}`;

        const controlador = new AbortController();
        const timer = setTimeout(
            () => controlador.abort(),
            opciones.timeoutMs || BaseSistema.TIEMPO_ESPERA_MS
        );

        try {
            const resp = await fetch(url, {
                ...opciones,
                signal: controlador.signal,
                headers: {
                    "Content-Type": "application/json",
                    ...(opciones.headers || {})
                }
            });
            const data = await resp.json().catch(() => ({}));
            return { ok: resp.ok, status: resp.status, data };
        } catch (err) {
            const esTimeout = err && err.name === "AbortError";
            return {
                ok: false,
                status: 0,
                data: {
                    mensaje: esTimeout
                        ? "El servidor tardó demasiado en responder."
                        : (err.message || "Error de conexión con el servidor.")
                }
            };
        } finally {
            clearTimeout(timer);
        }
    }

    leerDato(clave, defecto = null) {
        try {
            const raw = localStorage.getItem(clave);
            return raw !== null ? JSON.parse(raw) : defecto;
        } catch (_) {
            return defecto;
        }
    }

    guardarDato(clave, valor) {
        try {
            localStorage.setItem(clave, JSON.stringify(valor));
            return true;
        } catch (_) {
            return false;
        }
    }
}

window.BaseSistema = BaseSistema;