(function () {
    function obtenerSesion() {
        try {
            return JSON.parse(localStorage.getItem("sesion_usuario")) || null;
        } catch {
            return null;
        }
    }

    function obtenerRolActual() {
        const sesion = obtenerSesion();
        const rol = sesion && sesion.rol ? String(sesion.rol).toLowerCase() : null;
        return ["administrador", "usuario", "lector"].includes(rol) ? rol : null;
    }

    function guardarNombreAntesDeSalir() {
        const sesion = obtenerSesion();
        const nombreSaliente = sesion && (sesion.user || sesion.usuario)
            ? String(sesion.user || sesion.usuario).trim()
            : "";

        if (nombreSaliente) {
            localStorage.setItem("ultimo_usuario_despedida", nombreSaliente);
            localStorage.setItem("ultimo_usuario_registrado", nombreSaliente);
        }
    }

    function limpiarEstadoSesionAlSalir() {
        try {
            sessionStorage.removeItem("ultimo_usuario_indexamiento");
            sessionStorage.removeItem("ultimo_usuario_tiempos");
        } catch (_) {}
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
        registrarBorrado: (tipo, detalle, datos) => {
            const sesion = obtenerSesion() || {};
            if (typeof window.HistorialBorradosManager === "function") {
                const mgr = new window.HistorialBorradosManager("control_tiempos");
                mgr.agregar({
                    tipo,
                    detalle,
                    usuario: sesion.user || "desconocido",
                    rol: sesion.rol || "sin_rol",
                    datos
                });
                return;
            }
            const historial = JSON.parse(localStorage.getItem("historial_borrados")) || [];
            historial.unshift({
                id: Date.now(),
                tipo,
                detalle,
                usuario: sesion.user || "desconocido",
                rol: sesion.rol || "sin_rol",
                fecha: new Date().toLocaleString(),
                creadoEn: Date.now(),
                datos
            });
            if (historial.length > 50) historial.length = 50;
            localStorage.setItem("historial_borrados", JSON.stringify(historial));
        }
    };

    function cargarMenu() {
        const rol = obtenerRolActual() || "sin rol";
        const path = window.location.pathname.toLowerCase();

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

        const sesion = obtenerSesion();
        const nombreUsuario = sesion && sesion.user ? String(sesion.user) : "Invitado";

        const badgeColor =
            rol === "administrador"
                ? "bg-amber-100 text-amber-800 border-amber-300"
                : rol === "usuario"
                ? "bg-blue-100 text-blue-800 border-blue-300"
                : "bg-slate-200 text-slate-700 border-slate-300";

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
            btnSalir.addEventListener("click", () => {
                if (confirm("¿Estás seguro de que deseas salir del sistema?")) {
                    guardarNombreAntesDeSalir();
                    limpiarEstadoSesionAlSalir();
                    localStorage.removeItem("sesion_activa");
                    localStorage.removeItem("sesion_usuario");
                    window.location.href = "login.html?salir=1";
                }
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", cargarMenu);
    } else {
        cargarMenu();
    }
})();