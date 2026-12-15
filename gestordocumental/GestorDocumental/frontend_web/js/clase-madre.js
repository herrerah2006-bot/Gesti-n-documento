class BaseSistema {
    static URL_BACKEND_DEFECTO = "https://gesti-n-documento.onrender.com";
    static TIEMPO_ESPERA_MS = 70000;

    constructor(nombreModulo = "modulo") {
        this.nombreModulo = nombreModulo;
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
                credentials: opciones.credentials || "include",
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

    leerTexto(clave, defecto = "") {
        try {
            const raw = localStorage.getItem(clave);
            return raw !== null ? raw : defecto;
        } catch (_) {
            return defecto;
        }
    }

    guardarTexto(clave, valor) {
        try {
            localStorage.setItem(clave, String(valor ?? ""));
            return true;
        } catch (_) {
            return false;
        }
    }

    borrarClave(clave) {
        try {
            localStorage.removeItem(clave);
            return true;
        } catch (_) {
            return false;
        }
    }

    obtenerSesion() {
        const seg = window.seguridadCentral;
        if (seg && typeof seg.tieneSesionValida === "function" && seg.tieneSesionValida()) {
            return seg.sesionActual;
        }
        return null;
    }

    obtenerUsuarioActual(defecto = "") {
        const sesion = this.obtenerSesion();
        const usuario = sesion && (sesion.usuario || sesion.user || sesion.correo || sesion.email);
        return usuario && String(usuario).trim() ? String(usuario).trim() : defecto;
    }

    obtenerRolActual(defecto = "") {
        const sesion = this.obtenerSesion();
        const rol = sesion && sesion.rol;
        return rol && String(rol).trim() ? String(rol).trim().toLowerCase() : defecto;
    }

    esAdmin() {
        return this.obtenerRolActual("") === "administrador";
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