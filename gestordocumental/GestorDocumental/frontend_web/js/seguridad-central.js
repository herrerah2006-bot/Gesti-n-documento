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
        this.sesionActual = null;
        this.promesaSesion = null;
    }

    iniciar() {
        this.limpiarAlmacenamiento();
        this.promesaSesion = this.cargarSesion();
        return this.promesaSesion;
    }

    esperarSesion() {
        return this.promesaSesion || this.iniciar();
    }

    limpiarAlmacenamiento() {
        this.clavesProhibidas.forEach((clave) => {
            try {
                localStorage.removeItem(clave);
            } catch (_) {}
        });
    }

    async cargarSesion() {
        this.limpiarAlmacenamiento();
        try {
            const res = await fetch(this.endpointSesion, {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            if (!res.ok) {
                this.sesionActual = null;
                return null;
            }
            const data = await res.json();
            const rol = String(data?.rol || "").trim().toLowerCase();
            const usuario = String(data?.usuario || "").trim();

            if (!data || data.autenticado !== true || !usuario || !this.rolesValidos.has(rol)) {
                this.sesionActual = null;
                return null;
            }

            this.sesionActual = { ...data, usuario, rol };
            return this.sesionActual;
        } catch (_) {
            this.sesionActual = null;
            return null;
        }
    }

    tieneSesionValida() {
        return Boolean(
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

window.seguridadCentral = new SeguridadCentral();