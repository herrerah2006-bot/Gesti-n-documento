class SeguridadCentral {
    constructor(opciones = {}) {
        const baseBackend = this._resolverBaseBackend(opciones.baseBackend);
        this.endpointSesion = opciones.endpointSesion || `${baseBackend}/api/auth/sesion`;
        this.rolesValidos = new Set(opciones.rolesValidos || ["administrador", "usuario", "lector"]);
        this.paginasPublicas = new Set(
            (opciones.paginasPublicas || ["", "login.html"]).map((p) => String(p).toLowerCase())
        );
        this.clavesProhibidas = new Set(opciones.clavesProhibidas || [
            "sesion_usuario",
            "usuario",
            "rol",
            "token",
            "auth_token",
            "admin",
            "permisos"
        ]);
        this.sesionActual = null;
        this.promesaSesion = null;
        this.bloqueadoPorSeguridad = false;
        this._listeners = new Set();
        this._ultimoEstadoNotificado = "";
        this._redirigiendo = false;
        this._consultaCompletada = false;
    }

    _resolverBaseBackend(baseOpcional) {
        if (baseOpcional && String(baseOpcional).trim()) {
            return String(baseOpcional).trim().replace(/\/+$/, "");
        }
        if (typeof window !== "undefined") {
            if (typeof window.obtenerUrlBaseBackend === "function") {
                const base = String(window.obtenerUrlBaseBackend() || "").trim().replace(/\/+$/, "");
                if (base) return base;
            }
            if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
                return "http://localhost:3000";
            }
            if (window.location.protocol === "http:" || window.location.protocol === "https:") {
                return window.location.origin;
            }
        }
        return "";
    }

    _obtenerPaginaActual() {
        if (typeof window === "undefined") return "";
        const limpio = String(window.location.pathname || "").split("?")[0].split("#")[0];
        return (limpio.split("/").pop() || "").toLowerCase();
    }

    esRutaPublica() {
        return this.paginasPublicas.has(this._obtenerPaginaActual());
    }

    ocultarVistaPrivada() {
        if (typeof document === "undefined" || this.esRutaPublica()) return;
        if (document.documentElement) {
            document.documentElement.style.visibility = "hidden";
        }
    }

    mostrarVistaPrivada() {
        if (typeof document === "undefined" || !document.documentElement) return;
        document.documentElement.style.visibility = "";
    }

    redirigirALogin(loginUrl = "login.html") {
        if (typeof window === "undefined" || this._redirigiendo) return;
        if (this.esRutaPublica()) {
            this.mostrarVistaPrivada();
            return;
        }
        this._redirigiendo = true;
        this.ocultarVistaPrivada();
        window.location.replace(loginUrl);
    }

    obtenerSesion() {
        if (this.bloqueadoPorSeguridad || !this.tieneSesionValida()) return null;
        return this.sesionActual;
    }

    onCambioEstado(fn) {
        if (typeof fn === "function") this._listeners.add(fn);
    }

    _notificar(estado) {
        const firma = `${this.bloqueadoPorSeguridad ? "1" : "0"}|${this.sesionActual?.usuario || ""}|${this.sesionActual?.rol || ""}|${estado?.motivo || ""}`;
        if (firma === this._ultimoEstadoNotificado) return;
        this._ultimoEstadoNotificado = firma;

        if (typeof window !== "undefined") {
            window.__SESION_ACTIVA__ = this.tieneSesionValida() ? this.sesionActual : null;
        }

        this._listeners.forEach((fn) => {
            try { fn(estado, this.obtenerSesion()); } catch (_) {}
        });

        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("seguridad:sesion-actualizada", {
                detail: { estado, sesion: this.obtenerSesion() }
            }));
        }
    }

    iniciar() {
        if (this.promesaSesion) return this.promesaSesion;
        this.ocultarVistaPrivada();
        this.limpiarAlmacenamiento();
        this.promesaSesion = this.cargarSesion().finally(() => {
            this.promesaSesion = null;
        });
        return this.promesaSesion;
    }

    esperarSesion() {
        return this.promesaSesion || this.iniciar();
    }

    limpiarAlmacenamiento() {
        this.clavesProhibidas.forEach((clave) => {
            try { localStorage.removeItem(clave); } catch (_) {}
            try { sessionStorage.removeItem(clave); } catch (_) {}
        });
    }

    bloquearPorSeguridad(motivo = "sesion_protegida") {
        const yaBloqueado = this.bloqueadoPorSeguridad && this.sesionActual === null;
        this.bloqueadoPorSeguridad = true;
        this.sesionActual = null;
        if (!yaBloqueado) {
            this._notificar({ bloqueado: true, motivo });
        }
    }

    cerrarSesion(motivo = "sesion_cerrada") {
        this.limpiarAlmacenamiento();
        this.promesaSesion = null;
        this.sesionActual = null;
        this.bloqueadoPorSeguridad = false;
        this._consultaCompletada = false;
        this._redirigiendo = false;
        this._ultimoEstadoNotificado = "";
        if (typeof window !== "undefined") {
            window.__SESION_ACTIVA__ = null;
        }
        this._notificar({ bloqueado: false, motivo });
    }

    limpiarSesion(motivo = "sesion_limpiada") {
        this.cerrarSesion(motivo);
    }

    async logoutBackend() {
        const base = this._resolverBaseBackend();
        const rutas = [`${base}/api/auth/logout`, `${base}/api/usuarios/logout`];
        for (const ruta of rutas) {
            try {
                const resp = await fetch(ruta, {
                    method: "POST",
                    credentials: "include",
                    keepalive: true
                });
                if (resp.status !== 404) break;
            } catch (_) {}
        }
        this.cerrarSesion("logout_usuario");
    }

    establecerSesion(sesionData = null) {
        const usuario = String(sesionData?.usuario ?? sesionData?.user ?? "").trim();
        const rol = String(sesionData?.rol ?? sesionData?.role ?? "").trim().toLowerCase();

        if (!usuario || !this.rolesValidos.has(rol)) {
            this.bloquearPorSeguridad("sesion_invalida");
            return null;
        }

        this.limpiarAlmacenamiento();
        this.bloqueadoPorSeguridad = false;
        this._redirigiendo = false;
        this._consultaCompletada = true;
        this._ultimoEstadoNotificado = "";
        this.sesionActual = {
            ...sesionData,
            autenticado: true,
            usuario,
            user: usuario,
            rol
        };
        this.mostrarVistaPrivada();
        this._notificar({ bloqueado: false, motivo: "sesion_establecida" });
        return this.sesionActual;
    }

    async cargarSesion() {
        try {
            const res = await fetch(this.endpointSesion, {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            this._consultaCompletada = true;
            if (!res.ok) {
                this.bloquearPorSeguridad(res.status === 401 || res.status === 403 ? "sesion_invalida" : "error_http_sesion");
                return null;
            }
            const data = await res.json();
            const rol = String(data?.rol || "").trim().toLowerCase();
            const usuario = String(data?.usuario || "").trim();

            if (!data || data.autenticado !== true || !usuario || !this.rolesValidos.has(rol)) {
                this.bloquearPorSeguridad("sin_autenticacion");
                return null;
            }

            this.bloqueadoPorSeguridad = false;
            this._redirigiendo = false;
            this.sesionActual = { ...data, autenticado: true, usuario, user: usuario, rol };
            this.mostrarVistaPrivada();
            this._notificar({ bloqueado: false, motivo: "sesion_activa" });
            return this.sesionActual;
        } catch (_) {
            this._consultaCompletada = true;
            this.bloquearPorSeguridad("error_red_sesion");
            return null;
        }
    }

    async exigirSesionORedirigir(loginUrl = "login.html") {
        if (this.esRutaPublica()) {
            this.mostrarVistaPrivada();
            return true;
        }
        if (this._redirigiendo) return false;
        this.ocultarVistaPrivada();
        await this.esperarSesion();
        if (!this.tieneSesionValida()) {
            this.redirigirALogin(loginUrl);
            return false;
        }
        this.mostrarVistaPrivada();
        return true;
    }

    tieneSesionValida() {
        return Boolean(
            !this.bloqueadoPorSeguridad &&
            this.sesionActual &&
            this.sesionActual.autenticado === true &&
            String(this.sesionActual.usuario || "").trim() &&
            this.rolesValidos.has(String(this.sesionActual.rol || "").trim().toLowerCase())
        );
    }

    tieneRol(rolRequerido) {
        return Boolean(
            this.tieneSesionValida() &&
            this.sesionActual.rol === String(rolRequerido || "").trim().toLowerCase()
        );
    }
}

const instanciaSeguridad = new SeguridadCentral();
window.seguridadCentral = instanciaSeguridad;

window.addEventListener("pageshow", (event) => {
    if (event.persisted && !instanciaSeguridad.esRutaPublica()) {
        instanciaSeguridad.cerrarSesion("bfcache_revalidacion");
        instanciaSeguridad.exigirSesionORedirigir("login.html");
    }
});