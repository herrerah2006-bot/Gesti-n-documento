window.ReportesApi = (() => {
    const cacheHoras = new Map();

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

    function extraerHoraRegistro(r) {
        if (!r || typeof r !== "object") return "";
        return String(
            r.horaRegistro ??
            r.hora_registro ??
            r.horaIndexacion ??
            r.hora_indexacion ??
            r.fechaCreacion ??
            r.fecha_creacion ??
            r.createdAt ??
            r.created_at ??
            ""
        ).trim();
    }

    function guardarHoraEnCache(registro, hora) {
        if (!registro || !hora) return;
        const id = extraerIdRegistro(registro);
        const archivo = String(registro.archivo || "").trim().toLowerCase();
        if (id !== null) cacheHoras.set(`id:${id}`, hora);
        if (archivo) cacheHoras.set(`arch:${archivo}`, hora);
    }

    function obtenerHoraDesdeCache(registro) {
        if (!registro) return "";
        const id = extraerIdRegistro(registro);
        const archivo = String(registro.archivo || "").trim().toLowerCase();
        if (id !== null && cacheHoras.has(`id:${id}`)) return cacheHoras.get(`id:${id}`);
        if (archivo && cacheHoras.has(`arch:${archivo}`)) return cacheHoras.get(`arch:${archivo}`);
        return "";
    }

    async function listarClientes() {
        const baseUrl = obtenerBaseUrl();
        const resp = await fetch(`${baseUrl}/api/clientes?_ts=${Date.now()}`, construirOpcionesAuth("GET"));
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        const lista = Array.isArray(data)
            ? data
            : (Array.isArray(data.data) ? data.data : (Array.isArray(data.registros) ? data.registros : []));

        return lista.map((r) => {
            const horaApi = extraerHoraRegistro(r);
            if (horaApi) {
                guardarHoraEnCache(r, horaApi);
                return r;
            }
            const horaCache = obtenerHoraDesdeCache(r);
            return horaCache ? { ...r, hora_registro: horaCache, horaRegistro: horaCache } : r;
        });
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
        const horaPayload = extraerHoraRegistro(payload);
        if (horaPayload) guardarHoraEnCache({ ...payload, id: idMysql }, horaPayload);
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
        const horaPayload = extraerHoraRegistro(payload);
        if (horaPayload) {
            const idCreado = extraerIdRegistro(data) ?? data?.data?.id ?? null;
            guardarHoraEnCache({ ...payload, id: idCreado }, horaPayload);
        }
        return data;
    }

    return {
        obtenerBaseUrl,
        extraerIdRegistro,
        extraerIdUnicoFila,
        extraerHoraRegistro,
        listarClientes,
        actualizarCliente,
        eliminarCliente,
        crearCliente
    };
})();