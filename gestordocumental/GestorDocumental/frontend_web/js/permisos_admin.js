const almacenHistorialMemoria = new Map();
const LIMITE_HISTORIAL_BORRADOS = 50;

function leerMemoriaHistorial(clave, defecto = null) {
    return almacenHistorialMemoria.has(clave) ? almacenHistorialMemoria.get(clave) : defecto;
}

function guardarMemoriaHistorial(clave, valor) {
    almacenHistorialMemoria.set(clave, valor);
    return true;
}

function obtenerSesionActiva() {
    const seg = window.SeguridadCentral || window.seguridadCentral || null;
    if (seg) {
        if (typeof seg.obtenerSesion === "function") {
            const s = seg.obtenerSesion();
            if (s) return s;
        }
        if (seg.sesionActual) return seg.sesionActual;
        if (seg.sesion) return seg.sesion;
    }
    if (window.GestorPermisos && typeof window.GestorPermisos.obtenerSesion === "function") {
        const s = window.GestorPermisos.obtenerSesion();
        if (s) return s;
    }
    return window.__SESION_ACTIVA__ || null;
}

function esAdministrador() {
    const sesion = obtenerSesionActiva();
    return Boolean(sesion && sesion.rol === "administrador");
}

function obtenerHistorialBorrado() {
    const hist = leerMemoriaHistorial("historial_borrados", []);
    return Array.isArray(hist) ? hist : [];
}

function guardarHistorialBorrado(historial) {
    const lista = Array.isArray(historial) ? historial.slice(0, LIMITE_HISTORIAL_BORRADOS) : [];
    guardarMemoriaHistorial("historial_borrados", lista);
    window.__HISTORIAL_BORRADOS__ = lista;
}

// Registrar en el historial antes de borrar una fila o tabla completa
function registrarEnHistorialBorrado(tipo, descripcion, datosEliminados) {
    const sesion = obtenerSesionActiva();
    const historial = [...obtenerHistorialBorrado()];

    historial.unshift({
        id: Date.now(),
        tipo, // "fila" | "tabla" | "contador"
        descripcion,
        usuario: sesion ? (sesion.user || sesion.usuario || "desconocido") : "desconocido",
        fechaHora: new Date().toLocaleString(),
        datos: datosEliminados
    });

    guardarHistorialBorrado(historial);
}

// Restaurar un elemento del historial por accidente
function restaurarDesdeHistorial(idHistorial, claveDestino, esArray = true) {
    if (!esAdministrador()) {
        alert("⚠ Solo el administrador puede restaurar registros.");
        return false;
    }

    const historial = [...obtenerHistorialBorrado()];
    const item = historial.find(h => h.id === idHistorial);
    if (!item) return false;

    if (esArray) {
        const actualPrev = leerMemoriaHistorial(claveDestino, []);
        const actual = Array.isArray(actualPrev) ? actualPrev : [];
        const datosARestaurar = Array.isArray(item.datos) ? item.datos : [item.datos];
        guardarMemoriaHistorial(claveDestino, [...datosARestaurar, ...actual]);
    } else {
        guardarMemoriaHistorial(claveDestino, item.datos);
    }

    const nuevoHistorial = historial.filter(h => h.id !== idHistorial);
    guardarHistorialBorrado(nuevoHistorial);

    try {
        window.dispatchEvent(new CustomEvent("historial:registro-restaurado", {
            detail: { idHistorial, claveDestino, esArray, item }
        }));
    } catch (_) {}

    return true;
}

// Reiniciar contador global a 0 (solo administrador)
function reiniciarContadorGlobal(claveContador = "contador_global") {
    if (!esAdministrador()) {
        alert("⚠ Acción restringida: solo el administrador puede reiniciar el contador global.");
        return false;
    }

    const valorAnterior = leerMemoriaHistorial(claveContador, null);
    registrarEnHistorialBorrado("contador", "Reinicio de contador global a 0", { valorAnterior });
    guardarMemoriaHistorial(claveContador, 0);

    try {
        window.dispatchEvent(new CustomEvent("contador:reiniciado", {
            detail: { claveContador, valorAnterior }
        }));
    } catch (_) {}

    return true;
}

window.obtenerSesionActiva = obtenerSesionActiva;
window.esAdministrador = esAdministrador;
window.obtenerHistorialBorrado = obtenerHistorialBorrado;
window.registrarEnHistorialBorrado = registrarEnHistorialBorrado;
window.restaurarDesdeHistorial = restaurarDesdeHistorial;
window.reiniciarContadorGlobal = reiniciarContadorGlobal;