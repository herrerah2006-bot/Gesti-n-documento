const CLAVE_SI_POR_FILA = "si_por_fila";
const almacenSiMemoria = new Map();

function leerMemoria(clave, defecto = null) {
    return almacenSiMemoria.has(clave) ? almacenSiMemoria.get(clave) : defecto;
}

function guardarMemoria(clave, valor) {
    almacenSiMemoria.set(clave, valor);
    return true;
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

function leerMapaSiPorFila() {
    const raw = leerMemoria(CLAVE_SI_POR_FILA, {});
    return raw && typeof raw === "object" ? raw : {};
}

function guardarMapaSiPorFila(mapa) {
    guardarMemoria(CLAVE_SI_POR_FILA, mapa && typeof mapa === "object" ? mapa : {});
}

function registrarTicketSiFila(idUnicoFila, usuarioIndexo, archivo) {
    if (!idUnicoFila) return;
    const st = window.IndexamientoStorage;
    const mapa = leerMapaSiPorFila();
    const autorResuelto = usuarioIndexo || st?.obtenerUsuarioIndexadorActual?.() || "";
    const autorNormalizado = normalizarIdentificadorUsuario(autorResuelto);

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
    const claveActual = st.obtenerClaveUsuarioActual();

    if (!raw) return claveActual;

    if (raw.includes("__")) {
        return raw;
    }

    const baseSanitizada = st.sanitizarClaveUsuario(raw);
    const baseActual = st.sanitizarClaveUsuario(st.obtenerUsuarioIndexadorActual());

    if (cuarto && typeof st.claveCuarto === "function") {
        return st.claveCuarto(baseSanitizada, cuarto);
    }

    if (baseSanitizada && baseSanitizada === baseActual) {
        return claveActual;
    }

    return st.claveBaseRol(baseSanitizada, st.obtenerRolActual());
}

function aplicarRestaDirectaSi(usuarioOrClave, cantidad = 1, cuarto = "") {
    const st = window.IndexamientoStorage;
    const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioOrClave, cuarto);
    const actualCuarto = Math.max(0, parseInt(st.obtenerContadorSiCuarto(claveObjetivo), 10) || 0);
    const nuevoValor = Math.max(0, actualCuarto - descuento);
    st.guardarContadorSiCuarto(nuevoValor, claveObjetivo);

    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        window.contadorSiActual = nuevoValor;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = String(window.contadorSiActual);
        }
    }
    return nuevoValor;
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

function consumirTicketSiPorFila(idUnicoFila, usuarioIndexoEvento = "", cantidadFallback = 1, archivo = "") {
    const mapa = leerMapaSiPorFila();
    const idNorm = String(idUnicoFila || "").trim();

    if (idNorm && mapa[idNorm]) {
        const ticket = mapa[idNorm];
        const qty = Math.max(0, parseInt(ticket.cuentaSi ?? 0, 10) || 0);
        const autorReal =
            ticket.usuarioIndexo ||
            buscarUsuarioIndexadorEnRespaldos(idNorm, ticket.archivo || archivo) ||
            usuarioIndexoEvento;

        ticket.cuentaSi = 0;
        ticket.eliminadoEn = Date.now();
        mapa[idNorm] = ticket;
        guardarMapaSiPorFila(mapa);

        if (qty > 0 && autorReal) {
            aplicarRestaDirectaSi(autorReal, qty);
        }
        return qty > 0;
    }

    const autorResuelto =
        usuarioIndexoEvento ||
        buscarUsuarioIndexadorEnRespaldos(idNorm, archivo);

    if (autorResuelto) {
        const qty = Math.max(1, parseInt(cantidadFallback, 10) || 1);
        aplicarRestaDirectaSi(autorResuelto, qty);
        return true;
    }

    return false;
}

function limpiarTicketsSiPorLimpiezaTotal(idsUnicosFila = [], borradosPorUsuario = {}) {
    const st = window.IndexamientoStorage;
    const mapa = leerMapaSiPorFila();
    const setIds = new Set(
        (Array.isArray(idsUnicosFila) ? idsUnicosFila : [])
            .map((id) => String(id || "").trim())
            .filter(Boolean)
    );

    const descontadoPorClave = new Map();

    for (const [claveId, ticket] of Object.entries(mapa)) {
        if (!ticket || typeof ticket !== "object") continue;
        const coincideId = setIds.size === 0 || setIds.has(claveId);
        const qty = Math.max(0, parseInt(ticket.cuentaSi ?? 0, 10) || 0);
        if (coincideId && qty > 0) {
            ticket.cuentaSi = 0;
            ticket.eliminadoEn = Date.now();
            mapa[claveId] = ticket;

            const autorReal =
                ticket.usuarioIndexo ||
                buscarUsuarioIndexadorEnRespaldos(claveId, ticket.archivo);

            if (autorReal) {
                const claveActor = resolverClaveCuartoParaActor(autorReal);
                descontadoPorClave.set(claveActor, (descontadoPorClave.get(claveActor) || 0) + qty);
            }
        }
    }
    guardarMapaSiPorFila(mapa);

    for (const [claveActor, qtyTotal] of descontadoPorClave.entries()) {
        aplicarRestaDirectaSi(claveActor, qtyTotal);
    }

    if (borradosPorUsuario && typeof borradosPorUsuario === "object" && Object.keys(borradosPorUsuario).length > 0) {
        for (const [actorRaw, qtyRaw] of Object.entries(borradosPorUsuario)) {
            const qty = Math.max(0, parseInt(qtyRaw, 10) || 0);
            if (!actorRaw || qty <= 0) continue;
            const claveActor = resolverClaveCuartoParaActor(actorRaw);
            if (!descontadoPorClave.has(claveActor)) {
                aplicarRestaDirectaSi(claveActor, qty);
            }
        }
    }

    renderizarContadorSiCuarto(st.obtenerClaveUsuarioActual());
}

function obtenerTotalReportesUsuarioActual(usuarioClave = window.IndexamientoStorage.obtenerClaveUsuarioActual()) {
    const st = window.IndexamientoStorage;
    const mapa = leerMapaSiPorFila();
    const entradas = Object.values(mapa);
    if (entradas.length === 0) return null;

    const claveObjetivo = resolverClaveCuartoParaActor(usuarioClave);
    const usuarioActualSanitizado = st.sanitizarClaveUsuario(st.obtenerUsuarioIndexadorActual());

    const activas = entradas.filter((t) => {
        const qty = Math.max(0, parseInt(t?.cuentaSi ?? 0, 10) || 0);
        if (qty <= 0) return false;
        const autorTicket = t?.usuarioIndexo || buscarUsuarioIndexadorEnRespaldos(t?.idUnicoFila, t?.archivo);
        if (!autorTicket) return false;
        const claveTicket = resolverClaveCuartoParaActor(autorTicket, t?.cuarto || "");
        return claveTicket === claveObjetivo || st.sanitizarClaveUsuario(autorTicket) === usuarioActualSanitizado;
    });

    return activas.reduce((acc, t) => acc + (parseInt(t?.cuentaSi ?? 0, 10) || 0), 0);
}

function renderizarContadorSiCuarto(usuarioClave = window.IndexamientoStorage.obtenerClaveUsuarioActual()) {
    const st = window.IndexamientoStorage;
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioClave);
    const valorCuarto = st.obtenerContadorSiCuarto(claveObjetivo);

    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        window.contadorSiActual = valorCuarto;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = String(window.contadorSiActual);
        }
    }
    return valorCuarto;
}

function decrementarContadorSiUsuario(usuarioOrClave = window.IndexamientoStorage.obtenerUsuarioIndexadorActual(), cantidad = 1, cuarto = "") {
    const st = window.IndexamientoStorage;
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioOrClave, cuarto);
    const actualCuarto = st.obtenerContadorSiCuarto(claveObjetivo);
    const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
    const nuevoValor = st.guardarContadorSiCuarto(Math.max(0, actualCuarto - descuento), claveObjetivo);
    renderizarContadorSiCuarto(claveObjetivo);
    return nuevoValor;
}

function incrementarContadorSi(usuarioClave = window.IndexamientoStorage.obtenerUsuarioIndexadorActual(), cantidad = 1, cuarto = "") {
    const st = window.IndexamientoStorage;
    const incremento = Math.max(1, parseInt(cantidad, 10) || 1);
    const claveObjetivo = resolverClaveCuartoParaActor(usuarioClave, cuarto);
    const actualCuarto = Math.max(0, parseInt(st.obtenerContadorSiCuarto(claveObjetivo), 10) || 0);
    const nuevoValor = actualCuarto + incremento;

    st.guardarContadorSiCuarto(nuevoValor, claveObjetivo);

    if (claveObjetivo === st.obtenerClaveUsuarioActual()) {
        window.contadorSiActual = nuevoValor;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = String(nuevoValor);
        }
    }

    return nuevoValor;
}

function aplicarRestauracionEnSi(registros = [], usuarioFallback = "", cuartoFallback = "", cantidadFallback = 1) {
    const st = window.IndexamientoStorage;
    const lista = Array.isArray(registros) ? registros : [];

    if (lista.length === 0) {
        const actor = usuarioFallback || st?.obtenerUsuarioIndexadorActual?.() || "";
        if (actor) {
            incrementarContadorSi(actor, Math.max(1, parseInt(cantidadFallback, 10) || 1), cuartoFallback);
        }
        return;
    }

    const mapa = leerMapaSiPorFila();
    const sumaPorClave = new Map();

    for (const reg of lista) {
        const idFila = String(
            reg?.idUnicoFila || reg?.id_unico_fila || reg?.id || ""
        ).trim();
        const archivo = reg?.archivo || reg?.nombreArchivo || "";
        const autor =
            reg?.usuarioIndexo ||
            reg?.usuario_indexo ||
            (idFila && mapa[idFila]?.usuarioIndexo) ||
            buscarUsuarioIndexadorEnRespaldos(idFila, archivo) ||
            usuarioFallback ||
            "";
        const cuarto = String(
            reg?.cuarto ||
            reg?.nroCuarto ||
            reg?.nro_cuarto ||
            reg?.sala ||
            reg?.carpeta ||
            (idFila && mapa[idFila]?.cuarto) ||
            cuartoFallback ||
            ""
        ).trim();

        if (idFila) {
            mapa[idFila] = {
                ...(mapa[idFila] || {}),
                idUnicoFila: idFila,
                usuarioIndexo: normalizarIdentificadorUsuario(autor),
                cuarto,
                archivo: archivo || mapa[idFila]?.archivo || "",
                cuentaSi: 1,
                restauradoEn: Date.now()
            };
        }

        if (autor) {
            const claveDestino = resolverClaveCuartoParaActor(autor, cuarto);
            const actual = sumaPorClave.get(claveDestino) || { actor: autor, cuarto, cantidad: 0 };
            actual.cantidad += 1;
            sumaPorClave.set(claveDestino, actual);
        }
    }

    guardarMapaSiPorFila(mapa);

    for (const { actor, cuarto, cantidad } of sumaPorClave.values()) {
        incrementarContadorSi(actor, cantidad, cuarto);
    }
}

function procesarEventosBorradoReportes() {
    const st = window.IndexamientoStorage;
    const eventosRaw = Array.isArray(window.__EVENTOS_BORRADO_REPORTES__)
        ? window.__EVENTOS_BORRADO_REPORTES__
        : leerMemoria("eventos_borrado_reportes", []);
    const eventos = Array.isArray(eventosRaw) ? eventosRaw : [];
    if (eventos.length === 0) return;

    const pendientes = [];
    let huboCambios = false;

    for (let i = 0; i < eventos.length; i++) {
        const ev = eventos[i];
        if (!ev || ev.procesadoEnIndexamiento) continue;

        if (ev.tipo === "restaurar_borrado") {
            const autor = ev.usuarioIndexo || ev.usuario || "";
            const cuarto = ev.cuarto || "";
            const qty = Math.max(1, parseInt(ev.cantidad ?? 1, 10) || 1);
            aplicarRestauracionEnSi(
                ev.registro ? [ev.registro] : [],
                autor,
                cuarto,
                qty
            );
            huboCambios = true;
            continue;
        }

        if (ev.tipo === "limpieza_total" || ev.limpiezaTotal) {
            limpiarTicketsSiPorLimpiezaTotal(ev.idsUnicosFila, ev.borradosPorUsuario);
            huboCambios = true;
            continue;
        }

        const idFila = ev.idUnicoFila || ev.filaId || ev.idRegistro || "";
        const archivo = ev.archivo || ev.nombreArchivo || "";
        const autorIndexador = ev.usuarioIndexo || ev.usuario_indexo || ev.indexadoPor || "";
        const qty = Math.max(1, parseInt(ev.cantidad ?? ev.totalEliminados ?? 1, 10) || 1);

        if (idFila || autorIndexador || archivo) {
            consumirTicketSiPorFila(idFila, autorIndexador, qty, archivo);
            huboCambios = true;
        } else {
            pendientes.push(ev);
        }
    }

    window.__EVENTOS_BORRADO_REPORTES__ = pendientes;
    guardarMemoria("eventos_borrado_reportes", pendientes);

    if (huboCambios && st) {
        renderizarContadorSiCuarto(st.obtenerClaveUsuarioActual());
    }
}

function obtenerSesionRol() {
    if (window.GestorPermisos && typeof window.GestorPermisos.obtenerRol === "function") {
        return window.GestorPermisos.obtenerRol();
    }
    const s = obtenerSesionActiva();
    const rol = s && (s.rol || s.role) ? String(s.rol || s.role).trim().toLowerCase() : "";
    return ["administrador", "usuario", "lector"].includes(rol) ? rol : null;
}

function esAdminActual() {
    if (window.GestorPermisos && typeof window.GestorPermisos.esAdmin === "function") {
        return Boolean(window.GestorPermisos.esAdmin());
    }
    return obtenerSesionRol() === "administrador";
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
            detail: {
                tipo: "restaurar",
                cantidad: filasRegresadas.length,
                filas: filasRegresadas
            }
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
    CLAVE_SI_POR_FILA,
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
    restaurarBorradoAccidental
});