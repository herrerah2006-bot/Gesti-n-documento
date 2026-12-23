document.addEventListener("DOMContentLoaded", async () => {
    const exp = window.ReportesExportacion;
    const { extraerIdRegistro, extraerIdUnicoFila, listarClientes, eliminarCliente } = window.ReportesApi;
    const {
        buscarRespaldoLocalPorFila,
        buscarIdEnSiPorFila,
        guardarHistorial,
        emitirEventoBorradoFila,
        emitirEventoLimpiezaTotal,
        sincronizarConteoConIndexamiento
    } = window.ReportesRespaldos;
    const { abrirDetalle, abrirEdicionIndividual, iniciarEdicionSecuencial, inicializarEventosModales } = window.ReportesModales;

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

    const hoy = new Date();
    inputFecha.value = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;

    let registrosCrudosMysql = [];
    let registrosMysql = [];
    const idsSeleccionados = new Set();

    let sesionActiva = null;
    let rol = "lector";
    let esAdmin = false;
    let puedeGestionarFilas = false;
    let nombreMostrar = "";
    let modalesInicializados = false;
    let refrescoEnCurso = null;
    let emitiendoEventoInterno = false;

    function obtenerSesionSegura() {
        const seg = window.SeguridadCentral || window.seguridadCentral;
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

    function aplicarEstadoPermisos() {
        sesionActiva = obtenerSesionSegura();
        const rolDetectado = String(sesionActiva?.rol || sesionActiva?.role || "").trim().toLowerCase();
        rol = ["administrador", "usuario", "lector"].includes(rolDetectado) ? rolDetectado : "lector";
        esAdmin = rol === "administrador";
        puedeGestionarFilas = rol === "administrador" || rol === "usuario";
        nombreMostrar = String(
            sesionActiva?.usuario || sesionActiva?.user || sesionActiva?.nombre || ""
        ).trim();

        const elUsuario = document.getElementById("headerUsuarioTexto");
        const elBadge = document.getElementById("headerRolBadge");
        const elAvatar = document.getElementById("headerInicialAvatar");
        const aviso = document.getElementById("avisoRolReporte");
        const btnEditarSel = document.getElementById("btnEditarSeleccionadas");
        const btnHistorial = document.getElementById("btnHistorialReporte");
        const thSeleccion = document.getElementById("thSeleccionReporte");
        const btnLimpiarReg = document.getElementById("btnLimpiarRegistros");

        if (elUsuario) elUsuario.textContent = nombreMostrar;
        if (elBadge) elBadge.textContent = rol;
        if (elAvatar) elAvatar.textContent = nombreMostrar ? nombreMostrar.charAt(0).toUpperCase() : "";

        if (aviso) {
            if (puedeGestionarFilas) {
                aviso.textContent = `Modo ${esAdmin ? "Administrador" : "Usuario"}: buscador manual de horas (Desde/Hasta), unión día 20 a fin de mes, edición, borrado e historial.`;
                aviso.className = esAdmin ? "text-amber-700 font-medium" : "text-indigo-700 font-medium";
            } else {
                aviso.textContent = "Modo Lector: solo consulta y exportación.";
                aviso.className = "text-slate-600 font-medium";
            }
        }

        btnEditarSel?.classList.toggle("hidden", !puedeGestionarFilas);
        btnHistorial?.classList.toggle("hidden", !puedeGestionarFilas);
        thSeleccion?.classList.toggle("hidden", !puedeGestionarFilas);
        btnLimpiarReg?.classList.toggle("hidden", !esAdmin);

        if (btnExcel) {
            btnExcel.classList.toggle("opacity-50", !puedeGestionarFilas);
            btnExcel.classList.toggle("cursor-not-allowed", !puedeGestionarFilas);
            btnExcel.title = puedeGestionarFilas
                ? "Generar Excel Reporte Diario"
                : "Solo disponible para roles Usuario y Administrador";
        }
    }

    const segInstancia = window.SeguridadCentral || window.seguridadCentral;
    if (segInstancia && typeof segInstancia.esperarSesion === "function") {
        await segInstancia.esperarSesion();
    }
    aplicarEstadoPermisos();

    function registrarBorrado24h(registro, tipo = "fila") {
        if (typeof window.guardarEnHistorialBorrado === "function") {
            const ahora = Date.now();
            window.guardarEnHistorialBorrado({
                id: ahora + Math.random(),
                fecha: new Date(ahora).toISOString(),
                datos: {
                    tipo,
                    usuario: nombreMostrar,
                    rol,
                    registro
                }
            });
        }
        if (typeof window.renderizarHistorialBorrado === "function") {
            window.renderizarHistorialBorrado("listaHistorialReporte");
        }
    }

    function refrescarHistorial24h() {
        if (typeof window.purgarHistorialCada24Horas === "function") {
            window.purgarHistorialCada24Horas();
        }
        if (typeof window.renderizarHistorialBorrado === "function") {
            window.renderizarHistorialBorrado("listaHistorialReporte");
        }
    }

    function notificarCambioAControlTiempos(listaActual = registrosMysql) {
        try {
            window.__CONTRATOS_INDEXADOS__ = Array.isArray(listaActual) ? listaActual : [];
            emitiendoEventoInterno = true;
            window.dispatchEvent(new CustomEvent("reportes_actualizados", {
                detail: { registros: window.__CONTRATOS_INDEXADOS__, origenInterno: true }
            }));
        } finally {
            emitiendoEventoInterno = false;
        }
    }

    const escaparCelda = (v) => String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    function formatearHoraLocal(valor) {
        if (!valor) return "";
        const str = String(valor).trim();
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) return str;

        const matchSql = str.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/);
        if (matchSql && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(str)) {
            return matchSql[1];
        }

        const fecha = new Date(str);
        if (Number.isNaN(fecha.getTime())) return "";
        return fecha.toLocaleTimeString("es-EC", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false
        });
    }

    function resolverUrlPdfFila(item) {
        if (!item) return "";
        if (item.pdfDataUrl) return item.pdfDataUrl;
        if (item.pdfUrl) return item.pdfUrl;
        if (item.driveUrl && item.driveUrl !== "***") return item.driveUrl;
        const idVal = extraerIdRegistro(item) ?? item.id;
        if (idVal !== null && idVal !== undefined && String(idVal).trim() !== "") {
            return `/api/reportes/${encodeURIComponent(idVal)}/pdf`;
        }
        return "";
    }

    function normalizarRegistroMysql(r, matchLocal) {
        const idResuelto = extraerIdRegistro(r);
        const horaBackend =
            r.horaRegistro ??
            r.hora_registro ??
            r.horaIndexacion ??
            r.hora_indexacion ??
            r.fechaCreacion ??
            r.fecha_creacion ??
            r.createdAt ??
            r.created_at ??
            "";
        const pdfUrlResuelto =
            r.pdfUrl ??
            r.pdf_url ??
            r.urlPdf ??
            r.url_pdf ??
            r.archivoUrl ??
            r.archivo_url ??
            matchLocal?.pdfUrl ??
            "";
        const pdfDataUrlResuelto =
            r.pdfDataUrl ??
            r.pdf_data_url ??
            r.pdfBase64 ??
            r.pdf_base64 ??
            matchLocal?.pdfDataUrl ??
            "";
        const driveUrlResuelto = r.driveUrl ?? r.drive_url ?? matchLocal?.driveUrl ?? "";

        const base = {
            id: idResuelto,
            idUnicoFila: extraerIdUnicoFila(r) || extraerIdUnicoFila(matchLocal) || buscarIdEnSiPorFila(r),
            fechaProceso: r.fechaProceso ?? r.fecha_proceso ?? "",
            fechaContrato: r.fechaContrato ?? r.fecha_contrato ?? "",
            nroDistribuidor: r.nroDistribuidor ?? r.distribuidor_id ?? r.distribuidor ?? "",
            nroContrato: r.nroContrato ?? r.no_folio ?? r.folio ?? "",
            nombreCliente: r.nombreCliente ?? r.cliente_id ?? r.cliente ?? "",
            observaciones: r.observaciones ?? r.obsHojas ?? "",
            nombreEmpresa: r.nombreEmpresa ?? r.nombre_empresa ?? "",
            codigoEmpresa: r.codigoEmpresa ?? r.codigo_empresa ?? "",
            areaEmpresa: r.areaEmpresa ?? r.area_empresa ?? "",
            archivo: r.archivo ?? matchLocal?.archivo ?? "",
            carpeta: r.carpeta ?? matchLocal?.carpeta ?? "",
            pdfUrl: pdfUrlResuelto,
            pdfDataUrl: pdfDataUrlResuelto,
            driveUrl: driveUrlResuelto,
            horaRegistro: formatearHoraLocal(horaBackend) || formatearHoraLocal(matchLocal?.horaRegistro) || "",
            usuarioIndexo: r.usuarioIndexo ?? r.usuario_indexo ?? matchLocal?.usuarioIndexo ?? ""
        };

        base.pdfUrl = base.pdfUrl || resolverUrlPdfFila(base);
        return base;
    }

    function construirHtmlExcelReferencia(registros) {
        const filasHtml = (Array.isArray(registros) ? registros : []).map((r) => `
            <tr>
                <td>${escaparCelda(r.fechaProceso ?? r.fecha_proceso ?? "")}</td>
                <td>${escaparCelda(r.fechaContrato ?? r.fecha_contrato ?? "")}</td>
                <td>${escaparCelda(r.nroDistribuidor ?? r.distribuidor_id ?? r.distribuidor ?? "")}</td>
                <td>${escaparCelda(r.nroContrato ?? r.no_folio ?? r.folio ?? "")}</td>
                <td>${escaparCelda(r.nombreCliente ?? r.cliente_id ?? r.cliente ?? "")}</td>
                <td>${escaparCelda(r.observaciones ?? r.obsHojas ?? "")}</td>
                <td>${escaparCelda(r.carpeta ?? "")}</td>
                <td>${escaparCelda(r.archivo ?? r.nombreArchivo ?? "")}</td>
            </tr>
        `).join("");

        return `
            <table border="1" style="border-collapse: collapse;">
                <thead>
                    <tr>
                        <th>Fecha de Proceso</th>
                        <th>Fecha de Contrato</th>
                        <th>No. de Distribuidor</th>
                        <th>No. de Contrato</th>
                        <th>Cliente</th>
                        <th>Observaciones</th>
                        <th>Carpeta</th>
                        <th>Archivo</th>
                    </tr>
                </thead>
                <tbody>${filasHtml}</tbody>
            </table>
        `;
    }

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
        const loteLocal = Array.isArray(window.__LOTE_REPORTES_PENDIENTES__)
            ? window.__LOTE_REPORTES_PENDIENTES__
            : [];
        registrosMysql = registrosCrudosMysql.map((r) => {
            const horaResuelta =
                formatearHoraLocal(r.horaRegistro) ||
                formatearHoraLocal(exp.resolverHoraRegistro(r, loteLocal)) ||
                "";
            return {
                ...r,
                horaRegistro: horaResuelta,
                horaMinutos: horaResuelta ? exp.convertirHoraAMinutos(horaResuelta) : null
            };
        });
    }

    function actualizarContadorSeleccionadas() {
        const spanCont = document.getElementById("contadorSeleccionadas");
        if (spanCont) spanCont.textContent = String(idsSeleccionados.size);
    }

    async function cargarRegistrosDesdeMysql() {
        if (estadoMysql) estadoMysql.textContent = "Consultando MySQL...";
        try {
            const lista = await listarClientes();
            const horasPrevias = new Map();
            registrosCrudosMysql.forEach((prev) => {
                const key = String(extraerIdRegistro(prev) ?? prev.idUnicoFila ?? prev.archivo ?? "");
                if (key && prev.horaRegistro) horasPrevias.set(key, prev.horaRegistro);
            });

            registrosCrudosMysql = lista.map((r) => {
                const normalizado = normalizarRegistroMysql(r, buscarRespaldoLocalPorFila(r));
                const key = String(extraerIdRegistro(normalizado) ?? normalizado.idUnicoFila ?? normalizado.archivo ?? "");
                if (!normalizado.horaRegistro && key && horasPrevias.has(key)) {
                    normalizado.horaRegistro = horasPrevias.get(key);
                }
                return normalizado;
            });

            enriquecerHorasRegistros();
            sincronizarConteoConIndexamiento(registrosMysql, nombreMostrar);
            notificarCambioAControlTiempos(registrosMysql);
            if (estadoMysql) {
                estadoMysql.textContent = `MySQL conectado (${registrosMysql.length} registros)`;
                estadoMysql.className = "text-[11px] text-emerald-700 font-medium";
            }
        } catch (err) {
            console.error("Error cargando reportes desde MySQL:", err);
            registrosCrudosMysql = [];
            registrosMysql = [];
            sincronizarConteoConIndexamiento([], nombreMostrar);
            if (estadoMysql) {
                estadoMysql.textContent = "Error al conectar con MySQL";
                estadoMysql.className = "text-[11px] text-red-600 font-medium";
            }
        }
        renderizarTabla();
    }

    function programarRecargaInmediata(payloadSync = null) {
        if (payloadSync && typeof payloadSync === "object") {
            const candidato = normalizarRegistroMysql(payloadSync, buscarRespaldoLocalPorFila(payloadSync));
            const idx = registrosCrudosMysql.findIndex((item) => {
                const idA = extraerIdRegistro(item);
                const idB = extraerIdRegistro(candidato);
                return (idA !== null && idB !== null && String(idA) === String(idB)) ||
                    Boolean(candidato.archivo && item.archivo && item.archivo === candidato.archivo);
            });
            if (idx !== -1) {
                registrosCrudosMysql[idx] = normalizarRegistroMysql(
                    { ...registrosCrudosMysql[idx], ...candidato },
                    registrosCrudosMysql[idx]
                );
            } else if (candidato.id !== null || candidato.archivo) {
                registrosCrudosMysql.unshift(candidato);
            }
            enriquecerHorasRegistros();
            renderizarTabla();
        }

        if (refrescoEnCurso) return refrescoEnCurso;
        refrescoEnCurso = cargarRegistrosDesdeMysql().finally(() => {
            refrescoEnCurso = null;
        });
        return refrescoEnCurso;
    }

    function abrirFilaConPdfYDatos(item) {
        const pdfSrc = resolverUrlPdfFila(item);
        const payload = {
            ...item,
            pdfUrl: item.pdfUrl || pdfSrc
        };

        if (typeof window.abrirVisorPdfConRegistro === "function" && pdfSrc) {
            window.abrirVisorPdfConRegistro(payload, pdfSrc);
            return;
        }

        abrirEdicionIndividual(payload, puedeGestionarFilas);
    }

    function obtenerRegistrosFiltradosPorFecha(opciones = {}) {
        const fechaSeleccionada = (inputFecha.value || "").trim();
        if (!fechaSeleccionada) return [];

        const minDesde = inputHoraDesde?.value ? exp.convertirHoraAMinutos(inputHoraDesde.value) : null;
        const minHasta = inputHoraHasta?.value ? exp.convertirHoraAMinutos(inputHoraHasta.value) : null;
        const tieneRangoManual = minDesde !== null || minHasta !== null;

        const baseDia = registrosMysql.filter((item) => {
            if (!item.fechaProceso) return false;
            const fechaReg = String(item.fechaProceso).trim();
            return fechaReg === fechaSeleccionada || fechaReg.includes(fechaSeleccionada) || fechaSeleccionada.includes(fechaReg);
        });

        if (tieneRangoManual) {
            return exp.ordenarCronologicamente(baseDia.filter((item) => {
                if (typeof item.horaMinutos !== "number" || Number.isNaN(item.horaMinutos)) return false;
                if (minDesde !== null && item.horaMinutos < minDesde) return false;
                if (minHasta !== null && item.horaMinutos > minHasta) return false;
                return true;
            }));
        }

        if (opciones.paraExportacion && !(chkUnirCortes20 && chkUnirCortes20.checked)) {
            const cfgDia = exp.obtenerConfiguracionDia(fechaSeleccionada);
            const corteActual = exp.obtenerCorteActualVentana(cfgDia);
            const delCorte = baseDia.filter((item) => exp.clasificarCorteRegistro(item, cfgDia).orden === corteActual.orden);
            if (delCorte.length > 0) return exp.ordenarCronologicamente(delCorte);
        }

        return exp.ordenarCronologicamente(baseDia);
    }

    function sincronizarRegistroDesdeDetalle(regForzado) {
        const idx = registrosCrudosMysql.findIndex((item) => {
            const idA = extraerIdRegistro(item);
            const idB = extraerIdRegistro(regForzado);
            return (idA !== null && idB !== null && String(idA) === String(idB)) ||
                Boolean(regForzado.archivo && item.archivo && item.archivo === regForzado.archivo);
        });
        if (idx !== -1) {
            registrosCrudosMysql[idx] = {
                ...registrosCrudosMysql[idx],
                idUnicoFila: extraerIdUnicoFila(regForzado) || registrosCrudosMysql[idx].idUnicoFila,
                nombreEmpresa: regForzado.nombreEmpresa ?? registrosCrudosMysql[idx].nombreEmpresa,
                codigoEmpresa: regForzado.codigoEmpresa ?? registrosCrudosMysql[idx].codigoEmpresa,
                areaEmpresa: regForzado.areaEmpresa ?? registrosCrudosMysql[idx].areaEmpresa,
                pdfUrl: regForzado.pdfUrl ?? registrosCrudosMysql[idx].pdfUrl,
                pdfDataUrl: regForzado.pdfDataUrl ?? registrosCrudosMysql[idx].pdfDataUrl,
                horaRegistro: formatearHoraLocal(regForzado.horaRegistro) || registrosCrudosMysql[idx].horaRegistro
            };
            enriquecerHorasRegistros();
            sincronizarConteoConIndexamiento(registrosMysql, nombreMostrar);
            notificarCambioAControlTiempos(registrosMysql);
            renderizarTabla();
        }
    }

    function crearCeldaAcciones(item, idFila, claveFila, folioStr, clienteStr) {
        const tdAcc = document.createElement("td");
        tdAcc.className = "p-1.5 text-center whitespace-nowrap";

        const btnDet = document.createElement("button");
        btnDet.type = "button";
        btnDet.textContent = "Detalle";
        btnDet.className = "px-2 py-0.5 bg-slate-700 text-white rounded text-[10px] hover:bg-slate-600 cursor-pointer";
        btnDet.addEventListener("click", () => abrirDetalle(item, sincronizarRegistroDesdeDetalle));
        tdAcc.appendChild(btnDet);

        if (!puedeGestionarFilas) return tdAcc;

        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.textContent = "Editar";
        btnEdit.className = "px-2 py-0.5 bg-indigo-600 text-white rounded text-[10px] ml-1 mr-1 hover:bg-indigo-500 cursor-pointer";
        btnEdit.addEventListener("click", () => abrirEdicionIndividual(item, puedeGestionarFilas));

        tdAcc.appendChild(btnEdit);

        if (esAdmin) {
            const btnDel = document.createElement("button");
            btnDel.type = "button";
            btnDel.textContent = "Borrar fila";
            btnDel.className = "px-2 py-0.5 bg-red-600 text-white rounded text-[10px] hover:bg-red-500 cursor-pointer";
            btnDel.addEventListener("click", async () => {
                if (idFila === null) return alert("⚠ Esta fila no tiene ID en MySQL.");
                if (!confirm(`¿Borrar la fila del contrato "${folioStr || clienteStr || idFila}" de MySQL?`)) return;
                try {
                    await eliminarCliente(idFila);
                } catch (err) {
                    console.error("Error al borrar fila en MySQL:", err);
                    return alert(`⚠ No se pudo borrar de MySQL: ${err.message}`);
                }
                idsSeleccionados.delete(claveFila);
                emitirEventoBorradoFila(item, nombreMostrar);
                guardarHistorial("fila", `Reporte fila ${folioStr || ""} (${clienteStr || ""})`, item, nombreMostrar, rol);
                registrarBorrado24h(item, "fila");
                await cargarRegistrosDesdeMysql();
                notificarCambioAControlTiempos(registrosMysql);
                alert("✔ Fila eliminada de MySQL y registrada en el historial.");
            });
            tdAcc.appendChild(btnDel);
        }

        return tdAcc;
    }

    function renderizarTabla() {
        const registrosFecha = obtenerRegistrosFiltradosPorFecha();
        const colsBase = 11 + (puedeGestionarFilas ? 1 : 0);
        tbody.innerHTML = "";
        if (chkTodas) chkTodas.checked = false;

        if (registrosFecha.length === 0) {
            const trVacio = document.createElement("tr");
            const tdVacio = document.createElement("td");
            tdVacio.colSpan = colsBase;
            tdVacio.className = "p-4 text-center text-gray-500";
            tdVacio.textContent = "No hay contratos indexados en MySQL para la fecha y rango de horas seleccionados.";
            trVacio.appendChild(tdVacio);
            tbody.appendChild(trVacio);
            actualizarContadorSeleccionadas();
            return;
        }

        registrosFecha.forEach((item, idx) => {
            const idFila = extraerIdRegistro(item);
            const claveFila = String(idFila ?? `idx_${idx}`);
            const horaTexto = item.horaRegistro && String(item.horaRegistro).trim()
                ? String(item.horaRegistro).trim()
                : "No registrada";
            const fila = document.createElement("tr");
            fila.className = "border-b border-gray-200 hover:bg-blue-50/60 text-center cursor-pointer transition-colors";
            fila.dataset.idFila = String(item.idUnicoFila || idFila || "");
            fila.dataset.horaRegistro = horaTexto;
            fila.title = `Hora: ${horaTexto}`;

            fila.addEventListener("click", (e) => {
                if (e.target.closest("button, input, a, label")) return;
                abrirFilaConPdfYDatos(item);
            });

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

            const folioStr = item.nroContrato || "";
            const clienteStr = item.nombreCliente || "";
            const carpetaStr = item.carpeta || "";
            const archivoTexto = item.archivo || (folioStr ? `${folioStr}_${clienteStr}.pdf` : clienteStr);

            const valores = [
                item.fechaProceso || "",
                item.fechaContrato || "",
                item.nroDistribuidor || "",
                folioStr,
                clienteStr,
                item.observaciones || "",
                item.nombreEmpresa || "",
                item.areaEmpresa || "",
                carpetaStr,
                archivoTexto
            ];

            valores.forEach((val) => {
                const td = document.createElement("td");
                td.className = "p-2 border-r";
                td.textContent = String(val);
                fila.appendChild(td);
            });

            fila.appendChild(crearCeldaAcciones(item, idFila, claveFila, folioStr, clienteStr));
            tbody.appendChild(fila);
        });

        actualizarContadorSeleccionadas();
    }

    function refrescarFiltroTabla() {
        idsSeleccionados.clear();
        renderizarTabla();
    }

    function enlazarModalesActuales() {
        if (modalesInicializados) return;
        modalesInicializados = true;
        inicializarEventosModales({
            puedeGestionarFilas,
            onGuardadoEdicion: async () => {
                await cargarRegistrosDesdeMysql();
                notificarCambioAControlTiempos(registrosMysql);
            },
            onRecargar: async () => {
                await cargarRegistrosDesdeMysql();
                notificarCambioAControlTiempos(registrosMysql);
            }
        });
    }

    enlazarModalesActuales();

    btnEditarSeleccionadas?.addEventListener("click", () => {
        if (!puedeGestionarFilas) return;
        const seleccionadas = obtenerRegistrosFiltradosPorFecha()
            .filter((r, i) => idsSeleccionados.has(String(extraerIdRegistro(r) ?? `idx_${i}`)));
        if (seleccionadas.length === 0) return alert("⚠ Señala primero una o más filas en la tabla para editarlas.");
        iniciarEdicionSecuencial(seleccionadas, puedeGestionarFilas);
    });

    chkTodas?.addEventListener("change", () => {
        const filtrados = obtenerRegistrosFiltradosPorFecha();
        filtrados.forEach((item, i) => {
            const clave = String(extraerIdRegistro(item) ?? `idx_${i}`);
            if (chkTodas.checked) idsSeleccionados.add(clave);
            else idsSeleccionados.delete(clave);
        });
        renderizarTabla();
    });

    inputFecha.addEventListener("change", () => {
        idsSeleccionados.clear();
        actualizarReglaCortesUI();
        enriquecerHorasRegistros();
        renderizarTabla();
    });

    inputHoraDesde?.addEventListener("input", refrescarFiltroTabla);
    inputHoraHasta?.addEventListener("input", refrescarFiltroTabla);
    chkUnirCortes20?.addEventListener("change", refrescarFiltroTabla);
    btnLimpiarHoras?.addEventListener("click", () => {
        if (inputHoraDesde) inputHoraDesde.value = "";
        if (inputHoraHasta) inputHoraHasta.value = "";
        refrescarFiltroTabla();
    });

    btnExcel?.addEventListener("click", async () => {
        if (!puedeGestionarFilas) {
            return alert("⚠ Acción restringida: solo los roles Usuario y Administrador pueden exportar a la carpeta.");
        }

        const desdeStr = inputHoraDesde?.value || "";
        const hastaStr = inputHoraHasta?.value || "";
        const tieneRangoManual = Boolean(desdeStr || hastaStr);
        const registrosFecha = obtenerRegistrosFiltradosPorFecha({ paraExportacion: !tieneRangoManual });

        if (registrosFecha.length === 0) {
            return alert("⚠ No hay registros indexados en MySQL para la fecha y rango de horas seleccionados.");
        }

        const fechaSel = inputFecha.value;
        const cfg = exp.obtenerConfiguracionDia(fechaSel);
        const unirCortes = Boolean(chkUnirCortes20?.checked);
        let etiquetaRango = "CORTE_ACTUAL";
        if (unirCortes) etiquetaRango = "CORTES_UNIDOS";
        else if (tieneRangoManual) etiquetaRango = `hora_${desdeStr || "inicio"}_a_${hastaStr || "fin"}`.replace(/[^a-zA-Z0-9_-]+/g, "_");

        const nombreDinamico = `reporte_diario_${fechaSel}_${etiquetaRango}${cfg.esPeriodoDia20AFinMes ? "_cierre_20_fin_mes" : ""}`;
        const tablaHtml = construirHtmlExcelReferencia(registrosFecha);

        if (exp && typeof exp.exportarPaqueteOrganizado === "function") {
            await exp.exportarPaqueteOrganizado(registrosFecha, cfg, nombreDinamico, tablaHtml, tieneRangoManual, unirCortes);
        } else {
            const blob = new Blob(["\ufeff<html><head><meta charset='utf-8'></head><body>" + tablaHtml + "</body></html>"], { type: "application/vnd.ms-excel;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${nombreDinamico}.xls`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    });

    btnLimpiar?.addEventListener("click", async () => {
        if (!esAdmin) return alert("⚠ Acción restringida: solo el administrador puede limpiar los registros.");
        if (registrosMysql.length === 0) return alert("No hay registros en MySQL para limpiar.");
        if (!confirm(`⚠ ¿Seguro que deseas borrar TODOS los registros (${registrosMysql.length}) de MySQL? Quedarán respaldados en el Historial de Borrados.`)) return;

        const snapshot = [...registrosMysql];
        const borradosExitosos = [];
        try {
            for (const item of snapshot) {
                const idItem = extraerIdRegistro(item);
                if (idItem !== null) {
                    await eliminarCliente(idItem);
                    borradosExitosos.push(item);
                }
            }
        } catch (err) {
            console.error("Error limpiando registros en MySQL:", err);
            if (borradosExitosos.length > 0) {
                emitirEventoLimpiezaTotal(borradosExitosos, nombreMostrar);
                guardarHistorial("tabla", `Limpieza parcial de registros indexados (${borradosExitosos.length} de ${snapshot.length} contratos)`, borradosExitosos, nombreMostrar, rol);
                registrarBorrado24h(borradosExitosos, "limpieza_parcial");
            }
            alert("⚠ Ocurrió un error al eliminar todos los registros en MySQL.");
            idsSeleccionados.clear();
            await cargarRegistrosDesdeMysql();
            notificarCambioAControlTiempos(registrosMysql);
            return;
        }

        emitirEventoLimpiezaTotal(borradosExitosos, nombreMostrar);
        guardarHistorial("tabla", `Limpieza total de registros indexados (${borradosExitosos.length} contratos)`, borradosExitosos, nombreMostrar, rol);
        registrarBorrado24h(borradosExitosos, "limpieza_total");
        idsSeleccionados.clear();
        await cargarRegistrosDesdeMysql();
        notificarCambioAControlTiempos(registrosMysql);
        alert("✔ ¡Registros eliminados de MySQL, contador SÍ notificado y respaldados en el historial!");
    });

    const correrLimpiezaSegura = () => {
        window.LimpiezaBasuraSegura?.ejecutar(() => registrosMysql);
        refrescarHistorial24h();
    };

    const sincronizarVista = async () => {
        aplicarEstadoPermisos();
        enlazarModalesActuales();
        actualizarReglaCortesUI();
        await cargarRegistrosDesdeMysql();
        correrLimpiezaSegura();
    };

    window.addEventListener("documento:indexado", (ev) => {
        programarRecargaInmediata(ev?.detail || null);
    });
    window.addEventListener("reportes_actualizados", (ev) => {
        if (emitiendoEventoInterno || ev?.detail?.origenInterno) return;
        if (Array.isArray(ev?.detail?.registros)) {
            registrosCrudosMysql = ev.detail.registros.map((r) =>
                normalizarRegistroMysql(r, buscarRespaldoLocalPorFila(r))
            );
            enriquecerHorasRegistros();
            renderizarTabla();
        }
    });
    window.addEventListener("storage", (e) => {
        if (e.key === "docmanager_indexacion_sync" && e.newValue) {
            let detalle = null;
            try {
                const parsed = JSON.parse(e.newValue);
                detalle = parsed?.registro || parsed;
            } catch {}
            programarRecargaInmediata(detalle);
        }
    });

    let canalSync = null;
    if ("BroadcastChannel" in window) {
        canalSync = new BroadcastChannel("docmanager_reportes_sync");
        canalSync.onmessage = (ev) => {
            if (ev?.data?.tipo === "indexado" || ev?.data?.tipo === "actualizado") {
                programarRecargaInmediata(ev.data.registro || ev.data);
            }
        };
        window.addEventListener("beforeunload", () => canalSync?.close(), { once: true });
    }

    window.addEventListener("seguridad:sesion-actualizada", () => {
        aplicarEstadoPermisos();
        enlazarModalesActuales();
        renderizarTabla();
    });

    await sincronizarVista();
    setInterval(correrLimpiezaSegura, 60 * 60 * 1000);
    window.addEventListener("pageshow", sincronizarVista);
    document.addEventListener("visibilitychange", async () => {
        if (document.visibilityState === "visible") await sincronizarVista();
    });
});