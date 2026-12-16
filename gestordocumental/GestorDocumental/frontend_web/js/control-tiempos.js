document.addEventListener("DOMContentLoaded", async () => {
    const CLAVE_HISTORIAL_TIEMPOS = "historial_borrados_control_tiempos";
    const CLAVE_RESPALDO_TIEMPOS = "control_tiempos";
    const CLAVE_REPORTES_LOCAL = "contratos_indexados";
    const CACHE_TTL_MS = 45000;
    const FETCH_TIMEOUT_MS = 10000;
    const bs = window.baseSistema || null;
    const almacenLocalMemoria = new Map();
    const cacheTiemposMemoria = new Map();

    const leerJson = (clave, defecto = null) => {
        if (bs && typeof bs.leerDato === "function") return bs.leerDato(clave, defecto);
        return almacenLocalMemoria.has(clave) ? almacenLocalMemoria.get(clave) : defecto;
    };

    const guardarJson = (clave, valor) => {
        if (bs && typeof bs.guardarDato === "function") return bs.guardarDato(clave, valor);
        almacenLocalMemoria.set(clave, valor);
        return true;
    };

    function obtenerInstanciaSeguridad() {
        return window.seguridadCentral || window.SeguridadCentral || null;
    }

    function obtenerSesionActiva() {
        if (bs && typeof bs.obtenerSesion === "function") {
            const s = bs.obtenerSesion();
            if (s) return s;
        }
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
        return window.__SESION_ACTIVA__ || null;
    }

    function obtenerTokenSesion() {
        if (bs && typeof bs.obtenerTokenSesion === "function") {
            const t = bs.obtenerTokenSesion();
            if (t) return t;
        }
        const seg = obtenerInstanciaSeguridad();
        const sesion = obtenerSesionActiva();
        const token = (seg && typeof seg.obtenerToken === "function" ? seg.obtenerToken() : "")
            || sesion?.token
            || sesion?.accessToken
            || seg?.token
            || "";
        return token ? String(token).trim() : "";
    }

    function obtenerBaseUrl() {
        if (bs && typeof bs.obtenerUrlBackend === "function") {
            const u = bs.obtenerUrlBackend();
            if (u) return String(u).replace(/\/+$/, "");
        }
        if (typeof window.obtenerUrlBaseBackend === "function" && window.obtenerUrlBaseBackend !== obtenerBaseUrl) {
            const u = window.obtenerUrlBaseBackend();
            if (u) return String(u).replace(/\/+$/, "");
        }
        if (window.BACKEND_URL) {
            return String(window.BACKEND_URL).replace(/\/+$/, "");
        }
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }
        return "https://gesti-n-documento.onrender.com";
    }

    async function pedirApi(ruta, opciones = {}, timeoutMs = FETCH_TIMEOUT_MS) {
        if (bs && typeof bs.pedirJson === "function") {
            return bs.pedirJson(ruta, { ...opciones, timeoutMs });
        }
        const base = obtenerBaseUrl();
        const url = ruta.startsWith("http") ? ruta : `${base}${ruta.startsWith("/") ? "" : "/"}${ruta}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const headers = { "Content-Type": "application/json", ...(opciones.headers || {}) };
        const token = obtenerTokenSesion();
        if (token && !headers.Authorization) {
            headers.Authorization = `Bearer ${token}`;
        }
        try {
            const resp = await fetch(url, {
                ...opciones,
                credentials: opciones.credentials || "include",
                signal: controller.signal,
                headers
            });
            const data = await resp.json().catch(() => ({}));
            return { ok: resp.ok, status: resp.status, data };
        } catch (err) {
            return {
                ok: false,
                status: 0,
                data: { mensaje: err?.name === "AbortError" ? "Tiempo de espera agotado." : (err?.message || "Error de red") }
            };
        } finally {
            clearTimeout(timer);
        }
    }

    const extraerListaRespuesta = (payload) =>
        Array.isArray(payload) ? payload
            : Array.isArray(payload?.data) ? payload.data
            : Array.isArray(payload?.registros) ? payload.registros
            : Array.isArray(payload?.documentos) ? payload.documentos
            : [];

    function extraerIdRegistro(r) {
        if (!r || typeof r !== "object") return null;
        const candidato = r.id ?? r.ID ?? r.id_control_tiempo ?? r.idControlTiempo ?? null;
        return candidato === null || candidato === undefined || String(candidato).trim() === "" ? null : candidato;
    }

    function normalizarClaveFecha(fechaStr) {
        const raw = String(fechaStr || "").trim();
        const lat = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (lat) return `${lat[3]}-${lat[2]}-${lat[1]}`;
        const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
        return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : raw;
    }

    function formatearFechaLatamDesdeIso(isoStr) {
        const m = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : String(isoStr || "").trim();
    }

    function extraerAnioMesYDias(corte) {
        const clave = normalizarClaveFecha(corte?.claveFecha || corte?.fechaTurno || "");
        const iso = clave.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (iso) return { ym: `${iso[1]}-${iso[2]}`, dia: Number(iso[3]) };

        const lat = String(corte?.fechaTurno || "").trim().match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
        if (lat) return { ym: `${lat[3]}-${lat[2]}`, dia: Number(lat[1]) };

        return { ym: "", dia: NaN };
    }

    let sesion = null;
    let rol = "";
    let esAdmin = false;
    let nombreMostrar = "";
    let claveUsuario = "sesion_actual";
    let claveCacheTiempos = "gd_tiempos_sesion_actual";

    function aplicarEstadoSesionTiempos() {
        sesion = obtenerSesionActiva();
        const rolRaw = String(sesion?.rol || sesion?.role || "").trim().toLowerCase();
        rol = ["administrador", "usuario", "lector"].includes(rolRaw) ? rolRaw : "";
        esAdmin = rol === "administrador";
        nombreMostrar = String(sesion?.user || sesion?.usuario || sesion?.nombre || "").trim();
        claveUsuario = nombreMostrar
            ? nombreMostrar.toLowerCase().replace(/[^a-z0-9_-]/g, "_")
            : "sesion_actual";
        claveCacheTiempos = `gd_tiempos_${claveUsuario}`;

        const headerUsuarioEl = document.getElementById("headerUsuarioTexto");
        const headerRolEl = document.getElementById("headerRolBadge");
        const headerAvatarEl = document.getElementById("headerInicialAvatar");
        if (headerUsuarioEl) headerUsuarioEl.textContent = nombreMostrar;
        if (headerRolEl) headerRolEl.textContent = rol;
        if (headerAvatarEl) headerAvatarEl.textContent = nombreMostrar ? nombreMostrar.charAt(0).toUpperCase() : "";

        const aviso = document.getElementById("avisoRolTiempos");
        const btnHist = document.getElementById("btnHistorialTiempos");
        const btnBorrarTabla = document.getElementById("btnBorrarTablaTiempos");

        btnHist?.classList.toggle("hidden", !esAdmin);
        btnBorrarTabla?.classList.toggle("hidden", !esAdmin);

        if (aviso) {
            if (esAdmin) {
                aviso.textContent = "Modo Administrador: vinculado a Reportes del día.";
                aviso.className = "text-amber-700 font-medium";
            } else if (rol === "usuario") {
                aviso.textContent = "Modo Usuario: vinculado a Reportes del día y exportación a Excel.";
                aviso.className = "text-indigo-700 font-medium";
            } else if (rol === "lector") {
                aviso.textContent = "Modo Lector: solo consulta y exportación.";
                aviso.className = "text-slate-600 font-medium";
            } else {
                aviso.textContent = "";
                aviso.className = "";
            }
        }
    }

    const segInstancia = obtenerInstanciaSeguridad();
    if (segInstancia && typeof segInstancia.esperarSesion === "function") {
        await segInstancia.esperarSesion();
    }
    aplicarEstadoSesionTiempos();

    function leerCacheTiempos() {
        const entrada = cacheTiemposMemoria.get(claveCacheTiempos);
        if (!entrada || Date.now() - entrada.ts > CACHE_TTL_MS) {
            cacheTiemposMemoria.delete(claveCacheTiempos);
            return null;
        }
        return entrada;
    }

    function guardarCacheTiempos(registros, totalDocs) {
        cacheTiemposMemoria.set(claveCacheTiempos, { ts: Date.now(), registros, totalDocs });
    }

    const invalidarCacheTiempos = () => {
        cacheTiemposMemoria.clear();
    };

    function guardarHistorialTiempo(tipo, detalle, datos) {
        const hist = leerJson(CLAVE_HISTORIAL_TIEMPOS, []);
        const lista = Array.isArray(hist) ? hist : [];
        lista.unshift({
            id: Date.now() + Math.random(),
            origen: "control_tiempos",
            tipo,
            detalle,
            usuario: nombreMostrar,
            rol,
            fecha: new Date().toLocaleString(),
            datos
        });
        if (lista.length > 50) lista.length = 50;
        guardarJson(CLAVE_HISTORIAL_TIEMPOS, lista);
    }

    const tbody = document.getElementById("tablaTiemposBody");
    const estadoMysql = document.getElementById("estadoCargaTiemposMysql");
    const inputMesFiltroDias = document.getElementById("mesFiltroDias");
    const inputDiaDesde = document.getElementById("diaDesde");
    const inputDiaHasta = document.getElementById("diaHasta");
    const btnBuscarDias = document.getElementById("btnBuscarDias");
    const btnLimpiarDias = document.getElementById("btnLimpiarDias");
    const chkTodosTiempos = document.getElementById("chkSeleccionarTodosTiempos");

    if (!tbody) return;

    let registrosTiemposMysql = [];
    let totalDocumentosReportes = 0;
    let cargandoActualmente = false;
    const clavesSeleccionadas = new Set();

    const tieneFiltroDiasActivo = () => Boolean(
        (inputMesFiltroDias?.value || "").trim() ||
        (inputDiaDesde?.value || "").trim() !== "" ||
        (inputDiaHasta?.value || "").trim() !== ""
    );

    const obtenerClaveFilaTiempo = (corte, idx) =>
        String(corte?.claveFecha || corte?.fechaTurno || corte?.id || `fila_${idx}`);

    function obtenerRegistrosFiltradosPorDiaDelMes() {
        const mesSel = (inputMesFiltroDias?.value || "").trim();
        const rawDesde = (inputDiaDesde?.value || "").trim();
        const rawHasta = (inputDiaHasta?.value || "").trim();
        const diaDesde = rawDesde !== "" ? Math.max(1, Math.min(31, Number(rawDesde))) : null;
        const diaHasta = rawHasta !== "" ? Math.max(1, Math.min(31, Number(rawHasta))) : null;

        if (!mesSel && diaDesde === null && diaHasta === null) return [...registrosTiemposMysql];

        return registrosTiemposMysql.filter((corte) => {
            const { ym, dia } = extraerAnioMesYDias(corte);
            if (mesSel && ym !== mesSel) return false;
            if (diaDesde !== null && (Number.isNaN(dia) || dia < diaDesde)) return false;
            if (diaHasta !== null && (Number.isNaN(dia) || dia > diaHasta)) return false;
            return true;
        });
    }

    function normalizarCorte(r) {
        const fechaTurnoRaw = String(r.fechaTurno ?? r.fecha_turno ?? "").trim();
        const claveFecha = normalizarClaveFecha(fechaTurnoRaw);
        const idVal = extraerIdRegistro(r);

        return {
            id: idVal,
            idsAgrupados: Array.isArray(r.idsAgrupados) ? [...r.idsAgrupados] : (idVal !== null ? [idVal] : []),
            claveFecha,
            fechaTurno: /^\d{4}-\d{2}-\d{2}$/.test(claveFecha)
                ? formatearFechaLatamDesdeIso(claveFecha)
                : (fechaTurnoRaw || claveFecha),
            cantidad1: 1,
            horaInicio1: r.horaInicio1 ?? r.hora_inicio_1 ?? "10:00 a. m.",
            horaFin1: r.horaFin1 ?? r.hora_fin_1 ?? "11:30 a. m.",
            cantidad2: Math.max(0, Number(r.cantidad2 ?? r.cantidad_2 ?? r.totalContratos ?? 0)),
            horaInicio2: r.horaInicio2 ?? r.hora_inicio_2 ?? "11:00 a. m.",
            horaFin2: r.horaFin2 ?? r.hora_fin_2 ?? "17:00 p. m.",
            horasPorcentaje: r.horasPorcentaje ?? r.horas_por_porcentaje ?? "2:00",
            horasPorProceso: r.horasPorProceso ?? r.horas_por_proceso ?? "6:00",
            totalHoras: r.totalHoras ?? r.total_horas ?? "8:00"
        };
    }

    function contarDocumentosPorFecha(listaClientes) {
        const conteo = new Map();
        (Array.isArray(listaClientes) ? listaClientes : []).forEach((doc) => {
            const clave = normalizarClaveFecha(
                doc.fechaProceso ?? doc.fecha_proceso ?? doc.fechaRegistro ?? doc.fecha_registro ?? ""
            );
            if (clave) conteo.set(clave, (conteo.get(clave) || 0) + 1);
        });
        return conteo;
    }

    function consolidarYVincularAReportes(listaTiemposRaw, listaClientesRaw) {
        const conteoPorFecha = contarDocumentosPorFecha(listaClientesRaw);
        const mapaTiempos = new Map();

        (Array.isArray(listaTiemposRaw) ? listaTiemposRaw : []).forEach((item) => {
            const filaNorm = normalizarCorte(item);
            const clave = filaNorm.claveFecha || "SIN_FECHA";

            if (!mapaTiempos.has(clave)) {
                mapaTiempos.set(clave, { ...filaNorm, cantidad1: 1, idsAgrupados: [...filaNorm.idsAgrupados] });
                return;
            }

            const existente = mapaTiempos.get(clave);
            existente.cantidad1 = 1;
            filaNorm.idsAgrupados.forEach((idItem) => {
                if (!existente.idsAgrupados.includes(idItem)) existente.idsAgrupados.push(idItem);
            });
            ["horaInicio1", "horaFin1", "horaInicio2", "horaFin2", "horasPorcentaje", "horasPorProceso", "totalHoras"]
                .forEach((campo) => { if (filaNorm[campo]) existente[campo] = filaNorm[campo]; });
        });

        const filasFinales = [];
        conteoPorFecha.forEach((totalDocsDia, claveFecha) => {
            if (totalDocsDia <= 0) return;
            const baseTiempo = mapaTiempos.get(claveFecha) || normalizarCorte({ fechaTurno: claveFecha });
            filasFinales.push({
                ...baseTiempo,
                claveFecha,
                fechaTurno: /^\d{4}-\d{2}-\d{2}$/.test(claveFecha)
                    ? formatearFechaLatamDesdeIso(claveFecha)
                    : (baseTiempo.fechaTurno || claveFecha),
                cantidad1: 1,
                cantidad2: totalDocsDia
            });
        });

        return filasFinales;
    }

    function ponerEstadoMysql(texto, clase) {
        if (!estadoMysql) return;
        estadoMysql.textContent = texto;
        estadoMysql.className = clase;
    }

    function cargarDesdeRespaldoMemoria() {
        const clientesLocal = Array.isArray(window.__CONTRATOS_INDEXADOS__)
            ? window.__CONTRATOS_INDEXADOS__
            : leerJson(CLAVE_REPORTES_LOCAL, []);
        const tiemposLocal = leerJson(CLAVE_RESPALDO_TIEMPOS, []);
        const listaClientes = Array.isArray(clientesLocal) ? clientesLocal : [];
        const listaTiempos = Array.isArray(tiemposLocal) ? tiemposLocal : [];

        totalDocumentosReportes = listaClientes.length;
        registrosTiemposMysql = consolidarYVincularAReportes(listaTiempos, listaClientes);
        guardarJson(CLAVE_RESPALDO_TIEMPOS, registrosTiemposMysql);

        if (registrosTiemposMysql.length > 0) {
            ponerEstadoMysql(
                `Modo memoria (${registrosTiemposMysql.length} días | ${totalDocumentosReportes} docs)`,
                "text-[11px] text-amber-700 font-medium"
            );
        } else {
            ponerEstadoMysql(
                "Sin documentos vigentes en Reportes (0)",
                "text-[11px] text-slate-500 font-medium"
            );
        }
        guardarCacheTiempos(registrosTiemposMysql, totalDocumentosReportes);
    }

    async function cargarTiemposDesdeMysql({ forzarRed = false } = {}) {
        if (cargandoActualmente) return;

        if (!forzarRed) {
            const cached = leerCacheTiempos();
            if (cached) {
                registrosTiemposMysql = cached.registros || [];
                totalDocumentosReportes = cached.totalDocs || 0;
                ponerEstadoMysql(
                    totalDocumentosReportes === 0 && registrosTiemposMysql.length === 0
                        ? "Sin documentos vigentes en Reportes (0)"
                        : `Caché activa (${registrosTiemposMysql.length} días | ${totalDocumentosReportes} docs)`,
                    "text-[11px] text-emerald-700 font-medium"
                );
                renderTablaTiempos();
                return;
            }
        }

        cargandoActualmente = true;
        ponerEstadoMysql("Consultando MySQL...", "text-[11px] text-slate-500");

        try {
            const [respTiempos, respClientes] = await Promise.all([
                pedirApi("/api/control-tiempos", { method: "GET" }),
                pedirApi("/api/clientes", { method: "GET" })
            ]);

            if (!respTiempos.ok || !respClientes.ok) {
                cargarDesdeRespaldoMemoria();
                renderTablaTiempos();
                return;
            }

            const listaTiempos = extraerListaRespuesta(respTiempos.data);
            const listaClientes = extraerListaRespuesta(respClientes.data);
            totalDocumentosReportes = listaClientes.length;

            registrosTiemposMysql = consolidarYVincularAReportes(listaTiempos, listaClientes);
            guardarJson(CLAVE_RESPALDO_TIEMPOS, registrosTiemposMysql);

            if (registrosTiemposMysql.length === 0) {
                ponerEstadoMysql("Sin documentos vigentes en Reportes (0)", "text-[11px] text-slate-500 font-medium");
            } else {
                ponerEstadoMysql(
                    `MySQL conectado (${registrosTiemposMysql.length} días | ${totalDocumentosReportes} docs)`,
                    "text-[11px] text-emerald-700 font-medium"
                );
            }

            guardarCacheTiempos(registrosTiemposMysql, totalDocumentosReportes);
        } catch {
            cargarDesdeRespaldoMemoria();
        } finally {
            cargandoActualmente = false;
        }
        renderTablaTiempos();
    }

    function sincronizarAlCambiarReportes() {
        clavesSeleccionadas.clear();
        invalidarCacheTiempos();
        cargarTiemposDesdeMysql({ forzarRed: true });
    }

    window.addEventListener("reportes_actualizados", sincronizarAlCambiarReportes);
    window.addEventListener("seguridad:sesion-actualizada", () => {
        aplicarEstadoSesionTiempos();
        sincronizarAlCambiarReportes();
    });
    window.addEventListener("seguridad:listo", () => {
        aplicarEstadoSesionTiempos();
        cargarTiemposDesdeMysql({ forzarRed: false });
    });
    window.addEventListener("focus", () => cargarTiemposDesdeMysql({ forzarRed: true }));
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") cargarTiemposDesdeMysql({ forzarRed: true });
    });

    function construirCeldasCorteHtml(corte, envolverTd = true) {
        const tag = envolverTd ? "td" : "th";
        const cls = envolverTd ? 'class="p-2 border-r' : 'style="border: 1px solid black; padding: 6px;';
        const fin = envolverTd ? '"' : '"';
        return `
            <${tag} ${cls} font-bold${fin}>${corte.fechaTurno || ""}</${tag}>
            <${tag} ${cls} font-semibold${fin}>1</${tag}>
            <${tag} ${cls}${fin}>${corte.horaInicio1 || ""}</${tag}>
            <${tag} ${cls}${fin}>${corte.horaFin1 || ""}</${tag}>
            <${tag} ${cls} font-semibold text-blue-700${fin}>${corte.cantidad2 ?? 0}</${tag}>
            <${tag} ${cls}${fin}>${corte.horaInicio2 || ""}</${tag}>
            <${tag} ${cls}${fin}>${corte.horaFin2 || ""}</${tag}>
            <${tag} ${cls}${fin}>${corte.horasPorcentaje || ""}</${tag}>
            <${tag} ${cls}${fin}>${corte.horasPorProceso || ""}</${tag}>
            <${tag} class="${envolverTd ? "p-2 font-bold" : ""}" ${!envolverTd ? 'style="border: 1px solid black; padding: 6px; font-weight: bold;"' : ""}>${corte.totalHoras || ""}</${tag}>
        `;
    }

    function renderTablaTiempos() {
        const filtrados = obtenerRegistrosFiltradosPorDiaDelMes();
        if (chkTodosTiempos) {
            chkTodosTiempos.checked = filtrados.length > 0 && filtrados.every((c, idx) =>
                clavesSeleccionadas.has(obtenerClaveFilaTiempo(c, idx))
            );
        }

        if (filtrados.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="11" class="p-4 text-center text-gray-500">No hay registros en Control de Tiempos para los días del mes seleccionados.</td>
                </tr>
            `;
            return;
        }

        const frag = document.createDocumentFragment();
        filtrados.forEach((corte, i) => {
            const claveFila = obtenerClaveFilaTiempo(corte, i);
            const fila = document.createElement("tr");
            fila.className = "border-b border-gray-200 hover:bg-gray-50 text-center";

            const tdSel = document.createElement("td");
            tdSel.className = "p-2 border-r text-center";
            const chk = document.createElement("input");
            chk.type = "checkbox";
            chk.className = "cursor-pointer";
            chk.checked = clavesSeleccionadas.has(claveFila);
            chk.addEventListener("change", () => {
                if (chk.checked) clavesSeleccionadas.add(claveFila);
                else clavesSeleccionadas.delete(claveFila);
                if (chkTodosTiempos) {
                    chkTodosTiempos.checked = filtrados.every((c, idx) =>
                        clavesSeleccionadas.has(obtenerClaveFilaTiempo(c, idx))
                    );
                }
            });
            tdSel.appendChild(chk);
            fila.appendChild(tdSel);
            fila.insertAdjacentHTML("beforeend", construirCeldasCorteHtml(corte, true));
            frag.appendChild(fila);
        });

        tbody.replaceChildren(frag);
    }

    chkTodosTiempos?.addEventListener("change", () => {
        const filtrados = obtenerRegistrosFiltradosPorDiaDelMes();
        filtrados.forEach((c, idx) => {
            const clave = obtenerClaveFilaTiempo(c, idx);
            if (chkTodosTiempos.checked) clavesSeleccionadas.add(clave);
            else clavesSeleccionadas.delete(clave);
        });
        renderTablaTiempos();
    });

    [btnBuscarDias, inputMesFiltroDias, inputDiaDesde, inputDiaHasta].forEach((el) => {
        el?.addEventListener(el?.tagName === "INPUT" && el?.type === "number" ? "input" : "change", renderTablaTiempos);
    });
    btnBuscarDias?.addEventListener("click", renderTablaTiempos);

    btnLimpiarDias?.addEventListener("click", () => {
        [inputMesFiltroDias, inputDiaDesde, inputDiaHasta].forEach((inp) => { if (inp) inp.value = ""; });
        renderTablaTiempos();
    });

    document.getElementById("btnActualizarTiempos")?.addEventListener("click", () => {
        invalidarCacheTiempos();
        cargarTiemposDesdeMysql({ forzarRed: true });
    });

    document.getElementById("btnBorrarTablaTiempos")?.addEventListener("click", async () => {
        if (!esAdmin) return;
        if (registrosTiemposMysql.length === 0) {
            alert("No hay registros vigentes para borrar.");
            return;
        }
        if (!confirm(`¿Seguro que deseas BORRAR TODOS los registros (${registrosTiemposMysql.length}) de Control de Tiempos?`)) return;

        guardarHistorialTiempo("tabla", `Borrado completo de Control de Tiempos (${registrosTiemposMysql.length} días)`, registrosTiemposMysql);

        for (const corte of registrosTiemposMysql) {
            const ids = Array.isArray(corte.idsAgrupados) && corte.idsAgrupados.length > 0
                ? corte.idsAgrupados
                : (corte.id ? [corte.id] : []);

            if (ids.length > 0) {
                for (const idItem of ids) {
                    await pedirApi(`/api/control-tiempos/${idItem}`, { method: "DELETE" });
                }
            } else if (corte.fechaTurno) {
                await pedirApi("/api/control-tiempos/por-fecha", {
                    method: "DELETE",
                    body: JSON.stringify({ fechaTurno: corte.fechaTurno })
                });
            }
        }

        guardarJson(CLAVE_RESPALDO_TIEMPOS, []);
        registrosTiemposMysql = [];
        clavesSeleccionadas.clear();
        invalidarCacheTiempos();
        renderTablaTiempos();
        ponerEstadoMysql("Tabla borrada y respaldada en historial", "text-[11px] text-amber-700 font-medium");
        alert("✔ Tabla eliminada y respaldada en el historial.");
    });

    const modalHist = document.getElementById("modalHistorialTiempos");

    async function restaurarRegistroTiempo(idHistorial) {
        if (!esAdmin) return;
        const hist = leerJson(CLAVE_HISTORIAL_TIEMPOS, []);
        const entrada = (Array.isArray(hist) ? hist : []).find((h) => String(h.id) === String(idHistorial));
        if (!entrada || !entrada.datos) {
            alert("⚠ No se encontraron los datos para restaurar.");
            return;
        }

        const listaArestaurar = entrada.tipo === "tabla" && Array.isArray(entrada.datos)
            ? entrada.datos
            : [entrada.datos];

        const respClientes = await pedirApi("/api/clientes", { method: "GET" });
        const listaClientes = respClientes.ok ? extraerListaRespuesta(respClientes.data) : leerJson(CLAVE_REPORTES_LOCAL, []);
        const consolidadas = consolidarYVincularAReportes(listaArestaurar, listaClientes);

        for (const reg of consolidadas) {
            const c = normalizarCorte(reg);
            await pedirApi("/api/control-tiempos", {
                method: "POST",
                body: JSON.stringify({
                    fechaTurno: c.fechaTurno,
                    cantidad1: 1,
                    horaInicio1: c.horaInicio1,
                    horaFin1: c.horaFin1,
                    cantidad2: c.cantidad2,
                    horaInicio2: c.horaInicio2,
                    horaFin2: c.horaFin2,
                    horasPorcentaje: c.horasPorcentaje,
                    horasPorProceso: c.horasPorProceso,
                    totalHoras: c.totalHoras
                })
            });
        }

        guardarJson(CLAVE_RESPALDO_TIEMPOS, consolidadas);
        const nuevoHist = (Array.isArray(hist) ? hist : []).filter((h) => String(h.id) !== String(idHistorial));
        guardarJson(CLAVE_HISTORIAL_TIEMPOS, nuevoHist);
        renderHistorialTiempos();
        invalidarCacheTiempos();
        await cargarTiemposDesdeMysql({ forzarRed: true });
        alert("✔ Registro restaurado.");
    }

    function renderHistorialTiempos() {
        const cont = document.getElementById("listaHistorialTiempos");
        const hist = leerJson(CLAVE_HISTORIAL_TIEMPOS, []);
        if (!cont) return;
        const lista = Array.isArray(hist) ? hist : [];
        if (lista.length === 0) {
            cont.innerHTML = `<p class="text-center text-gray-500 py-6">No hay registros eliminados en el historial.</p>`;
            return;
        }
        cont.innerHTML = lista.map((item) => `
            <div class="border rounded p-2.5 bg-slate-50 flex items-center justify-between gap-2">
                <div>
                    <div class="font-bold text-slate-800">[${String(item.tipo || "").toUpperCase()}] ${item.detalle}</div>
                    <div class="text-[10px] text-gray-500">Por: ${item.usuario} (${item.rol}) — ${item.fecha}</div>
                </div>
                <button type="button" data-restaurar-id="${item.id}"
                    class="btn-restaurar-tiempo px-2.5 py-1 bg-emerald-600 text-white rounded text-[10px] font-semibold hover:bg-emerald-500 cursor-pointer shrink-0">
                    Restaurar
                </button>
            </div>
        `).join("");

        cont.querySelectorAll(".btn-restaurar-tiempo").forEach((btn) => {
            btn.addEventListener("click", () => restaurarRegistroTiempo(btn.getAttribute("data-restaurar-id")));
        });
    }

    document.getElementById("btnHistorialTiempos")?.addEventListener("click", () => {
        if (!esAdmin || !modalHist) return;
        renderHistorialTiempos();
        modalHist.classList.remove("hidden");
        modalHist.classList.add("flex");
    });

    document.getElementById("btnCerrarHistorialTiempos")?.addEventListener("click", () => {
        if (!modalHist) return;
        modalHist.classList.add("hidden");
        modalHist.classList.remove("flex");
    });

    function leerFilasDesdeDomSiExisten() {
        return Array.from(tbody.querySelectorAll("tr")).reduce((acc, tr) => {
            const celdas = Array.from(tr.querySelectorAll("td"));
            const fechaTurno = celdas[1]?.textContent?.trim() || "";
            if (celdas.length >= 11 && fechaTurno) {
                acc.push({
                    fechaTurno,
                    cantidad1: celdas[2]?.textContent?.trim() || "1",
                    horaInicio1: celdas[3]?.textContent?.trim() || "",
                    horaFin1: celdas[4]?.textContent?.trim() || "",
                    cantidad2: celdas[5]?.textContent?.trim() || "0",
                    horaInicio2: celdas[6]?.textContent?.trim() || "",
                    horaFin2: celdas[7]?.textContent?.trim() || "",
                    horasPorcentaje: celdas[8]?.textContent?.trim() || "",
                    horasPorProceso: celdas[9]?.textContent?.trim() || "",
                    totalHoras: celdas[10]?.textContent?.trim() || ""
                });
            }
            return acc;
        }, []);
    }

    function exportarFilasAExcel(listaFilas, sufijoNombre = "") {
        if (!Array.isArray(listaFilas) || listaFilas.length === 0) {
            alert("No hay registros disponibles para exportar a Excel.");
            return;
        }

        const htmlTabla = `
            <table border="1" style="border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11px;">
                <thead>
                    <tr style="background-color: #f1f5f9; text-align: center;">
                        <th style="border: 1px solid black; padding: 6px;">FECHA / TURNO</th>
                        <th style="border: 1px solid black; padding: 6px;">CANTIDAD</th>
                        <th style="border: 1px solid black; padding: 6px;">HORA INICIO</th>
                        <th style="border: 1px solid black; padding: 6px;">HORA FIN</th>
                        <th style="border: 1px solid black; padding: 6px;">CANTIDAD</th>
                        <th style="border: 1px solid black; padding: 6px;">HORA INICIO</th>
                        <th style="border: 1px solid black; padding: 6px;">HORA FIN</th>
                        <th style="border: 1px solid black; padding: 6px;">HORAS POR...</th>
                        <th style="border: 1px solid black; padding: 6px;">HORAS POR...</th>
                        <th style="border: 1px solid black; padding: 6px;">TOTAL HORA</th>
                    </tr>
                </thead>
                <tbody>
                    ${listaFilas.map((corte) => `<tr style="text-align: center;">${construirCeldasCorteHtml(corte, false)}</tr>`).join("")}
                </tbody>
            </table>
        `;

        const archivoBlob = new Blob([`\ufeff<html><head><meta charset="utf-8"></head><body>${htmlTabla}</body></html>`], {
            type: "application/vnd.ms-excel;charset=utf-8;"
        });
        const fechaHoy = new Date().toLocaleDateString().replace(/\//g, "-");
        const urlBlob = window.URL.createObjectURL(archivoBlob);
        const enlaceDescarga = document.createElement("a");
        enlaceDescarga.href = urlBlob;
        enlaceDescarga.download = `Control_Tiempos${sufijoNombre}_${fechaHoy}.xls`;
        enlaceDescarga.style.display = "none";
        document.body.appendChild(enlaceDescarga);
        enlaceDescarga.click();
        document.body.removeChild(enlaceDescarga);
        setTimeout(() => window.URL.revokeObjectURL(urlBlob), 1500);
    }

    function construirSufijoDias() {
        if (!tieneFiltroDiasActivo()) return "";
        const mes = (inputMesFiltroDias?.value || "").trim();
        const dDesde = (inputDiaDesde?.value || "").trim();
        const dHasta = (inputDiaHasta?.value || "").trim();
        const partes = [];
        if (mes) partes.push(mes);
        if (dDesde || dHasta) partes.push(`dias_${dDesde || 1}_a_${dHasta || 31}`);
        return partes.length > 0 ? `_${partes.join("_")}` : "";
    }

    function manejarExportarExcel(e) {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        const hayFiltro = tieneFiltroDiasActivo();
        let baseExportar = hayFiltro ? obtenerRegistrosFiltradosPorDiaDelMes() : [...registrosTiemposMysql];
        if (baseExportar.length === 0 && !hayFiltro) baseExportar = leerFilasDesdeDomSiExisten();
        const seleccionadas = baseExportar.filter((c, idx) => clavesSeleccionadas.has(obtenerClaveFilaTiempo(c, idx)));
        exportarFilasAExcel(seleccionadas.length > 0 ? seleccionadas : baseExportar, hayFiltro ? construirSufijoDias() : "");
    }

    document.getElementById("btnExportarExcel")?.addEventListener("click", manejarExportarExcel);

    setTimeout(() => cargarTiemposDesdeMysql({ forzarRed: false }), 60);
});