(function () {
    let usuariosMysqlCache = [];
    let tsCacheUsuarios = 0;
    let ultimoUsuarioRenderPanel = null;
    let ultimoRolRenderPanel = null;

    const URL_BACKEND_POR_DEFECTO = "https://gesti-n-documento.onrender.com";
    const CACHE_TTL_MS = 45000;
    const FETCH_TIMEOUT_MS = 10000;

    function obtenerUrlBackendLocal() {
        try {
            if (typeof window.obtenerUrlBaseBackend === "function") {
                const u = window.obtenerUrlBaseBackend();
                if (u && String(u).trim()) return String(u).trim().replace(/\/+$/, "");
            }
        } catch (_) {}

        try {
            if (typeof obtenerUrlBaseBackend === "function") {
                const u = obtenerUrlBaseBackend();
                if (u && String(u).trim()) return String(u).trim().replace(/\/+$/, "");
            }
        } catch (_) {}

        if (typeof window.URL_BACKEND === "string" && window.URL_BACKEND.trim()) {
            return window.URL_BACKEND.trim().replace(/\/+$/, "");
        }

        try {
            const guardada = localStorage.getItem("url_backend");
            if (guardada && guardada.trim()) {
                return guardada.trim().replace(/\/+$/, "");
            }
        } catch (_) {}

        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }

        if (URL_BACKEND_POR_DEFECTO && URL_BACKEND_POR_DEFECTO.trim()) {
            return URL_BACKEND_POR_DEFECTO.trim().replace(/\/+$/, "");
        }

        return window.location.origin;
    }

    if (typeof window.obtenerUrlBaseBackend !== "function") {
        window.obtenerUrlBaseBackend = obtenerUrlBackendLocal;
    }

    async function fetchConTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }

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

    function invalidarCacheUsuarios() {
        usuariosMysqlCache = [];
        tsCacheUsuarios = 0;
    }

    async function cargarUsuariosDesdeMysql({ forzarRed = false } = {}) {
        if (!forzarRed && usuariosMysqlCache.length > 0 && (Date.now() - tsCacheUsuarios) < CACHE_TTL_MS) {
            return usuariosMysqlCache;
        }

        const baseUrl = obtenerUrlBackendLocal();
        if (!baseUrl) {
            console.error("❌ Sin URL de backend para cargar usuarios desde MySQL.");
            return [];
        }

        try {
            const resp = await fetchConTimeout(`${baseUrl}/api/usuarios`, { method: "GET" });
            if (!resp.ok) {
                console.error(`❌ Error HTTP ${resp.status} al cargar usuarios desde MySQL.`);
                return [];
            }
            const data = await resp.json();
            const lista = Array.isArray(data)
                ? data
                : (Array.isArray(data.usuarios) ? data.usuarios : (Array.isArray(data.data) ? data.data : []));

            usuariosMysqlCache = lista.map(normalizarFilaMysql).filter((u) => u.usuario);
            tsCacheUsuarios = Date.now();
            return usuariosMysqlCache;
        } catch (err) {
            if (err && err.name === "AbortError") {
                console.warn("⏱ Tiempo de espera agotado al consultar usuarios en MySQL.");
            } else {
                console.error("❌ Error de conexión al cargar usuarios desde MySQL:", err);
            }
            return [];
        }
    }

    async function enviarUsuarioMysql(metodo, payload, id = null) {
        const baseUrl = obtenerUrlBackendLocal();
        if (!baseUrl) {
            return { ok: false, motivo: "No hay URL de backend configurada." };
        }

        const rutaBase = `${baseUrl}/api/usuarios`;
        const url = id !== null && id !== undefined && id !== "" ? `${rutaBase}/${id}` : rutaBase;

        try {
            const resp = await fetchConTimeout(url, {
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
            const motivo = err && err.name === "AbortError"
                ? "Tiempo de espera agotado con el servidor."
                : (err.message || "No se pudo conectar con el servidor/MySQL.");
            console.error(`❌ [${metodo} ${url}] Fallo de conexión a MySQL/backend:`, err);
            return { ok: false, motivo };
        }
    }

    function actualizarPantallaContadores(forzarPanel = false) {
        const st = window.IndexamientoStorage;
        const usuarioActual = st && typeof st.obtenerClaveUsuarioActual === "function"
            ? st.obtenerClaveUsuarioActual()
            : "";
        const spanSi = document.getElementById("contadorSi");
        const esAdmin = typeof esAdminActual === "function" && esAdminActual();

        if (typeof procesarEventosBorradoReportes === "function") {
            procesarEventosBorradoReportes();
        }
        if (typeof renderizarContadorSiCuarto === "function") {
            renderizarContadorSiCuarto(usuarioActual);
        }
        if (spanSi && st && typeof st.obtenerContadorSiCuarto === "function") {
            spanSi.innerText = st.obtenerContadorSiCuarto(usuarioActual);
        }

        let panelAdmin = document.getElementById("panelContadoresUsuariosAdmin");
        if (!esAdmin) {
            if (panelAdmin) panelAdmin.remove();
            ultimoUsuarioRenderPanel = usuarioActual;
            ultimoRolRenderPanel = false;
            return;
        }

        const destinoAdmin = document.getElementById("contenedorAdminLateral");
        const anchor = destinoAdmin || (spanSi ? spanSi.parentElement : null);
        if (!anchor) return;

        if (!forzarPanel && panelAdmin && ultimoUsuarioRenderPanel === usuarioActual && ultimoRolRenderPanel === esAdmin) {
            if (destinoAdmin && panelAdmin.parentElement !== destinoAdmin) {
                destinoAdmin.appendChild(panelAdmin);
            }
            return;
        }

        ultimoUsuarioRenderPanel = usuarioActual;
        ultimoRolRenderPanel = esAdmin;

        if (!panelAdmin) {
            panelAdmin = document.createElement("div");
            panelAdmin.id = "panelContadoresUsuariosAdmin";
            panelAdmin.className = "admin-panel-box";
            anchor.appendChild(panelAdmin);
        } else if (panelAdmin.parentElement !== anchor) {
            anchor.appendChild(panelAdmin);
        }

        panelAdmin.innerHTML = `
            <div class="admin-panel-title">Administración (MySQL)</div>
            <div class="admin-panel-actions">
                <button type="button" id="btnAbrirGestorUsuariosAdmin" class="admin-btn-primary">Pestaña Usuarios</button>
            </div>
        `;

        const btnGestor = document.getElementById("btnAbrirGestorUsuariosAdmin");
        if (btnGestor) {
            btnGestor.onclick = () => window.abrirPestanaUnicaUsuariosAdmin();
        }
    }

    window.abrirPestanaUnicaUsuariosAdmin = async function (forzarRecarga = false) {
        if (typeof esAdminActual === "function" && !esAdminActual()) {
            alert("⚠ Acceso denegado: solo el administrador puede gestionar usuarios.");
            return;
        }

        const lista = await cargarUsuariosDesdeMysql({ forzarRed: forzarRecarga });

        let modal = document.getElementById("pestanaUnicaUsuariosGestor");
        if (modal) modal.remove();

        modal = document.createElement("div");
        modal.id = "pestanaUnicaUsuariosGestor";
        modal.className = "admin-modal-backdrop";

        const itemsHtml = lista.map((u, idx) => `
            <div class="admin-user-row">
                <input type="text" data-edit-user="${idx}" value="${u.usuario_cedula || u.usuario || ""}" placeholder="Usuario" class="admin-input-row" />
                <input type="text" data-edit-pass="${idx}" value="${u.contrasena || u.clave || ""}" placeholder="Nueva clave" class="admin-input-row" />
                <button type="button" data-save-idx="${idx}" class="admin-btn-save">Guardar</button>
                <button type="button" data-del-idx="${idx}" class="admin-btn-delete">Eliminar</button>
            </div>
        `).join("") || `<p class="admin-empty-text">No hay usuarios en MySQL o no hubo conexión.</p>`;

        modal.innerHTML = `
            <div class="admin-modal-card">
                <div class="admin-modal-header">
                    <h3 class="admin-modal-title">Administración de Usuarios - MySQL</h3>
                    <button type="button" id="btnCerrarPestanaUsuarios" class="admin-btn-close">Cerrar</button>
                </div>
                <div class="admin-create-grid">
                    <input type="text" id="nuevoUsuarioNombre" placeholder="Nombre de usuario" class="admin-input-dark" />
                    <input type="password" id="nuevoUsuarioClave" placeholder="Clave" class="admin-input-dark" />
                    <select id="nuevoUsuarioRol" class="admin-input-dark">
                        <option value="usuario">usuario</option>
                        <option value="lector">lector</option>
                        <option value="administrador">administrador</option>
                    </select>
                    <button type="button" id="btnCrearUsuarioAdmin" class="admin-btn-create">Crear</button>
                </div>
                <div class="admin-list-scroll">${itemsHtml}</div>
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

            invalidarCacheUsuarios();
            modal.remove();
            await window.abrirPestanaUnicaUsuariosAdmin(true);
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

                invalidarCacheUsuarios();
                modal.remove();
                actualizarPantallaContadores(true);
                await window.abrirPestanaUnicaUsuariosAdmin(true);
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

                invalidarCacheUsuarios();
                modal.remove();
                await window.abrirPestanaUnicaUsuariosAdmin(true);
                alert("✔ Usuario eliminado de MySQL.");
            };
        });
    };

    document.addEventListener("DOMContentLoaded", () => {
        setTimeout(() => {
            actualizarPantallaContadores(true);
            if (typeof esAdminActual === "function" && esAdminActual()) {
                cargarUsuariosDesdeMysql({ forzarRed: false });
            }
        }, 120);
    });

    window.addEventListener("pageshow", () => {
        actualizarPantallaContadores(false);
    });
})();