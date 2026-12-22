(function () {
    const memoriaLocal = new Map();
    const ROLES_PERMITIDOS = new Set(["administrador", "usuario", "lector"]);
    const URL_BACKEND_NAV = "https://gesti-n-documento.onrender.com";

    function leerDato(clave) {
        return memoriaLocal.has(clave) ? memoriaLocal.get(clave) : null;
    }

    function guardarDato(clave, valor) {
        memoriaLocal.set(clave, valor);
    }

    function borrarDato(clave) {
        memoriaLocal.delete(clave);
    }

    function extraerNombreSesion(sesion) {
        if (!sesion || typeof sesion !== "object") return "";
        return String(sesion.usuario || sesion.user || sesion.nombre || "").trim();
    }

    function extraerRolSesion(sesion) {
        if (!sesion || typeof sesion !== "object") return null;
        const rol = String(sesion.rol || sesion.role || "").trim().toLowerCase();
        return ROLES_PERMITIDOS.has(rol) ? rol : null;
    }

    function redirigirALogin(url = "login.html") {
        if (typeof window === "undefined") return;
        const actual = (window.location.pathname.split("/").pop() || "").toLowerCase();
        if (actual === "login.html") return;
        window.location.replace(url);
    }

    function obtenerSesion() {
        const segCentral = window.seguridadCentral;
        if (segCentral && typeof segCentral.obtenerSesion === "function") {
            try {
                const s = segCentral.obtenerSesion();
                if (s && extraerNombreSesion(s) && extraerRolSesion(s)) return s;
            } catch (_) {
                // Continúa con fallbacks
            }
        }
        const seg = window.SeguridadCentral;
        if (seg && typeof seg.obtenerSesion === "function") {
            try {
                const s = seg.obtenerSesion();
                if (s && extraerNombreSesion(s) && extraerRolSesion(s)) return s;
            } catch (_) {
                // Continúa con fallbacks
            }
        }
        const candidata = window.__SESION_ACTIVA__ || leerDato("sesion_activa") || null;
        return candidata && extraerNombreSesion(candidata) && extraerRolSesion(candidata) ? candidata : null;
    }

    function obtenerRolActual() {
        return extraerRolSesion(obtenerSesion());
    }

    function guardarNombreAntesDeSalir() {
        const nombreSaliente = extraerNombreSesion(obtenerSesion());
        if (nombreSaliente) {
            guardarDato("ultimo_usuario_despedida", nombreSaliente);
            guardarDato("ultimo_usuario_registrado", nombreSaliente);
        }
    }

    function limpiarEstadoSesionAlSalir() {
        borrarDato("ultimo_usuario_indexamiento");
        borrarDato("ultimo_usuario_tiempos");
        borrarDato("sesion_activa");
        window.__SESION_ACTIVA__ = null;

        const segCentral = window.seguridadCentral;
        if (segCentral && typeof segCentral.cerrarSesion === "function") {
            try { segCentral.cerrarSesion("logout_nav"); } catch (_) {}
        }
    }

    async function cerrarSesionEnServidor() {
        const endpoints = [
            `${URL_BACKEND_NAV}/api/auth/logout`,
            `${URL_BACKEND_NAV}/api/usuarios/logout`,
        ];
        for (const url of endpoints) {
            try {
                const resp = await fetch(url, {
                    method: "POST",
                    credentials: "include",
                    cache: "no-store",
                });
                if (resp.ok || resp.status === 204) return;
            } catch (_) {
                // Intenta el siguiente alias si aplica
            }
        }
    }

    async function refrescarSesionCentral() {
        const segCentral = window.seguridadCentral;
        if (segCentral) {
            const s = typeof segCentral.esperarSesion === "function"
                ? await segCentral.esperarSesion()
                : (typeof segCentral.cargarSesion === "function"
                    ? await segCentral.cargarSesion()
                    : segCentral.obtenerSesion?.());
            if (s && extraerNombreSesion(s) && extraerRolSesion(s)) {
                window.__SESION_ACTIVA__ = s;
                guardarDato("sesion_activa", s);
                return s;
            }
        }
        return null;
    }

    window.GestorPermisos = {
        obtenerSesion,
        obtenerRol: obtenerRolActual,
        esAdmin: () => obtenerRolActual() === "administrador",
        esUsuario: () => obtenerRolActual() === "usuario",
        esLector: () => obtenerRolActual() === "lector",
        puedeEditar: () => obtenerRolActual() === "administrador",
        puedeBorrar: () => obtenerRolActual() === "administrador",
        puedeOperar: () => ["administrador", "usuario"].includes(obtenerRolActual()),
        refrescarSesion: refrescarSesionCentral,
        registrarBorrado: (tipo, detalle, datos) => {
            const sesion = obtenerSesion();
            const rolActor = extraerRolSesion(sesion);
            const usuarioActor = extraerNombreSesion(sesion);
            if (!rolActor || !usuarioActor) return;
            if (typeof window.HistorialBorradosManager === "function") {
                const mgr = new window.HistorialBorradosManager("control_tiempos");
                mgr.agregar({
                    tipo,
                    detalle,
                    usuario: usuarioActor,
                    rol: rolActor,
                    datos
                });
                return;
            }
            const historial = leerDato("historial_borrados") || [];
            historial.unshift({
                id: Date.now(),
                tipo,
                detalle,
                usuario: usuarioActor,
                rol: rolActor,
                fecha: new Date().toLocaleString(),
                creadoEn: Date.now(),
                datos
            });
            if (historial.length > 50) historial.length = 50;
            guardarDato("historial_borrados", historial);
        }
    };

    function cargarMenu() {
        const sesion = obtenerSesion();
        const rol = extraerRolSesion(sesion);
        const nombreUsuario = extraerNombreSesion(sesion);
        const path = window.location.pathname.toLowerCase();

        if (!rol || !nombreUsuario) {
            redirigirALogin();
            return;
        }

        const isBusqueda = path.includes("busqueda.html");
        const isIndex = path.includes("inicio.html") || path.includes("index.html") || path.endsWith("/") || path.endsWith("gestordocumental/");
        const isReporte = path.includes("reporte.html");
        const isControlTiempos = path.includes("control-tiempos.html");

        if (rol === "lector" && (isIndex || isControlTiempos)) {
            window.location.replace("busqueda.html");
            return;
        }

        const navContainer = document.getElementById("nav-container");
        if (!navContainer) return;

        const badgeColor =
            rol === "administrador"
                ? "bg-amber-100 text-amber-800 border-amber-300"
                : "bg-blue-100 text-blue-800 border-blue-300";

        const enlaceIndexamiento = rol === "lector" ? "" : `
                <a href="inicio.html" id="menuIndexamiento" class="block px-2 py-1.5 rounded transition-colors ${isIndex ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Indexamiento</a>`;

        const enlaceControlTiempos = rol === "lector" ? "" : `
                <a href="control-tiempos.html" id="menuControlTiempos" class="block px-2 py-1.5 rounded transition-colors ${isControlTiempos ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Control Tiempos</a>`;

        navContainer.innerHTML = `
            <div class="w-36 bg-slate-100 border-r border-gray-300 p-2 space-y-1.5 flex flex-col text-[11px] min-h-screen">
                <span class="font-bold text-gray-500 px-1 mb-1 text-[10px] uppercase">Menú</span>

                <div class="px-1.5 py-1 rounded bg-white border border-gray-200 mb-1">
                    <div id="navUsuarioNombre" class="font-semibold text-slate-800 truncate"></div>
                    <span class="inline-block mt-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded border ${badgeColor}">${rol}</span>
                </div>
                
                <a href="busqueda.html" id="menuBusqueda" class="block px-2 py-1.5 rounded transition-colors ${isBusqueda ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Búsqueda</a>
                ${enlaceIndexamiento}
                <a href="reporte.html" id="menuReportes" class="block px-2 py-1.5 rounded transition-colors ${isReporte ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Reportes</a>
                ${enlaceControlTiempos}
                
                <span id="menuSalir" class="block text-red-600 hover:bg-red-50 px-2 py-1.5 rounded cursor-pointer mt-auto">Salir</span>
            </div>
        `;

        const elNombre = document.getElementById("navUsuarioNombre");
        if (elNombre) elNombre.textContent = nombreUsuario;

        const btnSalir = document.getElementById("menuSalir");
        if (btnSalir) {
            btnSalir.addEventListener("click", async () => {
                if (confirm("¿Estás seguro de que deseas salir del sistema?")) {
                    guardarNombreAntesDeSalir();
                    await cerrarSesionEnServidor();
                    limpiarEstadoSesionAlSalir();
                    window.location.replace("login.html?salir=1");
                }
            });
        }
    }

    async function iniciarNav() {
        const sesionLocal = obtenerSesion();
        if (sesionLocal) {
            cargarMenu();
        }
        const sesionCentral = await refrescarSesionCentral();
        if (sesionCentral) {
            cargarMenu();
        } else {
            limpiarEstadoSesionAlSalir();
            redirigirALogin();
        }
    }

    window.addEventListener("sesion:actualizada", cargarMenu);
    window.addEventListener("seguridad:sesion-actualizada", cargarMenu);

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", iniciarNav);
    } else {
        iniciarNav();
    }
})();