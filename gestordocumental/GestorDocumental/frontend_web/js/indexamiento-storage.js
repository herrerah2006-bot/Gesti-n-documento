window.IndexamientoStorage = (() => {
    const DB_NAME = "CuartosIndexamientoDB";
    const DB_VERSION = 1;
    const STORE_PDFS = "pdfs_por_usuario";

    let dbPromise = null;

    function sanitizarParte(valor) {
        return String(valor || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "_");
    }

    function sanitizarClaveUsuario(nombreUsuario) {
        const limpio = sanitizarParte(nombreUsuario);
        return limpio || "invitado";
    }

    function sanitizarRol(rol) {
        const r = sanitizarParte(rol);
        if (!r) return "usuario";
        if (r.includes("admin")) return "administrador";
        if (r.includes("usu")) return "usuario";
        return r;
    }

    function obtenerSesionActual() {
        try {
            return JSON.parse(localStorage.getItem("sesion_usuario")) || null;
        } catch {
            return null;
        }
    }

    function obtenerRolActual() {
        const s = obtenerSesionActual();
        const rolRaw = s && (s.rol || s.role || s.tipo || s.perfil || s.tipo_usuario);
        return sanitizarRol(rolRaw);
    }

    function obtenerUsuarioIndexadorActual() {
        const s = obtenerSesionActual();
        const nombre = s && (s.correo || s.email || s.user || s.usuario || s.nombre);
        return nombre ? String(nombre).trim() : "desconocido";
    }

    /**
     * Clave aislada por usuario/correo + rol + id de cuenta/sesion (si existe).
     * Asi 'correo + administrador' y 'correo + usuario' nunca comparten historial.
     */
    function obtenerClaveUsuarioActual(rolOverride = null) {
        const s = obtenerSesionActual();
        const base = sanitizarClaveUsuario(
            s && (s.correo || s.email || s.user || s.usuario || s.nombre)
        );
        if (base === "invitado") return "invitado";

        const rol = sanitizarRol(
            rolOverride || (s && (s.rol || s.role || s.tipo || s.perfil || s.tipo_usuario))
        );

        const idCuenta = s && (
            s.id ||
            s.uid ||
            s.usuarioId ||
            s.id_usuario ||
            s.cuentaId ||
            s.creadoEn ||
            s.creado_en ||
            s.sessionId ||
            ""
        );
        const sufijoId = sanitizarParte(idCuenta);

        return sufijoId
            ? `${base}__${rol}__${sufijoId}`
            : `${base}__${rol}`;
    }

    function claveBaseRol(identificadorUsuario, rol = "usuario") {
        const base = sanitizarClaveUsuario(identificadorUsuario);
        const rolSan = sanitizarRol(rol);
        return `${base}__${rolSan}`;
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
        try {
            const raw = localStorage.getItem(claveContadorSiCuarto(usuarioClave));
            const val = parseInt(raw || "0", 10);
            return Number.isNaN(val) || val < 0 ? 0 : val;
        } catch {
            return 0;
        }
    }

    function guardarContadorSiCuarto(valor, usuarioClave = obtenerClaveUsuarioActual()) {
        const limpio = Math.max(0, parseInt(valor, 10) || 0);
        try {
            localStorage.setItem(claveContadorSiCuarto(usuarioClave), String(limpio));
        } catch (_) {}
        return limpio;
    }

    /**
     * Descuenta 'cantidad' (por defecto 1) al contador actual sin bajar de 0.
     */
    function descontarContadorSiCuarto(cantidad = 1, usuarioClave = obtenerClaveUsuarioActual()) {
        const actual = obtenerContadorSiCuarto(usuarioClave);
        const restar = Math.max(0, parseInt(cantidad, 10) || 0);
        return guardarContadorSiCuarto(Math.max(0, actual - restar), usuarioClave);
    }

    /**
     * Ajusta el contador restando exactamente la cantidad de reportes eliminados.
     */
    function ajustarContadorPorEliminacionReportes(
        cantidadEliminada = 1,
        usuarioClave = obtenerClaveUsuarioActual()
    ) {
        return descontarContadorSiCuarto(cantidadEliminada, usuarioClave);
    }

    function guardarDocumentoActivoEnCuarto(nombreDoc, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreDoc) return;
        try {
            sessionStorage.setItem(claveDocActivoUsuario(usuarioClave), nombreDoc);
        } catch (_) {}
    }

    function abrirDbCuarto() {
        if (!window.indexedDB) {
            return Promise.reject(new Error("IndexedDB no disponible"));
        }
        if (dbPromise) return dbPromise;

        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE_PDFS)) {
                    req.result.createObjectStore(STORE_PDFS);
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                db.onclose = () => {
                    dbPromise = null;
                };
                resolve(db);
            };
            req.onerror = () => {
                dbPromise = null;
                reject(req.error);
            };
        });

        return dbPromise;
    }

    async function guardarPdfCuartoUsuario(archivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!archivo || !archivo.name) return;
        try {
            const buffer = await archivo.arrayBuffer();
            const db = await abrirDbCuarto();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_PDFS, "readwrite");
                tx.objectStore(STORE_PDFS).put(
                    {
                        nombre: archivo.name,
                        tipo: archivo.type || "application/pdf",
                        buffer
                    },
                    claveDbArchivoUsuario(archivo.name, usuarioClave)
                );
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (err) {
            console.warn("No se pudo guardar PDF en el cuarto del usuario:", err);
        }
    }

    async function obtenerUrlPdfCuartoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreArchivo) return null;
        try {
            const db = await abrirDbCuarto();
            return await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readonly");
                const req = tx.objectStore(STORE_PDFS).get(
                    claveDbArchivoUsuario(nombreArchivo, usuarioClave)
                );
                req.onsuccess = () => {
                    const item = req.result;
                    if (!item || !item.buffer) return resolve(null);
                    const blob = new Blob([item.buffer], {
                        type: item.tipo || "application/pdf"
                    });
                    resolve(URL.createObjectURL(blob));
                };
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
        }
    }

    async function obtenerItemPdfCuarto(nombreArchivo, usuarioClave) {
        try {
            const db = await abrirDbCuarto();
            return await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readonly");
                const req = tx.objectStore(STORE_PDFS).get(
                    claveDbArchivoUsuario(nombreArchivo, usuarioClave)
                );
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
        }
    }

    async function guardarPdfLoteReporte(
        nombreArchivoGenerado,
        docActual,
        usuarioClave = obtenerClaveUsuarioActual()
    ) {
        if (!nombreArchivoGenerado || !docActual) return;
        try {
            let buffer = null;
            let tipo = "application/pdf";

            if (docActual.nombre) {
                const itemCuarto = await obtenerItemPdfCuarto(docActual.nombre, usuarioClave);
                if (itemCuarto && itemCuarto.buffer) {
                    buffer = itemCuarto.buffer;
                    tipo = itemCuarto.tipo || "application/pdf";
                }
            }

            if (!buffer && docActual.url && (docActual.url.startsWith("blob:") || docActual.url.startsWith("data:"))) {
                const resp = await fetch(docActual.url);
                const blob = await resp.blob();
                tipo = blob.type || "application/pdf";
                buffer = await blob.arrayBuffer();
            }

            if (!buffer) return;

            const db = await abrirDbCuarto();
            await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readwrite");
                tx.objectStore(STORE_PDFS).put(
                    {
                        nombre: nombreArchivoGenerado,
                        tipo,
                        buffer
                    },
                    claveDbLoteReporte(nombreArchivoGenerado)
                );
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch (err) {
            console.warn("No se pudo guardar PDF en lote de reporte:", err);
        }
    }

    async function obtenerUrlPdfLoteReporte(nombreArchivo) {
        if (!nombreArchivo) return null;
        try {
            const db = await abrirDbCuarto();
            return await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readonly");
                const req = tx.objectStore(STORE_PDFS).get(claveDbLoteReporte(nombreArchivo));
                req.onsuccess = () => {
                    const item = req.result;
                    if (!item || !item.buffer) return resolve(null);
                    const blob = new Blob([item.buffer], {
                        type: item.tipo || "application/pdf"
                    });
                    resolve(URL.createObjectURL(blob));
                };
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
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
            const versionLigera = (Array.isArray(listaArchivos) ? listaArchivos : []).map((doc) => {
                if (!doc) return doc;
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

    /**
     * Borra todo lo guardado para ese correo/usuario.
     * Si se pasa 'rol', limpia ese rol; si 'rol' es null, limpia todos los roles de ese correo.
     */
    async function limpiarDatosUsuario(identificadorUsuario, rol = null) {
        const base = sanitizarClaveUsuario(identificadorUsuario);
        if (!base || base === "invitado") return;

        const rolFiltro = rol ? sanitizarRol(rol) : null;
        const prefijoRol = rolFiltro ? `${base}__${rolFiltro}` : base;

        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const key = localStorage.key(i);
                if (!key) continue;

                const coincideClave =
                    key === claveSesionArchivos(base) ||
                    key === claveDocActivoUsuario(base) ||
                    key === claveContadorSiCuarto(base) ||
                    key.startsWith(`lista_de_archivos_sesion_${prefijoRol}`) ||
                    key.startsWith(`doc_activo_cuarto_${prefijoRol}`) ||
                    key.startsWith(`contador_si_cuarto_${prefijoRol}`) ||
                    key.startsWith(`borrador_${prefijoRol}`);

                if (coincideClave) {
                    localStorage.removeItem(key);
                }
            }
        } catch (_) {}

        try {
            sessionStorage.removeItem(claveDocActivoUsuario(base));
            if (rolFiltro) {
                sessionStorage.removeItem(claveDocActivoUsuario(claveBaseRol(base, rolFiltro)));
            }
        } catch (_) {}

        try {
            const db = await abrirDbCuarto();
            await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readwrite");
                const store = tx.objectStore(STORE_PDFS);
                const req = store.getAllKeys();
                req.onsuccess = () => {
                    const keys = req.result || [];
                    keys.forEach((k) => {
                        const keyStr = String(k);
                        if (
                            keyStr.startsWith(`${base}::`) ||
                            keyStr.startsWith(`${prefijoRol}__`) ||
                            keyStr.startsWith(`${prefijoRol}::`)
                        ) {
                            store.delete(k);
                        }
                    });
                    resolve();
                };
                req.onerror = () => resolve();
            });
        } catch (_) {}
    }

    /**
     * Borra historial previo y deja el contador en 0 para ese correo y rol.
     * Usalo al eliminar una cuenta o al crear/aprobar una nueva con el mismo correo.
     */
    async function resetearCuentaPorCorreo(correoOusuario, rol = null, reiniciarContadorCero = true) {
        const base = sanitizarClaveUsuario(correoOusuario);
        if (!base || base === "invitado") return;

        await limpiarDatosUsuario(base, rol);

        if (reiniciarContadorCero) {
            const claveObjetivo = rol ? claveBaseRol(base, rol) : base;
            try {
                localStorage.setItem(claveContadorSiCuarto(claveObjetivo), "0");
                localStorage.setItem(claveSesionArchivos(claveObjetivo), JSON.stringify([]));
                sessionStorage.removeItem(claveDocActivoUsuario(claveObjetivo));
            } catch (_) {}
        }
    }

    return {
        sanitizarClaveUsuario,
        sanitizarRol,
        obtenerRolActual,
        obtenerClaveUsuarioActual,
        obtenerUsuarioIndexadorActual,
        claveBaseRol,
        claveSesionArchivos,
        claveDocActivoUsuario,
        claveContadorSiCuarto,
        claveBorradorInput,
        obtenerCorteActualEtiqueta,
        obtenerContadorSiCuarto,
        guardarContadorSiCuarto,
        descontarContadorSiCuarto,
        ajustarContadorPorEliminacionReportes,
        guardarDocumentoActivoEnCuarto,
        guardarPdfCuartoUsuario,
        obtenerUrlPdfCuartoUsuario,
        guardarPdfLoteReporte,
        obtenerUrlPdfLoteReporte,
        acumularDocumentoEnLoteReporte,
        guardarListaArchivosSegura,
        limpiarDatosUsuario,
        resetearCuentaPorCorreo
    };
})();