class BaseSistema {
    static TIEMPO_ESPERA_MS = 70000;

    constructor(nombreModulo = "modulo") {
        this.nombreModulo = nombreModulo;
        this._almacenMemoria = new Map();
    }

    obtenerUrlBackend() {
        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }

        const guardada = this.leerTexto("url_backend", "");
        if (guardada && guardada.trim()) {
            return guardada.trim().replace(/\/+$/, "");
        }

        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }

        return "";
    }

    obtenerTokenSesion() {
        const seg = window.seguridadCentral || window.SeguridadCentral;
        if (seg && typeof seg.obtenerToken === "function") {
            try {
                const t = seg.obtenerToken();
                if (t) return String(t).trim();
            } catch (_) {}
        }
        const sesion = this.obtenerSesion();
        const token = sesion?.token || sesion?.accessToken || seg?.token || "";
        return token ? String(token).trim() : "";
    }

    async pedirJson(ruta, opciones = {}) {
        const base = this.obtenerUrlBackend();
        const url = ruta.startsWith("http")
            ? ruta
            : `${base}${ruta.startsWith("/") ? "" : "/"}${ruta}`;

        const controlador = new AbortController();
        const timeoutMs = Math.max(1000, Number(opciones.timeoutMs) || BaseSistema.TIEMPO_ESPERA_MS);
        const timer = setTimeout(() => controlador.abort(), timeoutMs);

        const headers = {
            ...(opciones.headers || {})
        };
        const esFormData = typeof FormData !== "undefined" && opciones.body instanceof FormData;
        if (!esFormData && opciones.body !== undefined && !headers["Content-Type"]) {
            headers["Content-Type"] = "application/json";
        }

        const token = this.obtenerTokenSesion();
        if (token && !headers.Authorization) {
            headers.Authorization = `Bearer ${token}`;
        }

        const { timeoutMs: _timeoutMs, ...fetchOpciones } = opciones;

        try {
            const resp = await fetch(url, {
                ...fetchOpciones,
                credentials: opciones.credentials || "include",
                signal: controlador.signal,
                headers
            });

            const texto = await resp.text().catch(() => "");
            let data = {};
            if (texto) {
                try {
                    data = JSON.parse(texto);
                } catch (_) {
                    data = { mensaje: texto.slice(0, 200) };
                }
            }

            return {
                ok: resp.ok,
                status: resp.status,
                noAutorizado: resp.status === 401 || resp.status === 403,
                noEncontrado: resp.status === 404,
                data
            };
        } catch (err) {
            const esTimeout = err && err.name === "AbortError";
            return {
                ok: false,
                status: 0,
                noAutorizado: false,
                noEncontrado: false,
                data: {
                    mensaje: esTimeout
                        ? "El servidor tardó demasiado en responder."
                        : (err?.message || "Error de conexión con el servidor.")
                }
            };
        } finally {
            clearTimeout(timer);
        }
    }

    leerDato(clave, defecto = null) {
        if (!this._almacenMemoria.has(clave)) return defecto;
        return this._almacenMemoria.get(clave);
    }

    guardarDato(clave, valor) {
        this._almacenMemoria.set(clave, valor);
        return true;
    }

    leerTexto(clave, defecto = "") {
        if (!this._almacenMemoria.has(clave)) return defecto;
        const val = this._almacenMemoria.get(clave);
        return val !== null && val !== undefined ? String(val) : defecto;
    }

    guardarTexto(clave, valor) {
        this._almacenMemoria.set(clave, String(valor ?? ""));
        return true;
    }

    borrarClave(clave) {
        return this._almacenMemoria.delete(clave);
    }

    obtenerSesion() {
        const seg = window.seguridadCentral || window.SeguridadCentral;
        if (seg && typeof seg.tieneSesionValida === "function" && seg.tieneSesionValida()) {
            return seg.sesionActual || (typeof seg.obtenerSesion === "function" ? seg.obtenerSesion() : null);
        }
        if (seg && typeof seg.obtenerSesion === "function") {
            return seg.obtenerSesion();
        }
        return window.sesionActivaServidor || window.__SESION_ACTIVA__ || null;
    }

    obtenerUsuarioActual(defecto = "") {
        const sesion = this.obtenerSesion();
        const usuario = sesion && (sesion.usuario || sesion.user || sesion.correo || sesion.email);
        return usuario && String(usuario).trim() ? String(usuario).trim() : defecto;
    }

    obtenerRolActual(defecto = "") {
        const sesion = this.obtenerSesion();
        const rol = sesion && (sesion.rol || sesion.role);
        if (!rol || !String(rol).trim()) return defecto;
        const limpio = String(rol).trim().toLowerCase();
        return limpio === "admin" ? "administrador" : limpio;
    }

    esAdmin() {
        const rol = this.obtenerRolActual("");
        return rol === "administrador" || rol === "admin";
    }

    sanitizarParte(valor) {
        return String(valor || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "_");
    }

    generarId(prefijo = "id") {
        return `${prefijo}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    obtenerFechaIso(fechaRef = new Date()) {
        const anio = fechaRef.getFullYear();
        const mes = String(fechaRef.getMonth() + 1).padStart(2, "0");
        const dia = String(fechaRef.getDate()).padStart(2, "0");
        return `${anio}-${mes}-${dia}`;
    }

    obtenerFechaLatam(fechaRef = new Date()) {
        const dia = String(fechaRef.getDate()).padStart(2, "0");
        const mes = String(fechaRef.getMonth() + 1).padStart(2, "0");
        const anio = fechaRef.getFullYear();
        return `${dia}/${mes}/${anio}`;
    }

    obtenerFechaSql(fechaRef = new Date()) {
        const horas = String(fechaRef.getHours()).padStart(2, "0");
        const minutos = String(fechaRef.getMinutes()).padStart(2, "0");
        const segundos = String(fechaRef.getSeconds()).padStart(2, "0");
        return `${this.obtenerFechaIso(fechaRef)} ${horas}:${minutos}:${segundos}`;
    }

    ponerTexto(idElemento, valor) {
        const el = document.getElementById(idElemento);
        if (!el) return false;
        el.textContent = String(valor ?? "");
        return true;
    }
}

window.BaseSistema = BaseSistema;
window.baseSistema = new BaseSistema("sistema");
window.obtenerUrlBaseBackend = () => window.baseSistema.obtenerUrlBackend();