(function () {
    const memoriaSaliente = new Map();

    function extraerObjetoSesion(candidato) {
        if (!candidato || typeof candidato !== "object") return null;
        if (candidato.user || candidato.usuario || candidato.nombre || candidato.rol || candidato.role) {
            return candidato;
        }
        if (candidato.sesion && typeof candidato.sesion === "object") {
            return extraerObjetoSesion(candidato.sesion);
        }
        if (candidato.usuarioActual && typeof candidato.usuarioActual === "object") {
            return extraerObjetoSesion(candidato.usuarioActual);
        }
        if (candidato.data && typeof candidato.data === "object") {
            return extraerObjetoSesion(candidato.data);
        }
        return null;
    }

    function obtenerSesion() {
        const seg = window.SeguridadCentral;
        if (seg) {
            const metodos = [
                "obtenerSesion",
                "getSesion",
                "obtenerUsuario",
                "getUsuario",
                "usuarioActual",
                "obtenerEstado"
            ];
            for (const fn of metodos) {
                if (typeof seg[fn] === "function") {
                    try {
                        const res = extraerObjetoSesion(seg[fn]());
                        if (res) return res;
                    } catch (_) {}
                }
            }

            const directa = extraerObjetoSesion(seg);
            if (directa) return directa;
        }

        return extraerObjetoSesion(window.__SESION_ACTIVA__) || extraerObjetoSesion(window.sesionActual) || null;
    }

    function obtenerRolActual() {
        const sesion = obtenerSesion();
        const rolRaw = sesion && (sesion.rol || sesion.role || sesion.tipoUsuario || sesion.perfil)
            ? String(sesion.rol || sesion.role || sesion.tipoUsuario || sesion.perfil).trim().toLowerCase()
            : null;
        return ["administrador", "usuario", "lector"].includes(rolRaw) ? rolRaw : null;
    }

    function obtenerNombreUsuario(sesion) {
        if (!sesion || typeof sesion !== "object") return "";
        const nombre = sesion.user || sesion.usuario || sesion.nombre || sesion.username || sesion.correo || sesion.email;
        return nombre && String(nombre).trim() ? String(nombre).trim() : "";
    }

    function guardarNombreAntesDeSalir() {
        const sesion = obtenerSesion();
        const nombreSaliente = sesion ? obtenerNombreUsuario(sesion) : "";
        if (nombreSaliente) {
            memoriaSaliente.set("ultimo_usuario_despedida", nombreSaliente);
            memoriaSaliente.set("ultimo_usuario_registrado", nombreSaliente);
        }
    }

    function limpiarEstadoSesionAlSalir() {
        memoriaSaliente.delete("ultimo_usuario_indexamiento");
        memoriaSaliente.delete("ultimo_usuario_tiempos");
        window.__SESION_ACTIVA__ = null;
        window.sesionActual = null;

        const seg = window.SeguridadCentral;
        if (seg) {
            if (typeof seg.cerrarSesion === "function") {
                try { seg.cerrarSesion(); } catch (_) {}
            } else {
                seg.sesion = null;
                seg.usuarioActual = null;
                if (typeof seg.token !== "undefined") seg.token = null;
            }
        }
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
            const rolActual = obtenerRolActual() || "";
            if (typeof window.guardarEnHistorialBorrado === "function") {
                window.guardarEnHistorialBorrado({
                    tipo,
                    detalle,
                    usuario: obtenerNombreUsuario(sesion),
                    rol: rolActual,
                    datos
                });
                return;
            }
            if (typeof window.HistorialBorradosManager === "function") {
                const mgr = new window.HistorialBorradosManager("control_tiempos");
                mgr.agregar({
                    tipo,
                    detalle,
                    usuario: obtenerNombreUsuario(sesion),
                    rol: rolActual,
                    datos
                });
            }
        }
    };

    function cargarMenu() {
        const rol = obtenerRolActual() || "";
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
        const nombreUsuario = obtenerNombreUsuario(sesion);

        const badgeColor =
            rol === "administrador"
                ? "bg-amber-100 text-amber-800 border-amber-300"
                : rol === "usuario"
                ? "bg-blue-100 text-blue-800 border-blue-300"
                : rol === "lector"
                ? "bg-slate-200 text-slate-700 border-slate-300"
                : "";

        const badgeRolHtml = rol
            ? `<span class="inline-block mt-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded border ${badgeColor}">${rol}</span>`
            : "";

        const enlaceIndexamiento = rol === "lector" ? "" : `
                <a href="inicio.html" id="menuIndexamiento" class="block px-2 py-1.5 rounded transition-colors ${isIndex ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Indexamiento</a>`;

        const enlaceControlTiempos = rol === "lector" ? "" : `
                <a href="control-tiempos.html" id="menuControlTiempos" class="block px-2 py-1.5 rounded transition-colors ${isControlTiempos ? 'text-blue-700 font-bold bg-blue-50' : 'text-gray-700 hover:bg-slate-200'}">Control Tiempos</a>`;

        navContainer.innerHTML = `
            <div class="w-36 bg-slate-100 border-r border-gray-300 p-2 space-y-1.5 flex flex-col text-[11px] min-h-screen">
                <span class="font-bold text-gray-500 px-1 mb-1 text-[10px] uppercase">Menú</span>

                <div class="px-1.5 py-1 rounded bg-white border border-gray-200 mb-1">
                    <div id="navUsuarioNombre" class="font-semibold text-slate-800 truncate"></div>
                    ${badgeRolHtml}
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
                    window.location.href = "login.html?salir=1";
                }
            });
        }
    }

    window.refrescarMenuNavegacion = cargarMenu;
    window.addEventListener("seguridad:sesion-actualizada", cargarMenu);
    window.addEventListener("seguridad:listo", cargarMenu);

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", cargarMenu);
    } else {
        cargarMenu();
    }
})();