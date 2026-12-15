class SeguridadCentral {
    constructor(opciones = {}) {
        const baseBackend = opciones.baseBackend || "https://gesti-n-documento.onrender.com";
        this.endpointSesion = opciones.endpointSesion || `${baseBackend}/api/auth/sesion`;
        this.endpointAlerta = opciones.endpointAlerta || `${baseBackend}/api/seguridad/alerta-cliente`;
        this.clavesProhibidas = new Set(opciones.clavesProhibidas || [
            "sesion_usuario",
            "usuario",
            "rol",
            "token",
            "auth_token",
            "admin",
            "permisos",
            "contratos_indexados",
            "respaldo_pdf_reportes",
            "lote_reportes_pendientes"
        ]);
        this.sesionActual = null;
    }

    iniciar() {
        this.sanearAlmacenamiento();
        this.vigilarLocalStorage();
        return this.consultarSesionReal();
    }

    sanearAlmacenamiento() {
        this.clavesProhibidas.forEach((clave) => {
            try {
                localStorage.removeItem(clave);
            } catch (_) {}
        });
    }

    reportarIntento(clave, valor) {
        try {
            const payload = JSON.stringify({
                clave: String(clave),
                muestraValor: String(valor ?? "").slice(0, 80),
                ruta: window.location.pathname,
                fecha: new Date().toISOString()
            });
            if (navigator.sendBeacon) {
                const blob = new Blob([payload], { type: "application/json" });
                navigator.sendBeacon(this.endpointAlerta, blob);
            } else {
                fetch(this.endpointAlerta, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    keepalive: true,
                    body: payload
                }).catch(() => {});
            }
        } catch (_) {}
    }

    vigilarLocalStorage() {
        const originalSetItem = localStorage.setItem.bind(localStorage);

        localStorage.setItem = (key, value) => {
            const claveStr = String(key);
            if (this.clavesProhibidas.has(claveStr)) {
                this.reportarIntento(claveStr, value);
                try {
                    localStorage.removeItem(claveStr);
                } catch (_) {}
                return;
            }
            return originalSetItem(key, value);
        };

        window.addEventListener("storage", (e) => {
            if (e.key && this.clavesProhibidas.has(e.key)) {
                this.reportarIntento(e.key, e.newValue);
                try {
                    localStorage.removeItem(e.key);
                } catch (_) {}
            }
        });
    }

    async consultarSesionReal() {
        this.sanearAlmacenamiento();
        try {
            const res = await fetch(this.endpointSesion, {
                method: "GET",
                credentials: "include"
            });
            if (!res.ok) {
                this.sesionActual = null;
                return null;
            }
            this.sesionActual = await res.json();
            return this.sesionActual;
        } catch (_) {
            this.sesionActual = null;
            return null;
        }
    }

    tieneRol(rolRequerido) {
        return Boolean(this.sesionActual && this.sesionActual.rol === rolRequerido);
    }
}

window.seguridadCentral = new SeguridadCentral();

