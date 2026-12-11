const CLAVE_HISTORIAL_BORRADOS = "historial_borrados";
const CLAVE_ULTIMA_LIMPIEZA_HISTORIAL = "ultima_limpieza_historial_24h";
const INTERVALO_24H_MS = 24 * 60 * 60 * 1000;

function purgarHistorialCada24Horas() {
    const ahora = Date.now();
    let hist = [];

    try {
        hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_BORRADOS) || "[]");
        if (!Array.isArray(hist)) hist = [];
    } catch {
        hist = [];
    }

    // Filtra registros con más de 24 horas (si un registro antiguo no tiene id numérico válido, se conserva salvo que pase un ciclo completo)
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
}

// Ejecutar al cargar el DOM y revisar periódicamente mientras la página esté abierta
document.addEventListener("DOMContentLoaded", () => {
    purgarHistorialCada24Horas();
    setInterval(purgarHistorialCada24Horas, 60 * 60 * 1000); // Revisa cada 1 hora
});

window.addEventListener("pageshow", purgarHistorialCada24Horas);