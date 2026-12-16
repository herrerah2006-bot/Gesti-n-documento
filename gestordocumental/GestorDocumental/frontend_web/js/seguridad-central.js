class SeguridadCentral {
    constructor(opciones = {}) {
        const baseBackend = opciones.baseBackend || "https://gesti-n-documento.onrender.com";
        this.endpointSesion = opciones.endpointSesion || `${baseBackend}/api/auth/sesion`;
        this.rolesValidos = new Set(opciones.rolesValidos || ["administrador", "usuario", "lector"]);
        this.clavesProhibidas = new Set(opciones.clavesProhibidas || [
            "sesion_usuario",
            "usuario",
            "rol",
            "token",
            "auth_token",
            "admin",
            "permisos"
        ]);
        this.tiempoInactividadMs = opciones.tiempoInactividadMs || 3 * 60 * 1000;
        this.sesionActual = null;
        this.promesaSesion = null;
        this.temporizadorInactividad = null;
        this.bloqueadoPorSeguridad = false;
        this._listeners = new Set();
        this._enlazadoEventos = false;
        this._ultimoEstadoNotificado = "";
    }

    obtenerSesion() {
        return this.bloqueadoPorSeguridad ? null : this.sesionActual;
    }

    onCambioEstado(fn) {
        if (typeof fn === "function") this._listeners.add(fn);
    }

    _notificar(estado) {
        const firma = `${this.bloqueadoPorSeguridad ? "1" : "0"}|${this.sesionActual?.usuario || ""}|${this.sesionActual?.rol || ""}|${estado?.motivo || ""}`;
        if (firma === this._ultimoEstadoNotificado) return;
        this._ultimoEstadoNotificado = firma;

        if (typeof window !== "undefined") {
            window.__SESION_ACTIVA__ = this.sesionActual;
        }

        this._listeners.forEach((fn) => {
            try { fn(estado, this.sesionActual); } catch (_) {}
        });

        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("seguridad:sesion-actualizada", {
                detail: { estado, sesion: this.sesionActual }
            }));
        }
    }

    iniciar() {
        if (this.promesaSesion) return this.promesaSesion;
        this.limpiarAlmacenamiento();
        this._enlazarVigilancia();
        this._reiniciarTemporizador();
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

    establecerSesion(sesionData = null) {
        const usuario = String(sesionData?.usuario ?? sesionData?.user ?? "").trim();
        const rol = String(sesionData?.rol ?? sesionData?.role ?? "").trim().toLowerCase();

        if (!usuario || !this.rolesValidos.has(rol)) {
            this.bloquearPorSeguridad("sesion_invalida");
            return null;
        }

        this.limpiarAlmacenamiento();
        this.bloqueadoPorSeguridad = false;
        this._ultimoEstadoNotificado = "";
        this.sesionActual = {
            ...sesionData,
            autenticado: true,
            usuario,
            user: usuario,
            rol
        };
        this._reiniciarTemporizador();
        this._notificar({ bloqueado: false, motivo: "sesion_establecida" });
        return this.sesionActual;
    }

    _reiniciarTemporizador() {
        if (this.temporizadorInactividad) {
            clearTimeout(this.temporizadorInactividad);
        }
        this.temporizadorInactividad = setTimeout(() => {
            this.bloquearPorSeguridad("inactividad");
        }, this.tiempoInactividadMs);
    }

    _enlazarVigilancia() {
        if (this._enlazadoEventos || typeof document === "undefined") return;
        this._enlazadoEventos = true;

        ["mousemove", "keydown", "click", "touchstart", "scroll"].forEach((ev) => {
            window.addEventListener(ev, () => {
                if (!this.bloqueadoPorSeguridad) {
                    this._reiniciarTemporizador();
                }
            }, { passive: true });
        });
    }

    async cargarSesion() {
        try {
            const res = await fetch(this.endpointSesion, {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            if (!res.ok) {
                this.bloquearPorSeguridad("sesion_invalida");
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
            this.sesionActual = { ...data, usuario, rol };
            this._reiniciarTemporizador();
            this._notificar({ bloqueado: false, motivo: "sesion_activa" });
            return this.sesionActual;
        } catch (_) {
            this.bloquearPorSeguridad("error_red_sesion");
            return null;
        }
    }

    tieneSesionValida() {
        return Boolean(
            !this.bloqueadoPorSeguridad &&
            this.sesionActual &&
            this.sesionActual.autenticado === true &&
            this.sesionActual.usuario &&
            this.rolesValidos.has(this.sesionActual.rol)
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
window.SeguridadCentral = instanciaSeguridad;
instanciaSeguridad.iniciar();