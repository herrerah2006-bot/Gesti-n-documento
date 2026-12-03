let paginaActual = 1;
const totalPaginas = 6;
let listaDeArchivos = [];
let indiceDocumentoActivo = 0;
let ultimoNombreArchivo = "";
let contadorSiActual = 0;

const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";
const st = window.IndexamientoStorage;

function obtenerUrlBaseBackend() {
    if (URL_BACKEND_EXTERNO.trim()) {
        return URL_BACKEND_EXTERNO.trim().replace(/\/+$/, "");
    }
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        return window.location.origin;
    }
    return "http://192.168.168.64:8080";
}

function renderizarContadorSiCuarto(usuarioClave = st.obtenerClaveUsuarioActual()) {
    const claveSanitizada = st.sanitizarClaveUsuario(usuarioClave);
    const valorCuarto = st.obtenerContadorSiCuarto(claveSanitizada);
    if (claveSanitizada === st.obtenerClaveUsuarioActual()) {
        contadorSiActual = valorCuarto;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }
    }
}

function decrementarContadorSiUsuario(usuarioOrClave = st.obtenerUsuarioIndexadorActual(), cantidad = 1) {
    const claveObjetivo = st.sanitizarClaveUsuario(usuarioOrClave);
    const actualCuarto = st.obtenerContadorSiCuarto(claveObjetivo);
    const descuento = Math.max(1, parseInt(cantidad, 10) || 1);
    const nuevoValor = st.guardarContadorSiCuarto(Math.max(0, actualCuarto - descuento), claveObjetivo);
    renderizarContadorSiCuarto(claveObjetivo);
    return nuevoValor;
}

window.decrementarContadorSiUsuario = decrementarContadorSiUsuario;

function procesarEventosBorradoReportes() {
    let eventos = [];
    try {
        eventos = JSON.parse(localStorage.getItem("eventos_borrado_reportes") || "[]");
    } catch {
        eventos = [];
    }
    if (!Array.isArray(eventos) || eventos.length === 0) return;

    const pendientes = [];
    let huboCambios = false;

    eventos.forEach((ev) => {
        if (!ev || ev.procesadoEnIndexamiento) return;
        const actor = ev.usuarioBorro || ev.usuario || ev.user || "";
        const qty = Math.max(1, parseInt(ev.cantidad ?? ev.totalEliminados ?? 1, 10) || 1);
        if (actor) {
            decrementarContadorSiUsuario(actor, qty);
            huboCambios = true;
        } else {
            pendientes.push(ev);
        }
    });

    try {
        localStorage.setItem("eventos_borrado_reportes", JSON.stringify(pendientes));
    } catch (_) {}

    if (huboCambios) {
        renderizarContadorSiCuarto(st.obtenerClaveUsuarioActual());
    }
}

function obtenerIndiceDocumentoActivo(docReferencia = null) {
    if (!Array.isArray(listaDeArchivos) || listaDeArchivos.length === 0) {
        indiceDocumentoActivo = 0;
        return -1;
    }

    if (docReferencia) {
        const idxRef = listaDeArchivos.findIndex(d =>
            d === docReferencia ||
            (docReferencia.nombre && d.nombre === docReferencia.nombre && d.url === docReferencia.url)
        );
        if (idxRef !== -1) {
            indiceDocumentoActivo = idxRef;
            return indiceDocumentoActivo;
        }
    }

    if (indiceDocumentoActivo < 0 || indiceDocumentoActivo >= listaDeArchivos.length) {
        indiceDocumentoActivo = 0;
    }
    return indiceDocumentoActivo;
}

function obtenerDocumentoActivoEnPantalla() {
    const idx = obtenerIndiceDocumentoActivo();
    if (idx === -1) return null;
    return listaDeArchivos[idx] || null;
}

async function cargarCuartoDeUsuario(usuarioClave = st.obtenerClaveUsuarioActual()) {
    procesarEventosBorradoReportes();

    const archivosGuardados = localStorage.getItem(st.claveSesionArchivos(usuarioClave));
    if (archivosGuardados) {
        try {
            listaDeArchivos = JSON.parse(archivosGuardados);
        } catch (e) {
            listaDeArchivos = [];
        }
    } else {
        listaDeArchivos = [];
    }

    for (let i = 0; i < listaDeArchivos.length; i++) {
        const doc = listaDeArchivos[i];
        if (!doc.url || doc.url.startsWith("blob:")) {
            const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (urlDb) {
                listaDeArchivos[i] = { ...doc, url: urlDb };
            }
        }
    }

    window.listaDeArchivos = listaDeArchivos;

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        const valorGuardado = localStorage.getItem(st.claveBorradorInput(input.id, usuarioClave));
        input.value = valorGuardado || "";
    });

    aplicarFechaProcesamientoAutomatica();
    renderizarContadorSiCuarto(usuarioClave);

    if (listaDeArchivos.length > 0) {
        const docActivoNombre = sessionStorage.getItem(st.claveDocActivoUsuario(usuarioClave));
        const idxEncontrado = listaDeArchivos.findIndex(d => d.nombre === docActivoNombre);
        indiceDocumentoActivo = idxEncontrado !== -1 ? idxEncontrado : 0;
        const objetivo = listaDeArchivos[indiceDocumentoActivo];
        actualizarListaDocumentos();
        if (objetivo) {
            mostrarEnVisor(objetivo);
        }
    } else {
        indiceDocumentoActivo = 0;
        actualizarListaDocumentos();
        limpiarVisorCuartoVacio();
    }
}

function limpiarVisorCuartoVacio() {
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");
    if (tituloVisor) tituloVisor.innerText = "Seleccione un documento";
    if (lienzoVisor) {
        lienzoVisor.innerHTML = `
            <div class="bg-white shadow-2xl border border-gray-400 p-8 max-w-xl w-full text-center rounded">
                <div class="border-2 border-dashed border-indigo-300 p-16 rounded bg-indigo-50/50">
                    <p class="text-indigo-900 font-bold mb-1">Sin documento seleccionado</p>
                    <p class="text-xs text-gray-500">Cuarto personal vacio para este usuario.</p>
                </div>
            </div>
        `;
    }
}

window.importarDocumentosDesdeDrive = async function (documentosEntrantes) {
    const listaEntrante = Array.isArray(documentosEntrantes)
        ? documentosEntrantes
        : (documentosEntrantes ? [documentosEntrantes] : []);

    if (listaEntrante.length === 0) return;

    const usuarioActual = st.obtenerClaveUsuarioActual();
    const baseUrl = obtenerUrlBaseBackend();
    let ultimoDocCargado = null;

    for (const item of listaEntrante) {
        if (!item) continue;

        const nombrePdf = String(item.nombre || item.name || "documento_drive.pdf").trim();
        const driveId = item.id || item.fileId || "";
        let urlDoc = item.url || item.downloadUrl || item.webContentLink || "";

        if (item.blob instanceof Blob) {
            const archivoFile = new File([item.blob], nombrePdf, {
                type: item.blob.type || "application/pdf"
            });
            await st.guardarPdfCuartoUsuario(archivoFile, usuarioActual);
            urlDoc = URL.createObjectURL(item.blob);
        } else if (!urlDoc && driveId) {
            urlDoc = `${baseUrl}/api/drive/archivo/${encodeURIComponent(driveId)}`;
        }

        if (!urlDoc) continue;

        const nuevoDoc = {
            nombre: nombrePdf,
            url: urlDoc,
            origen: "drive",
            driveId: driveId || undefined
        };

        listaDeArchivos.push(nuevoDoc);
        ultimoDocCargado = nuevoDoc;
    }

    if (!ultimoDocCargado) return;

    window.listaDeArchivos = listaDeArchivos;
    indiceDocumentoActivo = listaDeArchivos.length - 1;

    st.guardarDocumentoActivoEnCuarto(ultimoDocCargado.nombre, usuarioActual);
    st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);

    actualizarListaDocumentos();
    mostrarEnVisor(ultimoDocCargado);

    if (typeof window.actualizarBarraCargaVisor === "function") {
        setTimeout(() => window.actualizarBarraCargaVisor(0, false), 250);
    }
};

window.addEventListener("drive:documentos-importados", (e) => {
    const detalle = e && e.detail ? (e.detail.documentos || e.detail.files || e.detail) : null;
    if (detalle) {
        window.importarDocumentosDesdeDrive(detalle);
    }
});

document.addEventListener("DOMContentLoaded", async () => {
    localStorage.removeItem("contadorGlobalSi");

    const usuarioInicial = st.obtenerClaveUsuarioActual();
    procesarEventosBorradoReportes();
    renderizarContadorSiCuarto(usuarioInicial);
    await cargarCuartoDeUsuario(usuarioInicial);

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        input.addEventListener("input", () => {
            try {
                localStorage.setItem(st.claveBorradorInput(input.id, st.obtenerClaveUsuarioActual()), input.value);
            } catch (e) {
                console.warn("No se pudo guardar borrador:", e);
            }
        });
    });

    window.actualizarListaDocumentos = actualizarListaDocumentos;

    const btnIndexadoSup = document.getElementById("btnIndexadoSuperior");
    const btnIndexadoPan = document.getElementById("btnIndexadoPanel");

    [btnIndexadoSup, btnIndexadoPan].forEach(el => {
        if (el) {
            el.addEventListener("click", async () => {
                if (listaDeArchivos.length === 0) {
                    alert("⚠ Error: No hay documentos pendientes en tu cuarto. Debe importar un documento primero.");
                    return;
                }

                const idxActivo = obtenerIndiceDocumentoActivo();
                const docActual = idxActivo !== -1 ? listaDeArchivos[idxActivo] : null;
                if (!docActual) {
                    alert("⚠ Error: Debe seleccionar el documento que desea indexar en su cuarto.");
                    return;
                }

                aplicarFechaProcesamientoAutomatica();
                const fechaProceso = document.getElementById('fechaProceso')?.value.trim() || new Date().toISOString().split('T')[0];
                const fechaContrato = document.getElementById('fechaContrato')?.value.trim() || "";
                const nroDistribuidor = document.getElementById('nroDistribuidor')?.value.trim() || "";
                const nroContrato = document.getElementById('nroContrato')?.value.trim() || "";
                const nombreCliente = document.getElementById('nombreCliente')?.value.trim() || "";
                const observaciones = document.getElementById('observaciones')?.value.trim() || document.getElementById('obsHojas')?.value.trim() || "";
                const nombreEmpresa = document.getElementById('nombreEmpresa')?.value.trim() || "";
                const codigoEmpresa = document.getElementById('codigoEmpresa')?.value.trim() || "";
                const areaEmpresa = document.getElementById('areaEmpresa')?.value.trim() || "";

                if (!fechaContrato || !nroDistribuidor || !nroContrato || !nombreCliente || !nombreEmpresa || !codigoEmpresa || !areaEmpresa) {
                    alert("⚠ Error: Todos los apartados y campos de la metadata deben estar llenos antes de indexar el contrato.");
                    return;
                }

                const nombreArchivoGenerado = `${nroContrato}_${nombreCliente}.pdf`;
                ultimoNombreArchivo = nombreArchivoGenerado;
                const usuarioQueIndexo = st.obtenerUsuarioIndexadorActual();
                const usuarioClaveActual = st.obtenerClaveUsuarioActual();

                const ahora = new Date();
                const horas = String(ahora.getHours()).padStart(2, '0');
                const minutos = String(ahora.getMinutes()).padStart(2, '0');
                const horaActualStr = `${horas}:${minutos}`;

                let hoy = new Date();
                let dia = String(hoy.getDate()).padStart(2, '0');
                let mes = String(hoy.getMonth() + 1).padStart(2, '0');
                let anio = hoy.getFullYear();
                let fechaActualStr = `${dia}/${mes}/${anio}`;
                const corteEtiqueta = st.obtenerCorteActualEtiqueta();

                const datosContrato = {
                    fechaProceso,
                    fechaContrato,
                    nroDistribuidor,
                    nroContrato,
                    nombreCliente,
                    observaciones,
                    nombreEmpresa,
                    codigoEmpresa,
                    areaEmpresa,
                    corte: corteEtiqueta,
                    archivo: nombreArchivoGenerado,
                    documentoOrigen: docActual.nombre || "",
                    usuarioIndexo: usuarioQueIndexo,
                    usuario_indexo: usuarioQueIndexo,
                    fechaRegistro: ahora.toLocaleString(),
                    horaRegistro: horaActualStr
                };

                await st.guardarPdfLoteReporte(nombreArchivoGenerado, docActual, usuarioClaveActual);
                st.acumularDocumentoEnLoteReporte(datosContrato, nombreArchivoGenerado, corteEtiqueta);

                guardarMetadataEnServidor(nombreArchivoGenerado, usuarioQueIndexo);
                incrementarContadorSi(usuarioClaveActual);

                let registrosGuardados = JSON.parse(localStorage.getItem("contratos_indexados")) || [];
                registrosGuardados.push(datosContrato);
                localStorage.setItem("contratos_indexados", JSON.stringify(registrosGuardados));

                let controlTiempos = JSON.parse(localStorage.getItem("control_tiempos")) || [];
                let registroHoy = controlTiempos.find(c => c.fechaTurno && c.fechaTurno.includes(fechaActualStr) && c.corte === corteEtiqueta);

                if (registroHoy) {
                    registroHoy.totalContratos = (registroHoy.totalContratos || 0) + 1;
                    registroHoy.cantidadFolios = registroHoy.totalContratos;
                } else {
                    registroHoy = {
                        fechaTurno: `${fechaActualStr} - ${corteEtiqueta}`,
                        corte: corteEtiqueta,
                        turno: corteEtiqueta.startsWith("AM") ? "AM" : "PM",
                        totalContratos: 1,
                        cantidadFolios: 1
                    };
                    controlTiempos.push(registroHoy);
                }
                localStorage.setItem("control_tiempos", JSON.stringify(controlTiempos));
                guardarControlTiemposEnServidor(fechaActualStr, registroHoy);

                const [eliminado] = listaDeArchivos.splice(idxActivo, 1);
                if (eliminado && eliminado.url && eliminado.url.startsWith("blob:")) {
                    URL.revokeObjectURL(eliminado.url);
                }
                window.listaDeArchivos = listaDeArchivos;
                st.guardarListaArchivosSegura(listaDeArchivos, usuarioClaveActual);
                limpiarBorradorFormulario(usuarioClaveActual);

                const inputsFormLimpiar = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea");
                inputsFormLimpiar.forEach(input => {
                    if (input.id !== "fechaProceso") input.value = "";
                });
                aplicarFechaProcesamientoAutomatica();

                if (listaDeArchivos.length > 0) {
                    if (indiceDocumentoActivo >= listaDeArchivos.length) {
                        indiceDocumentoActivo = 0;
                    }
                    const siguienteDoc = listaDeArchivos[indiceDocumentoActivo];
                    st.guardarDocumentoActivoEnCuarto(siguienteDoc.nombre, usuarioClaveActual);
                    actualizarListaDocumentos();
                    mostrarEnVisor(siguienteDoc);
                } else {
                    indiceDocumentoActivo = 0;
                    try { sessionStorage.removeItem(st.claveDocActivoUsuario(usuarioClaveActual)); } catch (_) {}
                    actualizarListaDocumentos();
                    limpiarVisorCuartoVacio();
                }

                alert(`✔ Contrato indexado (${docActual.nombre}) y enviado a Reportes (${corteEtiqueta}).`);
            });
        }
    });

    const inputArchivoPdf = document.getElementById("inputArchivoPdf");

    if (inputArchivoPdf) {
        inputArchivoPdf.addEventListener("change", async (e) => {
            const archivos = Array.from(e.target.files || []);
            if (archivos.length === 0) return;

            const usuarioActual = st.obtenerClaveUsuarioActual();
            let ultimoDocAgregado = null;

            for (const archivo of archivos) {
                await st.guardarPdfCuartoUsuario(archivo, usuarioActual);

                if (archivo.size > 2 * 1024 * 1024) {
                    const blobUrl = URL.createObjectURL(archivo);
                    const nuevoDoc = { nombre: archivo.name, url: blobUrl };
                    listaDeArchivos.push(nuevoDoc);
                    indiceDocumentoActivo = listaDeArchivos.length - 1;
                    st.guardarDocumentoActivoEnCuarto(nuevoDoc.nombre, usuarioActual);
                    ultimoDocAgregado = nuevoDoc;
                    st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);
                    actualizarListaDocumentos();
                } else {
                    await new Promise((resolve) => {
                        const lector = new FileReader();
                        lector.onload = function (evento) {
                            const base64Data = evento.target.result;
                            const nuevoDoc = { nombre: archivo.name, url: base64Data };
                            listaDeArchivos.push(nuevoDoc);
                            indiceDocumentoActivo = listaDeArchivos.length - 1;
                            st.guardarDocumentoActivoEnCuarto(nuevoDoc.nombre, usuarioActual);
                            ultimoDocAgregado = nuevoDoc;
                            st.guardarListaArchivosSegura(listaDeArchivos, usuarioActual);
                            actualizarListaDocumentos();
                            mostrarEnVisor(nuevoDoc);
                            resolve();
                        };
                        lector.readAsDataURL(archivo);
                    });
                }
            }

            if (ultimoDocAgregado && ultimoDocAgregado.url && ultimoDocAgregado.url.startsWith("blob:")) {
                mostrarEnVisor(ultimoDocAgregado);
            }

            if (typeof window.actualizarBarraCargaVisor === "function") {
                setTimeout(() => window.actualizarBarraCargaVisor(0, false), 300);
            }
        });
    }

    const btnGuardar = document.getElementById("btnGuardar");
    if (btnGuardar) {
        btnGuardar.addEventListener("click", () => guardarMetadataEnServidor());
    }

    const btnAnterior = document.getElementById("btnAnterior");
    const btnSiguiente = document.getElementById("btnSiguiente");

    if (btnAnterior && btnSiguiente) {
        btnAnterior.addEventListener("click", () => {
            if (paginaActual > 1) {
                paginaActual--;
                actualizarVisorPagina();
            }
        });

        btnSiguiente.addEventListener("click", () => {
            if (paginaActual < totalPaginas) {
                paginaActual++;
                actualizarVisorPagina();
            }
        });
    }

    let ultimoUsuarioDetectado = usuarioInicial;
    setInterval(async () => {
        const actual = st.obtenerClaveUsuarioActual();
        procesarEventosBorradoReportes();
        if (actual !== ultimoUsuarioDetectado) {
            ultimoUsuarioDetectado = actual;
            await cargarCuartoDeUsuario(actual);
        } else {
            renderizarContadorSiCuarto(actual);
        }
    }, 400);

    window.addEventListener("pageshow", async () => {
        const actual = st.obtenerClaveUsuarioActual();
        ultimoUsuarioDetectado = actual;
        await cargarCuartoDeUsuario(actual);
    });
});

function incrementarContadorSi(usuarioClave = st.obtenerClaveUsuarioActual()) {
    const claveSanitizada = st.sanitizarClaveUsuario(usuarioClave);
    const actualCuarto = st.obtenerContadorSiCuarto(claveSanitizada);
    const nuevoValor = st.guardarContadorSiCuarto(actualCuarto + 1, claveSanitizada);
    if (claveSanitizada === st.obtenerClaveUsuarioActual()) {
        contadorSiActual = nuevoValor;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }
    }
}

function actualizarListaDocumentos() {
    const contenedor = document.getElementById("listaDocumentos");
    if (!contenedor) return;

    contenedor.innerHTML = "";

    const contadorNoEl = document.getElementById("contadorNo");
    if (contadorNoEl) {
        contadorNoEl.innerText = listaDeArchivos.length;
    }

    if (listaDeArchivos.length === 0) {
        limpiarVisorCuartoVacio();
        return;
    }

    const idxActivo = obtenerIndiceDocumentoActivo();

    listaDeArchivos.forEach((doc, index) => {
        const linkDoc = document.createElement("a");
        linkDoc.href = "#";
        linkDoc.className = `block p-0.5 rounded truncate transition hover:bg-slate-700 cursor-pointer ${index === idxActivo ? 'bg-slate-800 font-bold text-white' : 'opacity-80 text-blue-300'
            }`;
        linkDoc.innerHTML = `📄 ${doc.nombre}`;

        linkDoc.addEventListener("click", (e) => {
            e.preventDefault();
            indiceDocumentoActivo = index;
            st.guardarDocumentoActivoEnCuarto(doc.nombre, st.obtenerClaveUsuarioActual());
            const todosLosLinks = contenedor.querySelectorAll("a");
            todosLosLinks.forEach((l, i) => {
                if (i === index) {
                    l.classList.add("bg-slate-800", "font-bold", "text-white");
                    l.classList.remove("opacity-80", "text-blue-300");
                } else {
                    l.classList.remove("bg-slate-800", "font-bold", "text-white");
                    l.classList.add("opacity-80", "text-blue-300");
                }
            });

            mostrarEnVisor(doc);
        });

        contenedor.appendChild(linkDoc);
    });
}

function mostrarEnVisor(doc) {
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");

    const idxResuelto = obtenerIndiceDocumentoActivo(doc);
    if (idxResuelto !== -1) {
        indiceDocumentoActivo = idxResuelto;
    }

    if (doc && doc.nombre) {
        st.guardarDocumentoActivoEnCuarto(doc.nombre, st.obtenerClaveUsuarioActual());
    }

    if (tituloVisor) {
        tituloVisor.innerText = doc.nombre;
    }

    if (lienzoVisor) {
        if (doc.url) {
            lienzoVisor.innerHTML = `<iframe src="${doc.url}" class="w-full h-full border-0 rounded"></iframe>`;
        } else {
            lienzoVisor.innerHTML = `
                <div class="bg-white p-8 border rounded shadow-md text-center max-w-md">
                    <p class="font-bold text-slate-800 mb-2">${doc.nombre}</p>
                    <p class="text-xs text-gray-500">Vuelve a importar este archivo si recargaste la página.</p>
                </div>
            `;
        }
    }

    if (typeof window.actualizarBarraCargaVisor === "function") {
        setTimeout(() => window.actualizarBarraCargaVisor(0, false), 250);
    }
}

function actualizarVisorPagina() {
    const indicador = document.getElementById("indicadorPagina");
    if (indicador) {
        indicador.innerText = `${paginaActual} / ${totalPaginas}`;
    }
}

function guardarMetadataEnServidor(nombreArchivoParam = "", usuarioIndexoParam = "") {
    const nroContratoActual = document.getElementById('nroContrato')?.value.trim() || '';
    const nombreClienteActual = document.getElementById('nombreCliente')?.value.trim() || '';
    const nombreCalculado = (nroContratoActual && nombreClienteActual)
        ? `${nroContratoActual}_${nombreClienteActual}.pdf`
        : '';
    const docActivo = obtenerDocumentoActivoEnPantalla();

    const archivoFinal = nombreArchivoParam || ultimoNombreArchivo || nombreCalculado || docActivo?.nombre || listaDeArchivos[0]?.nombre || 'Sin nombre';
    const usuarioFinal = String(usuarioIndexoParam || st.obtenerUsuarioIndexadorActual()).trim();

    const data = {
        fechaProceso: document.getElementById('fechaProceso')?.value || '',
        fechaContrato: document.getElementById('fechaContrato')?.value || '',
        nroDistribuidor: document.getElementById('nroDistribuidor')?.value || '',
        nroContrato: document.getElementById('nroContrato')?.value || '',
        nombreCliente: document.getElementById('nombreCliente')?.value || '',
        observaciones: document.getElementById('obsHojas')?.value.trim() || document.getElementById('observaciones')?.value.trim() || '',
        nombreEmpresa: document.getElementById('nombreEmpresa')?.value || '',
        codigoEmpresa: document.getElementById('codigoEmpresa')?.value || '',
        areaEmpresa: document.getElementById('areaEmpresa')?.value || '',
        archivo: archivoFinal,
        usuarioIndexo: usuarioFinal,
        usuario_indexo: usuarioFinal
    };

    const baseUrl = obtenerUrlBaseBackend();

    fetch(`${baseUrl}/api/clientes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    })
        .then(res => res.json())
        .then(response => {
            console.log("Metadata guardada en MySQL:", response);
        })
        .catch(err => {
            console.error("Error de conexión:", err);
            alert(`Error: No se pudo conectar con el servidor en ${baseUrl}.`);
        });
}

function guardarControlTiemposEnServidor(fechaStr, corte) {
    const cantidadPm = corte?.totalContratos || 1;
    const ahora = new Date();
    const anio = ahora.getFullYear();
    const mes = String(ahora.getMonth() + 1).padStart(2, "0");
    const dia = String(ahora.getDate()).padStart(2, "0");
    const horas = String(ahora.getHours()).padStart(2, "0");
    const minutos = String(ahora.getMinutes()).padStart(2, "0");
    const segundos = String(ahora.getSeconds()).padStart(2, "0");

    const fechaCreacionSql = `${anio}-${mes}-${dia} ${horas}:${minutos}:${segundos}`;

    const payloadControlTiempos = {
        fechaTurno: fechaStr,
        cantidad1: 1,
        horaInicio1: "10:00 a. m.",
        horaFin1: "11:30 a. m.",
        cantidad2: cantidadPm,
        horaInicio2: "11:00 a. m.",
        horaFin2: "17:00 p. m.",
        horasPorcentaje: "2:00",
        horasPorProceso: "6:00",
        totalHoras: "8:00",
        fechaCreacion: fechaCreacionSql
    };

    const baseUrl = obtenerUrlBaseBackend();

    fetch(`${baseUrl}/api/control-tiempos`, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify(payloadControlTiempos)
    })
        .then(res => res.json())
        .then(response => {
            console.log("Control de tiempos en MySQL:", response);
        })
        .catch(err => {
            console.error("Error al enviar control de tiempos:", err);
        });
}

function limpiarBorradorFormulario(usuarioActual = st.obtenerClaveUsuarioActual()) {
    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        localStorage.removeItem(st.claveBorradorInput(input.id, usuarioActual));
        input.value = "";
    });
    aplicarFechaProcesamientoAutomatica();
}

function obtenerSesionRol() {
    try {
        const s = JSON.parse(localStorage.getItem("sesion_usuario"));
        return s && s.rol ? s.rol : null;
    } catch {
        return null;
    }
}

function esAdminActual() {
    return obtenerSesionRol() === "administrador";
}

function registrarHistorialBorrado(tipo, detalle, datos) {
    const sesion = JSON.parse(localStorage.getItem("sesion_usuario")) || {};
    const hist = JSON.parse(localStorage.getItem("historial_borrados")) || [];
    hist.unshift({
        id: Date.now(),
        tipo,
        detalle,
        usuario: sesion.user || "desconocido",
        rol: sesion.rol || "sin_rol",
        fecha: new Date().toLocaleString(),
        datos
    });
    localStorage.setItem("historial_borrados", JSON.stringify(hist));
}

function borrarFilaStorage(claveStorage, indice, etiqueta = "registro") {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede borrar filas.");
        return false;
    }
    const lista = JSON.parse(localStorage.getItem(claveStorage)) || [];
    if (indice < 0 || indice >= lista.length) return false;
    const [eliminada] = lista.splice(indice, 1);
    registrarHistorialBorrado("fila", `Eliminada fila de ${etiqueta}`, eliminada);
    localStorage.setItem(claveStorage, JSON.stringify(lista));
    return true;
}

function borrarTablaStorage(claveStorage, etiqueta = "tabla") {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede borrar tablas completas.");
        return false;
    }
    const lista = JSON.parse(localStorage.getItem(claveStorage)) || [];
    if (lista.length === 0) {
        alert("No hay registros para borrar.");
        return false;
    }
    if (!confirm(`¿Seguro que deseas borrar TODOS los registros de ${etiqueta}? Quedarán en el historial de borrados.`)) {
        return false;
    }
    registrarHistorialBorrado("tabla", `Borrado completo de ${etiqueta} (${lista.length} registros)`, lista);
    localStorage.setItem(claveStorage, JSON.stringify([]));
    return true;
}

function restaurarBorradoAccidental(idRegistro) {
    if (!esAdminActual()) {
        alert("⚠ Solo el administrador puede restaurar registros.");
        return false;
    }
    const hist = JSON.parse(localStorage.getItem("historial_borrados")) || [];
    const idx = hist.findIndex(h => h.id === idRegistro);
    if (idx === -1) return false;

    const item = hist[idx];
    if (item.tipo === "fila" && item.datos) {
        const actuales = JSON.parse(localStorage.getItem("contratos_indexados")) || [];
        actuales.push(item.datos);
        localStorage.setItem("contratos_indexados", JSON.stringify(actuales));
    } else if (item.tipo === "tabla" && Array.isArray(item.datos)) {
        localStorage.setItem("contratos_indexados", JSON.stringify(item.datos));
    }

    hist.splice(idx, 1);
    localStorage.setItem("historial_borrados", JSON.stringify(hist));
    return true;
}

function obtenerFechaHoyIso() {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const dia = String(hoy.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function obtenerFechaHoyLatam() {
    const hoy = new Date();
    const dia = String(hoy.getDate()).padStart(2, "0");
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const anio = hoy.getFullYear();
    return `${dia}/${mes}/${anio}`;
}

function aplicarFechaProcesamientoAutomatica() {
    const campoFecha = document.getElementById("fechaProceso");
    if (!campoFecha) return;

    const valorSistema = campoFecha.type === "date"
        ? obtenerFechaHoyIso()
        : obtenerFechaHoyLatam();

    campoFecha.value = valorSistema;
    campoFecha.readOnly = true;
    campoFecha.setAttribute("aria-readonly", "true");
}

setInterval(aplicarFechaProcesamientoAutomatica, 1000);