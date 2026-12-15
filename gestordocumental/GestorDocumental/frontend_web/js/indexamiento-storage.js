window.IndexamientoStorage = (() => {
    const DB_NAME = "CuartosIndexamientoDB";
    const DB_VERSION = 1;
    const STORE_PDFS = "pdfs_por_usuario";
    const bs = window.baseSistema || null;

    let dbPromise = null;

    const leerJson = (clave, defecto = null) =>
        bs ? bs.leerDato(clave, defecto) : (() => {
            try {
                const raw = localStorage.getItem(clave);
                return raw !== null ? JSON.parse(raw) : defecto;
            } catch (_) {
                return defecto;
            }
        })();

    const guardarJson = (clave, valor) => {
        if (bs) return bs.guardarDato(clave, valor);
        try {
            localStorage.setItem(clave, JSON.stringify(valor));
            return true;
        } catch (_) {
            return false;
        }
    };

    const borrarLocal = (clave) => {
        if (bs) return bs.borrarClave(clave);
        try {
            localStorage.removeItem(clave);
            return true;
        } catch (_) {
            return false;
        }
    };

    function sanitizarParte(valor) {
        return String(valor || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "_");
    }

    function sanitizarClaveUsuario(nombreUsuario) {
        return sanitizarParte(nombreUsuario) || "invitado";
    }

    function sanitizarRol(rol) {
        const r = sanitizarParte(rol);
        if (!r) return "usuario";
        if (r.includes("admin")) return "administrador";
        if (r.includes("usu")) return "usuario";
        return r;
    }

    function obtenerSesionActual() {
        const s = bs ? bs.obtenerSesion() : leerJson("sesion_usuario", null);
        return s && typeof s === "object" ? s : null;
    }

    function obtenerRolActual() {
        const s = obtenerSesionActual();
        return sanitizarRol(s && (s.rol || s.role || s.tipo || s.perfil || s.tipo_usuario));
    }

    function obtenerUsuarioIndexadorActual() {
        const s = obtenerSesionActual();
        const nombre = s && (s.correo || s.email || s.user || s.usuario || s.nombre);
        return nombre ? String(nombre).trim() : "desconocido";
    }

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
            s.id || s.uid || s.usuarioId || s.id_usuario ||
            s.cuentaId || s.creadoEn || s.creado_en || s.sessionId || ""
        );
        const sufijoId = sanitizarParte(idCuenta);

        return sufijoId ? `${base}__${rol}__${sufijoId}` : `${base}__${rol}`;
    }

    const claveBaseRol = (identificadorUsuario, rol = "usuario") =>
        `${sanitizarClaveUsuario(identificadorUsuario)}__${sanitizarRol(rol)}`;

    const claveSesionArchivos = (usuarioClave = obtenerClaveUsuarioActual()) =>
        `lista_de_archivos_sesion_${usuarioClave}`;

    const claveDocActivoUsuario = (usuarioClave = obtenerClaveUsuarioActual()) =>
        `doc_activo_cuarto_${usuarioClave}`;

    const claveContadorSiCuarto = (usuarioClave = obtenerClaveUsuarioActual()) =>
        `contador_si_cuarto_${usuarioClave}`;

    const claveBorradorInput = (inputId, usuarioClave = obtenerClaveUsuarioActual()) =>
        `borrador_${usuarioClave}_${inputId}`;

    const claveDbArchivoUsuario = (nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) =>
        `${usuarioClave}::${nombreArchivo}`;

    const claveDbLoteReporte = (nombreArchivo) =>
        `lote_reporte::${nombreArchivo}`;

    const obtenerCorteActualEtiqueta = () =>
        (new Date().getHours() < 12 ? "AM - Corte 1" : "PM - Corte 2");

    function obtenerContadorSiCuarto(usuarioClave = obtenerClaveUsuarioActual()) {
        const val = parseInt(leerJson(claveContadorSiCuarto(usuarioClave), "0"), 10);
        return Number.isNaN(val) || val < 0 ? 0 : val;
    }

    function guardarContadorSiCuarto(valor, usuarioClave = obtenerClaveUsuarioActual()) {
        const limpio = Math.max(0, parseInt(valor, 10) || 0);
        guardarJson(claveContadorSiCuarto(usuarioClave), String(limpio));
        return limpio;
    }

    const descontarContadorSiCuarto = (cantidad = 1, usuarioClave = obtenerClaveUsuarioActual()) =>
        guardarContadorSiCuarto(
            Math.max(0, obtenerContadorSiCuarto(usuarioClave) - Math.max(0, parseInt(cantidad, 10) || 0)),
            usuarioClave
        );

    const ajustarContadorPorEliminacionReportes = (
        cantidadEliminada = 1,
        usuarioClave = obtenerClaveUsuarioActual()
    ) => descontarContadorSiCuarto(cantidadEliminada, usuarioClave);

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
                db.onclose = () => { dbPromise = null; };
                resolve(db);
            };
            req.onerror = () => {
                dbPromise = null;
                reject(req.error);
            };
        });

        return dbPromise;
    }

    async function guardarPdfEnStore(claveDb, nombre, tipo, buffer) {
        const db = await abrirDbCuarto();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_PDFS, "readwrite");
            tx.objectStore(STORE_PDFS).put({ nombre, tipo, buffer }, claveDb);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }

    async function obtenerItemPdfPorClave(claveDb) {
        if (!claveDb) return null;
        try {
            const db = await abrirDbCuarto();
            return await new Promise((resolve) => {
                const tx = db.transaction(STORE_PDFS, "readonly");
                const req = tx.objectStore(STORE_PDFS).get(claveDb);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch (_) {
            return null;
        }
    }

    async function obtenerUrlPdfPorClave(claveDb) {
        const item = await obtenerItemPdfPorClave(claveDb);
        if (!item || !item.buffer) return null;
        return URL.createObjectURL(new Blob([item.buffer], { type: item.tipo || "application/pdf" }));
    }

    async function guardarPdfCuartoUsuario(archivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!archivo || !archivo.name) return;
        try {
            const buffer = await archivo.arrayBuffer();
            await guardarPdfEnStore(
                claveDbArchivoUsuario(archivo.name, usuarioClave),
                archivo.name,
                archivo.type || "application/pdf",
                buffer
            );
        } catch (err) {
            console.warn("No se pudo guardar PDF en el cuarto del usuario:", err);
        }
    }

    const obtenerUrlPdfCuartoUsuario = (nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) =>
        nombreArchivo ? obtenerUrlPdfPorClave(claveDbArchivoUsuario(nombreArchivo, usuarioClave)) : Promise.resolve(null);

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
                const itemCuarto = await obtenerItemPdfPorClave(
                    claveDbArchivoUsuario(docActual.nombre, usuarioClave)
                );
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
            await guardarPdfEnStore(claveDbLoteReporte(nombreArchivoGenerado), nombreArchivoGenerado, tipo, buffer);
        } catch (err) {
            console.warn("No se pudo guardar PDF en lote de reporte:", err);
        }
    }

    const obtenerUrlPdfLoteReporte = (nombreArchivo) =>
        nombreArchivo ? obtenerUrlPdfPorClave(claveDbLoteReporte(nombreArchivo)) : Promise.resolve(null);

    function acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta) {
        try {
            const loteActual = leerJson("lote_reportes_pendientes", []);
            const lista = Array.isArray(loteActual) ? loteActual : [];
            lista.push({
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
            guardarJson("lote_reportes_pendientes", lista);
        } catch (err) {
            console.warn("No se pudo acumular el registro en lote_reportes_pendientes:", err);
        }
    }

    function guardarListaArchivosSegura(listaArchivos, usuarioClave = obtenerClaveUsuarioActual()) {
        try {
            const versionLigera = (Array.isArray(listaArchivos) ? listaArchivos : []).map((doc) => {
                if (!doc) return doc;
                if (doc.url && (
                    (doc.url.startsWith("data:") && doc.url.length > 1500000) ||
                    doc.url.startsWith("blob:")
                )) {
                    return { nombre: doc.nombre, url: null, esPesado: true };
                }
                return doc;
            });
            guardarJson(claveSesionArchivos(usuarioClave), versionLigera);
        } catch (e) {
            console.warn("No se pudo persistir toda la cola en localStorage por tamaño:", e);
        }
    }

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

                if (coincideClave) borrarLocal(key);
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
                    (req.result || []).forEach((k) => {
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

    async function resetearCuentaPorCorreo(correoOusuario, rol = null, reiniciarContadorCero = true) {
        const base = sanitizarClaveUsuario(correoOusuario);
        if (!base || base === "invitado") return;

        await limpiarDatosUsuario(base, rol);

        if (reiniciarContadorCero) {
            const claveObjetivo = rol ? claveBaseRol(base, rol) : base;
            guardarJson(claveContadorSiCuarto(claveObjetivo), "0");
            guardarJson(claveSesionArchivos(claveObjetivo), []);
            try {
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