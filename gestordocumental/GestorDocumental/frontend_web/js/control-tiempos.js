document.addEventListener("DOMContentLoaded", async () => {
    const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";
    const CLAVE_HISTORIAL_TIEMPOS = "historial_borrados_control_tiempos";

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
        if (matchLatam) {
            return `${matchLatam[3]}-${matchLatam[2]}-${matchLatam[1]}`;
        }
        const matchIso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (matchIso) {
            return `${matchIso[1]}-${matchIso[2]}-${matchIso[3]}`;
        }
        return raw;
    }

    function formatearFechaLatamDesdeIso(isoStr) {
        const matchIso = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!matchIso) return String(isoStr || "").trim();
        return `${matchIso[3]}/${matchIso[2]}/${matchIso[1]}`;
    }

    let sesion = null;
    try { sesion = JSON.parse(localStorage.getItem("sesion_usuario")); } catch {}

    const rol = String(sesion && sesion.rol ? sesion.rol : "usuario").toLowerCase();
    const esAdmin = rol === "administrador";
    const nombreMostrar = sesion && sesion.user ? sesion.user : "Usuario";

    const headerUsuarioEl = document.getElementById("headerUsuarioTexto");
    const headerRolEl = document.getElementById("headerRolBadge");
    const headerAvatarEl = document.getElementById("headerInicialAvatar");

    if (headerUsuarioEl) headerUsuarioEl.textContent = nombreMostrar;
    if (headerRolEl) headerRolEl.textContent = rol;
    if (headerAvatarEl) headerAvatarEl.textContent = nombreMostrar.charAt(0).toUpperCase() || "U";

    const aviso = document.getElementById("avisoRolTiempos");
    if (esAdmin) {
        if (aviso) {
            aviso.textContent = "Modo Administrador: vinculado a Reportes del día (baja si se borran documentos en Reportes; una fila por fecha).";
            aviso.className = "text-amber-700 font-medium";
        }
        document.getElementById("btnHistorialTiempos")?.classList.remove("hidden");
        document.getElementById("btnBorrarTablaTiempos")?.classList.remove("hidden");
        document.getElementById("thAccionesTiempos")?.classList.remove("hidden");
    } else if (aviso) {
        aviso.textContent = "Modo Usuario: vinculado a Reportes del día (una fila por fecha) y exportación a Excel.";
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
        localStorage.setItem(CLAVE_HISTORIAL_TIEMPOS, JSON.stringify(hist));
    }

    const tbody = document.getElementById("tablaTiemposBody");
    const estadoMysql = document.getElementById("estadoCargaTiemposMysql");
    if (!tbody) return;

    let registrosTiemposMysql = [];
    let documentosReportesMysql = [];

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
        (Array.isArray(listaClientes) ? listaClientes : []).forEach((doc) => {
            const fProceso = doc.fechaProceso ?? doc.fecha_proceso ?? doc.fechaRegistro ?? doc.fecha_registro ?? "";
            const clave = normalizarClaveFecha(fProceso);
            if (!clave) return;
            conteo.set(clave, (conteo.get(clave) || 0) + 1);
        });
        return conteo;
    }

    function consolidarYVincularAReportes(listaTiemposRaw, listaClientesRaw) {
        const conteoPorFecha = contarDocumentosPorFecha(listaClientesRaw);
        const mapaTiempos = new Map();

        (Array.isArray(listaTiemposRaw) ? listaTiemposRaw : []).forEach((raw) => {
            const filaNorm = normalizarCorte(raw);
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
                filaNorm.idsAgrupados.forEach((idItem) => {
                    if (!existente.idsAgrupados.includes(idItem)) {
                        existente.idsAgrupados.push(idItem);
                    }
                });
                if (filaNorm.horaInicio1) existente.horaInicio1 = filaNorm.horaInicio1;
                if (filaNorm.horaFin1) existente.horaFin1 = filaNorm.horaFin1;
                if (filaNorm.horaInicio2) existente.horaInicio2 = filaNorm.horaInicio2;
                if (filaNorm.horaFin2) existente.horaFin2 = filaNorm.horaFin2;
                if (filaNorm.horasPorcentaje) existente.horasPorcentaje = filaNorm.horasPorcentaje;
                if (filaNorm.horasPorProceso) existente.horasPorProceso = filaNorm.horasPorProceso;
                if (filaNorm.totalHoras) existente.totalHoras = filaNorm.totalHoras;
            }
        });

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

    async function cargarTiemposDesdeMysql() {
        const baseUrl = obtenerBaseUrl();
        if (estadoMysql) estadoMysql.textContent = "Consultando Reportes del día y Control de Tiempos en MySQL...";
        try {
            const [respTiempos, respClientes] = await Promise.all([
                fetch(`${baseUrl}/api/control-tiempos`, { method: "GET" }),
                fetch(`${baseUrl}/api/clientes`, { method: "GET" })
            ]);

            if (!respTiempos.ok) throw new Error(`HTTP control-tiempos ${respTiempos.status}`);
            if (!respClientes.ok) throw new Error(`HTTP clientes ${respClientes.status}`);

            const dataTiempos = await respTiempos.json();
            const dataClientes = await respClientes.json();

            const listaTiempos = Array.isArray(dataTiempos)
                ? dataTiempos
                : (Array.isArray(dataTiempos.data) ? dataTiempos.data : (Array.isArray(dataTiempos.registros) ? dataTiempos.registros : []));

            const listaClientes = Array.isArray(dataClientes)
                ? dataClientes
                : (Array.isArray(dataClientes.data) ? dataClientes.data : (Array.isArray(dataClientes.documentos) ? dataClientes.documentos : []));

            documentosReportesMysql = listaClientes;

            if (documentosReportesMysql.length === 0) {
                registrosTiemposMysql = [];
                if (estadoMysql) {
                    estadoMysql.textContent = "Sin documentos vigentes en Reportes (0)";
                    estadoMysql.className = "text-[11px] text-slate-500 font-medium";
                }
            } else {
                registrosTiemposMysql = consolidarYVincularAReportes(listaTiempos, listaClientes);
                if (estadoMysql) {
                    estadoMysql.textContent = `MySQL conectado (${registrosTiemposMysql.length} días | ${documentosReportesMysql.length} docs vigentes en Reportes)`;
                    estadoMysql.className = "text-[11px] text-emerald-700 font-medium";
                }
            }
        } catch (err) {
            console.error("Error cargando control_tiempos / reportes desde MySQL:", err);
            documentosReportesMysql = [];
            registrosTiemposMysql = [];
            if (estadoMysql) {
                estadoMysql.textContent = `Error al conectar con MySQL (${baseUrl})`;
                estadoMysql.className = "text-[11px] text-red-600 font-medium";
            }
        }
        renderTablaTiempos();
    }

    function renderTablaTiempos() {
        tbody.innerHTML = "";

        if (documentosReportesMysql.length === 0 || registrosTiemposMysql.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="${esAdmin ? 11 : 10}" class="p-4 text-center text-gray-500">No hay documentos vigentes en Reportes para mostrar en Control de Tiempos.</td>
                </tr>
            `;
            return;
        }

        registrosTiemposMysql.forEach((corte) => {
            const fila = document.createElement("tr");
            fila.className = "border-b border-gray-200 hover:bg-gray-50 text-center";

            fila.innerHTML = `
                <td class="p-2 border-r font-bold">${corte.fechaTurno || ""}</td>
                <td class="p-2 border-r font-semibold">1</td>
                <td class="p-2 border-r">${corte.horaInicio1 || ""}</td>
                <td class="p-2 border-r">${corte.horaFin1 || ""}</td>
                <td class="p-2 border-r font-semibold text-blue-700">${corte.cantidad2}</td>
                <td class="p-2 border-r">${corte.horaInicio2 || ""}</td>
                <td class="p-2 border-r">${corte.horaFin2 || ""}</td>
                <td class="p-2 border-r">${corte.horasPorcentaje || ""}</td>
                <td class="p-2 border-r">${corte.horasPorProceso || ""}</td>
                <td class="p-2 border-r font-bold">${corte.totalHoras || ""}</td>
            `;

            if (esAdmin) {
                const tdAcc = document.createElement("td");
                tdAcc.className = "p-1.5 text-center whitespace-nowrap";

                const btnDelFila = document.createElement("button");
                btnDelFila.type = "button";
                btnDelFila.textContent = "Borrar fila";
                btnDelFila.className = "px-2 py-0.5 bg-red-600 text-white rounded text-[10px] hover:bg-red-500 cursor-pointer";
                btnDelFila.addEventListener("click", async () => {
                    const labelFila = corte.fechaTurno || corte.id || "fila";
                    const idsAeliminar = Array.isArray(corte.idsAgrupados) && corte.idsAgrupados.length > 0
                        ? corte.idsAgrupados
                        : (corte.id ? [corte.id] : []);

                    if (idsAeliminar.length === 0 && !corte.fechaTurno) {
                        alert("⚠ Esta fila no tiene ID ni fecha en MySQL.");
                        return;
                    }
                    if (!confirm(`¿Borrar la fila de la fecha "${labelFila}" de MySQL?`)) return;

                    const baseUrl = obtenerBaseUrl();
                    try {
                        if (idsAeliminar.length > 0) {
                            for (const idItem of idsAeliminar) {
                                const resp = await fetch(`${baseUrl}/api/control-tiempos/${idItem}`, {
                                    method: "DELETE"
                                });
                                const data = await resp.json().catch(() => ({}));
                                if (!resp.ok || data.status === "error") {
                                    alert(`⚠ No se pudo borrar de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                                    return;
                                }
                            }
                        } else {
                            const resp = await fetch(`${baseUrl}/api/control-tiempos/por-fecha`, {
                                method: "DELETE",
                                headers: { "Content-Type": "application/json; charset=UTF-8" },
                                body: JSON.stringify({ fechaTurno: corte.fechaTurno })
                            });
                            const data = await resp.json().catch(() => ({}));
                            if (!resp.ok || data.status === "error") {
                                alert(`⚠ No se pudo borrar de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                                return;
                            }
                        }
                    } catch (err) {
                        console.error("Error al borrar fila de control_tiempos en MySQL:", err);
                        alert("⚠ Error de conexión al borrar la fila de MySQL.");
                        return;
                    }

                    guardarHistorialTiempo("fila", `Control Tiempos ${labelFila}`, corte);
                    await cargarTiemposDesdeMysql();
                    alert("✔ Fila eliminada de MySQL y enviada al historial.");
                });

                tdAcc.appendChild(btnDelFila);
                fila.appendChild(tdAcc);
            }

            tbody.appendChild(fila);
        });
    }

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
                        const resp = await fetch(`${baseUrl}/api/control-tiempos/${idItem}`, { method: "DELETE" });
                        const data = await resp.json().catch(() => ({}));
                        if (!resp.ok || data.status === "error") {
                            alert(`⚠ No se pudo borrar un registro de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                            return;
                        }
                    }
                } else if (corte.fechaTurno) {
                    const resp = await fetch(`${baseUrl}/api/control-tiempos/por-fecha`, {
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
        } catch (err) {
            console.error("Error al borrar tabla de control_tiempos en MySQL:", err);
            alert("⚠ Error de conexión al borrar la tabla en MySQL.");
            return;
        }

        guardarHistorialTiempo("tabla", `Borrado completo de Control de Tiempos (${registrosTiemposMysql.length} días)`, registrosTiemposMysql);
        await cargarTiemposDesdeMysql();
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

        const consolidadas = consolidarYVincularAReportes(listaArestaurar, documentosReportesMysql);
        const baseUrl = obtenerBaseUrl();

        try {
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

                const resp = await fetch(`${baseUrl}/api/control-tiempos`, {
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
        } catch (err) {
            console.error("Error al restaurar control_tiempos en MySQL:", err);
            alert("⚠ Error de conexión al restaurar en MySQL.");
            return;
        }

        const nuevoHist = hist.filter((h) => String(h.id) !== String(idHistorial));
        localStorage.setItem(CLAVE_HISTORIAL_TIEMPOS, JSON.stringify(nuevoHist));
        renderHistorialTiempos();
        await cargarTiemposDesdeMysql();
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

    document.getElementById("btnExportarExcel")?.addEventListener("click", () => {
        if (documentosReportesMysql.length === 0 || registrosTiemposMysql.length === 0) {
            alert("No hay registros de producción vinculados a Reportes para exportar.");
            return;
        }

        let htmlTabla = `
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
        `;

        registrosTiemposMysql.forEach((corte) => {
            htmlTabla += `
                <tr style="text-align: center;">
                    <td style="border: 1px solid black; padding: 6px; font-weight: bold;">${corte.fechaTurno || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">1</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horaInicio1 || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horaFin1 || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.cantidad2}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horaInicio2 || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horaFin2 || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horasPorcentaje || ""}</td>
                    <td style="border: 1px solid black; padding: 6px;">${corte.horasPorProceso || ""}</td>
                    <td style="border: 1px solid black; padding: 6px; font-weight: bold;">${corte.totalHoras || ""}</td>
                </tr>
            `;
        });

        htmlTabla += `</tbody></table>`;

        const archivoBlob = new Blob([
            '\ufeff' + '<html><head><meta charset="utf-8"></head><body>' + htmlTabla + '</body></html>'
        ], { type: 'application/vnd.ms-excel;charset=utf-8;' });

        const enlaceDescarga = document.createElement("a");
        enlaceDescarga.href = window.URL.createObjectURL(archivoBlob);
        enlaceDescarga.download = `Control_Tiempos_${new Date().toLocaleDateString().replace(/\//g, '-')}.xls`;

        document.body.appendChild(enlaceDescarga);
        enlaceDescarga.click();
        document.body.removeChild(enlaceDescarga);
    });

    await cargarTiemposDesdeMysql();
});