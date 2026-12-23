window.IndexamientoStorage = (() => {
    const memoriaTemporal = new Map();
    const bs = window.baseSistema || null;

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

    function obtenerUrlBaseApiStorage() {
        if (typeof obtenerUrlBaseBackend === "function") {
            return String(obtenerUrlBaseBackend() || "").replace(/\/+$/, "");
        }
        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }
        return "http://localhost:3000";
    }

    function construirUrlApiStorage(ruta) {
        const base = obtenerUrlBaseApiStorage();
        const limpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
        return `${base}${limpia}`;
    }

    function obtenerSesionActual() {
        const sc = window.seguridadCentral || window.SeguridadCentral;
        if (sc) {
            if (typeof sc.tieneSesionValida === "function" && !sc.tieneSesionValida()) {
                return window.sesionActivaServidor || null;
            }
            if (sc.sesionActual && typeof sc.sesionActual === "object") {
                return sc.sesionActual;
            }
            if (typeof sc.obtenerSesion === "function") {
                const s = sc.obtenerSesion();
                if (s && typeof s === "object") return s;
            }
        }
        if (bs && typeof bs.obtenerSesion === "function") {
            const s = bs.obtenerSesion();
            if (s && typeof s === "object") return s;
        }
        return window.sesionActivaServidor || window.__SESION_ACTIVA__ || null;
    }

    async function asegurarSesionCargada() {
        const sc = window.seguridadCentral || window.SeguridadCentral;
        if (sc && typeof sc.esperarSesion === "function") {
            try {
                await sc.esperarSesion();
            } catch (_) {}
        }
        return obtenerSesionActual();
    }

    function obtenerRolActual() {
        const s = obtenerSesionActual();
        return sanitizarRol(s && (s.rol || s.role || s.tipo || s.perfil || s.tipo_usuario));
    }

    function obtenerUsuarioIndexadorActual() {
        const s = obtenerSesionActual();
        const nombre = s && (s.usuario || s.user || s.correo || s.email || s.nombre);
        return nombre ? String(nombre).trim() : "desconocido";
    }

    function obtenerClaveUsuarioActual(rolOverride = null) {
        const s = obtenerSesionActual();
        const base = sanitizarClaveUsuario(
            s && (s.usuario || s.user || s.correo || s.email || s.nombre)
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

    const obtenerCorteActualEtiqueta = () =>
        (new Date().getHours() < 12 ? "AM - Corte 1" : "PM - Corte 2");

    async function sincronizarContadorSiDesdeMySql(usuarioClave = obtenerClaveUsuarioActual()) {
        const usuario = obtenerUsuarioIndexadorActual();
        const consulta = usuario && usuario !== "desconocido" ? usuario : String(usuarioClave || "").trim();
        if (!consulta || consulta === "invitado") return 0;

        try {
            const url = construirUrlApiStorage(
                `/api/usuarios/contador-si?usuario=${encodeURIComponent(consulta)}`
            );
            const resp = await fetch(url, {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            if (!resp.ok) return Number(window.contadorSiActual) || 0;
            const data = await resp.json().catch(() => null);
            const raw = data?.contador_si ?? data?.contadorSi ?? data?.usuario?.contador_si;
            if (raw === undefined || raw === null || !Number.isFinite(Number(raw))) {
                return Number(window.contadorSiActual) || 0;
            }
            const valor = Math.max(0, Number(raw));
            window.contadorSiActual = valor;
            const spanSi = document.getElementById("contadorSi");
            if (spanSi) spanSi.textContent = String(valor);
            return valor;
        } catch (_) {
            return Number(window.contadorSiActual) || 0;
        }
    }

    function obtenerContadorSiCuarto(usuarioClave = obtenerClaveUsuarioActual()) {
        sincronizarContadorSiDesdeMySql(usuarioClave);
        const val = Number(window.contadorSiActual);
        return Number.isNaN(val) || val < 0 ? 0 : val;
    }

    function guardarContadorSiCuarto(valor, usuarioClave = obtenerClaveUsuarioActual()) {
        const limpio = Math.max(0, parseInt(valor, 10) || 0);
        const usuario = obtenerUsuarioIndexadorActual();
        const consulta = usuario && usuario !== "desconocido" ? usuario : String(usuarioClave || "").trim();
        window.contadorSiActual = limpio;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) spanSi.textContent = String(limpio);

        if (consulta && consulta !== "invitado") {
            fetch(construirUrlApiStorage("/api/usuarios/contador-si/sumar"), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ usuario: consulta, valorExacto: limpio, sincronizar: true })
            }).then(() => sincronizarContadorSiDesdeMySql(usuarioClave)).catch(() => {});
        }
        return limpio;
    }

    const descontarContadorSiCuarto = (cantidad = 1, usuarioClave = obtenerClaveUsuarioActual()) => {
        const desc = Math.max(0, parseInt(cantidad, 10) || 0);
        const usuario = obtenerUsuarioIndexadorActual();
        const consulta = usuario && usuario !== "desconocido" ? usuario : String(usuarioClave || "").trim();
        if (consulta && consulta !== "invitado" && desc > 0) {
            fetch(construirUrlApiStorage("/api/usuarios/contador-si/restar"), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ usuario: consulta, cantidad: desc })
            }).then(() => sincronizarContadorSiDesdeMySql(usuarioClave)).catch(() => {});
        }
        return Number(window.contadorSiActual) || 0;
    };

    const ajustarContadorPorEliminacionReportes = (
        cantidadEliminada = 1,
        usuarioClave = obtenerClaveUsuarioActual()
    ) => descontarContadorSiCuarto(cantidadEliminada, usuarioClave);

    function guardarDocumentoActivoEnCuarto(nombreDoc, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreDoc) return;
        memoriaTemporal.set(claveDocActivoUsuario(usuarioClave), nombreDoc);
    }

    function obtenerDocumentoActivoEnCuarto(usuarioClave = obtenerClaveUsuarioActual()) {
        return memoriaTemporal.get(claveDocActivoUsuario(usuarioClave)) || "";
    }

    function guardarBorradorInput(inputId, valor, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!inputId) return;
        memoriaTemporal.set(claveBorradorInput(inputId, usuarioClave), String(valor ?? ""));
    }

    function obtenerBorradorInput(inputId, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!inputId) return "";
        return memoriaTemporal.get(claveBorradorInput(inputId, usuarioClave)) || "";
    }

    async function guardarPdfCuartoUsuario(archivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!archivo || !archivo.name) return;
        try {
            const buffer = await archivo.arrayBuffer();
            memoriaTemporal.set(`${usuarioClave}::${archivo.name}`, {
                nombre: archivo.name,
                tipo: archivo.type || "application/pdf",
                buffer
            });
        } catch (_) {}
    }

    async function obtenerUrlPdfCuartoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
        if (!nombreArchivo) return null;
        const item = memoriaTemporal.get(`${usuarioClave}::${nombreArchivo}`);
        if (!item || !item.buffer) return null;
        return URL.createObjectURL(new Blob([item.buffer], { type: item.tipo || "application/pdf" }));
    }

    async function guardarPdfLoteReporte(nombreArchivoGenerado, docActual) {
        if (!nombreArchivoGenerado || !docActual) return;
        try {
            if (docActual.url && (docActual.url.startsWith("blob:") || docActual.url.startsWith("data:"))) {
                const resp = await fetch(docActual.url);
                const blob = await resp.blob();
                const buffer = await blob.arrayBuffer();
                memoriaTemporal.set(`lote_reporte::${nombreArchivoGenerado}`, {
                    nombre: nombreArchivoGenerado,
                    tipo: blob.type || "application/pdf",
                    buffer
                });
            }
        } catch (_) {}
    }

    async function obtenerUrlPdfLoteReporte(nombreArchivo) {
        if (!nombreArchivo) return null;
        const item = memoriaTemporal.get(`lote_reporte::${nombreArchivo}`);
        if (!item || !item.buffer) return null;
        return URL.createObjectURL(new Blob([item.buffer], { type: item.tipo || "application/pdf" }));
    }

    function acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta) {
        const actual = memoriaTemporal.get("lote_reportes_pendientes");
        const lista = Array.isArray(actual) ? actual : [];
        lista.push({
            idLote: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            nombreArchivo: nombreArchivoGenerado,
            corte: corteEtiqueta,
            ...datosContrato,
            exportado: false
        });
        memoriaTemporal.set("lote_reportes_pendientes", lista);
    }

    function guardarListaArchivosSegura(listaArchivos, usuarioClave = obtenerClaveUsuarioActual()) {
        const copia = Array.isArray(listaArchivos) ? listaArchivos.map((doc) => ({ ...doc })) : [];
        memoriaTemporal.set(claveSesionArchivos(usuarioClave), copia);
    }

    function obtenerListaArchivosSegura(usuarioClave = obtenerClaveUsuarioActual()) {
        const lista = memoriaTemporal.get(claveSesionArchivos(usuarioClave));
        return Array.isArray(lista) ? lista.map((doc) => ({ ...doc })) : [];
    }

    function limpiarTodaMemoria() {
        memoriaTemporal.clear();
    }

    async function limpiarDatosUsuario(identificadorUsuario) {
        const base = sanitizarClaveUsuario(identificadorUsuario);
        if (!base || base === "invitado") return;
        for (const clave of Array.from(memoriaTemporal.keys())) {
            if (clave.includes(base)) {
                memoriaTemporal.delete(clave);
            }
        }
    }

    async function resetearCuentaPorCorreo(correoOusuario) {
        await limpiarDatosUsuario(correoOusuario);
    }

    return {
        sanitizarClaveUsuario,
        sanitizarRol,
        obtenerSesionActual,
        asegurarSesionCargada,
        obtenerRolActual,
        obtenerClaveUsuarioActual,
        obtenerUsuarioIndexadorActual,
        claveBaseRol,
        claveSesionArchivos,
        claveDocActivoUsuario,
        claveContadorSiCuarto,
        claveBorradorInput,
        obtenerCorteActualEtiqueta,
        sincronizarContadorSiDesdeMySql,
        obtenerContadorSiCuarto,
        guardarContadorSiCuarto,
        descontarContadorSiCuarto,
        ajustarContadorPorEliminacionReportes,
        guardarDocumentoActivoEnCuarto,
        obtenerDocumentoActivoEnCuarto,
        guardarBorradorInput,
        obtenerBorradorInput,
        guardarPdfCuartoUsuario,
        obtenerUrlPdfCuartoUsuario,
        guardarPdfLoteReporte,
        obtenerUrlPdfLoteReporte,
        acumularDocumentoEnLoteReporte,
        guardarListaArchivosSegura,
        obtenerListaArchivosSegura,
        limpiarTodaMemoria,
        limpiarDatosUsuario,
        resetearCuentaPorCorreo
    };
})();