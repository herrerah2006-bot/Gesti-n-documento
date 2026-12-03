document.addEventListener("DOMContentLoaded", async () => {
    const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";
    const CLAVE_HISTORIAL_REPORTES = "historial_borrados_reportes";
    const exp = window.ReportesExportacion;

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
        const candidato = r.id ?? r.ID ?? r.id_documento ?? r.idDocumento ?? r.id_cliente ?? r.idCliente ?? null;
        if (candidato === null || candidato === undefined || String(candidato).trim() === "") {
            return null;
        }
        return candidato;
    }

    let sesion = null;
    try { sesion = JSON.parse(localStorage.getItem("sesion_usuario")); } catch {}

    const rol = String(sesion && sesion.rol ? sesion.rol : "lector").toLowerCase();
    const esAdmin = rol === "administrador";
    const puedeGestionarFilas = rol === "administrador" || rol === "usuario";
    const nombreMostrar = sesion && sesion.user ? sesion.user : "Usuario";

    document.getElementById("headerUsuarioTexto").textContent = nombreMostrar;
    document.getElementById("headerRolBadge").textContent = rol;
    document.getElementById("headerInicialAvatar").textContent = nombreMostrar.charAt(0).toUpperCase() || "U";

    const aviso = document.getElementById("avisoRolReporte");
    if (esAdmin) {
        aviso.textContent = "Modo Administrador: buscador manual de horas (Desde/Hasta), unión día 20 a fin de mes, edición, borrado e historial.";
        aviso.className = "text-amber-700 font-medium";
    } else if (rol === "usuario") {
        aviso.textContent = "Modo Usuario: buscador manual de horas (Desde/Hasta), unión día 20 a fin de mes, edición, borrado e historial.";
        aviso.className = "text-indigo-700 font-medium";
    } else {
        aviso.textContent = "Modo Lector: solo consulta y exportación.";
    }

    if (puedeGestionarFilas) {
        document.getElementById("btnEditarSeleccionadas").classList.remove("hidden");
        document.getElementById("btnHistorialReporte").classList.remove("hidden");
        document.getElementById("thSeleccionReporte").classList.remove("hidden");
    }
    if (esAdmin) {
        document.getElementById("btnLimpiarRegistros").classList.remove("hidden");
    }

    function guardarHistorialReporte(tipo, detalle, datos) {
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_REPORTES) || "[]");
        hist.unshift({
            id: Date.now() + Math.random(),
            origen: "reporte_diario",
            tipo,
            detalle,
            usuario: nombreMostrar,
            rol,
            fecha: new Date().toLocaleString(),
            datos
        });
        localStorage.setItem(CLAVE_HISTORIAL_REPORTES, JSON.stringify(hist));
    }

    const modalDetalle = document.getElementById("modalDetalleRegistro");
    const contenidoDetalle = document.getElementById("contenidoDetalleRegistro");

    function abrirDetalleRegistro(reg) {
        if (!modalDetalle || !contenidoDetalle || !reg) return;
        const usuarioIndexo = reg.usuarioIndexo && String(reg.usuarioIndexo).trim()
            ? String(reg.usuarioIndexo).trim()
            : "No registrado";
        const horaMostrar = reg.horaRegistro && String(reg.horaRegistro).trim()
            ? String(reg.horaRegistro).trim()
            : "No registrada";

        contenidoDetalle.innerHTML = `
            <div class="p-2.5 rounded bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-indigo-900">Usuario que indexó:</span>
                <span class="font-bold text-indigo-800">${usuarioIndexo}</span>
            </div>
            <div class="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-800">Hora de corte / registro:</span>
                <span class="font-medium text-slate-700">${horaMostrar}</span>
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
                <div><span class="font-semibold">Fecha Proceso:</span> ${reg.fechaProceso || "-"}</div>
                <div><span class="font-semibold">Fecha Contrato:</span> ${reg.fechaContrato || "-"}</div>
                <div><span class="font-semibold">No. Distribuidor:</span> ${reg.nroDistribuidor || "-"}</div>
                <div><span class="font-semibold">No. Folio:</span> ${reg.nroContrato || "-"}</div>
                <div class="col-span-2"><span class="font-semibold">Cliente:</span> ${reg.nombreCliente || "-"}</div>
                <div class="col-span-2"><span class="font-semibold">Carpeta:</span> ${reg.nombreEmpresa || "-"}</div>
                <div class="col-span-2"><span class="font-semibold">Archivo:</span> ${reg.archivo || "-"}</div>
                <div class="col-span-2"><span class="font-semibold">Observaciones:</span> ${reg.observaciones || "-"}</div>
            </div>
        `;

        modalDetalle.classList.remove("hidden");
        modalDetalle.classList.add("flex");
    }

    function cerrarDetalleRegistro() {
        modalDetalle.classList.add("hidden");
        modalDetalle.classList.remove("flex");
    }

    document.getElementById("btnCerrarDetalleRegistro").addEventListener("click", cerrarDetalleRegistro);
    document.getElementById("btnAceptarDetalleRegistro").addEventListener("click", cerrarDetalleRegistro);

    const tbody = document.getElementById("tablaReportesBody");
    const inputFecha = document.getElementById("fechaFiltro");
    const inputHoraDesde = document.getElementById("horaDesde");
    const inputHoraHasta = document.getElementById("horaHasta");
    const btnLimpiarHoras = document.getElementById("btnLimpiarHoras");
    const chkUnirCortes20 = document.getElementById("chkUnirCortesDia20");
    const wrapUnirCortes20 = document.getElementById("wrapUnirCortes20");
    const textoReglaCortes = document.getElementById("textoReglaCortes");
    const estadoMysql = document.getElementById("estadoCargaMysql");
    const btnExcel = document.getElementById("btnExportarExcel");
    const btnLimpiar = document.getElementById("btnLimpiarRegistros");
    const btnEditarSeleccionadas = document.getElementById("btnEditarSeleccionadas");
    const chkTodas = document.getElementById("chkSeleccionarTodas");

    if (!tbody || !inputFecha) return;

    const hoyPC = new Date();
    const yyyy = hoyPC.getFullYear();
    const mm = String(hoyPC.getMonth() + 1).padStart(2, '0');
    const dd = String(hoyPC.getDate()).padStart(2, '0');
    inputFecha.value = `${yyyy}-${mm}-${dd}`;

    let registrosCrudosMysql = [];
    let registrosMysql = [];
    const idsSeleccionados = new Set();

    function actualizarReglaCortesUI() {
        const cfg = exp.obtenerConfiguracionDia(inputFecha.value);

        if (chkUnirCortes20 && wrapUnirCortes20) {
            if (cfg.esPeriodoDia20AFinMes) {
                wrapUnirCortes20.classList.remove("opacity-50");
                chkUnirCortes20.disabled = false;
                chkUnirCortes20.checked = true;
            } else {
                chkUnirCortes20.checked = false;
                chkUnirCortes20.disabled = true;
                wrapUnirCortes20.classList.add("opacity-50");
            }
        }

        if (textoReglaCortes) {
            const detalle20 = cfg.esPeriodoDia20AFinMes
                ? " | Periodo Día 20 a fin de mes: se unen los cortes en el Excel."
                : " | Usa Desde / Hasta para buscar por rango de horas (mañana/tarde).";
            textoReglaCortes.textContent = `${cfg.nombreDia} (carpeta día ${cfg.diaCarpeta}) → ${cfg.cantidadCortes} cortes${detalle20}`;
        }
    }

    function enriquecerHorasRegistros() {
        let loteLocal = [];
        try { loteLocal = JSON.parse(localStorage.getItem("lote_reportes_pendientes")) || []; } catch {}

        registrosMysql = registrosCrudosMysql.map((r) => {
            const horaResuelta = exp.resolverHoraRegistro(r, loteLocal);
            return {
                ...r,
                horaRegistro: horaResuelta,
                horaMinutos: exp.convertirHoraAMinutos(horaResuelta)
            };
        });
    }

    function actualizarContadorSeleccionadas() {
        const spanCont = document.getElementById("contadorSeleccionadas");
        if (spanCont) spanCont.textContent = String(idsSeleccionados.size);
    }

    async function cargarRegistrosDesdeMysql() {
        const baseUrl = obtenerBaseUrl();
        if (estadoMysql) estadoMysql.textContent = "Consultando MySQL...";

        try {
            const resp = await fetch(`${baseUrl}/api/clientes`, { method: "GET" });
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status}`);
            }
            const data = await resp.json();
            const lista = Array.isArray(data)
                ? data
                : (Array.isArray(data.data) ? data.data : (Array.isArray(data.registros) ? data.registros : []));

            registrosCrudosMysql = lista.map((r) => ({
                id: extraerIdRegistro(r),
                fechaProceso: r.fechaProceso ?? r.fecha_proceso ?? "",
                fechaContrato: r.fechaContrato ?? r.fecha_contrato ?? "",
                nroDistribuidor: r.nroDistribuidor ?? r.distribuidor_id ?? r.distribuidor ?? "",
                nroContrato: r.nroContrato ?? r.no_folio ?? r.folio ?? "",
                nombreCliente: r.nombreCliente ?? r.cliente_id ?? r.cliente ?? "",
                observaciones: r.observaciones ?? r.obsHojas ?? "",
                nombreEmpresa: r.nombreEmpresa ?? r.nombre_empresa ?? "",
                codigoEmpresa: r.codigoEmpresa ?? r.codigo_empresa ?? "",
                areaEmpresa: r.areaEmpresa ?? r.area_empresa ?? "",
                archivo: r.archivo ?? "",
                driveUrl: r.driveUrl ?? r.drive_url ?? "",
                horaRegistro: r.horaRegistro ?? r.hora_registro ?? "",
                usuarioIndexo: r.usuarioIndexo ?? r.usuario_indexo ?? ""
            }));

            enriquecerHorasRegistros();

            if (estadoMysql) {
                estadoMysql.textContent = `MySQL conectado (${registrosMysql.length} registros)`;
                estadoMysql.className = "text-[11px] text-emerald-700 font-medium";
            }
        } catch (err) {
            console.error("Error cargando reportes desde MySQL:", err);
            registrosCrudosMysql = [];
            registrosMysql = [];
            if (estadoMysql) {
                estadoMysql.textContent = `Error al conectar con MySQL (${baseUrl})`;
                estadoMysql.className = "text-[11px] text-red-600 font-medium";
            }
        }
        renderizarTabla();
    }

    function obtenerRegistrosFiltradosPorFecha(opciones = {}) {
        const fechaSeleccionada = (inputFecha.value || "").trim();
        if (!fechaSeleccionada) return [];

        const minDesde = inputHoraDesde && inputHoraDesde.value
            ? exp.convertirHoraAMinutos(inputHoraDesde.value)
            : null;
        const minHasta = inputHoraHasta && inputHoraHasta.value
            ? exp.convertirHoraAMinutos(inputHoraHasta.value)
            : null;
        const tieneRangoManual = minDesde !== null || minHasta !== null;

        const baseDia = registrosMysql.filter((item) => {
            if (!item.fechaProceso) return false;
            const fechaReg = String(item.fechaProceso).trim();
            return fechaReg === fechaSeleccionada || fechaReg.includes(fechaSeleccionada) || fechaSeleccionada.includes(fechaReg);
        });

        if (tieneRangoManual) {
            const filtradosRango = baseDia.filter((item) => {
                if (typeof item.horaMinutos !== "number" || Number.isNaN(item.horaMinutos)) {
                    return false;
                }
                if (minDesde !== null && item.horaMinutos < minDesde) return false;
                if (minHasta !== null && item.horaMinutos > minHasta) return false;
                return true;
            });
            return exp.ordenarCronologicamente(filtradosRango);
        }

        if (opciones.paraExportacion && !(chkUnirCortes20 && chkUnirCortes20.checked)) {
            const cfgDia = exp.obtenerConfiguracionDia(fechaSeleccionada);
            const corteActual = exp.obtenerCorteActualVentana(cfgDia);
            const delCorteActual = baseDia.filter((item) => exp.clasificarCorteRegistro(item, cfgDia).orden === corteActual.orden);
            if (delCorteActual.length > 0) {
                return exp.ordenarCronologicamente(delCorteActual);
            }
        }

        return exp.ordenarCronologicamente(baseDia);
    }

    let colaEdicion = [];
    let indiceColaEdicion = 0;
    let registroEnEdicionIndividual = null;

    const modalEditar = document.getElementById("modalEditarReporte");
    const subtituloCola = document.getElementById("subtituloColaEdicion");
    const btnSubmitEditar = document.getElementById("btnSubmitEditarReporte");

    function cargarFormularioConRegistro(item, textoCola = "", esUltimoDeCola = true) {
        registroEnEdicionIndividual = item;
        const idResuelto = extraerIdRegistro(item);
        document.getElementById("editIdMysql").value = idResuelto !== null ? String(idResuelto) : "";
        document.getElementById("editRepFechaProceso").value = item.fechaProceso || "";
        document.getElementById("editRepFechaContrato").value = item.fechaContrato || "";
        document.getElementById("editRepDistribuidor").value = item.nroDistribuidor || "";
        document.getElementById("editRepFolio").value = item.nroContrato || "";
        document.getElementById("editRepCliente").value = item.nombreCliente || "";
        document.getElementById("editRepObservaciones").value = item.observaciones || "";

        if (textoCola) {
            subtituloCola.textContent = textoCola;
            subtituloCola.classList.remove("hidden");
            btnSubmitEditar.textContent = esUltimoDeCola ? "Guardar y finalizar" : "Guardar y siguiente";
        } else {
            subtituloCola.textContent = "";
            subtituloCola.classList.add("hidden");
            btnSubmitEditar.textContent = "Guardar Cambios";
        }

        modalEditar.classList.remove("hidden");
        modalEditar.classList.add("flex");
    }

    function abrirModalEditarIndividual(item) {
        if (!puedeGestionarFilas || !item) return;
        colaEdicion = [];
        indiceColaEdicion = 0;
        cargarFormularioConRegistro(item, "", true);
    }

    function iniciarEdicionSecuencial(filas) {
        if (!puedeGestionarFilas || !Array.isArray(filas) || filas.length === 0) return;
        colaEdicion = [...filas];
        indiceColaEdicion = 0;
        const actual = colaEdicion[0];
        const idActual = extraerIdRegistro(actual);
        cargarFormularioConRegistro(
            actual,
            `Editando fila 1 de ${colaEdicion.length} (ID MySQL: ${idActual ?? "sin ID"})`,
            colaEdicion.length === 1
        );
    }

    function cerrarModalEditar() {
        colaEdicion = [];
        indiceColaEdicion = 0;
        registroEnEdicionIndividual = null;
        modalEditar.classList.add("hidden");
        modalEditar.classList.remove("flex");
    }

    document.getElementById("btnCerrarEditarReporte").addEventListener("click", cerrarModalEditar);
    document.getElementById("btnCancelarEditarReporte").addEventListener("click", cerrarModalEditar);

    document.getElementById("formEditarReporte").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!puedeGestionarFilas) return;

        const base = registroEnEdicionIndividual || {};
        const idInput = document.getElementById("editIdMysql")?.value;
        const idMysql = extraerIdRegistro(base) ?? (idInput && String(idInput).trim() !== "" ? idInput : null);
        if (idMysql === null) {
            alert("⚠ Este registro no tiene ID en MySQL para actualizar.");
            return;
        }

        const nuevoFolio = document.getElementById("editRepFolio").value.trim();
        const nuevoCliente = document.getElementById("editRepCliente").value.trim();
        const nuevoDist = document.getElementById("editRepDistribuidor").value.trim();
        const nuevoObs = document.getElementById("editRepObservaciones").value.trim();
        const nuevoArchivo = (nuevoFolio && nuevoCliente)
            ? `${nuevoFolio}_${nuevoCliente}.pdf`
            : (base.archivo || "");

        const payload = {
            ...base,
            id: idMysql,
            fechaProceso: document.getElementById("editRepFechaProceso").value.trim(),
            fechaContrato: document.getElementById("editRepFechaContrato").value.trim(),
            nroDistribuidor: nuevoDist,
            nroContrato: nuevoFolio,
            nombreCliente: nuevoCliente,
            observaciones: nuevoObs,
            archivo: nuevoArchivo
        };

        const baseUrl = obtenerBaseUrl();
        try {
            const resp = await fetch(`${baseUrl}/api/clientes/${idMysql}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json; charset=UTF-8" },
                body: JSON.stringify(payload)
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || data.status === "error") {
                alert(`⚠ No se pudo guardar en MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                return;
            }
        } catch (err) {
            console.error("Error al actualizar en MySQL:", err);
            alert("⚠ Error de conexión al guardar los cambios en MySQL.");
            return;
        }

        if (colaEdicion.length > 0 && indiceColaEdicion + 1 < colaEdicion.length) {
            indiceColaEdicion++;
            const siguiente = colaEdicion[indiceColaEdicion];
            const idSiguiente = extraerIdRegistro(siguiente);
            cargarFormularioConRegistro(
                siguiente,
                `Editando fila ${indiceColaEdicion + 1} de ${colaEdicion.length} (ID MySQL: ${idSiguiente ?? "sin ID"})`,
                indiceColaEdicion + 1 === colaEdicion.length
            );
        } else {
            cerrarModalEditar();
            await cargarRegistrosDesdeMysql();
            alert("✔ Cambios guardados en MySQL.");
        }
    });

    btnEditarSeleccionadas.addEventListener("click", () => {
        if (!puedeGestionarFilas) return;
        const filtrados = obtenerRegistrosFiltradosPorFecha();
        const seleccionadas = filtrados.filter((r, i) => idsSeleccionados.has(String(extraerIdRegistro(r) ?? `idx_${i}`)));
        if (seleccionadas.length === 0) {
            alert("⚠ Señala primero una o más filas en la tabla para editarlas.");
            return;
        }
        iniciarEdicionSecuencial(seleccionadas);
    });

    function renderizarTabla() {
        const registrosFecha = obtenerRegistrosFiltradosPorFecha();
        const colsBase = 9 + (puedeGestionarFilas ? 1 : 0);
        tbody.innerHTML = "";

        if (chkTodas) {
            chkTodas.checked = false;
        }

        if (registrosFecha.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="${colsBase}" class="p-4 text-center text-gray-500">No hay contratos indexados en MySQL para la fecha y rango de horas seleccionados.</td>
                </tr>
            `;
            actualizarContadorSeleccionadas();
            return;
        }

        registrosFecha.forEach((item, idx) => {
            const idFila = extraerIdRegistro(item);
            const claveFila = String(idFila ?? `idx_${idx}`);
            const fila = document.createElement("tr");
            fila.className = "border-b border-gray-200 hover:bg-gray-50 text-center";

            const folioStr = item.nroContrato || "";
            const clienteStr = item.nombreCliente || "";
            const distribuidorStr = item.nroDistribuidor || "";
            const observacionesStr = item.observaciones || "";
            const archivoTexto = item.archivo || (folioStr ? `${folioStr}_${clienteStr}.pdf` : clienteStr);

            if (puedeGestionarFilas) {
                const tdSel = document.createElement("td");
                tdSel.className = "p-2 border-r text-center";
                const chk = document.createElement("input");
                chk.type = "checkbox";
                chk.className = "cursor-pointer";
                chk.checked = idsSeleccionados.has(claveFila);
                chk.addEventListener("change", () => {
                    if (chk.checked) idsSeleccionados.add(claveFila);
                    else idsSeleccionados.delete(claveFila);
                    actualizarContadorSeleccionadas();
                });
                tdSel.appendChild(chk);
                fila.appendChild(tdSel);
            }

            fila.innerHTML += `
                <td class="p-2 border-r">${item.fechaProceso || ""}</td>
                <td class="p-2 border-r">${item.fechaContrato || ""}</td>
                <td class="p-2 border-r">${distribuidorStr}</td>
                <td class="p-2 border-r">${folioStr}</td>
                <td class="p-2 border-r">${clienteStr}</td>
                <td class="p-2 border-r">${observacionesStr}</td>
                <td class="p-2 border-r">${item.nombreEmpresa || ""}</td>
                <td class="p-2 border-r">${archivoTexto}</td>
            `;

            const tdAcc = document.createElement("td");
            tdAcc.className = "p-1.5 text-center whitespace-nowrap";

            const btnDet = document.createElement("button");
            btnDet.type = "button";
            btnDet.textContent = "Detalle";
            btnDet.className = "px-2 py-0.5 bg-slate-700 text-white rounded text-[10px] hover:bg-slate-600 cursor-pointer";
            btnDet.addEventListener("click", () => abrirDetalleRegistro(item));
            tdAcc.appendChild(btnDet);

            if (puedeGestionarFilas) {
                const btnEdit = document.createElement("button");
                btnEdit.type = "button";
                btnEdit.textContent = "Editar";
                btnEdit.className = "px-2 py-0.5 bg-indigo-600 text-white rounded text-[10px] ml-1 mr-1 hover:bg-indigo-500 cursor-pointer";
                btnEdit.addEventListener("click", () => abrirModalEditarIndividual(item));

                const btnDel = document.createElement("button");
                btnDel.type = "button";
                btnDel.textContent = "Borrar fila";
                btnDel.className = "px-2 py-0.5 bg-red-600 text-white rounded text-[10px] hover:bg-red-500 cursor-pointer";
                btnDel.addEventListener("click", async () => {
                    if (idFila === null) {
                        alert("⚠ Esta fila no tiene ID en MySQL.");
                        return;
                    }
                    if (!confirm(`¿Borrar la fila del contrato "${folioStr || clienteStr || idFila}" de MySQL?`)) return;

                    const baseUrl = obtenerBaseUrl();
                    try {
                        const resp = await fetch(`${baseUrl}/api/clientes/${idFila}`, {
                            method: "DELETE"
                        });
                        const data = await resp.json().catch(() => ({}));
                        if (!resp.ok || data.status === "error") {
                            alert(`⚠ No se pudo borrar de MySQL: ${data.mensaje || `HTTP ${resp.status}`}`);
                            return;
                        }
                    } catch (err) {
                        console.error("Error al borrar fila en MySQL:", err);
                        alert("⚠ Error de conexión al borrar la fila en MySQL.");
                        return;
                    }

                    idsSeleccionados.delete(claveFila);
                    const eventos = JSON.parse(localStorage.getItem("eventos_borrado_reportes") || "[]");
                    eventos.push({ usuarioBorro: nombreMostrar, cantidad: 1 });
                    localStorage.setItem("eventos_borrado_reportes", JSON.stringify(eventos));
                    guardarHistorialReporte("fila", `Reporte fila ${folioStr || ""} (${clienteStr || ""})`, item);
                    await cargarRegistrosDesdeMysql();
                    alert("✔ Fila eliminada de MySQL y registrada en el historial.");
                });

                tdAcc.appendChild(btnEdit);
                tdAcc.appendChild(btnDel);
            }

            fila.appendChild(tdAcc);
            tbody.appendChild(fila);
        });

        actualizarContadorSeleccionadas();
    }

    if (chkTodas) {
        chkTodas.addEventListener("change", () => {
            const filtrados = obtenerRegistrosFiltradosPorFecha();
            if (chkTodas.checked) {
                filtrados.forEach((item, i) => idsSeleccionados.add(String(extraerIdRegistro(item) ?? `idx_${i}`)));
            } else {
                filtrados.forEach((item, i) => idsSeleccionados.delete(String(extraerIdRegistro(item) ?? `idx_${i}`)));
            }
            renderizarTabla();
        });
    }

    actualizarReglaCortesUI();
    await cargarRegistrosDesdeMysql();

    inputFecha.addEventListener("change", () => {
        idsSeleccionados.clear();
        actualizarReglaCortesUI();
        enriquecerHorasRegistros();
        renderizarTabla();
    });

    if (inputHoraDesde) {
        inputHoraDesde.addEventListener("input", () => {
            idsSeleccionados.clear();
            renderizarTabla();
        });
    }

    if (inputHoraHasta) {
        inputHoraHasta.addEventListener("input", () => {
            idsSeleccionados.clear();
            renderizarTabla();
        });
    }

    if (btnLimpiarHoras) {
        btnLimpiarHoras.addEventListener("click", () => {
            if (inputHoraDesde) inputHoraDesde.value = "";
            if (inputHoraHasta) inputHoraHasta.value = "";
            idsSeleccionados.clear();
            renderizarTabla();
        });
    }

    if (chkUnirCortes20) {
        chkUnirCortes20.addEventListener("change", () => {
            idsSeleccionados.clear();
            renderizarTabla();
        });
    }

    if (btnExcel) {
        btnExcel.addEventListener("click", async () => {
            const desdeStr = inputHoraDesde && inputHoraDesde.value ? inputHoraDesde.value : "";
            const hastaStr = inputHoraHasta && inputHoraHasta.value ? inputHoraHasta.value : "";
            const tieneRangoManual = Boolean(desdeStr || hastaStr);

            const registrosFecha = obtenerRegistrosFiltradosPorFecha({ paraExportacion: !tieneRangoManual });

            if (registrosFecha.length === 0) {
                alert("⚠ No hay registros indexados en MySQL para la fecha y rango de horas seleccionados.");
                return;
            }

            const fechaSel = inputFecha.value;
            const cfg = exp.obtenerConfiguracionDia(fechaSel);
            const unirCortes = Boolean(chkUnirCortes20 && chkUnirCortes20.checked);

            let etiquetaRango = "CORTE_ACTUAL";
            if (unirCortes) {
                etiquetaRango = "CORTES_UNIDOS";
            } else if (tieneRangoManual) {
                etiquetaRango = `hora_${desdeStr || "inicio"}_a_${hastaStr || "fin"}`.replace(/[^a-zA-Z0-9_-]+/g, "_");
            }

            const sufijo20 = cfg.esPeriodoDia20AFinMes ? "_cierre_20_fin_mes" : "";
            const nombreDinamico = `reporte_diario_${fechaSel}_${etiquetaRango}${sufijo20}`;
            const tablaHtml = exp.construirHtmlExcel(registrosFecha);

            await exp.exportarPaqueteOrganizado(
                registrosFecha,
                cfg,
                nombreDinamico,
                tablaHtml,
                tieneRangoManual,
                unirCortes
            );
        });
    }

    if (btnLimpiar) {
        btnLimpiar.addEventListener("click", async () => {
            if (!esAdmin) {
                alert("⚠ Acción restringida: solo el administrador puede limpiar los registros.");
                return;
            }
            if (registrosMysql.length === 0) {
                alert("No hay registros en MySQL para limpiar.");
                return;
            }
            if (!confirm(`⚠ ¿Seguro que deseas borrar TODOS los registros (${registrosMysql.length}) de MySQL? Quedarán respaldados en el Historial de Borrados.`)) {
                return;
            }

            const baseUrl = obtenerBaseUrl();
            try {
                for (const item of registrosMysql) {
                    const idItem = extraerIdRegistro(item);
                    if (idItem !== null) {
                        await fetch(`${baseUrl}/api/clientes/${idItem}`, { method: "DELETE" });
                    }
                }
            } catch (err) {
                console.error("Error limpiando registros en MySQL:", err);
                alert("⚠ Ocurrió un error al eliminar todos los registros en MySQL.");
            }

            const totalBorrados = registrosMysql.length;
            const eventos = JSON.parse(localStorage.getItem("eventos_borrado_reportes") || "[]");
            eventos.push({ usuarioBorro: nombreMostrar, cantidad: totalBorrados });
            localStorage.setItem("eventos_borrado_reportes", JSON.stringify(eventos));
            guardarHistorialReporte("tabla", `Limpieza total de registros indexados (${totalBorrados} contratos)`, registrosMysql);
            idsSeleccionados.clear();
            await cargarRegistrosDesdeMysql();
            alert("✔ ¡Registros eliminados de MySQL y respaldados en el historial!");
        });
    }

    const modalHist = document.getElementById("modalHistorialReporte");

    async function restaurarRegistroHistorial(idHistorial) {
        if (!puedeGestionarFilas) return;
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_REPORTES) || "[]");
        const entrada = hist.find((h) => String(h.id) === String(idHistorial));
        if (!entrada || !entrada.datos) {
            alert("⚠ No se encontraron los datos del registro para restaurar.");
            return;
        }

        const listaArestaurar = entrada.tipo === "tabla" && Array.isArray(entrada.datos)
            ? entrada.datos
            : [entrada.datos];

        const baseUrl = obtenerBaseUrl();
        try {
            for (const reg of listaArestaurar) {
                const payload = {
                    nroContrato: reg.nroContrato || "",
                    fechaProceso: reg.fechaProceso || "",
                    fechaContrato: reg.fechaContrato || "",
                    nroDistribuidor: reg.nroDistribuidor || "",
                    nombreCliente: reg.nombreCliente || "",
                    observaciones: reg.observaciones || "",
                    nombreEmpresa: reg.nombreEmpresa || "",
                    codigoEmpresa: reg.codigoEmpresa || "",
                    areaEmpresa: reg.areaEmpresa || "",
                    archivo: reg.archivo || "",
                    driveUrl: reg.driveUrl || "",
                    usuarioIndexo: reg.usuarioIndexo || ""
                };

                const resp = await fetch(`${baseUrl}/api/clientes`, {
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
            console.error("Error al restaurar registro en MySQL:", err);
            alert("⚠ Error de conexión al restaurar el registro en MySQL.");
            return;
        }

        const nuevoHist = hist.filter((h) => String(h.id) !== String(idHistorial));
        localStorage.setItem(CLAVE_HISTORIAL_REPORTES, JSON.stringify(nuevoHist));
        renderHistorialReporte();
        await cargarRegistrosDesdeMysql();
        alert("✔ Registro restaurado en MySQL.");
    }

    function renderHistorialReporte() {
        const cont = document.getElementById("listaHistorialReporte");
        const hist = JSON.parse(localStorage.getItem(CLAVE_HISTORIAL_REPORTES) || "[]");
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
                    class="btn-restaurar-hist px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold hover:bg-emerald-500 cursor-pointer shrink-0">
                    Restaurar
                </button>
            </div>
        `).join("");

        cont.querySelectorAll(".btn-restaurar-hist").forEach((btn) => {
            btn.addEventListener("click", () => {
                restaurarRegistroHistorial(btn.getAttribute("data-restaurar-id"));
            });
        });
    }

    document.getElementById("btnHistorialReporte").addEventListener("click", () => {
        if (!puedeGestionarFilas) return;
        renderHistorialReporte();
        modalHist.classList.remove("hidden");
        modalHist.classList.add("flex");
    });

    document.getElementById("btnCerrarHistorialReporte").addEventListener("click", () => {
        modalHist.classList.add("hidden");
        modalHist.classList.remove("flex");
    });
});