window.LimpiezaBasuraSegura = (() => {
    const CLAVE_ULTIMA_LIMPIEZA = "reportes_ultima_limpieza_basura_ts";
    const INTERVALO_REVISION_MS = 6 * 60 * 60 * 1000; // Revisa cada 6 horas
    const MARGEN_GRACIA_MS = 7 * 24 * 60 * 60 * 1000; // 7 días de margen por si una fila regresa

    function normalizarNombrePdf(reg) {
        const folio = String(reg?.nroContrato ?? reg?.no_folio ?? reg?.folio ?? "").trim();
        const cliente = String(reg?.nombreCliente ?? reg?.cliente_id ?? reg?.cliente ?? "").trim();
        const base = reg?.archivo
            ? String(reg.archivo).trim()
            : ((folio && cliente) ? `${folio}_${cliente}.pdf` : "");
        if (!base) return "";
        return (base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`).toLowerCase();
    }

    function obtenerConjuntoPdfsActivos(registrosActivos) {
        const activos = new Set();
        (Array.isArray(registrosActivos) ? registrosActivos : []).forEach((reg) => {
            const nombre = normalizarNombrePdf(reg);
            if (!nombre) return;
            activos.add(nombre);
            activos.add(`lote_reporte::${nombre}`);
        });
        return activos;
    }

    async function abrirDbPdfs() {
        if (!window.indexedDB) return null;
        return new Promise((resolve, reject) => {
            const req = indexedDB.open("CuartosIndexamientoDB", 1);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function limpiarPdfsPegadosAntiguos(registrosActivos) {
        if (!Array.isArray(registrosActivos) || registrosActivos.length === 0) {
            return { borrados: 0, omitidoPorSeguridad: true };
        }

        const activos = obtenerConjuntoPdfsActivos(registrosActivos);
        const ahora = Date.now();
        let borrados = 0;

        try {
            const db = await abrirDbPdfs();
            if (!db) return { borrados: 0, omitidoPorSeguridad: true };

            const candidatos = await new Promise((resolve) => {
                const tx = db.transaction("pdfs_por_usuario", "readonly");
                const store = tx.objectStore("pdfs_por_usuario");
                const lista = [];
                const req = store.openCursor();
                req.onsuccess = (e) => {
                    const cursor = e.target.result;
                    if (cursor) {
                        lista.push({ key: cursor.key, val: cursor.value });
                        cursor.continue();
                    } else {
                        resolve(lista);
                    }
                };
                req.onerror = () => resolve([]);
            });

            const clavesAEliminar = candidatos
                .filter(({ key, val }) => {
                    const k = String(key || "").trim().toLowerCase();
                    if (!k.startsWith("lote_reporte::")) return false;
                    const sinPrefijo = k.replace(/^lote_reporte::/, "");

                    if (activos.has(k) || activos.has(sinPrefijo)) return false;

                    const ts = Number(val?.timestamp || val?.fechaGuardado || val?.ts || 0);
                    if (!ts) return false;
                    return (ahora - ts) > MARGEN_GRACIA_MS;
                })
                .map((item) => item.key);

            if (clavesAEliminar.length > 0) {
                await new Promise((resolve) => {
                    const tx = db.transaction("pdfs_por_usuario", "readwrite");
                    const store = tx.objectStore("pdfs_por_usuario");
                    clavesAEliminar.forEach((clave) => {
                        store.delete(clave);
                        borrados++;
                    });
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => resolve();
                });
            }
        } catch (err) {
            console.warn("Limpieza de PDFs omitida:", err);
        }

        return { borrados, omitidoPorSeguridad: false };
    }

    function limpiarCacheTemporalVencida() {
        let borradas = 0;
        const ahora = Date.now();
        const prefijos = ["tmp_basura_", "cache_temp_reportes_"];

        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const clave = localStorage.key(i);
                if (!clave) continue;
                if (!prefijos.some((p) => clave.startsWith(p))) continue;

                try {
                    const raw = localStorage.getItem(clave);
                    const data = raw ? JSON.parse(raw) : null;
                    const ts = Number(data?.ts || data?.guardadoEn || 0);
                    if (ts && (ahora - ts) > MARGEN_GRACIA_MS) {
                        localStorage.removeItem(clave);
                        borradas++;
                    }
                } catch (_) {}
            }
        } catch (_) {}

        return borradas;
    }

    async function ejecutar(obtenerRegistrosActivosFn, { forzar = false } = {}) {
        const ahora = Date.now();
        const ultima = Number(localStorage.getItem(CLAVE_ULTIMA_LIMPIEZA) || 0);

        if (!forzar && ultima && (ahora - ultima) < INTERVALO_REVISION_MS) {
            return { ejecutado: false, pdfsBorrados: 0, cacheBorrada: 0 };
        }

        const registros = typeof obtenerRegistrosActivosFn === "function"
            ? await obtenerRegistrosActivosFn()
            : [];

        const resPdfs = await limpiarPdfsPegadosAntiguos(registros);
        const cacheBorrada = limpiarCacheTemporalVencida();

        if (!resPdfs.omitidoPorSeguridad) {
            localStorage.setItem(CLAVE_ULTIMA_LIMPIEZA, String(ahora));
        }

        return {
            ejecutado: true,
            pdfsBorrados: resPdfs.borrados,
            cacheBorrada,
            omitidoPorSeguridad: resPdfs.omitidoPorSeguridad
        };
    }

    return { ejecutar };
})();
