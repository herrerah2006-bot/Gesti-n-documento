let paginaActual = 1;
const totalPaginas = 6;
let listaDeArchivos = [];
let ultimoNombreArchivo = "";
let contadorSiActual = 0;

const URL_BACKEND_EXTERNO = "https://reprint-detail-managed-aruba.trycloudflare.com";

function obtenerUrlBaseBackend() {
    if (URL_BACKEND_EXTERNO.trim()) {
        return URL_BACKEND_EXTERNO.trim().replace(/\/+$/, "");
    }
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        return window.location.origin;
    }
    return "http://192.168.168.64:8080";
}

function obtenerClaveUsuarioActual() {
    try {
        const s = JSON.parse(localStorage.getItem("sesion_usuario"));
        const user = (s && (s.user || s.usuario || s.nombre))
            ? String(s.user || s.usuario || s.nombre).trim().toLowerCase()
            : "invitado";
        return user.replace(/[^a-z0-9_-]/g, "_");
    } catch {
        return "invitado";
    }
}

function obtenerUsuarioIndexadorActual() {
    try {
        const s = JSON.parse(localStorage.getItem("sesion_usuario"));
        const nombre = s && (s.user || s.usuario || s.nombre);
        return nombre ? String(nombre).trim() : "desconocido";
    } catch {
        return "desconocido";
    }
}

function claveSesionArchivos(usuarioClave = obtenerClaveUsuarioActual()) {
    return `lista_de_archivos_sesion_${usuarioClave}`;
}

function claveDocActivoUsuario(usuarioClave = obtenerClaveUsuarioActual()) {
    return `doc_activo_cuarto_${usuarioClave}`;
}

function claveBorradorInput(inputId, usuarioClave = obtenerClaveUsuarioActual()) {
    return `borrador_${usuarioClave}_${inputId}`;
}

function claveDbArchivoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
    return `${usuarioClave}::${nombreArchivo}`;
}

function abrirDbCuarto() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
        const req = indexedDB.open("CuartosIndexamientoDB", 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("pdfs_por_usuario")) {
                req.result.createObjectStore("pdfs_por_usuario");
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function guardarPdfCuartoUsuario(archivo, usuarioClave = obtenerClaveUsuarioActual()) {
    if (!archivo || !archivo.name) return;
    try {
        const db = await abrirDbCuarto();
        const buffer = await archivo.arrayBuffer();
        const tx = db.transaction("pdfs_por_usuario", "readwrite");
        tx.objectStore("pdfs_por_usuario").put({
            nombre: archivo.name,
            tipo: archivo.type || "application/pdf",
            buffer
        }, claveDbArchivoUsuario(archivo.name, usuarioClave));
    } catch (err) {
        console.warn("No se pudo guardar PDF en el cuarto del usuario:", err);
    }
}

async function obtenerUrlPdfCuartoUsuario(nombreArchivo, usuarioClave = obtenerClaveUsuarioActual()) {
    if (!nombreArchivo) return null;
    try {
        const db = await abrirDbCuarto();
        return new Promise((resolve) => {
            const tx = db.transaction("pdfs_por_usuario", "readonly");
            const req = tx.objectStore("pdfs_por_usuario").get(claveDbArchivoUsuario(nombreArchivo, usuarioClave));
            req.onsuccess = () => {
                const item = req.result;
                if (!item || !item.buffer) return resolve(null);
                const blob = new Blob([item.buffer], { type: item.tipo || "application/pdf" });
                resolve(URL.createObjectURL(blob));
            };
            req.onerror = () => resolve(null);
        });
    } catch (_) {
        return null;
    }
}

function guardarListaArchivosSegura(usuarioClave = obtenerClaveUsuarioActual()) {
    try {
        const versionLigera = listaDeArchivos.map(doc => {
            if (doc.url && doc.url.startsWith("data:") && doc.url.length > 1500000) {
                return { nombre: doc.nombre, url: null, esPesado: true };
            }
            if (doc.url && doc.url.startsWith("blob:")) {
                return { nombre: doc.nombre, url: null, esPesado: true };
            }
            return doc;
        });
        localStorage.setItem(claveSesionArchivos(usuarioClave), JSON.stringify(versionLigera));
    } catch (e) {
        console.warn("No se pudo persistir toda la cola en localStorage por tamaño:", e);
    }
}

async function sincronizarContadorSiDesdeMysql() {
    const baseUrl = obtenerUrlBaseBackend();
    try {
        const resp = await fetch(`${baseUrl}/api/clientes`, { method: "GET" });
        if (!resp.ok) return;
        const data = await resp.json();
        const lista = Array.isArray(data)
            ? data
            : (Array.isArray(data.data) ? data.data : (Array.isArray(data.documentos) ? data.documentos : []));
        contadorSiActual = lista.length;
        const spanSi = document.getElementById("contadorSi");
        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }
    } catch (_) {
        // Conserva el valor actual si no hay conexión momentánea
    }
}

async function cargarCuartoDeUsuario(usuarioClave = obtenerClaveUsuarioActual()) {
    const archivosGuardados = localStorage.getItem(claveSesionArchivos(usuarioClave));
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
            const urlDb = await obtenerUrlPdfCuartoUsuario(doc.nombre, usuarioClave);
            if (urlDb) {
                listaDeArchivos[i] = { ...doc, url: urlDb };
            }
        }
    }

    window.listaDeArchivos = listaDeArchivos;

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        const valorGuardado = localStorage.getItem(claveBorradorInput(input.id, usuarioClave));
        input.value = valorGuardado || "";
    });

    aplicarFechaProcesamientoAutomatica();
    actualizarListaDocumentos();
    await sincronizarContadorSiDesdeMysql();

    if (listaDeArchivos.length > 0) {
        const docActivoNombre = sessionStorage.getItem(claveDocActivoUsuario(usuarioClave));
        const objetivo = listaDeArchivos.find(d => d.nombre === docActivoNombre) || listaDeArchivos[0];
        if (objetivo) {
            mostrarEnVisor(objetivo);
        }
    } else {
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
                    <p class="text-xs text-gray-500">Cuarto de indexamiento vacio para este usuario.</p>
                </div>
            </div>
        `;
    }
}

document.addEventListener("DOMContentLoaded", async () => {
    localStorage.removeItem("contadorGlobalSi");

    const spanSi = document.getElementById("contadorSi");
    if (spanSi) {
        spanSi.innerText = contadorSiActual;
    }

    const usuarioInicial = obtenerClaveUsuarioActual();
    await cargarCuartoDeUsuario(usuarioInicial);

    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        input.addEventListener("input", () => {
            try {
                localStorage.setItem(claveBorradorInput(input.id, obtenerClaveUsuarioActual()), input.value);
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
            el.addEventListener("click", () => {
                if (listaDeArchivos.length === 0) {
                    alert("⚠ Error: No hay documentos pendientes. Debe importar un documento primero.");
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
                const usuarioQueIndexo = obtenerUsuarioIndexadorActual();

                if (listaDeArchivos.length > 0) {
                    try {
                        const docActual = listaDeArchivos[0];
                        if (docActual.url) {
                            const linkDescarga = document.createElement('a');
                            linkDescarga.href = docActual.url;
                            linkDescarga.download = nombreArchivoGenerado;
                            document.body.appendChild(linkDescarga);
                            linkDescarga.click();
                            document.body.removeChild(linkDescarga);
                        }
                    } catch (err) {
                        console.error("Error al descargar el PDF:", err);
                    }
                }

                guardarMetadataEnServidor(nombreArchivoGenerado, usuarioQueIndexo);
                incrementarContadorSi();

                const ahora = new Date();
                const horas = String(ahora.getHours()).padStart(2, '0');
                const minutos = String(ahora.getMinutes()).padStart(2, '0');
                const horaActualStr = `${horas}:${minutos}`;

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
                    usuarioIndexo: usuarioQueIndexo,
                    usuario_indexo: usuarioQueIndexo,
                    fechaRegistro: ahora.toLocaleString(),
                    horaRegistro: horaActualStr
                };

                let registrosGuardados = JSON.parse(localStorage.getItem("contratos_indexados")) || [];
                registrosGuardados.push(datosContrato);
                localStorage.setItem("contratos_indexados", JSON.stringify(registrosGuardados));

                let hoy = new Date();
                let dia = String(hoy.getDate()).padStart(2, '0');
                let mes = String(hoy.getMonth() + 1).padStart(2, '0');
                let anio = hoy.getFullYear();
                let fechaActualStr = `${dia}/${mes}/${anio}`;

                let controlTiempos = JSON.parse(localStorage.getItem("control_tiempos")) || [];
                let registroHoy = controlTiempos.find(c => c.fechaTurno && c.fechaTurno.includes(fechaActualStr));

                if (registroHoy) {
                    registroHoy.totalContratos = (registroHoy.totalContratos || 0) + 1;
                    registroHoy.cantidadFolios = registroHoy.totalContratos;
                } else {
                    controlTiempos.push({
                        fechaTurno: fechaActualStr + " - PM",
                        turno: "PM",
                        totalContratos: 1,
                        cantidadFolios: 1
                    });
                }
                localStorage.setItem("control_tiempos", JSON.stringify(controlTiempos));

                const corteActual = registroHoy || controlTiempos[controlTiempos.length - 1];
                guardarControlTiemposEnServidor(fechaActualStr, corteActual);

                const eliminado = listaDeArchivos.shift();
                if (eliminado && eliminado.url && eliminado.url.startsWith("blob:")) {
                    URL.revokeObjectURL(eliminado.url);
                }
                guardarListaArchivosSegura();
                actualizarListaDocumentos();
                limpiarBorradorFormulario();

                const inputsFormLimpiar = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea");
                inputsFormLimpiar.forEach(input => {
                    if (input.id !== "fechaProceso") input.value = "";
                });
                aplicarFechaProcesamientoAutomatica();

                alert("✔ ¡Contrato indexado, PDF descargado a la PC y enviado a MySQL con éxito!");
            });
        }
    });

    const inputArchivoPdf = document.getElementById("inputArchivoPdf");

    if (inputArchivoPdf) {
        inputArchivoPdf.addEventListener("change", async (e) => {
            const archivos = Array.from(e.target.files || []);
            if (archivos.length === 0) return;

            const usuarioActual = obtenerClaveUsuarioActual();
            let ultimoDocAgregado = null;

            for (const archivo of archivos) {
                await guardarPdfCuartoUsuario(archivo, usuarioActual);

                if (archivo.size > 2 * 1024 * 1024) {
                    const blobUrl = URL.createObjectURL(archivo);
                    const nuevoDoc = { nombre: archivo.name, url: blobUrl };
                    listaDeArchivos.push(nuevoDoc);
                    ultimoDocAgregado = nuevoDoc;
                    guardarListaArchivosSegura(usuarioActual);
                    actualizarListaDocumentos();
                } else {
                    await new Promise((resolve) => {
                        const lector = new FileReader();
                        lector.onload = function (evento) {
                            const base64Data = evento.target.result;
                            const nuevoDoc = { nombre: archivo.name, url: base64Data };
                            listaDeArchivos.push(nuevoDoc);
                            ultimoDocAgregado = nuevoDoc;
                            guardarListaArchivosSegura(usuarioActual);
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
        const actual = obtenerClaveUsuarioActual();
        if (actual !== ultimoUsuarioDetectado) {
            ultimoUsuarioDetectado = actual;
            await cargarCuartoDeUsuario(actual);
        }
    }, 400);

    window.addEventListener("pageshow", async () => {
        const actual = obtenerClaveUsuarioActual();
        ultimoUsuarioDetectado = actual;
        await cargarCuartoDeUsuario(actual);
    });
});

function incrementarContadorSi() {
    contadorSiActual = (parseInt(contadorSiActual, 10) || 0) + 1;
    const spanSi = document.getElementById("contadorSi");
    if (spanSi) {
        spanSi.innerText = contadorSiActual;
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

    listaDeArchivos.forEach((doc, index) => {
        const linkDoc = document.createElement("a");
        linkDoc.href = "#";
        linkDoc.className = `block p-0.5 rounded truncate transition hover:bg-slate-700 cursor-pointer ${index === 0 ? 'bg-slate-800 font-bold text-white' : 'opacity-80 text-blue-300'
            }`;
        linkDoc.innerHTML = `📄 ${doc.nombre}`;

        linkDoc.addEventListener("click", (e) => {
            e.preventDefault();
            const todosLosLinks = contenedor.querySelectorAll("a");
            todosLosLinks.forEach(l => {
                l.classList.remove("bg-slate-800", "font-bold", "text-white");
                l.classList.add("opacity-80", "text-blue-300");
            });

            linkDoc.classList.add("bg-slate-800", "font-bold", "text-white");
            linkDoc.classList.remove("opacity-80", "text-blue-300");

            mostrarEnVisor(doc);
        });

        contenedor.appendChild(linkDoc);
    });
}

function mostrarEnVisor(doc) {
    const tituloVisor = document.getElementById("nombreDocumentoVisor");
    const lienzoVisor = document.getElementById("contenedorLienzoVisor");

    if (doc && doc.nombre) {
        try {
            sessionStorage.setItem(claveDocActivoUsuario(obtenerClaveUsuarioActual()), doc.nombre);
        } catch (_) {}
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

    const archivoFinal = nombreArchivoParam || ultimoNombreArchivo || nombreCalculado || listaDeArchivos[0]?.nombre || 'Sin nombre';
    const usuarioFinal = String(usuarioIndexoParam || obtenerUsuarioIndexadorActual()).trim();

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

function limpiarBorradorFormulario() {
    const usuarioActual = obtenerClaveUsuarioActual();
    const inputsForm = document.querySelectorAll("#formIndexacion input, #formIndexacion textarea, input[id*='fecha'], input[id*='nro'], input[id*='nombre'], input[id*='observaciones'], input[id*='codigo'], input[id*='area']");
    inputsForm.forEach(input => {
        if (!input.id || input.id === "fechaProceso") return;
        localStorage.removeItem(claveBorradorInput(input.id, usuarioActual));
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

(function () {
    let usuariosMysqlCache = [];

    function normalizarFilaMysql(u) {
        const nombreUsuario = u.usuario_cedula ?? u.usuario ?? u.user ?? u.username ?? u.nombre ?? "";
        const passUsuario = u.contrasena ?? u.clave ?? u.password ?? "";
        return {
            id: u.id ?? u.id_usuario ?? null,
            usuario_cedula: nombreUsuario,
            usuario: nombreUsuario,
            correo: u.correo ?? u.email ?? "",
            contrasena: passUsuario,
            clave: passUsuario,
            rol: u.rol ?? u.role ?? "usuario",
            activo: u.activo ?? 1,
            contadorSi: parseInt(u.contador_si ?? u.contadorSi ?? 0, 10) || 0
        };
    }

    async function cargarUsuariosDesdeMysql() {
        const baseUrl = typeof obtenerUrlBaseBackend === "function" ? obtenerUrlBaseBackend() : "";
        if (!baseUrl) {
            console.error("❌ Sin URL de backend para cargar usuarios desde MySQL.");
            return [];
        }

        try {
            const resp = await fetch(`${baseUrl}/api/usuarios`, { method: "GET" });
            if (!resp.ok) {
                console.error(`❌ Error HTTP ${resp.status} al cargar usuarios desde MySQL.`);
                return [];
            }
            const data = await resp.json();
            const lista = Array.isArray(data)
                ? data
                : (Array.isArray(data.usuarios) ? data.usuarios : (Array.isArray(data.data) ? data.data : []));

            usuariosMysqlCache = lista.map(normalizarFilaMysql).filter((u) => u.usuario);
            return usuariosMysqlCache;
        } catch (err) {
            console.error("❌ Error de conexión al cargar usuarios desde MySQL:", err);
            return [];
        }
    }

    async function enviarUsuarioMysql(metodo, payload, id = null) {
        const baseUrl = typeof obtenerUrlBaseBackend === "function" ? obtenerUrlBaseBackend() : "";
        if (!baseUrl) {
            return { ok: false, motivo: "No hay URL de backend configurada." };
        }

        const rutaBase = `${baseUrl}/api/usuarios`;
        const url = id !== null && id !== undefined && id !== "" ? `${rutaBase}/${id}` : rutaBase;

        try {
            const resp = await fetch(url, {
                method: metodo,
                headers: { "Content-Type": "application/json; charset=UTF-8" },
                body: JSON.stringify(payload)
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) {
                console.error(`❌ [${metodo} ${url}] Error ${resp.status}:`, data);
                return { ok: false, motivo: data.mensaje || `Error HTTP ${resp.status}` };
            }
            return { ok: true, data };
        } catch (err) {
            console.error(`❌ [${metodo} ${url}] Fallo de conexión a MySQL/backend:`, err);
            return { ok: false, motivo: err.message || "No se pudo conectar con el servidor/MySQL." };
        }
    }

    function actualizarPantallaContadores() {
        const spanSi = document.getElementById("contadorSi");
        const esAdmin = typeof esAdminActual === "function" && esAdminActual();

        if (spanSi) {
            spanSi.innerText = contadorSiActual;
        }

        let panelAdmin = document.getElementById("panelContadoresUsuariosAdmin");
        if (!esAdmin) {
            if (panelAdmin) panelAdmin.remove();
            return;
        }

        const anchor = spanSi ? spanSi.parentElement : document.body;
        if (!anchor) return;

        if (!panelAdmin) {
            panelAdmin = document.createElement("div");
            panelAdmin.id = "panelContadoresUsuariosAdmin";
            panelAdmin.style.cssText = "margin-top:8px;padding:8px 10px;border:1px solid #334155;border-radius:6px;background:#0f172a;color:#e2e8f0;font-size:12px;";
            anchor.appendChild(panelAdmin);
        }

        panelAdmin.innerHTML = `
            <div style="font-weight:700;margin-bottom:4px;color:#38bdf8;">Administración (MySQL)</div>
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" id="btnAbrirGestorUsuariosAdmin" style="padding:4px 10px;border:0;border-radius:4px;background:#2563eb;color:#fff;cursor:pointer;font-size:11px;">Pestaña Usuarios</button>
            </div>
        `;

        const btnGestor = document.getElementById("btnAbrirGestorUsuariosAdmin");
        if (btnGestor) {
            btnGestor.onclick = () => window.abrirPestanaUnicaUsuariosAdmin();
        }
    }

    window.abrirPestanaUnicaUsuariosAdmin = async function () {
        if (typeof esAdminActual === "function" && !esAdminActual()) {
            alert("⚠ Acceso denegado: solo el administrador puede gestionar usuarios.");
            return;
        }

        const lista = await cargarUsuariosDesdeMysql();

        let modal = document.getElementById("pestanaUnicaUsuariosGestor");
        if (modal) modal.remove();

        modal = document.createElement("div");
        modal.id = "pestanaUnicaUsuariosGestor";
        modal.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.75);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;";

        const itemsHtml = lista.map((u, idx) => `
            <div style="display:grid;grid-template-columns:1fr 1fr auto auto;gap:8px;align-items:center;padding:8px;border:1px solid #334155;border-radius:6px;background:#1e293b;margin-bottom:8px;">
                <input type="text" data-edit-user="${idx}" value="${u.usuario_cedula || u.usuario || ""}" placeholder="Usuario" style="padding:6px;border-radius:4px;border:1px solid #475569;background:#0f172a;color:#fff;" />
                <input type="text" data-edit-pass="${idx}" value="${u.contrasena || u.clave || ""}" placeholder="Nueva clave" style="padding:6px;border-radius:4px;border:1px solid #475569;background:#0f172a;color:#fff;" />
                <button type="button" data-save-idx="${idx}" style="padding:6px 10px;border:0;border-radius:4px;background:#16a34a;color:#fff;cursor:pointer;">Guardar</button>
                <button type="button" data-del-idx="${idx}" style="padding:6px 10px;border:0;border-radius:4px;background:#dc2626;color:#fff;cursor:pointer;">Eliminar</button>
            </div>
        `).join("") || `<p style="color:#94a3b8;font-size:13px;">No hay usuarios en MySQL o no hubo conexión.</p>`;

        modal.innerHTML = `
            <div style="width:100%;max-width:640px;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:10px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.5);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                    <h3 style="margin:0;font-size:16px;">Administración de Usuarios - MySQL</h3>
                    <button type="button" id="btnCerrarPestanaUsuarios" style="padding:4px 10px;border:0;border-radius:4px;background:#334155;color:#fff;cursor:pointer;">Cerrar</button>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr 120px auto;gap:8px;margin-bottom:14px;">
                    <input type="text" id="nuevoUsuarioNombre" placeholder="Nombre de usuario" style="padding:7px;border-radius:4px;border:1px solid #475569;background:#1e293b;color:#fff;" />
                    <input type="password" id="nuevoUsuarioClave" placeholder="Clave" style="padding:7px;border-radius:4px;border:1px solid #475569;background:#1e293b;color:#fff;" />
                    <select id="nuevoUsuarioRol" style="padding:7px;border-radius:4px;border:1px solid #475569;background:#1e293b;color:#fff;">
                        <option value="usuario">usuario</option>
                        <option value="lector">lector</option>
                        <option value="administrador">administrador</option>
                    </select>
                    <button type="button" id="btnCrearUsuarioAdmin" style="padding:7px 12px;border:0;border-radius:4px;background:#2563eb;color:#fff;cursor:pointer;">Crear</button>
                </div>
                <div style="max-height:320px;overflow:auto;">${itemsHtml}</div>
            </div>
        `;

        document.body.appendChild(modal);

        document.getElementById("btnCerrarPestanaUsuarios").onclick = () => modal.remove();

        document.getElementById("btnCrearUsuarioAdmin").onclick = async () => {
            if (typeof esAdminActual === "function" && !esAdminActual()) {
                return alert("⚠ Solo el administrador puede crear usuarios.");
            }
            const usuario_cedula = (document.getElementById("nuevoUsuarioNombre")?.value || "").trim();
            const contrasena = (document.getElementById("nuevoUsuarioClave")?.value || "").trim();
            const rol = document.getElementById("nuevoUsuarioRol")?.value || "usuario";
            const correo = `${usuario_cedula.toLowerCase().replace(/\s+/g, "")}@gestor.local`;

            if (!usuario_cedula || !contrasena) return alert("Ingresa usuario y clave.");

            const resPost = await enviarUsuarioMysql("POST", { usuario_cedula, correo, contrasena, rol, activo: 1 });
            if (!resPost.ok) {
                return alert(`⚠ No se pudo crear en MySQL (${resPost.motivo}).`);
            }

            modal.remove();
            await window.abrirPestanaUnicaUsuariosAdmin();
            alert("✔ Usuario creado en MySQL.");
        };

        modal.querySelectorAll("[data-save-idx]").forEach((btn) => {
            btn.onclick = async () => {
                if (typeof esAdminActual === "function" && !esAdminActual()) {
                    return alert("⚠ Solo el administrador puede editar usuarios.");
                }
                const idx = parseInt(btn.getAttribute("data-save-idx"), 10);
                const item = usuariosMysqlCache[idx];
                if (!item) return;

                if (!item.id) {
                    return alert("⚠ El usuario no tiene ID en MySQL.");
                }

                const uInput = modal.querySelector(`[data-edit-user="${idx}"]`);
                const pInput = modal.querySelector(`[data-edit-pass="${idx}"]`);
                const usuario_cedula = (uInput?.value || "").trim();
                const contrasena = (pInput?.value ?? item.contrasena ?? item.clave ?? "").trim();

                if (!usuario_cedula) return alert("El nombre de usuario no puede ir vacío.");
                if (!contrasena) return alert("La contraseña no puede ir vacía.");

                const viejoNombre = item.usuario_cedula || item.usuario;
                const payload = {
                    usuario_cedula,
                    correo: item.correo || `${usuario_cedula.toLowerCase().replace(/\s+/g, "")}@gestor.local`,
                    contrasena,
                    rol: item.rol || "usuario",
                    activo: item.activo ?? 1
                };

                const resPut = await enviarUsuarioMysql("PUT", payload, item.id);
                if (!resPut.ok) {
                    return alert(`⚠ No se pudo guardar en MySQL (${resPut.motivo}).`);
                }

                try {
                    const sesionActual = JSON.parse(localStorage.getItem("sesion_usuario") || "null");
                    if (sesionActual && (sesionActual.user === viejoNombre || sesionActual.usuario === viejoNombre)) {
                        sesionActual.user = usuario_cedula;
                        sesionActual.usuario = usuario_cedula;
                        localStorage.setItem("sesion_usuario", JSON.stringify(sesionActual));
                    }
                } catch (_) {}

                modal.remove();
                await window.abrirPestanaUnicaUsuariosAdmin();
                alert("✔ Contraseña y usuario guardados en MySQL.");
            };
        });

        modal.querySelectorAll("[data-del-idx]").forEach((btn) => {
            btn.onclick = async () => {
                if (typeof esAdminActual === "function" && !esAdminActual()) {
                    return alert("⚠ Solo el administrador puede eliminar usuarios.");
                }
                const idx = parseInt(btn.getAttribute("data-del-idx"), 10);
                const item = usuariosMysqlCache[idx];
                if (!item || !item.id) return;

                if (!confirm(`¿Eliminar al usuario "${item.usuario_cedula || item.usuario}" de MySQL?`)) return;

                const resDel = await enviarUsuarioMysql("DELETE", {}, item.id);
                if (!resDel.ok) {
                    return alert(`⚠ No se pudo eliminar de MySQL (${resDel.motivo}).`);
                }

                modal.remove();
                await window.abrirPestanaUnicaUsuariosAdmin();
                alert("✔ Usuario eliminado de MySQL.");
            };
        });
    };

    document.addEventListener("DOMContentLoaded", () => {
        cargarUsuariosDesdeMysql();
        setTimeout(actualizarPantallaContadores, 200);
    });
    setInterval(actualizarPantallaContadores, 1500);
})();