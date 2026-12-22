window.ReportesApi = (() => {
    function obtenerBaseUrl() {
        if (typeof window.obtenerUrlBaseBackend === "function") {
            const base = String(window.obtenerUrlBaseBackend() || "").trim().replace(/\/+$/, "");
            if (base) return base;
        }
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }
        if (window.location.protocol === "http:" || window.location.protocol === "https:") {
            return window.location.origin;
        }
        return "";
    }

    function construirOpcionesAuth(metodo, body = null) {
        const headers = {};
        if (body !== null) {
            headers["Content-Type"] = "application/json; charset=UTF-8";
        }

        const seg = window.SeguridadCentral || window.seguridadCentral;
        if (seg && typeof seg.obtenerToken === "function") {
            const token = seg.obtenerToken();
            if (token) {
                headers["Authorization"] = `Bearer ${token}`;
            }
        } else if (seg && seg.token) {
            headers["Authorization"] = `Bearer ${seg.token}`;
        }

        const opciones = {
            method: metodo,
            credentials: "include",
            headers
        };

        if (metodo === "GET") {
            opciones.cache = "no-store";
        }
        if (body !== null) {
            opciones.body = JSON.stringify(body);
        }

        return opciones;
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
        const resp = await fetch(`${baseUrl}/api/clientes?_ts=${Date.now()}`, construirOpcionesAuth("GET"));
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return Array.isArray(data)
            ? data
            : (Array.isArray(data.data) ? data.data : (Array.isArray(data.registros) ? data.registros : []));
    }

    async function actualizarCliente(idMysql, payload) {
        const baseUrl = obtenerBaseUrl();
        const idSeguro = encodeURIComponent(String(idMysql ?? "").trim());
        const resp = await fetch(
            `${baseUrl}/api/clientes/${idSeguro}`,
            construirOpcionesAuth("PUT", payload)
        );
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status === "error") {
            throw new Error(data.mensaje || `HTTP ${resp.status}`);
        }
        return data;
    }

    async function eliminarCliente(idMysql) {
        const baseUrl = obtenerBaseUrl();
        const idSeguro = encodeURIComponent(String(idMysql ?? "").trim());
        const resp = await fetch(`${baseUrl}/api/clientes/${idSeguro}`, construirOpcionesAuth("DELETE"));
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.status === "error") {
            throw new Error(data.mensaje || `HTTP ${resp.status}`);
        }
        return data;
    }

    async function crearCliente(payload) {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(
            `${baseUrl}/api/clientes`,
            construirOpcionesAuth("POST", payload)
        );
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