window.ReportesRespaldos = (() => {
    const CLAVE_HISTORIAL = "historial_borrados_reportes";
    const CLAVE_CONTEO_USUARIO = "reportes_conteo_por_usuario";
    const CLAVE_RESPALDO_PDF = "respaldo_pdf_reportes";
    const CLAVE_EVENTOS_BORRADO = "eventos_borrado_reportes";
    const DB_NAME_PDF = "CuartosIndexamientoDB";
    const STORE_PDFS = "pdfs_por_usuario";
    const LIMITE_HISTORIAL = 50;

    const { extraerIdUnicoFila } = window.ReportesApi;
    const normStr = (v) => String(v || "").trim().toLowerCase();
    const almacenRespaldosMemoria = new Map();

    function leerMemoriaRespaldo(clave, defecto = null) {
        if (almacenRespaldosMemoria.has(clave)) {
            return almacenRespaldosMemoria.get(clave);
        }
        if (clave === CLAVE_RESPALDO_PDF && window.__RESPALDO_PDF_REPORTES__ && typeof window.__RESPALDO_PDF_REPORTES__ === "object") {
            return window.__RESPALDO_PDF_REPORTES__;
        }
        if (clave === CLAVE_HISTORIAL && Array.isArray(window.__HISTORIAL_BORRADOS__)) {
            return window.__HISTORIAL_BORRADOS__;
        }
        if (clave === CLAVE_EVENTOS_BORRADO && Array.isArray(window.__EVENTOS_BORRADO_REPORTES__)) {
            return window.__EVENTOS_BORRADO_REPORTES__;
        }
        if (clave === "contratos_indexados" && Array.isArray(window.__CONTRATOS_INDEXADOS__)) {
            return window.__CONTRATOS_INDEXADOS__;
        }
        if (clave === CLAVE_CONTEO_USUARIO && window.conteoReportesPorUsuario && typeof window.conteoReportesPorUsuario === "object") {
            return window.conteoReportesPorUsuario;
        }
        return defecto;
    }

    function guardarMemoriaRespaldo(clave, valor) {
        almacenRespaldosMemoria.set(clave, valor);
        if (clave === CLAVE_RESPALDO_PDF) {
            window.__RESPALDO_PDF_REPORTES__ = valor;
        } else if (clave === CLAVE_HISTORIAL) {
            window.__HISTORIAL_BORRADOS__ = valor;
        } else if (clave === CLAVE_EVENTOS_BORRADO) {
            window.__EVENTOS_BORRADO_REPORTES__ = valor;
        } else if (clave === "contratos_indexados") {
            window.__CONTRATOS_INDEXADOS__ = valor;
        } else if (clave === CLAVE_CONTEO_USUARIO) {
            window.conteoReportesPorUsuario = valor;
        }
        return true;
    }

    function esUrlPdfValida(u) {
        if (typeof u !== "string") return false;
        const s = u.trim();
        return (
            s.startsWith("/") ||
            s.startsWith("data:application/pdf") ||
            s.startsWith("blob:") ||
            s.startsWith("http://") ||
            s.startsWith("https://")
        );
    }

    function obtenerCandidatosBusqueda(reg) {
        const folioActual = document.getElementById("editRepFolio")?.value?.trim() || reg?.nroContrato || "";
        const clienteActual = document.getElementById("editRepCliente")?.value?.trim() || reg?.nombreCliente || "";
        const combinadoActual = (folioActual && clienteActual) ? `${folioActual}_${clienteActual}.pdf` : "";

        const nombres = [
            reg?.archivo,
            reg?.nombreArchivo,
            reg?.documentoOrigen,
            combinadoActual,
            (reg?.nroContrato && reg?.nombreCliente) ? `${reg.nroContrato}_${reg.nombreCliente}.pdf` : ""
        ]
            .map((n) => String(n || "").trim())
            .filter(Boolean);

        return { idUnico: normStr(extraerIdUnicoFila(reg)), nombres };
    }

    function buscarIdEnSiPorFila(reg) {
        if (!reg || typeof reg !== "object") return "";
        const archReg = normStr(reg.archivo || reg.documentoOrigen || "");
        const userReg = normStr(reg.usuarioIndexo || reg.usuario_indexo || "");

        const mapaSi = typeof window.leerMapaSiPorFila === "function"
            ? window.leerMapaSiPorFila()
            : leerMemoriaRespaldo("si_por_fila", {});

        if (mapaSi && typeof mapaSi === "object") {
            for (const [k, t] of Object.entries(mapaSi)) {
                if (!t || typeof t !== "object") continue;
                const idTicket = String(t.idUnicoFila || k || "").trim();
                if (!idTicket) continue;
                const archTicket = normStr(t.archivo || "");
                const userTicket = normStr(t.usuarioIndexo || "");
                if (archReg && archTicket && archReg === archTicket) {
                    if (!userReg || !userTicket || userReg === userTicket) return idTicket;
                }
            }
        }
        return "";
    }

    function buscarEnListaLocal(claveMemoria, idUnico, setNombres) {
        const lista = leerMemoriaRespaldo(claveMemoria, []);
        if (!Array.isArray(lista)) return null;
        for (let i = lista.length - 1; i >= 0; i--) {
            const r = lista[i];
            if (!r) continue;
            const rId = normStr(extraerIdUnicoFila(r));
            const rNom = normStr(r.archivo || r.documentoOrigen || r.nombre || r.nombreArchivo);
            if ((idUnico && rId === idUnico) || (rNom && setNombres.has(rNom))) return r;
        }
        return null;
    }

    function buscarRespaldoLocalPorFila(reg) {
        const { idUnico, nombres } = obtenerCandidatosBusqueda(reg);
        const setNombres = new Set();
        for (const n of nombres) {
            const l = normStr(n);
            setNombres.add(l);
            setNombres.add(l.replace(/\.pdf$/i, ""));
        }

        const respaldo = leerMemoriaRespaldo(CLAVE_RESPALDO_PDF, {});
        if (respaldo && typeof respaldo === "object") {
            if (idUnico && respaldo[idUnico]) return respaldo[idUnico];
            for (const [k, item] of Object.entries(respaldo)) {
                if (!item || typeof item !== "object") continue;
                const kNorm = normStr(k);
                const idItem = normStr(extraerIdUnicoFila(item));
                if (
                    (idUnico && (idItem === idUnico || kNorm === idUnico)) ||
                    setNombres.has(kNorm) ||
                    setNombres.has(normStr(item.archivo)) ||
                    setNombres.has(normStr(item.documentoOrigen))
                ) {
                    return item;
                }
            }
        }

        return (
            buscarEnListaLocal("lote_reportes_pendientes", idUnico, setNombres) ||
            buscarEnListaLocal("contratos_indexados", idUnico, setNombres)
        );
    }

    async function buscarPdfEnIndexedDbEstricto(nombres) {
        if (!window.indexedDB || !Array.isArray(nombres) || nombres.length === 0) return "";
        const objetivos = new Set();
        for (const n of nombres) {
            const l = normStr(n);
            if (!l) continue;
            objetivos.add(l);
            objetivos.add(l.replace(/\.pdf$/i, ""));
        }
        if (objetivos.size === 0) return "";

        return new Promise((resolve) => {
            let db = null;
            const cerrarYResolver = (valor) => {
                try { db?.close(); } catch (_) {}
                resolve(valor);
            };

            try {
                const req = indexedDB.open(DB_NAME_PDF, 1);
                req.onerror = () => cerrarYResolver("");
                req.onsuccess = () => {
                    db = req.result;
                    if (!db.objectStoreNames.contains(STORE_PDFS)) return cerrarYResolver("");
                    const tx = db.transaction(STORE_PDFS, "readonly");
                    const store = tx.objectStore(STORE_PDFS);
                    const rVal = store.getAll();
                    const rKey = store.getAllKeys();
                    let vals = null;
                    let keys = null;

                    const resolver = () => {
                        if (!vals || !keys) return;
                        for (let i = vals.length - 1; i >= 0; i--) {
                            const item = vals[i];
                            const keyStr = normStr(keys[i]);
                            const nomItem = normStr(item && item.nombre);
                            const coincide = Array.from(objetivos).some(
                                (obj) =>
                                    (nomItem && (nomItem === obj || nomItem.endsWith(`/${obj}`))) ||
                                    (keyStr && (keyStr.endsWith(`::${obj}`) || keyStr.includes(obj)))
                            );
                            if (coincide && item && item.buffer) {
                                const blob = new Blob([item.buffer], { type: item.tipo || "application/pdf" });
                                return cerrarYResolver(URL.createObjectURL(blob));
                            }
                        }
                        cerrarYResolver("");
                    };

                    rVal.onsuccess = () => { vals = rVal.result || []; resolver(); };
                    rVal.onerror = () => cerrarYResolver("");
                    rKey.onsuccess = () => { keys = rKey.result || []; resolver(); };
                    rKey.onerror = () => cerrarYResolver("");
                };
            } catch (_) {
                cerrarYResolver("");
            }
        });
    }

    function resolverUrlPdfDeRegistro(reg) {
        if (!reg || typeof reg !== "object") return "";
        for (const campo of [reg.pdfUrl, reg.pdfDataUrl, reg.driveUrl]) {
            if (esUrlPdfValida(campo)) return String(campo).trim();
        }
        const match = buscarRespaldoLocalPorFila(reg);
        const urlMatch = match?.pdfDataUrl || match?.pdfUrl || match?.url || match?.driveUrl || "";
        return esUrlPdfValida(urlMatch) ? String(urlMatch).trim() : "";
    }

    function guardarHistorial(tipo, detalle, datos, usuario, rol) {
        const ahora = Date.now();
        const histPrev = leerMemoriaRespaldo(CLAVE_HISTORIAL, []);
        const hist = Array.isArray(histPrev) ? [...histPrev] : [];
        hist.unshift({
            id: ahora + Math.random(),
            origen: "reporte_diario",
            tipo,
            detalle,
            usuario,
            rol,
            fecha: new Date(ahora).toLocaleString(),
            timestamp: ahora,
            datos
        });
        guardarMemoriaRespaldo(CLAVE_HISTORIAL, hist.slice(0, LIMITE_HISTORIAL));

        if (typeof window.guardarEnHistorialBorrado === "function") {
            window.guardarEnHistorialBorrado({
                id: ahora + Math.random(),
                fecha: new Date(ahora).toISOString(),
                datos: {
                    tipo,
                    detalle,
                    usuario,
                    rol,
                    datos
                }
            });
        }
    }

    function emitirEventoBorradoFila(item, nombreMostrar) {
        const idFilaUnico = extraerIdUnicoFila(item);
        const actor = String(item?.usuarioIndexo || item?.usuario_indexo || nombreMostrar || "").trim();
        const actorKey = actor.toLowerCase();

        const mapaPrev = leerMemoriaRespaldo(CLAVE_CONTEO_USUARIO, {});
        const mapaConteo = mapaPrev && typeof mapaPrev === "object" ? { ...mapaPrev } : {};
        if (actorKey && typeof mapaConteo[actorKey] === "number") {
            mapaConteo[actorKey] = Math.max(0, mapaConteo[actorKey] - 1);
            guardarMemoriaRespaldo(CLAVE_CONTEO_USUARIO, mapaConteo);
        }

        const eventosPrev = leerMemoriaRespaldo(CLAVE_EVENTOS_BORRADO, []);
        const listaEv = Array.isArray(eventosPrev) ? [...eventosPrev] : [];
        listaEv.push({
            id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            idUnicoFila: idFilaUnico,
            usuarioBorro: actor,
            usuario: actor,
            cantidad: 1,
            procesadoEnIndexamiento: false,
            fecha: Date.now()
        });
        guardarMemoriaRespaldo(CLAVE_EVENTOS_BORRADO, listaEv);

        window.dispatchEvent(new CustomEvent("reportes:fila-eliminada", {
            detail: { idUnicoFila: idFilaUnico, usuario: actor, usuarioIndexo: actor, cantidad: 1 }
        }));
    }

    function emitirEventoLimpiezaTotal(listaBorrada, nombreMostrar) {
        const items = Array.isArray(listaBorrada) ? listaBorrada : [];
        const total = items.length;
        const borradosPorUsuario = {};
        const idsFilaEliminados = [];

        for (const item of items) {
            const actor = String(item?.usuarioIndexo || item?.usuario_indexo || nombreMostrar || "").trim().toLowerCase();
            if (actor) borradosPorUsuario[actor] = (borradosPorUsuario[actor] || 0) + 1;
            const idFila = extraerIdUnicoFila(item);
            if (idFila) idsFilaEliminados.push(idFila);
        }

        guardarMemoriaRespaldo(CLAVE_CONTEO_USUARIO, {});

        const eventosPrev = leerMemoriaRespaldo(CLAVE_EVENTOS_BORRADO, []);
        const listaEv = Array.isArray(eventosPrev) ? [...eventosPrev] : [];
        listaEv.push({
            id: `ev_limpiar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            tipo: "limpieza_total",
            limpiezaTotal: true,
            mensajeSi: `Se borraron todas las filas (${total}) en Limpiar Registros`,
            idsUnicosFila: idsFilaEliminados,
            usuarioBorro: nombreMostrar,
            usuario: nombreMostrar,
            cantidad: total,
            totalEliminados: total,
            borradosPorUsuario,
            procesadoEnIndexamiento: false,
            fecha: Date.now()
        });
        guardarMemoriaRespaldo(CLAVE_EVENTOS_BORRADO, listaEv);

        window.conteoReportesPorUsuario = {};
        window.totalRegistrosReportesMysql = 0;

        window.dispatchEvent(new CustomEvent("reportes:limpieza-total", {
            detail: {
                tipo: "limpieza_total",
                limpiezaTotal: true,
                mensaje: `Se borraron todas las filas (${total}) en Limpiar Registros`,
                totalEliminados: total,
                cantidad: total,
                idsUnicosFila: idsFilaEliminados,
                borradosPorUsuario,
                usuarioBorro: nombreMostrar
            }
        }));
    }

    function sincronizarConteoConIndexamiento(listaRegistros, nombreMostrar) {
        const registros = Array.isArray(listaRegistros) ? listaRegistros : [];
        const conteoPorUsuario = {};
        for (const reg of registros) {
            const idxUser = String(reg?.usuarioIndexo || reg?.usuario_indexo || nombreMostrar || "").trim().toLowerCase();
            if (idxUser) conteoPorUsuario[idxUser] = (conteoPorUsuario[idxUser] || 0) + 1;
        }
        guardarMemoriaRespaldo(CLAVE_CONTEO_USUARIO, conteoPorUsuario);
        window.conteoReportesPorUsuario = conteoPorUsuario;
        window.totalRegistrosReportesMysql = registros.length;
    }

    return {
        CLAVE_HISTORIAL,
        CLAVE_RESPALDO_PDF,
        obtenerCandidatosBusqueda,
        buscarIdEnSiPorFila,
        buscarRespaldoLocalPorFila,
        buscarPdfEnIndexedDbEstricto,
        resolverUrlPdfDeRegistro,
        guardarHistorial,
        emitirEventoBorradoFila,
        emitirEventoLimpiezaTotal,
        sincronizarConteoConIndexamiento
    };
})();