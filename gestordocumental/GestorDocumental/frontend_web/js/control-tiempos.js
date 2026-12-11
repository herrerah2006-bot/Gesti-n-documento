document.addEventListener("DOMContentLoaded", () => {
    const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";
    const CLAVE_HISTORIAL_TIEMPOS = "historial_borrados_control_tiempos";
    const CACHE_TTL_MS = 45000;
    const FETCH_TIMEOUT_MS = 10000;

    function obtenerBaseUrl() {
        if (typeof window.obtenerUrlBaseBackend === "function") {
            return window.obtenerUrlBaseBackend();
        }
        if (URL_BACKEND_EXTERNO && URL_BACKEND_EXTERNO.trim()) {
            return URL_BACKEND_EXTERNO.trim().replace(/\/+$/, "");
        }
        if (window.location.protocol === "http:" || window.location.protocol === "https:") {
            return window.location.origin;
        }
        return "http://localhost:3000";
    }

    async function fetchConTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }

    function extraerIdRegistro(r) {
        if (!r || typeof r !== "object") return null;
        const candidato = r.id ?? r.ID ?? r.id_control_tiempo ?? r.idControlTiempo ?? null;
        if (candidato === null || candidato === undefined || String(candidato).trim() === "") {
            return null;
        }
        return candidato;
    }

    function normalizarClaveFecha(fechaStr) {
        const raw = String(fechaStr || "").trim();
        const matchLatam = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (matchLatam) return `${matchLatam[3]}-${matchLatam[2]}-${matchLatam[1]}`;
        const matchIso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (matchIso) return `${matchIso[1]}-${matchIso[2]}-${matchIso[3]}`;
        return raw;
    }

    function formatearFechaLatamDesdeIso(isoStr) {
        const matchIso = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!matchIso) return String(isoStr || "").trim();
        return `${matchIso[3]}/${matchIso[2]}/${matchIso[1]}`;
    }

    function extraerAnioMesYDias(corte) {
        const clave = normalizarClaveFecha(corte?.claveFecha || corte?.fechaTurno || "");
        const isoMatch = clave.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (isoMatch) {
            return {
                ym: `${isoMatch[1]}-${isoMatch[2]}`,
                dia: Number(isoMatch[3])
            };
        }

        const rawTurno = String(corte?.fechaTurno || "").trim();
        const latMatch = rawTurno.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
        if (latMatch) {
            return {
                ym: `${latMatch[3]}-${latMatch[2]}`,
                dia: Number(latMatch[1])
            };
        }

        return { ym: "", dia: NaN };
    }

    let sesion = null;
    try { sesion = JSON.parse(localStorage.getItem("sesion_usuario")); } catch {}

    const rol = String(sesion && sesion.rol ? sesion.rol : "usuario").toLowerCase();
    const esAdmin = rol === "administrador";
    const nombreMostrar = sesion && sesion.user ? sesion.user : "Usuario";
    const claveUsuario = (sesion && (sesion.user || sesion.usuario)
        ? String(sesion.user || sesion.usuario).trim().toLowerCase()
        : "invitado").replace(/[^a-z0-9_-]/g, "_") || "invitado";

    const ultimoUsuarioTiempos = sessionStorage.getItem("ultimo_usuario_tiempos");
    if (ultimoUsuarioTiempos && ultimoUsuarioTiempos !== claveUsuario) {
        try { sessionStorage.removeItem(`gd_tiempos_${ultimoUsuarioTiempos}`); } catch {}
    }
    sessionStorage.setItem("ultimo_usuario_tiempos", claveUsuario);

    const claveCacheTiempos = `gd_tiempos_${claveUsuario}`;

    function leerCacheTiempos() {
        try {
            const raw = sessionStorage.getItem(claveCacheTiempos);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS) {
                sessionStorage.removeItem(claveCacheTiempos);
                return null;
            }
            return parsed;
        } catch {
            return null;
        }
    }

    function guardarCacheTiempos(registros, totalDocs) {
        try {
            sessionStorage.setItem(
                claveCacheTiempos,
                JSON.stringify({ ts: Date.now(), registros, totalDocs })
            );
        } catch {}
    }

    function invalidarCacheTiempos() {
        try { sessionStorage.removeItem(claveCacheTiempos); } catch {}
    }

    const headerUsuarioEl = document.getElementById("headerUsuarioTexto");
    const headerRolEl = document.getElementById("headerRolBadge");
    const headerAvatarEl = document.getElementById("headerInicialAvatar");

    if (headerUsuarioEl) headerUsuarioEl.textContent = nombreMostrar;
    if (headerRolEl) headerRolEl.textContent = rol;
    if (headerAvatarEl) headerAvatarEl.textContent = nombreMostrar.charAt(0).toUpperCase() || "U";

    const aviso = document.getElementById("avisoRolTiempos");
    if (esAdmin) {
        if (aviso) {
            aviso.textContent = "Modo Administrador: vinculado a Reportes del día.";
            aviso.className = "text-amber-700 font-medium";
        }
        document.getElementById("btnHistorialTiempos")?.classList.remove("hidden");
        document.getElementById("btnBorrarTablaTiempos")?.classList.remove("hidden");
    } else if (aviso) {
        aviso.textContent = "Modo Usuario: vinculado a Reportes del día y exportación a Excel.";
        aviso.className = "text-indigo-700 font-medium";
    }

    function guardarHistorialTiempo(tipo, detalle, datos) {
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_TIEMPOS) || "[]");
        hist.unshift({
            id: Date.now() + Math.random(),
            origen: "control_tiempos",
            tipo,
            detalle,
            usuario: nombreMostrar,
            rol,
            fecha: new Date().toLocaleString(),
            datos
        });
        if (hist.length > 50) hist.length = 50;
        localStorage.setItem(CLAVE_HISTORIAL_TIEMPOS, JSON.stringify(hist));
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

    function tieneFiltroDiasActivo() {
        const mesSel = (inputMesFiltroDias?.value || "").trim();
        const rawDesde = (inputDiaDesde?.value || "").trim();
        const rawHasta = (inputDiaHasta?.value || "").trim();
        return Boolean(mesSel || rawDesde !== "" || rawHasta !== "");
    }

    function obtenerClaveFilaTiempo(corte, idx) {
        return String(corte?.claveFecha || corte?.fechaTurno || corte?.id || `fila_${idx}`);
    }

    function obtenerRegistrosFiltradosPorDiaDelMes() {
        const mesSel = (inputMesFiltroDias?.value || "").trim();
        const rawDesde = (inputDiaDesde?.value || "").trim();
        const rawHasta = (inputDiaHasta?.value || "").trim();

        const diaDesde = rawDesde !== "" ? Math.max(1, Math.min(31, Number(rawDesde))) : null;
        const diaHasta = rawHasta !== "" ? Math.max(1, Math.min(31, Number(rawHasta))) : null;

        if (!mesSel && diaDesde === null && diaHasta === null) {
            return [...registrosTiemposMysql];
        }

        return registrosTiemposMysql.filter((corte) => {
            const { ym, dia } = extraerAnioMesYDias(corte);
            if (mesSel && ym !== mesSel) return false;
            if (diaDesde !== null && (Number.isNaN(dia) || dia < diaDesde)) return false;
            if (diaHasta !== null && (Number.isNaN(dia) || dia > diaHasta)) return false;
            return true;
        });
    }

    function extractoIdArray(r) {
        const idVal = extraerIdRegistro(r);
        return idVal !== null ? [idVal] : [];
    }

    function normalizarCorte(r) {
        const fechaTurnoRaw = String(r.fechaTurno ?? r.fecha_turno ?? "").trim();
        const claveFecha = normalizarClaveFecha(fechaTurnoRaw);
        const fechaMostrada = /^\d{4}-\d{2}-\d{2}$/.test(claveFecha)
            ? formatearFechaLatamDesdeIso(claveFecha)
            : fechaTurnoRaw;

        return {
            id: extraerIdRegistro(r),
            idsAgrupados: Array.isArray(r.idsAgrupados) ? [...r.idsAgrupados] : extractoIdArray(r),
            claveFecha,
            fechaTurno: fechaMostrada || fechaTurnoRaw,
            cantidad1: 1,
            horaInicio1: r.horaInicio1 ?? r.hora_inicio_1 ?? "10:00 a. m.",
            horaFin1: r.horaFin1 ?? r.hora_fin_1 ?? "11:30 a. m.",
            cantidad2: Math.max(0, Number(r.cantidad2 ?? r.cantidad_2 ?? 0)),
            horaInicio2: r.horaInicio2 ?? r.hora_inicio_2 ?? "11:00 a. m.",
            horaFin2: r.horaFin2 ?? r.hora_fin_2 ?? "17:00 p. m.",
            horasPorcentaje: r.horasPorcentaje ?? r.horas_por_porcentaje ?? "2:00",
            horasPorProceso: r.horasPorProceso ?? r.horas_por_proceso ?? "6:00",
            totalHoras: r.totalHoras ?? r.total_horas ?? "8:00"
        };
    }

    function contarDocumentosPorFecha(listaClientes) {
        const conteo = new Map();
        const arr = Array.isArray(listaClientes) ? listaClientes : [];
        for (let i = 0; i < arr.length; i++) {
            const doc = arr[i];
            const fProceso = doc.fechaProceso ?? doc.fecha_proceso ?? doc.fechaRegistro ?? doc.fecha_registro ?? "";
            const clave = normalizarClaveFecha(fProceso);
            if (!clave) continue;
            conteo.set(clave, (conteo.get(clave) || 0) + 1);
        }
        return conteo;
    }

    function consolidarYVincularAReportes(listaTiemposRaw, listaClientesRaw) {
        const conteoPorFecha = contarDocumentosPorFecha(listaClientesRaw);
        const mapaTiempos = new Map();
        const tiemposArr = Array.isArray(listaTiemposRaw) ? listaTiemposRaw : [];

        for (let i = 0; i < tiemposArr.length; i++) {
            const filaNorm = normalizarCorte(tiemposArr[i]);
            const clave = filaNorm.claveFecha || "SIN_FECHA";

            if (!mapaTiempos.has(clave)) {
                mapaTiempos.set(clave, {
                    ...filaNorm,
                    cantidad1: 1,
                    idsAgrupados: [...filaNorm.idsAgrupados]
                });
            } else {
                const existente = mapaTiempos.get(clave);
                existente.cantidad1 = 1;
                for (let j = 0; j < filaNorm.idsAgrupados.length; j++) {
                    const idItem = filaNorm.idsAgrupados[j];
                    if (!existente.idsAgrupados.includes(idItem)) {
                        existente.idsAgrupados.push(idItem);
                    }
                }
                if (filaNorm.horaInicio1) existente.horaInicio1 = filaNorm.horaInicio1;
                if (filaNorm.horaFin1) existente.horaFin1 = filaNorm.horaFin1;
                if (filaNorm.horaInicio2) existente.horaInicio2 = filaNorm.horaInicio2;
                if (filaNorm.horaFin2) existente.horaFin2 = filaNorm.horaFin2;
                if (filaNorm.horasPorcentaje) existente.horasPorcentaje = filaNorm.horasPorcentaje;
                if (filaNorm.horasPorProceso) existente.horasPorProceso = filaNorm.horasPorProceso;
                if (filaNorm.totalHoras) existente.totalHoras = filaNorm.totalHoras;
            }
        }

        const filasFinales = [];
        conteoPorFecha.forEach((totalDocsDia, claveFecha) => {
            if (totalDocsDia <= 0) return;
            const baseTiempo = mapaTiempos.get(claveFecha) || normalizarCorte({ fechaTurno: claveFecha });
            const fechaTexto = /^\d{4}-\d{2}-\d{2}$/.test(claveFecha)
                ? formatearFechaLatamDesdeIso(claveFecha)
                : (baseTiempo.fechaTurno || claveFecha);

            filasFinales.push({
                ...baseTiempo,
                claveFecha,
                fechaTurno: fechaTexto,
                cantidad1: 1,
                cantidad2: totalDocsDia
            });
        });

        return filasFinales;
    }

    async function cargarTiemposDesdeMysql({ forzarRed = false } = {}) {
        if (cargandoActualmente) return;

        if (!forzarRed) {
            const cached = leerCacheTiempos();
            if (cached) {
                registrosTiemposMysql = cached.registros || [];
                totalDocumentosReportes = cached.totalDocs || 0;
                if (estadoMysql) {
                    estadoMysql.textContent = totalDocumentosReportes === 0
                        ? "Sin documentos vigentes en Reportes (0)"
                        : `Caché activa (${registrosTiemposMysql.length} días | ${totalDocumentosReportes} docs)`;
                    estadoMysql.className = "text-[11px] text-emerald-700 font-medium";
                }
                renderTablaTiempos();
                return;
            }
        }

        cargandoActualmente = true;
        const baseUrl = obtenerBaseUrl();
        if (estadoMysql) {
            estadoMysql.textContent = "Consultando MySQL...";
            estadoMysql.className = "text-[11px] text-slate-500";
        }

        try {
            const [respTiempos, respClientes] = await Promise.all([
                fetchConTimeout(`${baseUrl}/api/control-tiempos`, { method: "GET" }),
                fetchConTimeout(`${baseUrl}/api/clientes`, { method: "GET" })
            ]);

            if (!respTiempos.ok) throw new Error(`HTTP control-tiempos ${respTiempos.status}`);
            if (!respClientes.ok) throw new Error(`HTTP clientes ${respClientes.status}`);

            const [dataTiempos, dataClientes] = await Promise.all([
                respTiempos.json(),
                respClientes.json()
            ]);

            const listaTiempos = Array.isArray(dataTiempos)
                ? dataTiempos
                : (Array.isArray(dataTiempos.data) ? dataTiempos.data : (Array.isArray(dataTiempos.registros) ? dataTiempos.registros : []));

            const listaClientes = Array.isArray(dataClientes)
                ? dataClientes
                : (Array.isArray(dataClientes.data) ? dataClientes.data : (Array.isArray(dataClientes.documentos) ? dataClientes.documentos : []));

            totalDocumentosReportes = listaClientes.length;

            if (totalDocumentosReportes === 0) {
                registrosTiemposMysql = [];
                if (estadoMysql) {
                    estadoMysql.textContent = "Sin documentos vigentes en Reportes (0)";
                    estadoMysql.className = "text-[11px] text-slate-500 font-medium";
                }
            } else {
                registrosTiemposMysql = consolidarYVincularAReportes(listaTiempos, listaClientes);
                if (estadoMysql) {
                    estadoMysql.textContent = `MySQL conectado (${registrosTiemposMysql.length} días | ${totalDocumentosReportes} docs)`;
                    estadoMysql.className = "text-[11px] text-emerald-700 font-medium";
                }
            }

            guardarCacheTiempos(registrosTiemposMysql, totalDocumentosReportes);
        } catch (err) {
            const esTimeout = err && err.name === "AbortError";
            totalDocumentosReportes = 0;
            registrosTiemposMysql = [];
            if (estadoMysql) {
                estadoMysql.textContent = esTimeout
                    ? "Tiempo de espera agotado al conectar con Render/MySQL. Pulsa Actualizar."
                    : `Error al conectar con MySQL (${baseUrl})`;
                estadoMysql.className = "text-[11px] text-red-600 font-medium";
            }
        } finally {
            cargandoActualmente = false;
        }
        renderTablaTiempos();
    }

    function renderTablaTiempos() {
        const filtrados = obtenerRegistrosFiltradosPorDiaDelMes();
        const colsTotal = 11;

        if (chkTodosTiempos) {
            chkTodosTiempos.checked = filtrados.length > 0 && filtrados.every((c, idx) =>
                clavesSeleccionadas.has(obtenerClaveFilaTiempo(c, idx))
            );
        }

        if (totalDocumentosReportes === 0 || filtrados.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="${colsTotal}" class="p-4 text-center text-gray-500">No hay registros en Control de Tiempos para los días del mes seleccionados.</td>
                </tr>
            `;
            return;
        }

        const frag = document.createDocumentFragment();

        for (let i = 0; i < filtrados.length; i++) {
            const corte = filtrados[i];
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

            fila.innerHTML += `
                <td class="p-2 border-r font-bold">${corte.fechaTurno || ""}</td>
                <td class="p-2 border-r font-semibold">1</td>
                <td class="p-2 border-r">${corte.horaInicio1 || ""}</td>
                <td class="p-2 border-r">${corte.horaFin1 || ""}</td>
                <td class="p-2 border-r font-semibold text-blue-700">${corte.cantidad2}</td>
                <td class="p-2 border-r">${corte.horaInicio2 || ""}</td>
                <td class="p-2 border-r">${corte.horaFin2 || ""}</td>
                <td class="p-2 border-r">${corte.horasPorcentaje || ""}</td>
                <td class="p-2 border-r">${corte.horasPorProceso || ""}</td>
                <td class="p-2 font-bold">${corte.totalHoras || ""}</td>
            `;

            frag.appendChild(fila);
        }

        tbody.replaceChildren(frag);
    }

    chkTodosTiempos?.addEventListener("change", () => {
        const filtrados = obtenerRegistrosFiltradosPorDiaDelMes();
        if (chkTodosTiempos.checked) {
            filtrados.forEach((c, idx) => clavesSeleccionadas.add(obtenerClaveFilaTiempo(c, idx)));
        } else {
            filtrados.forEach((c, idx) => clavesSeleccionadas.delete(obtenerClaveFilaTiempo(c, idx)));
        }
        renderTablaTiempos();
    });

    btnBuscarDias?.addEventListener("click", () => {
        renderTablaTiempos();
    });

    inputMesFiltroDias?.addEventListener("change", () => {
        renderTablaTiempos();
    });

    inputDiaDesde?.addEventListener("input", () => {
        renderTablaTiempos();
    });

    inputDiaHasta?.addEventListener("input", () => {
        renderTablaTiempos();
    });

    btnLimpiarDias?.addEventListener("click", () => {
        if (inputMesFiltroDias) inputMesFiltroDias.value = "";
        if (inputDiaDesde) inputDiaDesde.value = "";
        if (inputDiaHasta) inputDiaHasta.value = "";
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
        if (!confirm(`¿Seguro que deseas BORRAR TODOS los registros (${registrosTiemposMysql.length}) de Control de Tiempos en MySQL?`)) return;

        const baseUrl = obtenerBaseUrl();
        try {
            for (const corte of registrosTiemposMysql) {
                const idsAeliminar = Array.isArray(corte.idsAgrupados) && corte.idsAgrupados.length > 0
                    ? corte.idsAgrupados
                    : (corte.id ? [corte.id] : []);

                if (idsAeliminar.length > 0) {
                    for (const idItem of idsAeliminar) {
                        const resp = await fetchConTimeout(`${baseUrl}/api/control-tiempos/${idItem}`, { method: "DELETE" });
                        const data = await resp.json().catch(() => ({}));
                        if (!resp.ok || data.status === "error") {
                            alert(`⚠ No se pudo borrar un registro de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                            return;
                        }
                    }
                } else if (corte.fechaTurno) {
                    const resp = await fetchConTimeout(`${baseUrl}/api/control-tiempos/por-fecha`, {
                        method: "DELETE",
                        headers: { "Content-Type": "application/json; charset=UTF-8" },
                        body: JSON.stringify({ fechaTurno: corte.fechaTurno })
                    });
                    const data = await resp.json().catch(() => ({}));
                    if (!resp.ok || data.status === "error") {
                        alert(`⚠ No se pudo borrar un registro de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                        return;
                    }
                }
            }
        } catch {
            alert("⚠ Error de conexión al borrar la tabla en MySQL.");
            return;
        }

        guardarHistorialTiempo("tabla", `Borrado completo de Control de Tiempos (${registrosTiemposMysql.length} días)`, registrosTiemposMysql);
        clavesSeleccionadas.clear();
        invalidarCacheTiempos();
        await cargarTiemposDesdeMysql({ forzarRed: true });
        alert("✔ Tabla eliminada de MySQL y respaldada en el historial.");
    });

    const modalHist = document.getElementById("modalHistorialTiempos");

    async function restaurarRegistroTiempo(idHistorial) {
        if (!esAdmin) return;
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_TIEMPOS) || "[]");
        const entrada = hist.find((h) => String(h.id) === String(idHistorial));
        if (!entrada || !entrada.datos) {
            alert("⚠ No se encontraron los datos para restaurar.");
            return;
        }

        const listaArestaurar = entrada.tipo === "tabla" && Array.isArray(entrada.datos)
            ? entrada.datos
            : [entrada.datos];

        const baseUrl = obtenerBaseUrl();

        try {
            const respClientes = await fetchConTimeout(`${baseUrl}/api/clientes`, { method: "GET" });
            const dataClientes = respClientes.ok ? await respClientes.json() : [];
            const listaClientes = Array.isArray(dataClientes)
                ? dataClientes
                : (Array.isArray(dataClientes.data) ? dataClientes.data : []);

            const consolidadas = consolidarYVincularAReportes(listaArestaurar, listaClientes);

            for (const reg of consolidadas) {
                const c = normalizarCorte(reg);
                const payload = {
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
                };

                const resp = await fetchConTimeout(`${baseUrl}/api/control-tiempos`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json; charset=UTF-8" },
                    body: JSON.stringify(payload)
                });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok || data.status === "error") {
                    alert(`⚠ No se pudo restaurar en MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                    return;
                }
            }
        } catch {
            alert("⚠ Error de conexión al restaurar en MySQL.");
            return;
        }

        const nuevoHist = hist.filter((h) => String(h.id) !== String(idHistorial));
        localStorage.setItem(CLAVE_HISTORIAL_TIEMPOS, JSON.stringify(nuevoHist));
        renderHistorialTiempos();
        invalidarCacheTiempos();
        await cargarTiemposDesdeMysql({ forzarRed: true });
        alert("✔ Registro restaurado en MySQL.");
    }

    function renderHistorialTiempos() {
        const cont = document.getElementById("listaHistorialTiempos");
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_TIEMPOS) || "[]");
        if (!cont) return;
        if (hist.length === 0) {
            cont.innerHTML = `<p class="text-center text-gray-500 py-6">No hay registros eliminados en el historial.</p>`;
            return;
        }
        cont.innerHTML = hist.map(item => `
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

        cont.querySelectorAll(".btn-restaurar-tiempo").forEach(btn => {
            btn.addEventListener("click", () => {
                restaurarRegistroTiempo(btn.getAttribute("data-restaurar-id"));
            });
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
        const filasDom = Array.from(tbody.querySelectorAll("tr"));
        const extraidas = [];
        filasDom.forEach((tr) => {
            const celdas = Array.from(tr.querySelectorAll("td"));
            if (celdas.length < 11) return;
            const fechaTurno = celdas[1]?.textContent?.trim() || "";
            if (!fechaTurno) return;
            extraidas.push({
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
        });
        return extraidas;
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
                    ${listaFilas.map((corte) => `
                        <tr style="text-align: center;">
                            <td style="border: 1px solid black; padding: 6px; font-weight: bold;">${corte.fechaTurno || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.cantidad1 ?? 1}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horaInicio1 || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horaFin1 || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.cantidad2 ?? 0}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horaInicio2 || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horaFin2 || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horasPorcentaje || ""}</td>
                            <td style="border: 1px solid black; padding: 6px;">${corte.horasPorProceso || ""}</td>
                            <td style="border: 1px solid black; padding: 6px; font-weight: bold;">${corte.totalHoras || ""}</td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        `;

        const contenidoHtml = `\ufeff<html><head><meta charset="utf-8"></head><body>${htmlTabla}</body></html>`;
        const archivoBlob = new Blob([contenidoHtml], { type: "application/vnd.ms-excel;charset=utf-8;" });
        const fechaHoy = new Date().toLocaleDateString().replace(/\//g, "-");
        const nombreArchivo = `Control_Tiempos${sufijoNombre}_${fechaHoy}.xls`;

        const urlBlob = window.URL.createObjectURL(archivoBlob);
        const enlaceDescarga = document.createElement("a");
        enlaceDescarga.href = urlBlob;
        enlaceDescarga.download = nombreArchivo;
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
        let baseExportar = hayFiltro
            ? obtenerRegistrosFiltradosPorDiaDelMes()
            : [...registrosTiemposMysql];

        if (baseExportar.length === 0 && !hayFiltro) {
            baseExportar = leerFilasDesdeDomSiExisten();
        }

        const seleccionadas = baseExportar.filter((c, idx) =>
            clavesSeleccionadas.has(obtenerClaveFilaTiempo(c, idx))
        );

        const listaFinal = seleccionadas.length > 0 ? seleccionadas : baseExportar;
        exportarFilasAExcel(listaFinal, hayFiltro ? construirSufijoDias() : "");
    }

    const btnExportarExcel = document.getElementById("btnExportarExcel");
    if (btnExportarExcel) {
        btnExportarExcel.addEventListener("click", manejarExportarExcel);
    }

    // Difiere la carga de red para que la UI y DevTools (F12) abran sin congelarse
    setTimeout(() => {
        cargarTiemposDesdeMysql({ forzarRed: false });
    }, 60);
});