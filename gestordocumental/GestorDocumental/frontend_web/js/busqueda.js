document.addEventListener("DOMContentLoaded", () => {
    const tbody = document.getElementById("tablaBusquedaBody");
    const inputFolio = document.getElementById("buscarFolio");
    const inputCliente = document.getElementById("buscarCliente");
    const inputDistribuidor = document.getElementById("buscarDistribuidor");
    const btnLimpiar = document.getElementById("btnLimpiarBusqueda");
    const btnActualizar = document.getElementById("btnActualizarInformacion") || document.getElementById("btnActualizar");

    if (!tbody) return;

    const RUTA_CONTRATOS = "/api/clientes";
    const CACHE_TTL_MS = 60000;
    const MAX_FILAS = 50;

    const cacheMemoria = new Map();
    let registrosMemoria = [];
    let cargandoRed = false;
    let timerFiltro = null;

    function obtenerUrlBackendLocal() {
        try {
            if (typeof window.obtenerUrlBaseBackend === "function" && window.obtenerUrlBaseBackend !== obtenerUrlBackendLocal) {
                const u = window.obtenerUrlBaseBackend();
                if (u && String(u).trim()) return String(u).trim().replace(/\/+$/, "");
            }
        } catch (_) {}

        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }

        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }

        return "";
    }

    function obtenerInstanciaSeguridad() {
        return window.SeguridadCentral || window.seguridadCentral || null;
    }

    function obtenerSesionActiva() {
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

    function obtenerHeadersAuth() {
        const headers = { "Accept": "application/json" };
        const seg = obtenerInstanciaSeguridad();
        const sesion = obtenerSesionActiva();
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

    function obtenerClaveUsuario() {
        const sesion = obtenerSesionActiva();
        const raw = sesion && (sesion.user || sesion.usuario || sesion.nombre)
            ? String(sesion.user || sesion.usuario || sesion.nombre).trim().toLowerCase()
            : "sesion_actual";
        return raw.replace(/[^a-z0-9_-]/g, "_") || "sesion_actual";
    }

    function obtenerClaveCache() {
        return `gd_busq_${obtenerClaveUsuario()}`;
    }

    function leerCache() {
        const clave = obtenerClaveCache();
        const entrada = cacheMemoria.get(clave);
        if (!entrada || !Array.isArray(entrada.items)) return null;
        if (Date.now() - entrada.ts > CACHE_TTL_MS) {
            cacheMemoria.delete(clave);
            return null;
        }
        return entrada.items;
    }

    function guardarCache(items) {
        cacheMemoria.set(obtenerClaveCache(), { ts: Date.now(), items });
    }

    function obtenerFiltros() {
        return {
            folio: (inputFolio?.value || "").toLowerCase().trim(),
            cliente: (inputCliente?.value || "").toLowerCase().trim(),
            dist: (inputDistribuidor?.value || "").toLowerCase().trim()
        };
    }

    function tieneFiltro(f = obtenerFiltros()) {
        return Boolean(f.folio || f.cliente || f.dist);
    }

    function mostrarMensaje(texto) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="p-4 text-center text-gray-500">${texto}</td>
            </tr>
        `;
    }

    function extraerLista(data) {
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.contratos)) return data.contratos;
        if (data && Array.isArray(data.documentos)) return data.documentos;
        if (data && Array.isArray(data.datos)) return data.datos;
        if (data && Array.isArray(data.data)) return data.data;
        return null;
    }

    async function obtenerRegistros({ forzarRed = false } = {}) {
        if (!forzarRed) {
            if (registrosMemoria.length > 0) return registrosMemoria;
            const cached = leerCache();
            if (cached) {
                registrosMemoria = cached;
                return registrosMemoria;
            }
        }

        if (cargandoRed) return registrosMemoria;
        cargandoRed = true;

        try {
            const base = obtenerUrlBackendLocal();
            const resp = await fetch(`${base}${RUTA_CONTRATOS}`, {
                method: "GET",
                credentials: "include",
                headers: obtenerHeadersAuth()
            });
            if (resp.ok) {
                const json = await resp.json();
                const lista = extraerLista(json);
                if (lista) {
                    registrosMemoria = lista;
                    guardarCache(lista);
                }
            }
        } catch {
            // Evita romper la UI si falla la red
        } finally {
            cargandoRed = false;
        }

        return registrosMemoria;
    }

    function pintarFilas(lista) {
        if (!lista || lista.length === 0) {
            mostrarMensaje("No se encontraron contratos con esos criterios.");
            return;
        }

        const visibles = lista.slice(0, MAX_FILAS);
        const frag = document.createDocumentFragment();

        for (let i = 0; i < visibles.length; i++) {
            const item = visibles[i];
            const tr = document.createElement("tr");
            tr.className = "border-b border-gray-200 hover:bg-gray-50 text-center";

            const folio = item.nroContrato || item.folio || "";
            const cliente = item.nombreCliente || item.cliente || "";
            const dist = item.nroDistribuidor || item.distribuidor || "";
            const empresa = item.nombreEmpresa || item.empresa || "";
            const obs = item.observaciones || item.obsHojas || "";

            tr.innerHTML = `
                <td class="p-2 border-r">${item.fechaProceso || ""}</td>
                <td class="p-2 border-r">${item.fechaContrato || ""}</td>
                <td class="p-2 border-r">${dist}</td>
                <td class="p-2 border-r font-semibold text-indigo-700">${folio}</td>
                <td class="p-2 border-r">${cliente}</td>
                <td class="p-2 border-r">${empresa}</td>
                <td class="p-2">${obs}</td>
            `;
            frag.appendChild(tr);
        }

        tbody.replaceChildren(frag);

        if (lista.length > MAX_FILAS) {
            const aviso = document.createElement("tr");
            aviso.innerHTML = `
                <td colspan="7" class="p-2 text-center text-amber-700 bg-amber-50">
                    Mostrando ${MAX_FILAS} de ${lista.length} coincidencias. Escribe más detalle para acotar.
                </td>
            `;
            tbody.appendChild(aviso);
        }
    }

    async function ejecutarFiltro() {
        const filtros = obtenerFiltros();
        if (!tieneFiltro(filtros)) {
            mostrarMensaje("Ingresa un criterio de búsqueda para mostrar registros.");
            return;
        }

        const fuente = await obtenerRegistros({ forzarRed: false });
        const filtrados = fuente.filter((item) => {
            const f = String(item.nroContrato || item.folio || "").toLowerCase();
            const c = String(item.nombreCliente || item.cliente || "").toLowerCase();
            const d = String(item.nroDistribuidor || item.distribuidor || "").toLowerCase();
            return f.includes(filtros.folio) && c.includes(filtros.cliente) && d.includes(filtros.dist);
        });

        pintarFilas(filtrados);
    }

    function programarFiltro() {
        clearTimeout(timerFiltro);
        timerFiltro = setTimeout(ejecutarFiltro, 300);
    }

    inputFolio?.addEventListener("input", programarFiltro);
    inputCliente?.addEventListener("input", programarFiltro);
    inputDistribuidor?.addEventListener("input", programarFiltro);

    btnLimpiar?.addEventListener("click", () => {
        clearTimeout(timerFiltro);
        if (inputFolio) inputFolio.value = "";
        if (inputCliente) inputCliente.value = "";
        if (inputDistribuidor) inputDistribuidor.value = "";
        mostrarMensaje("Ingresa un criterio de búsqueda para mostrar registros.");
    });

    btnActualizar?.addEventListener("click", async () => {
        const textoPrevio = btnActualizar.textContent;
        btnActualizar.disabled = true;
        btnActualizar.textContent = "Actualizando...";
        try {
            await obtenerRegistros({ forzarRed: true });
            if (tieneFiltro()) {
                await ejecutarFiltro();
            }
        } finally {
            btnActualizar.disabled = false;
            btnActualizar.textContent = textoPrevio;
        }
    });

    window.addEventListener("seguridad:sesion-actualizada", async () => {
        registrosMemoria = [];
        cacheMemoria.clear();
        if (tieneFiltro()) {
            await ejecutarFiltro();
        }
    });

    mostrarMensaje("Ingresa un criterio de búsqueda para mostrar registros.");
});