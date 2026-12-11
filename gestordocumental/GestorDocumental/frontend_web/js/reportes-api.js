window.ReportesApi = (() => {
    const URL_BACKEND_EXTERNO = "https://gesti-n-documento.onrender.com";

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

    function extraerIdUnicoFila(r) {
        if (!r || typeof r !== "object") return "";
        return String(
            r.idUnicoFila ??
            r.id_unico_fila ??
            r.idUnico ??
            r.id_unico ??
            r.filaId ??
            r.fila_id ??
            r.idRegistro ??
            r.id_registro ??
            ""
        ).trim();
    }

    async function listarClientes() {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(`${baseUrl}/api/clientes?_ts=${Date.now()}`, {
            method: "GET",
            cache: "no-store"
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return Array.isArray(data)
            ? data
            : (Array.isArray(data.data) ? data.data : (Array.isArray(data.registros) ? data.registros : []));
    }

    async function actualizarCliente(idMysql, payload) {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(`${baseUrl}/api/clientes/${idMysql}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify(payload)
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status === "error") {
            throw new Error(data.mensaje || `HTTP ${resp.status}`);
        }
        return data;
    }

    async function eliminarCliente(idMysql) {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(`${baseUrl}/api/clientes/${idMysql}`, {
            method: "DELETE"
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status === "error") {
            throw new Error(data.mensaje || `HTTP ${resp.status}`);
        }
        return data;
    }

    async function crearCliente(payload) {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(`${baseUrl}/api/clientes`, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify(payload)
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status === "error") {
            throw new Error(data.mensaje || `HTTP ${resp.status}`);
        }
        return data;
    }

    return {
        obtenerBaseUrl,
        extraerIdRegistro,
        extraerIdUnicoFila,
        listarClientes,
        actualizarCliente,
        eliminarCliente,
        crearCliente
    };
})();