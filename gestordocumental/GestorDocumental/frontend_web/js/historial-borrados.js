(() => {
    const historialBorradoStore = new Map();
    const INTERVALO_24H_MS = 24 * 60 * 60 * 1000;
    let ultimaLimpiezaMs = Date.now();

    function escaparHtml(valor) {
        return String(valor ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function purgarHistorialCada24Horas() {
        const ahora = Date.now();
        for (const [clave, item] of historialBorradoStore.entries()) {
            if (!item) {
                historialBorradoStore.delete(clave);
                continue;
            }
            const marcaTiempo = typeof item.id === "number" && item.id > 1000000000000
                ? item.id
                : Date.parse(item.fecha || "");
            if (!Number.isNaN(marcaTiempo) && (ahora - marcaTiempo) >= INTERVALO_24H_MS) {
                historialBorradoStore.delete(clave);
            }
        }
        ultimaLimpiezaMs = ahora;
        return Array.from(historialBorradoStore.values());
    }

    function obtenerHistorialBorrado() {
        purgarHistorialCada24Horas();
        return Array.from(historialBorradoStore.values()).sort((a, b) => (b.id || 0) - (a.id || 0));
    }

    function guardarEnHistorialBorrado(registro) {
        purgarHistorialCada24Horas();
        const ahora = Date.now();
        const id = typeof registro?.id === "number" && registro.id > 1000000000000 ? registro.id : ahora;
        const item = {
            id,
            fecha: registro?.fecha || new Date(ahora).toISOString(),
            datos: registro?.datos ?? registro ?? {}
        };
        historialBorradoStore.set(String(id), item);
        renderizarHistorialBorrado();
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
                const fechaTexto = escaparHtml(new Date(item.fecha).toLocaleString());
                return `<div><span>${fechaTexto}</span> — <code>${escaparHtml(texto)}</code></div>`;
            })
            .join("");
    }

    window.HistorialBorrados = {
        obtenerHistorialBorrado,
        guardarEnHistorialBorrado,
        purgarHistorialCada24Horas,
        renderizarHistorialBorrado,
        obtenerUltimaLimpieza: () => ultimaLimpiezaMs
    };

    window.obtenerHistorialBorrado = obtenerHistorialBorrado;
    window.guardarEnHistorialBorrado = guardarEnHistorialBorrado;
    window.purgarHistorialCada24Horas = purgarHistorialCada24Horas;
    window.renderizarHistorialBorrado = renderizarHistorialBorrado;

    document.addEventListener("DOMContentLoaded", () => {
        renderizarHistorialBorrado();
        setInterval(() => renderizarHistorialBorrado(), 60 * 60 * 1000);
    });

    window.addEventListener("seguridad:sesion-actualizada", () => renderizarHistorialBorrado());
    window.addEventListener("pageshow", () => renderizarHistorialBorrado());
})();