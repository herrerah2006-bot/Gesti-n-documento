function inicializarAvatarInteractivo() {
    const el = document.getElementById("headerInicialAvatar");
    if (!el) return;
    const ses = obtenerSesionActivaIdx();
    const nombre = ses?.user || ses?.usuario || ses?.nombre || document.getElementById("headerUsuarioTexto")?.textContent?.trim() || "";
    const inicial = nombre ? nombre.charAt(0).toUpperCase() : "";
    el.style.cssText = "display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;";
    el.textContent = inicial;
    if (nombre) el.title = `Inicial de ${nombre}`;
}

function configurarControlesColaDocumentos() {
    const cont = document.getElementById("listaDocumentos");
    if (!cont) return;
    cont.classList.remove("max-h-28");
    cont.classList.add("max-h-44", "overflow-y-auto", "pr-1", "space-y-1.5");
    const caja = cont.parentElement;
    if (!caja || caja.querySelector(".cola-docs-header")) return;
    const orig = caja.querySelector("p");
    const bar = document.createElement("div");
    bar.className = "cola-docs-header flex items-center justify-between gap-2 mb-1.5";
    const span = document.createElement("span");
    span.className = "font-bold text-[11px] text-slate-100";
    span.textContent = orig ? orig.textContent : "Documentos";
    const btn = document.createElement("button");
    btn.id = "btnBorrarColaDocumentos"; btn.type = "button"; btn.textContent = "Borrar cola";
    btn.className = "px-2 py-0.5 bg-slate-700 hover:bg-blue-600 text-slate-100 hover:text-white border border-slate-600 rounded text-[10px] font-semibold cursor-pointer shrink-0";
    btn.addEventListener("click", borrarTodaLaColaDocumentos);
    bar.append(span, btn);
    orig ? orig.replaceWith(bar) : caja.prepend(bar);
}

function limpiarVisorCuartoVacio() {
    siguienteTokenCarga();
    const titulo = document.getElementById("nombreDocumentoVisor");
    const lienzo = document.getElementById("contenedorLienzoVisor");
    if (titulo) titulo.textContent = "Seleccione un documento";
    if (lienzo) {
        const overlay = document.getElementById("overlayCargaDocumento");
        lienzo.innerHTML = `<div id="estadoVacioVisor" class="bg-white shadow-md border border-slate-300 p-8 max-w-xl w-full text-center rounded"><div class="border-2 border-dashed border-slate-300 p-16 rounded bg-slate-50"><p class="text-slate-800 font-bold mb-1">Sin documento seleccionado</p><p class="text-xs text-slate-500">Cuarto personal vacio para este usuario.</p></div></div>`;
        if (overlay) lienzo.appendChild(overlay);
    }
    window.ocultarOverlayCargaDocumento ? window.ocultarOverlayCargaDocumento() : window.terminarCargaDocumento?.();
}

function actualizarListaDocumentos() {
    configurarControlesColaDocumentos();
    const cont = document.getElementById("listaDocumentos");
    if (!cont) return;
    const cNo = document.getElementById("contadorNo");
    if (cNo) cNo.textContent = String(estadoIdx.listaDeArchivos.length);
    if (!estadoIdx.listaDeArchivos.length) { cont.innerHTML = `<p class="text-[11px] text-slate-300 py-1.5">Sin documentos en la cola.</p>`; limpiarVisorCuartoVacio(); return; }
    const idxAct = obtenerIndiceDocumentoActivo();
    const frag = document.createDocumentFragment();
    estadoIdx.listaDeArchivos.forEach((doc, i) => {
        const fila = document.createElement("div");
        fila.className = `flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[12px] transition ${i === idxAct ? "bg-blue-600 font-semibold text-white" : "bg-slate-700/80 hover:bg-slate-700 text-slate-100"}`;
        const link = document.createElement("a");
        link.href = "#"; link.className = "flex-1 truncate cursor-pointer"; link.title = doc.nombre; link.textContent = `📄 ${doc.nombre}`;
        link.addEventListener("click", async (e) => {
            e.preventDefault(); siguienteTokenCarga();
            window.iniciarCargaDocumento?.(doc.nombre);
            estadoIdx.indiceDocumentoActivo = i;
            st?.guardarDocumentoActivoEnCuarto?.(doc.nombre, obtenerClaveUsuarioSiActual());
            actualizarListaDocumentos(); programarSincronizacionEstadoServidor(150); await mostrarEnVisor(doc);
        });
        const del = document.createElement("button");
        del.type = "button"; del.textContent = "✕"; del.title = `Quitar ${doc.nombre} de la cola`;
        del.className = "px-1.5 py-0.5 text-[10px] text-slate-200 hover:text-white hover:bg-slate-600 rounded cursor-pointer shrink-0";
        del.addEventListener("click", async (e) => { e.preventDefault(); e.stopPropagation(); await eliminarDocumentoDeCola(i); });
        fila.append(link, del); frag.appendChild(fila);
    });
    cont.replaceChildren(frag);
}

async function borrarTodaLaColaDocumentos() {
    if (!estadoIdx.listaDeArchivos.length) return alert("No hay documentos en la cola para borrar.");
    if (!confirm(`¿Borrar todos los documentos de la cola (${estadoIdx.listaDeArchivos.length})?`)) return;
    estadoIdx.listaDeArchivos.forEach((d) => { marcarDocumentoComoRetirado(d?.nombre); revocarUrlSiEsBlob(d?.url); });
    estadoIdx.listaDeArchivos = window.listaDeArchivos = []; estadoIdx.indiceDocumentoActivo = 0;
    const u = obtenerClaveUsuarioSiActual();
    st?.guardarListaArchivosSegura?.([], u);
    if (st?.claveDocActivoUsuario) borrarMemoriaIdx(st.claveDocActivoUsuario(u));
    await limpiarEstadoEnServidor(); actualizarListaDocumentos(); limpiarVisorCuartoVacio();
}

async function eliminarDocumentoDeCola(indice) {
    if (indice < 0 || indice >= estadoIdx.listaDeArchivos.length) return;
    const [doc] = estadoIdx.listaDeArchivos.splice(indice, 1);
    const eraActivo = indice === estadoIdx.indiceDocumentoActivo;
    marcarDocumentoComoRetirado(doc?.nombre); revocarUrlSiEsBlob(doc?.url);
    estadoIdx.listaDeArchivos = window.listaDeArchivos = filtrarDocumentosNoRetirados(estadoIdx.listaDeArchivos);
    const u = obtenerClaveUsuarioSiActual();
    st?.guardarListaArchivosSegura?.(estadoIdx.listaDeArchivos, u);
    if (!estadoIdx.listaDeArchivos.length) {
        estadoIdx.indiceDocumentoActivo = 0;
        if (st?.claveDocActivoUsuario) borrarMemoriaIdx(st.claveDocActivoUsuario(u));
        await limpiarEstadoEnServidor(); actualizarListaDocumentos(); limpiarVisorCuartoVacio(); return;
    }
    estadoIdx.indiceDocumentoActivo = Math.max(0, Math.min(indice < estadoIdx.indiceDocumentoActivo ? estadoIdx.indiceDocumentoActivo - 1 : estadoIdx.indiceDocumentoActivo, estadoIdx.listaDeArchivos.length - 1));
    const sig = estadoIdx.listaDeArchivos[estadoIdx.indiceDocumentoActivo];
    st?.guardarDocumentoActivoEnCuarto?.(sig.nombre, u);
    actualizarListaDocumentos(); await sincronizarEstadoConServidorAhora();
    if (eraActivo) await mostrarEnVisor(sig);
}

async function mostrarEnVisor(doc) {
    if (!doc) return;
    const token = siguienteTokenCarga();
    const nombreDoc = doc.nombre || "documento";
    window.iniciarCargaDocumento?.(nombreDoc);
    const idx = obtenerIndiceDocumentoActivo(doc);
    if (idx !== -1) estadoIdx.indiceDocumentoActivo = idx;
    const u = obtenerClaveUsuarioSiActual();
    if (doc.nombre) st?.guardarDocumentoActivoEnCuarto?.(doc.nombre, u);
    const titulo = document.getElementById("nombreDocumentoVisor");
    if (titulo) titulo.textContent = doc.nombre;

    let urlVisor = doc.pdfDataUrl || doc.url || "";
    if ((!urlVisor || urlVisor.startsWith("blob:")) && doc.nombre && st?.obtenerUrlPdfCuartoUsuario) {
        const urlDb = await st.obtenerUrlPdfCuartoUsuario(doc.nombre, u).catch(() => "");
        if (!esTokenVigente(token)) return;
        if (urlDb) urlVisor = doc.url = urlDb;
    }
    if ((!urlVisor || urlVisor.startsWith("blob:")) && doc.driveId) {
        urlVisor = doc.url = `${obtenerUrlBaseApiIdx()}/api/drive/archivo/${encodeURIComponent(doc.driveId)}`;
    }

    const lienzo = document.getElementById("contenedorLienzoVisor");
    if (lienzo && esTokenVigente(token)) {
        const overlay = document.getElementById("overlayCargaDocumento");
        lienzo.innerHTML = urlVisor && esUrlVisorSegura(urlVisor)
            ? `<iframe id="iframeVisorDocumento" src="${escaparHtmlIdx(urlVisor)}" class="w-full h-full border-0 rounded"></iframe>`
            : `<div class="bg-white p-8 border border-slate-300 rounded shadow-md text-center max-w-md"><p class="font-bold text-slate-800 mb-2">${escaparHtmlIdx(doc.nombre)}</p><p class="text-xs text-slate-500">Vuelve a importar este archivo si recargaste la página.</p></div>`;
        if (overlay) lienzo.appendChild(overlay);
    }

    const fin = () => esTokenVigente(token) && window.terminarCargaDocumento?.(nombreDoc);
    const iframe = document.getElementById("iframeVisorDocumento");
    if (iframe && urlVisor && esUrlVisorSegura(urlVisor)) {
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; fin(); } }, 700);
        iframe.addEventListener("load", () => { if (!done) { done = true; clearTimeout(timer); fin(); } }, { once: true });
    } else { await pausaBreve(120); fin(); }
}

async function agregarArchivosALaCola(items, mapearItem) {
    const token = siguienteTokenCarga();
    const u = obtenerClaveUsuarioSiActual();
    const total = Array.isArray(items) ? items.length : 0;
    const primer = String(items?.[0]?.name || items?.[0]?.nombre || "documento.pdf").trim();
    window.iniciarCargaDocumento?.(total > 1 ? `${total} documentos (${primer})` : primer);
    let ultimo = null;
    try {
        for (let i = 0; i < total; i++) {
            if (!esTokenVigente(token)) return;
            const item = items[i];
            const nombre = String(item?.name || item?.nombre || primer).trim();
            window.setProgresoCargaDocumento?.(Math.min(60, 20 + Math.round(((i + 1) / total) * 40)), `Importando ${i + 1} de ${total}: ${nombre}`);
            permitirDocumentoReimportado(nombre);
            const nuevo = await mapearItem(item, u);
            if (!esTokenVigente(token) || !nuevo) continue;
            permitirDocumentoReimportado(nuevo.nombre);
            estadoIdx.listaDeArchivos.push(nuevo);
            estadoIdx.indiceDocumentoActivo = estadoIdx.listaDeArchivos.length - 1;
            st?.guardarDocumentoActivoEnCuarto?.(nuevo.nombre, u);
            ultimo = nuevo;
            if ((i + 1) % 2 === 0) await pausaBreve(50);
        }
        if (!esTokenVigente(token) || !ultimo) { if (esTokenVigente(token)) await window.terminarCargaDocumento?.(); return; }
        estadoIdx.listaDeArchivos = window.listaDeArchivos = filtrarDocumentosNoRetirados(estadoIdx.listaDeArchivos);
        st?.guardarListaArchivosSegura?.(estadoIdx.listaDeArchivos, u);
        actualizarListaDocumentos(); await sincronizarEstadoConServidorAhora();
        if (esTokenVigente(token)) await mostrarEnVisor(ultimo);
    } catch (e) { if (esTokenVigente(token)) await window.terminarCargaDocumento?.(); throw e; }
}

async function cargarCuartoDeUsuario(usuarioClave = obtenerClaveUsuarioSiActual()) {
    inicializarAvatarInteractivo(); configurarControlesColaDocumentos();
    window.procesarEventosBorradoReportes?.();
    const estadoSrv = await obtenerEstadoDesdeServidor();
    const baseUrl = obtenerUrlBaseApiIdx();
    let cola = st?.obtenerListaArchivosSegura ? [...st.obtenerListaArchivosSegura(usuarioClave)] : [...(leerMemoriaIdx(st?.claveSesionArchivos?.(usuarioClave) || `archivos_${usuarioClave}`, []) || [])];
    if (estadoSrv && Array.isArray(estadoSrv.cola)) {
        const srv = filtrarDocumentosNoRetirados(estadoSrv.cola);
        if (srv.length) {
            const mapaLocal = new Map(filtrarDocumentosNoRetirados(cola).map((d) => [String(d?.nombre || "").trim(), d]));
            cola = srv.map((it) => {
                const nombre = String(it?.nombre || "").trim();
                const loc = mapaLocal.get(nombre) || {};
                const pdf = typeof it.pdfDataUrl === "string" && it.pdfDataUrl.startsWith("data:application/pdf") ? it.pdfDataUrl : "";
                const url = pdf || (loc.url && !String(loc.url).startsWith("blob:") ? loc.url : "") || it.url || (it.driveId ? `${baseUrl}/api/drive/archivo/${encodeURIComponent(it.driveId)}` : "");
                return { ...loc, nombre, origen: it.origen || loc.origen || "local", driveId: it.driveId || loc.driveId, pdfDataUrl: pdf || loc.pdfDataUrl, url };
            });
        } else if (!estadoSrv.cola.length) cola = [];
    }
    estadoIdx.listaDeArchivos = window.listaDeArchivos = filtrarDocumentosNoRetirados(cola);
    st?.guardarListaArchivosSegura?.(estadoIdx.listaDeArchivos, usuarioClave);
    const borradorSrv = estadoSrv?.borrador && typeof estadoSrv.borrador === "object" ? estadoSrv.borrador : {};
    document.querySelectorAll(SELECTOR_CAMPOS_FORM).forEach((el) => {
        if (!el.id || el.id === "fechaProceso") return;
        const val = Object.prototype.hasOwnProperty.call(borradorSrv, el.id) ? String(borradorSrv[el.id] ?? "") : (st?.obtenerBorradorInput?.(el.id, usuarioClave) || "");
        if (val !== "") el.value = val;
    });
    ponerFechaActualHoy(false);
    await sincronizarContadorSiDesdeServidor(usuarioClave, { permitirBajar: false });
    if (estadoIdx.listaDeArchivos.length) {
        const cand = estadoSrv?.documentoActivo || st?.obtenerDocumentoActivoEnCuarto?.(usuarioClave) || "";
        const nom = esDocumentoBloqueadoPorIndexacion(cand) ? estadoIdx.listaDeArchivos[0].nombre : cand;
        const i = estadoIdx.listaDeArchivos.findIndex((d) => d.nombre === nom);
        estadoIdx.indiceDocumentoActivo = i !== -1 ? i : 0;
        actualizarListaDocumentos(); await mostrarEnVisor(estadoIdx.listaDeArchivos[estadoIdx.indiceDocumentoActivo]);
    } else { estadoIdx.indiceDocumentoActivo = 0; actualizarListaDocumentos(); limpiarVisorCuartoVacio(); }
}

const actualizarVisorPagina = () => { const el = document.getElementById("indicadorPagina"); if (el) el.textContent = `${estadoIdx.paginaActual} / ${estadoIdx.totalPaginas}`; };