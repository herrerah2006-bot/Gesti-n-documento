const CLAVE_HISTORIAL_BORRADOS = "historial_borrados";
const CLAVE_ULTIMA_LIMPIEZA_HISTORIAL = "ultima_limpieza_historial_24h";
const INTERVALO_24H_MS = 24 * 60 * 60 * 1000;

function obtenerHistorialBorrado() {
    purgarHistorialCada24Horas();
    try {
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_BORRADOS) || "[]");
        return Array.isArray(hist) ? hist : [];
    } catch {
        return [];
    }
}

function guardarEnHistorialBorrado(registro) {
    const hist = obtenerHistorialBorrado();
    const ahora = Date.now();
    const item = {
        id: typeof registro?.id === "number" && registro.id > 1000000000000 ? registro.id : ahora,
        fecha: registro?.fecha || new Date(ahora).toISOString(),
        datos: registro?.datos ?? registro ?? {}
    };
    hist.unshift(item);
    localStorage.setItem(CLAVE_HISTORIAL_BORRADOS, JSON.stringify(hist));
    renderizarHistorialBorrado();
}

function purgarHistorialCada24Horas() {
    const ahora = Date.now();
    let hist = [];

    try {
        hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_BORRADOS) || "[]");
        if (!Array.isArray(hist)) hist = [];
    } catch {
        hist = [];
    }

    const filtrados = hist.filter((item) => {
        if (!item) return false;
        const marcaTiempo = typeof item.id === "number" && item.id > 1000000000000
            ? item.id
            : Date.parse(item.fecha || "");
        if (Number.isNaN(marcaTiempo)) return true;
        return (ahora - marcaTiempo) < INTERVALO_24H_MS;
    });

    if (filtrados.length !== hist.length) {
        localStorage.setItem(CLAVE_HISTORIAL_BORRADOS, JSON.stringify(filtrados));
    }

    localStorage.setItem(CLAVE_ULTIMA_LIMPIEZA_HISTORIAL, String(ahora));
    return filtrados;
}

function renderizarHistorialBorrado(contenedorId = "historial-borrados") {
    const lista = obtenerHistorialBorrado();
    const contenedor = document.getElementById(contenedorId);
    if (!contenedor) return;

    if (!lista.length) {
        contenedor.innerHTML = "<p>No hay registros borrados en las últimas 24 horas.</p>";
        return;
    }

    contenedor.innerHTML = lista
        .map((item) => {
            const texto = typeof item.datos === "string"
                ? item.datos
                : JSON.stringify(item.datos);
            return `<div><span>${new Date(item.fecha).toLocaleString()}</span> — <code>${texto}</code></div>`;
        })
        .join("");
}

document.addEventListener("DOMContentLoaded", () => {
    renderizarHistorialBorrado();
    setInterval(() => renderizarHistorialBorrado(), 60 * 60 * 1000);
});

window.addEventListener("pageshow", () => renderizarHistorialBorrado());