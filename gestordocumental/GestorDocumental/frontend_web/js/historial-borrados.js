class HistorialBorradosManager {
    static TTL_24_HORAS_MS = 24 * 60 * 60 * 1000;

    static CLAVES_POR_ORIGEN = {
        indexamiento: "historial_borrados_indexamiento",
        reportes: "historial_borrados_reportes",
        control_tiempos: "historial_borrados_control_tiempos"
    };

    constructor(origen) {
        this.origen = origen || "general";
        this.clave = HistorialBorradosManager.CLAVES_POR_ORIGEN[this.origen]
            || `historial_borrados_${this.origen}`;
    }

    static obtenerTimestamp(item) {
        if (item && typeof item.creadoEn === "number" && !Number.isNaN(item.creadoEn)) {
            return item.creadoEn;
        }
        if (item && item.fecha) {
            const parsed = Date.parse(item.fecha);
            if (!Number.isNaN(parsed)) return parsed;
        }
        return Date.now();
    }

    static limpiarTodosLosHistorialesVencidos(ahora = Date.now()) {
        const clavesConocidas = Object.values(HistorialBorradosManager.CLAVES_POR_ORIGEN);
        const clavesDinamicas = [];

        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith("historial_borrados") && !clavesConocidas.includes(k)) {
                clavesDinamicas.push(k);
            }
        }

        [...clavesConocidas, ...clavesDinamicas].forEach((claveStorage) => {
            try {
                const raw = JSON.parse(localStorage.getItem(claveStorage) || "[]");
                if (!Array.isArray(raw)) return;
                const vigentes = raw.filter(
                    (entry) => (ahora - HistorialBorradosManager.obtenerTimestamp(entry)) < HistorialBorradosManager.TTL_24_HORAS_MS
                );
                if (vigentes.length !== raw.length) {
                    localStorage.setItem(claveStorage, JSON.stringify(vigentes));
                }
            } catch {
                // Ignorar entradas corruptas en storage
            }
        });
    }

    obtener() {
        HistorialBorradosManager.limpiarTodosLosHistorialesVencidos();
        try {
            const lista = JSON.parse(localStorage.getItem(this.clave) || "[]");
            return Array.isArray(lista) ? lista : [];
        } catch {
            return [];
        }
    }

    guardarLista(lista) {
        localStorage.setItem(this.clave, JSON.stringify(Array.isArray(lista) ? lista : []));
    }

    agregar({ tipo, detalle, usuario, rol, datos }) {
        const vigentes = this.obtener();
        const ahora = Date.now();
        const nuevoItem = {
            id: `${ahora}_${Math.random().toString(36).slice(2, 8)}`,
            origen: this.origen,
            tipo,
            detalle,
            usuario: usuario || "Usuario",
            rol: rol || "usuario",
            fecha: new Date(ahora).toLocaleString(),
            creadoEn: ahora,
            datos
        };
        vigentes.unshift(nuevoItem);
        this.guardarLista(vigentes);
        return nuevoItem;
    }

    eliminarPorId(id) {
        const vigentes = this.obtener().filter((item) => String(item.id) !== String(id));
        this.guardarLista(vigentes);
        return vigentes;
    }
}

window.HistorialBorradosManager = HistorialBorradosManager;
HistorialBorradosManager.limpiarTodosLosHistorialesVencidos();