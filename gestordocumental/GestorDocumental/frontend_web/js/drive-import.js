let carpetaActualAlias = "raiz";
let historialCarpetas = [];
let seleccionadosModal = new Map();
const mapaAliasCarpetas = new Map([["raiz", "raiz"]]);
let contadorAlias = 0;

function registrarAliasCarpeta(idReal) {
    if (!idReal || idReal === "raiz") return "raiz";
    for (const [alias, real] of mapaAliasCarpetas.entries()) {
        if (real === idReal) return alias;
    }
    contadorAlias += 1;
    const nuevoAlias = `dir_${contadorAlias}`;
    mapaAliasCarpetas.set(nuevoAlias, idReal);
    return nuevoAlias;
}

function resolverIdDesdeAlias(alias) {
    if (!alias || alias === "raiz") return "";
    return mapaAliasCarpetas.get(alias) || "";
}

function obtenerBaseBackendDrive() {
    if (window.__BACKEND_URL__) {
        return String(window.__BACKEND_URL__).replace(/\/+$/, "");
    }
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
        return "http://localhost:3000";
    }
    return "";
}

function obtenerHeadersDrive() {
    const headers = { "Accept": "application/json" };
    const seg = window.SeguridadCentral || window.seguridadCentral || null;
    const sesion = (seg && typeof seg.obtenerSesion === "function" ? seg.obtenerSesion() : null)
        || seg?.sesionActual
        || seg?.sesion
        || window.__SESION_ACTIVA__
        || null;
    const token = (seg && typeof seg.obtenerToken === "function" ? seg.obtenerToken() : "")
        || sesion?.token
        || sesion?.accessToken
        || seg?.token
        || "";
    if (token) {
        headers.Authorization = `Bearer ${String(token).trim()}`;
    }
    return headers;
}

function fetchDrive(url, opciones = {}) {
    return fetch(url, {
        credentials: "include",
        cache: "no-store",
        ...opciones,
        headers: {
            ...obtenerHeadersDrive(),
            ...(opciones.headers || {})
        }
    });
}

function iniciarImportacionDrive() {
    abrirSelectorDrive();
}

function abrirSelectorDrive() {
    carpetaActualAlias = "raiz";
    historialCarpetas = [];
    seleccionadosModal.clear();

    let modal = document.getElementById("modalDrivePersonalizado");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "modalDrivePersonalizado";
        modal.className = "fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4";
        modal.innerHTML = `
            <div class="bg-white rounded-lg shadow-xl w-full max-w-lg border border-gray-200 overflow-hidden text-xs">
                <div class="flex items-center justify-between px-4 py-2.5 border-b bg-slate-50">
                    <div>
                        <div class="font-bold text-slate-800 text-sm">Google Drive (PDFs y Carpetas)</div>
                        <div id="rutaCarpetaDrive" class="text-[11px] text-gray-500">Carpeta compartida</div>
                    </div>
                    <button id="cerrarModalDrive" type="button" class="text-gray-400 hover:text-gray-700 text-sm cursor-pointer">✕</button>
                </div>
                <div class="px-4 py-2 border-b flex items-center justify-between bg-white">
                    <button id="btnVolverCarpetaDrive" type="button" class="text-blue-600 hover:underline disabled:opacity-40 cursor-pointer" disabled>
                        &lt; Volver atrás
                    </button>
                    <span id="contadorSeleccionDrive" class="text-gray-600">0 seleccionados</span>
                </div>
                <div id="listaItemsDrive" class="max-h-72 overflow-y-auto divide-y divide-gray-100"></div>
                <div class="px-4 py-2.5 border-t bg-slate-50 flex justify-end gap-2">
                    <button id="btnCancelarDrive" type="button" class="px-3 py-1.5 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 cursor-pointer">
                        Cancelar
                    </button>
                    <button id="btnConfirmarDrive" type="button" class="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold hover:bg-blue-500 cursor-pointer">
                        Importar seleccionados
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById("cerrarModalDrive").onclick = cerrarModalDrive;
        document.getElementById("btnCancelarDrive").onclick = cerrarModalDrive;
        document.getElementById("btnVolverCarpetaDrive").onclick = volverCarpetaDrive;
        document.getElementById("btnConfirmarDrive").onclick = importarSeleccionModalDrive;
    }

    modal.classList.remove("hidden");
    cargarContenidoCarpetaDrive("raiz", "Carpeta compartida");
}

function cerrarModalDrive() {
    const modal = document.getElementById("modalDrivePersonalizado");
    if (modal) modal.classList.add("hidden");
}

async function cargarContenidoCarpetaDrive(aliasCarpeta, nombreCarpeta) {
    carpetaActualAlias = aliasCarpeta || "raiz";
    document.getElementById("rutaCarpetaDrive").textContent = nombreCarpeta;
    document.getElementById("btnVolverCarpetaDrive").disabled = historialCarpetas.length === 0;

    const contenedor = document.getElementById("listaItemsDrive");
    contenedor.innerHTML = `<div class="p-4 text-center text-gray-500">Cargando elementos de Drive...</div>`;

    try {
        const base = obtenerBaseBackendDrive();
        const resp = await fetchDrive(`${base}/api/drive/listar`);

        if (!resp.ok) {
            const msg = resp.status === 401
                ? "Sesión no válida o cookie bloqueada (401). Inicia sesión de nuevo."
                : "No se pudo leer Google Drive desde el servidor.";
            contenedor.innerHTML = `<div class="p-4 text-center text-red-600">${msg}</div>`;
            return;
        }

        const data = await resp.json();
        const items = data.files || data.items || [];

        if (items.length === 0) {
            contenedor.innerHTML = `<div class="p-6 text-center text-gray-400">No hay carpetas ni PDFs aquí.</div>`;
            return;
        }

        contenedor.innerHTML = "";
        items.forEach(item => {
            const esCarpeta = item.mimeType === "application/vnd.google-apps.folder";
            const aliasItem = registrarAliasCarpeta(item.id);
            const fila = document.createElement("div");
            fila.className = "flex items-center justify-between px-4 py-2 hover:bg-slate-50 gap-2";

            const izq = document.createElement("div");
            izq.className = "flex items-center gap-2 min-w-0 flex-1";

            const check = document.createElement("input");
            check.type = "checkbox";
            check.checked = seleccionadosModal.has(aliasItem);
            check.className = "cursor-pointer";
            check.onchange = () => {
                if (check.checked) {
                    seleccionadosModal.set(aliasItem, { ...item, alias: aliasItem });
                } else {
                    seleccionadosModal.delete(aliasItem);
                }
                actualizarContadorDrive();
            };

            const nombre = document.createElement("span");
            nombre.className = "truncate text-slate-800";
            nombre.textContent = `${esCarpeta ? "📁" : "📄"} ${item.name}`;

            izq.appendChild(check);
            izq.appendChild(nombre);
            fila.appendChild(izq);

            if (esCarpeta) {
                const btnAbrir = document.createElement("button");
                btnAbrir.type = "button";
                btnAbrir.className = "text-blue-600 hover:underline text-[11px] shrink-0 cursor-pointer";
                btnAbrir.textContent = "Abrir →";
                btnAbrir.onclick = () => {
                    historialCarpetas.push({
                        alias: carpetaActualAlias,
                        nombre: nombreCarpeta
                    });
                    cargarContenidoCarpetaDrive(aliasItem, `${nombreCarpeta} / ${item.name}`);
                };
                fila.appendChild(btnAbrir);
            }

            contenedor.appendChild(fila);
        });

        actualizarContadorDrive();
    } catch (err) {
        console.error("Error al consultar Drive en backend:", err);
        contenedor.innerHTML = `<div class="p-4 text-center text-red-600">Error de conexión con el servidor.</div>`;
    }
}

function volverCarpetaDrive() {
    const anterior = historialCarpetas.pop();
    if (anterior) {
        cargarContenidoCarpetaDrive(anterior.alias, anterior.nombre);
    }
}

function actualizarContadorDrive() {
    const el = document.getElementById("contadorSeleccionDrive");
    if (el) el.textContent = `${seleccionadosModal.size} seleccionados`;
}

async function importarSeleccionModalDrive() {
    const seleccionados = Array.from(seleccionadosModal.values());
    if (seleccionados.length === 0) {
        alert("Selecciona al menos un PDF o carpeta.");
        return;
    }

    cerrarModalDrive();
    const listaFinalPdfs = [];

    for (const item of seleccionados) {
        if (item.mimeType === "application/vnd.google-apps.folder") {
            const pdfsCarpeta = await listarPdfsEnCarpeta();
            listaFinalPdfs.push(...pdfsCarpeta);
        } else if (item.mimeType === "application/pdf") {
            const idReal = item.id || resolverIdDesdeAlias(item.alias);
            if (idReal) {
                listaFinalPdfs.push({ id: idReal, name: item.name });
            }
        }
    }

    if (listaFinalPdfs.length === 0) {
        alert("No se encontraron archivos PDF dentro de la selección.");
        return;
    }

    const base = obtenerBaseBackendDrive();
    const archivosConvertidos = [];
    let errores = 0;

    for (const pdfMeta of listaFinalPdfs) {
        const resp = await fetchDrive(`${base}/api/drive/archivo/${encodeURIComponent(pdfMeta.id)}`, {
            headers: { "Accept": "application/pdf" }
        });
        if (!resp.ok) {
            errores += 1;
            continue;
        }
        const blob = await resp.blob();
        archivosConvertidos.push(new File([blob], pdfMeta.name, { type: "application/pdf" }));
        await new Promise(r => setTimeout(r, 30));
    }

    if (archivosConvertidos.length === 0) {
        await window.terminarCargaDocumento?.();
        if (errores > 0) {
            alert("No se pudieron descargar los PDFs de Drive (403 Forbidden).");
        }
        return;
    }

    const inputLocal = document.getElementById("inputArchivoPdf");
    if (inputLocal) {
        const dt = new DataTransfer();
        archivosConvertidos.forEach(f => dt.items.add(f));
        inputLocal.files = dt.files;
        inputLocal.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (typeof window.importarDocumentosDesdeDrive === "function") {
        await window.importarDocumentosDesdeDrive(
            archivosConvertidos.map((f, i) => ({
                id: listaFinalPdfs[i]?.id,
                nombre: f.name,
                blob: f,
                origen: "drive"
            }))
        );
    }
}

async function listarPdfsEnCarpeta() {
    try {
        const base = obtenerBaseBackendDrive();
        const resp = await fetchDrive(`${base}/api/drive/pdfs`);
        if (!resp.ok) return [];
        const json = await resp.json();
        return json.files || json.pdfs || [];
    } catch (err) {
        console.error("Error al listar PDFs en carpeta:", err);
        return [];
    }
}