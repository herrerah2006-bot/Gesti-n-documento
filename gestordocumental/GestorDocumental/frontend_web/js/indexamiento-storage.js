window.IndexamientoStorage = (() => {
    function sanitizarClaveUsuario(nombreUsuario) {
        const limpio = String(nombreUsuario || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "_");
        return limpio || "invitado";
    }

    function obtenerClaveUsuarioActual() {
        try {
            const s = JSON.parse(localStorage.getItem("sesion_usuario"));
            const user = (s && (s.user || s.usuario || s.nombre))
                ? String(s.user || s.usuario || s.nombre).trim()
                : "invitado";
            return sanitizarClaveUsuario(user);
        } catch {
            return "invitado";
        }
    }

    function obtenerUsuarioIndexadorActual() {
        try {
            const s = JSON.parse(localStorage.getItem("sesion_usuario"));
            const nombre = s && (s.user || s.usuario || s.nombre);
            return nombre ? String(nombre).trim() : "desconocido";
        } catch {
            return "desconocido";
        }
    }

    function claveSesionArchivos(usuarioClave = obtenerClaveUsuarioActual()) {
        return `lista_de_archivos_sesion_${usuarioClave}`;
    }

    function claveDocActivoUsuario(usuarioClave = obtenerClaveUsuarioActual()) {
        return `doc_activo_cuarto_${usuarioClave}`;
    }

    function claveContadorSiCuarto(usuarioClave = obtenerClaveUsuarioActual()) {
        return `contador_si_cuarto_${usuarioClave}`;
    }

    function claveBorradorInput(inputId, usuarioClave = obtenerClaveUsuarioActual()) {
        return `borrador_${usuarioClave}_${inputId}`;
    }

    function claveDbArchivoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
        return `${usuarioClave}::${nombreArchivo}`;
    }

    function claveDbLoteReporte(nombreArchivo) {
        return `lote_reporte::${nombreArchivo}`;
    }

    function obtenerCorteActualEtiqueta() {
        const ahora = new Date();
        return ahora.getHours() < 12 ? "AM - Corte 1" : "PM - Corte 2";
    }

    function obtenerContadorSiCuarto(usuarioClave = obtenerClaveUsuarioActual()) {
        const claveSanitizada = sanitizarClaveUsuario(usuarioClave);
        try {
            const raw = localStorage.getItem(claveContadorSiCuarto(claveSanitizada));
            const val = parseInt(raw || "0", 10);
            return Number.isNaN(val) || val < 0 ? 0 : val;
        } catch {
            return 0;
        }
    }

    function guardarContadorSiCuarto(valor, usuarioClave = obtenerClaveUsuarioActual()) {
        const claveSanitizada = sanitizarClaveUsuario(usuarioClave);
        const limpio = Math.max(0, parseInt(valor, 10) || 0);
        try {
            localStorage.setItem(claveContadorSiCuarto(claveSanitizada), String(limpio));
        } catch (_) {}
        return limpio;
    }

    function guardarDocumentoActivoEnCuarto(nombreDoc, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreDoc) return;
        try {
            sessionStorage.setItem(claveDocActivoUsuario(usuarioClave), nombreDoc);
        } catch (_) {}
    }

    function abrirDbCuarto() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
            const req = indexedDB.open("CuartosIndexamientoDB", 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains("pdfs_por_usuario")) {
                    req.result.createObjectStore("pdfs_por_usuario");
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function guardarPdfCuartoUsuario(archivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!archivo || !archivo.name) return;
        try {
            const db = await abrirDbCuarto();
            const buffer = await archivo.arrayBuffer();
            const tx = db.transaction("pdfs_por_usuario", "readwrite");
            tx.objectStore("pdfs_por_usuario").put({
                nombre: archivo.name,
                tipo: archivo.type || "application/pdf",
                buffer
            }, claveDbArchivoUsuario(archivo.name, usuarioClave));
        } catch (err) {
            console.warn("No se pudo guardar PDF en el cuarto del usuario:", err);
        }
    }

    async function obtenerUrlPdfCuartoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreArchivo) return null;
        try {
            const db = await abrirDbCuarto();
            return new Promise((resolve) => {
                const tx = db.transaction("pdfs_por_usuario", "readonly");
                const req = tx.objectStore("pdfs_por_usuario").get(claveDbArchivoUsuario(nombreArchivo, usuarioClave));
                req.onsuccess = () => {
                    const item = req.result;
                    if (!item || !item.buffer) return resolve(null);
                    const blob = new Blob([item.buffer], { type: item.tipo || "application/pdf" });
                    resolve(URL.createObjectURL(blob));
                };
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
        }
    }

    async function guardarPdfLoteReporte(nombreArchivoGenerado, docActual, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreArchivoGenerado || !docActual) return;
        try {
            let buffer = null;
            let tipo = "application/pdf";

            if (docActual.url && (docActual.url.startsWith("blob:") || docActual.url.startsWith("data:"))) {
                const resp = await fetch(docActual.url);
                const blob = await resp.blob();
                tipo = blob.type || "application/pdf";
                buffer = await blob.arrayBuffer();
            } else if (docActual.nombre) {
                const db = await abrirDbCuarto();
                const itemCuarto = await new Promise((resolve) => {
                    const tx = db.transaction("pdfs_por_usuario", "readonly");
                    const req = tx.objectStore("pdfs_por_usuario").get(claveDbArchivoUsuario(docActual.nombre, usuarioClave));
                    req.onsuccess = () => resolve(req.result || null);
                    req.onerror = () => resolve(null);
                });
                if (itemCuarto && itemCuarto.buffer) {
                    buffer = itemCuarto.buffer;
                    tipo = itemCuarto.tipo || "application/pdf";
                }
            }

            if (!buffer) return;

            const db = await abrirDbCuarto();
            await new Promise((resolve) => {
                const tx = db.transaction("pdfs_por_usuario", "readwrite");
                tx.objectStore("pdfs_por_usuario").put({
                    nombre: nombreArchivoGenerado,
                    tipo,
                    buffer
                }, claveDbLoteReporte(nombreArchivoGenerado));
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch (err) {
            console.warn("No se pudo guardar PDF en lote de reporte:", err);
        }
    }

    function acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta) {
        try {
            const loteActual = JSON.parse(localStorage.getItem("lote_reportes_pendientes")) || [];
            loteActual.push({
                idLote: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                nombreArchivo: nombreArchivoGenerado,
                corte: corteEtiqueta,
                fechaProceso: datosContrato.fechaProceso,
                fechaContrato: datosContrato.fechaContrato,
                nroDistribuidor: datosContrato.nroDistribuidor,
                nroContrato: datosContrato.nroContrato,
                nombreCliente: datosContrato.nombreCliente,
                observaciones: datosContrato.observaciones,
                nombreEmpresa: datosContrato.nombreEmpresa,
                codigoEmpresa: datosContrato.codigoEmpresa,
                areaEmpresa: datosContrato.areaEmpresa,
                usuarioIndexo: datosContrato.usuarioIndexo,
                horaRegistro: datosContrato.horaRegistro,
                fechaRegistro: datosContrato.fechaRegistro,
                exportado: false
            });
            localStorage.setItem("lote_reportes_pendientes", JSON.stringify(loteActual));
        } catch (err) {
            console.warn("No se pudo acumular el registro en lote_reportes_pendientes:", err);
        }
    }

    function guardarListaArchivosSegura(listaArchivos, usuarioClave = obtenerClaveUsuarioActual()) {
        try {
            const versionLigera = listaArchivos.map(doc => {
                if (doc.url && doc.url.startsWith("data:") && doc.url.length > 1500000) {
                    return { nombre: doc.nombre, url: null, esPesado: true };
                }
                if (doc.url && doc.url.startsWith("blob:")) {
                    return { nombre: doc.nombre, url: null, esPesado: true };
                }
                return doc;
            });
            localStorage.setItem(claveSesionArchivos(usuarioClave), JSON.stringify(versionLigera));
        } catch (e) {
            console.warn("No se pudo persistir toda la cola en localStorage por tamaño:", e);
        }
    }

    return {
        sanitizarClaveUsuario,
        obtenerClaveUsuarioActual,
        obtenerUsuarioIndexadorActual,
        claveSesionArchivos,
        claveDocActivoUsuario,
        claveBorradorInput,
        obtenerCorteActualEtiqueta,
        obtenerContadorSiCuarto,
        guardarContadorSiCuarto,
        guardarDocumentoActivoEnCuarto,
        guardarPdfCuartoUsuario,
        obtenerUrlPdfCuartoUsuario,
        guardarPdfLoteReporte,
        acumularDocumentoEnLoteReporte,
        guardarListaArchivosSegura
    };
})();