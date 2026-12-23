(() => {
    if (window.__INDEXAMIENTO_CONTADORES_CARGADO__) {
        return;
    }
    window.__INDEXAMIENTO_CONTADORES_CARGADO__ = true;

    const CLAVE_SI_POR_FILA = "si_por_fila";
    const almacenSiMemoria = new Map();

    function leerMemoria(clave, defecto = null) {
        return almacenSiMemoria.has(clave) ? almacenSiMemoria.get(clave) : defecto;
    }

    function guardarMemoria(clave, valor) {
        almacenSiMemoria.set(clave, valor);
        return true;
    }

    function obtenerUrlBaseApiContadores() {
        if (typeof obtenerUrlBaseBackend === "function") {
            return String(obtenerUrlBaseBackend() || "").replace(/\/+$/, "");
        }
        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }
        return "http://localhost:3000";
    }

    function construirUrlApiContadores(ruta) {
        const baseUrl = obtenerUrlBaseApiContadores();
        const rutaLimpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
        return `${baseUrl}${rutaLimpia}`;
    }

    function obtenerInstanciaSeguridad() {
        return window.SeguridadCentral || window.seguridadCentral || null;
    }

    function obtenerSesionActiva() {
        const seg = obtenerInstanciaSeguridad();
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
        return window.sesionActivaServidor || window.__SESION_ACTIVA__ || null;
    }

    function normalizarIdentificadorUsuario(valor) {
        return String(valor || "").trim().toLowerCase();
    }

    function obtenerUsuarioActualMySql() {
        const st = window.IndexamientoStorage;
        const ses = obtenerSesionActiva() || {};
        return String(
            st?.obtenerUsuarioIndexadorActual?.() ||
            ses.usuario ||
            ses.usuario_cedula ||
            ses.user ||
            ""
        ).trim();
    }

    function leerMapaSiPorFila() {
        const raw = leerMemoria(CLAVE_SI_POR_FILA, {});
        return raw && typeof raw === "object" ? raw : {};
    }

    function guardarMapaSiPorFila(mapa) {
        guardarMemoria(CLAVE_SI_POR_FILA, mapa && typeof mapa === "object" ? mapa : {});
    }

    function registrarTicketSiFila(idUnicoFila, usuarioIndexo, archivo) {
        if (!idUnicoFila) return;
        const autorResuelto = usuarioIndexo || obtenerUsuarioActualMySql() || "";
        const autorNormalizado = normalizarIdentificadorUsuario(autorResuelto);
        const mapa = leerMapaSiPorFila();
        mapa[idUnicoFila] = {
            idUnicoFila,
            usuarioIndexo: autorNormalizado,
            archivo: archivo || "",
            cuentaSi: 1,
            creadoEn: Date.now()
        };
        guardarMapaSiPorFila(mapa);
    }

    function resolverClaveCuartoParaActor(usuarioOrClave, cuartoOrCarpeta = "") {
        const st = window.IndexamientoStorage;
        const raw = String(usuarioOrClave || "").trim();
        const cuarto = String(cuartoOrCarpeta || "").trim();
        const claveActual = st?.obtenerClaveUsuarioActual?.() || "sesion_actual";

        if (!raw) return claveActual;
        if (raw.includes("__")) return raw;

        const baseSanitizada = st?.sanitizarClaveUsuario?.(raw) || normalizarIdentificadorUsuario(raw);
        const baseActual = st?.sanitizarClaveUsuario?.(obtenerUsuarioActualMySql()) || "";

        if (cuarto && typeof st?.claveCuarto === "function") {
            return st.claveCuarto(baseSanitizada, cuarto);
        }
        if (baseSanitizada && baseSanitizada === baseActual) {
            return claveActual;
        }
        if (typeof st?.claveBaseRol === "function") {
            return st.claveBaseRol(baseSanitizada, st?.obtenerRolActual?.() || "");
        }
        return baseSanitizada || claveActual;
    }

    function pintarContadorSiEnDom(valor) {
        const limpio = Math.max(0, Number(valor) || 0);
        window.contadorSiActual = limpio;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.textContent = String(limpio);
        }
        return limpio;
    }

    async function consultarContadorSiMySql(usuarioClave = "") {
        const usuario = String(usuarioClave || obtenerUsuarioActualMySql() || "").trim();
        if (!usuario) return null;

        try {
            const url = construirUrlApiContadores(
                `/api/usuarios/contador-si?usuario=${encodeURIComponent(usuario)}`
            );
            const resp = await fetch(url, {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            if (!resp.ok) return null;

            const data = await resp.json().catch(() => null);
            const raw = data?.contador_si ?? data?.contadorSi ?? data?.usuario?.contador_si;
            if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) return null;

            const valorMySql = Math.max(0, Number(raw));
            pintarContadorSiEnDom(valorMySql);
            return valorMySql;
        } catch (_) {
            return null;
        }
    }

    async function mutarContadorSiMySql(accion, payload = {}) {
        const usuario = String(payload.usuario || obtenerUsuarioActualMySql() || "").trim();
        if (!usuario) return null;

        const endpoint = accion === "restar"
            ? "/api/usuarios/contador-si/restar"
            : "/api/usuarios/contador-si/sumar";

        try {
            const url = construirUrlApiContadores(endpoint);
            const resp = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                    usuario,
                    cantidad: Math.max(1, parseInt(payload.cantidad ?? 1, 10) || 1),
                    idFila: payload.idFila || "",
                    cuarto: payload.cuarto || ""
                })
            });
            if (!resp.ok) return null;
            return await consultarContadorSiMySql(usuario);
        } catch (_) {
            return null;
        }
    }

    async function aplicarRestaDirectaSi(usuarioOrClave, cantidad = 1, cuarto = "") {
        const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
        const valor = await mutarContadorSiMySql("restar", { usuario: usuarioOrClave, cantidad: descuento, cuarto });
        return valor ?? (Number(window.contadorSiActual) || 0);
    }

    function buscarUsuarioIndexadorEnRespaldos(idUnicoFila = "", archivo = "") {
        const idNorm = String(idUnicoFila || "").trim();
        const archNorm = normalizarIdentificadorUsuario(archivo);

        const contratos = Array.isArray(window.__CONTRATOS_INDEXADOS__)
            ? window.__CONTRATOS_INDEXADOS__
            : leerMemoria("contratos_indexados", []);

        if (Array.isArray(contratos)) {
            const match = contratos.find((c) => {
                if (!c || typeof c !== "object") return false;
                const mismoId = idNorm && String(c.idUnicoFila || "").trim() === idNorm;
                const mismoArch = archNorm && normalizarIdentificadorUsuario(c.archivo || c.documentoOrigen) === archNorm;
                return mismoId || mismoArch;
            });
            if (match) {
                const autor = match.usuarioIndexo || match.usuario_indexo || match.usuario || "";
                if (autor) return autor;
            }
        }

        const respaldos = leerMemoria("respaldo_pdf_reportes", {});
        if (respaldos && typeof respaldos === "object") {
            for (const val of Object.values(respaldos)) {
                if (!val || typeof val !== "object") continue;
                const mismoId = idNorm && String(val.idUnicoFila || "").trim() === idNorm;
                const mismoArch = archNorm && normalizarIdentificadorUsuario(val.archivo || val.documentoOrigen) === archNorm;
                if ((mismoId || mismoArch) && val.usuarioIndexo) {
                    return val.usuarioIndexo;
                }
            }
        }
        return "";
    }

    async function consumirTicketSiPorFila(idUnicoFila, usuarioIndexoEvento = "", cantidadFallback = 1, archivo = "") {
        const mapa = leerMapaSiPorFila();
        const idNorm = String(idUnicoFila || "").trim();
        const ticket = idNorm && mapa[idNorm] ? mapa[idNorm] : null;
        const autorReal =
            ticket?.usuarioIndexo ||
            buscarUsuarioIndexadorEnRespaldos(idNorm, ticket?.archivo || archivo) ||
            usuarioIndexoEvento;

        if (ticket) {
            delete mapa[idNorm];
            guardarMapaSiPorFila(mapa);
        }

        if (!autorReal) return false;
        const qty = Math.max(1, parseInt(ticket?.cuentaSi ?? cantidadFallback ?? 1, 10) || 1);
        const res = await mutarContadorSiMySql("restar", { usuario: autorReal, cantidad: qty, idFila: idNorm });
        return res !== null;
    }

    async function limpiarTicketsSiPorLimpiezaTotal(idsUnicosFila = [], borradosPorUsuario = {}) {
        const mapa = leerMapaSiPorFila();
        const setIds = new Set(
            (Array.isArray(idsUnicosFila) ? idsUnicosFila : [])
                .map((id) => String(id || "").trim())
                .filter(Boolean)
        );
        const descontadoPorUsuario = new Map();

        for (const [claveId, ticket] of Object.entries(mapa)) {
            if (!ticket || typeof ticket !== "object") continue;
            if (setIds.size === 0 || setIds.has(claveId)) {
                const autorReal = ticket.usuarioIndexo || buscarUsuarioIndexadorEnRespaldos(claveId, ticket.archivo);
                const qty = Math.max(1, parseInt(ticket.cuentaSi ?? 1, 10) || 1);
                delete mapa[claveId];
                if (autorReal) {
                    descontadoPorUsuario.set(autorReal, (descontadoPorUsuario.get(autorReal) || 0) + qty);
                }
            }
        }
        guardarMapaSiPorFila(mapa);

        for (const [usuario, qty] of descontadoPorUsuario.entries()) {
            await mutarContadorSiMySql("restar", { usuario, cantidad: qty });
        }

        if (borradosPorUsuario && typeof borradosPorUsuario === "object") {
            for (const [actorRaw, qtyRaw] of Object.entries(borradosPorUsuario)) {
                const qty = Math.max(0, parseInt(qtyRaw, 10) || 0);
                if (actorRaw && qty > 0 && !descontadoPorUsuario.has(actorRaw)) {
                    await mutarContadorSiMySql("restar", { usuario: actorRaw, cantidad: qty });
                }
            }
        }
    }

    function obtenerTotalReportesUsuarioActual(usuarioClave = "") {
        consultarContadorSiMySql(usuarioClave);
        return Number(window.contadorSiActual) || 0;
    }

    function renderizarContadorSiCuarto(usuarioClave = "") {
        consultarContadorSiMySql(usuarioClave);
        return Number(window.contadorSiActual) || 0;
    }

    async function decrementarContadorSiUsuario(usuarioOrClave = "", cantidad = 1, cuarto = "") {
        const valor = await mutarContadorSiMySql("restar", {
            usuario: usuarioOrClave || obtenerUsuarioActualMySql(),
            cantidad: Math.max(1, parseInt(cantidad, 10) || 1),
            cuarto
        });
        return valor ?? (Number(window.contadorSiActual) || 0);
    }

    async function incrementarContadorSi(usuarioClave = "", cantidad = 1, cuarto = "") {
        const valor = await mutarContadorSiMySql("sumar", {
            usuario: usuarioClave || obtenerUsuarioActualMySql(),
            cantidad: Math.max(1, parseInt(cantidad, 10) || 1),
            cuarto
        });
        return valor ?? (Number(window.contadorSiActual) || 0);
    }

    async function aplicarRestauracionEnSi(registros = [], usuarioFallback = "", cuartoFallback = "", cantidadFallback = 1) {
        const lista = Array.isArray(registros) ? registros : [];
        if (lista.length === 0) {
            const actor = usuarioFallback || obtenerUsuarioActualMySql();
            if (actor) {
                await incrementarContadorSi(actor, Math.max(1, parseInt(cantidadFallback, 10) || 1), cuartoFallback);
            }
            return;
        }

        const sumaPorUsuario = new Map();
        for (const reg of lista) {
            const idFila = String(reg?.idUnicoFila || reg?.id_unico_fila || reg?.id || "").trim();
            const archivo = reg?.archivo || reg?.nombreArchivo || "";
            const autor =
                reg?.usuarioIndexo ||
                reg?.usuario_indexo ||
                buscarUsuarioIndexadorEnRespaldos(idFila, archivo) ||
                usuarioFallback ||
                "";
            const cuarto = String(reg?.cuarto || reg?.nroCuarto || reg?.nro_cuarto || cuartoFallback || "").trim();
            if (!autor) continue;
            const actual = sumaPorUsuario.get(autor) || { cuarto, cantidad: 0 };
            actual.cantidad += 1;
            sumaPorUsuario.set(autor, actual);
        }

        for (const [usuario, info] of sumaPorUsuario.entries()) {
            await incrementarContadorSi(usuario, info.cantidad, info.cuarto);
        }
    }

    function procesarEventosBorradoReportes() {
        const eventosRaw = Array.isArray(window.__EVENTOS_BORRADO_REPORTES__)
            ? window.__EVENTOS_BORRADO_REPORTES__
            : leerMemoria("eventos_borrado_reportes", []);
        const eventos = Array.isArray(eventosRaw) ? eventosRaw : [];
        if (eventos.length === 0) return;

        const pendientes = [];
        for (let i = 0; i < eventos.length; i++) {
            const ev = eventos[i];
            if (!ev || ev.procesadoEnIndexamiento) continue;

            if (ev.tipo === "restaurar_borrado") {
                aplicarRestauracionEnSi(
                    ev.registro ? [ev.registro] : [],
                    ev.usuarioIndexo || ev.usuario || "",
                    ev.cuarto || "",
                    Math.max(1, parseInt(ev.cantidad ?? 1, 10) || 1)
                );
                continue;
            }
            if (ev.tipo === "limpieza_total" || ev.limpiezaTotal) {
                limpiarTicketsSiPorLimpiezaTotal(ev.idsUnicosFila, ev.borradosPorUsuario);
                continue;
            }

            const idFila = ev.idUnicoFila || ev.filaId || ev.idRegistro || "";
            const archivo = ev.archivo || ev.nombreArchivo || "";
            const autorIndexador = ev.usuarioIndexo || ev.usuario_indexo || ev.indexadoPor || "";
            const qty = Math.max(1, parseInt(ev.cantidad ?? ev.totalEliminados ?? 1, 10) || 1);

            if (idFila || autorIndexador || archivo) {
                consumirTicketSiPorFila(idFila, autorIndexador, qty, archivo);
            } else {
                pendientes.push(ev);
            }
        }

        window.__EVENTOS_BORRADO_REPORTES__ = pendientes;
        guardarMemoria("eventos_borrado_reportes", pendientes);
    }

    function obtenerSesionRol() {
        if (window.GestorPermisos && typeof window.GestorPermisos.obtenerRol === "function") {
            return window.GestorPermisos.obtenerRol();
        }
        const s = obtenerSesionActiva();
        const rol = s && (s.rol || s.role) ? String(s.rol || s.role).trim().toLowerCase() : "";
        const normalizado = rol === "admin" ? "administrador" : rol;
        return ["administrador", "usuario", "lector"].includes(normalizado) ? normalizado : null;
    }

    function esAdminActual() {
        if (window.GestorPermisos && typeof window.GestorPermisos.esAdmin === "function") {
            return Boolean(window.GestorPermisos.esAdmin());
        }
        const rol = obtenerSesionRol();
        return rol === "administrador" || rol === "admin";
    }

    function registrarHistorialBorrado(tipo, detalle, datos) {
        const sesion = obtenerSesionActiva() || {};
        const histRaw = leerMemoria("historial_borrados", []);
        const hist = Array.isArray(histRaw) ? [...histRaw] : [];
        hist.unshift({
            id: Date.now(),
            tipo,
            detalle,
            usuario: sesion.user || sesion.usuario || sesion.nombre || "",
            rol: obtenerSesionRol() || "",
            fecha: new Date().toLocaleString(),
            datos
        });
        if (hist.length > 50) hist.length = 50;
        guardarMemoria("historial_borrados", hist);
    }

    function borrarFilaStorage(claveStorage, indice, etiqueta = "registro") {
        if (!esAdminActual()) {
            alert("⚠ Solo el administrador puede borrar filas.");
            return false;
        }
        const listaRaw = leerMemoria(claveStorage, []);
        const lista = Array.isArray(listaRaw) ? [...listaRaw] : [];
        if (indice < 0 || indice >= lista.length) return false;
        const [eliminada] = lista.splice(indice, 1);
        registrarHistorialBorrado("fila", `Eliminada fila de ${etiqueta}`, eliminada);
        guardarMemoria(claveStorage, lista);
        return true;
    }

    function borrarTablaStorage(claveStorage, etiqueta = "tabla") {
        if (!esAdminActual()) {
            alert("⚠ Solo el administrador puede borrar tablas completas.");
            return false;
        }
        const listaRaw = leerMemoria(claveStorage, []);
        const lista = Array.isArray(listaRaw) ? listaRaw : [];
        if (lista.length === 0) {
            alert("No hay registros para borrar.");
            return false;
        }
        if (!confirm(`¿Seguro que deseas borrar TODOS los registros de ${etiqueta}? Quedarán en el historial de borrados.`)) {
            return false;
        }
        registrarHistorialBorrado("tabla", `Borrado completo de ${etiqueta} (${lista.length} registros)`, lista);
        guardarMemoria(claveStorage, []);
        return true;
    }

    function restaurarBorradoAccidental(idRegistro) {
        if (!esAdminActual()) {
            alert("⚠ Solo el administrador puede restaurar registros.");
            return false;
        }

        const histRaw = leerMemoria("historial_borrados", []);
        const hist = Array.isArray(histRaw) ? [...histRaw] : [];
        const idx = hist.findIndex((h) => h.id === idRegistro);
        if (idx === -1) return false;

        const item = hist[idx];
        const filasRegresadas = [];

        if (item.tipo === "fila" && item.datos) {
            const actualesRaw = Array.isArray(window.__CONTRATOS_INDEXADOS__)
                ? window.__CONTRATOS_INDEXADOS__
                : leerMemoria("contratos_indexados", []);
            const actuales = Array.isArray(actualesRaw) ? [...actualesRaw] : [];
            actuales.push(item.datos);
            window.__CONTRATOS_INDEXADOS__ = actuales;
            guardarMemoria("contratos_indexados", actuales);
            filasRegresadas.push(item.datos);
        } else if (item.tipo === "tabla" && Array.isArray(item.datos)) {
            window.__CONTRATOS_INDEXADOS__ = [...item.datos];
            guardarMemoria("contratos_indexados", [...item.datos]);
            filasRegresadas.push(...item.datos);
        }

        if (filasRegresadas.length > 0) {
            aplicarRestauracionEnSi(filasRegresadas, item.usuario || "", item.cuarto || "", filasRegresadas.length);
        }

        hist.splice(idx, 1);
        guardarMemoria("historial_borrados", hist);

        try {
            window.dispatchEvent(new CustomEvent("reportes_actualizados", {
                detail: { tipo: "restaurar", cantidad: filasRegresadas.length, filas: filasRegresadas }
            }));
        } catch (_) {}

        return true;
    }

    window.addEventListener("reportes:fila-restaurada", (e) => {
        const det = e?.detail;
        if (!det) return;
        aplicarRestauracionEnSi(
            det.registro ? [det.registro] : [],
            det.usuarioIndexo || det.usuario || "",
            det.cuarto || "",
            det.cantidad || 1
        );
    });

    window.addEventListener("reportes_restaurado", (e) => {
        const registros = Array.isArray(e.detail?.registros) ? e.detail.registros : [];
        const suma = Math.max(0, parseInt(e.detail?.cantidad, 10) || registros.length || 0);
        if (suma <= 0 && registros.length === 0) return;

        aplicarRestauracionEnSi(
            registros,
            e.detail?.usuarioIndexo || e.detail?.usuario || "",
            e.detail?.cuarto || "",
            suma || 1
        );
    });

    Object.assign(window, {
        normalizarIdentificadorUsuario,
        leerMapaSiPorFila,
        guardarMapaSiPorFila,
        registrarTicketSiFila,
        aplicarRestaDirectaSi,
        buscarUsuarioIndexadorEnRespaldos,
        consumirTicketSiPorFila,
        limpiarTicketsSiPorLimpiezaTotal,
        obtenerTotalReportesUsuarioActual,
        renderizarContadorSiCuarto,
        resolverClaveCuartoParaActor,
        decrementarContadorSiUsuario,
        procesarEventosBorradoReportes,
        incrementarContadorSi,
        aplicarRestauracionEnSi,
        obtenerSesionRol,
        esAdminActual,
        registrarHistorialBorrado,
        borrarFilaStorage,
        borrarTablaStorage,
        restaurarBorradoAccidental,
        consultarContadorSiMySql
    });
})();