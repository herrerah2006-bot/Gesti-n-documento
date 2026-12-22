class ModuloLogin extends BaseSistema {
    static ROLES_VALIDOS = ["administrador", "usuario", "lector"];
    static DESTINO_POST_LOGIN = "inicio.html";

    static FRASES_DESPEDIDA = [
        (u) => `Gracias por tu tiempo hoy, ${u}. ¡Que tengas un lindo día!`,
        (u) => `Hasta pronto, ${u}. Gracias por usar el sistema, ¡que te vaya súper bien!`,
        (u) => `¡Excelente jornada, ${u}! Gracias por acompañarnos, ten un lindo día.`,
        (u) => `Sesión cerrada, ${u}. ¡Que tengas un día tranquilo y productivo!`
    ];

    static FRASES_BIENVENIDA_DIARIA = [
        (u) => `Bienvenido, ${u}. ¡Qué gran día para avanzar!`,
        (u) => `¡Hola de nuevo, ${u}! Bienvenido al sistema, ¡que tengas un lindo día!`,
        (u) => `Bienvenido, ${u}. Todo listo para tu jornada de hoy.`,
        (u) => `¡Qué alegría verte por aquí, ${u}! Bienvenido y éxito hoy.`
    ];

    constructor() {
        super("login");
        this.transicionEnCurso = false;
        this.tokenAprobacionActual = "";
        this.rafFondoId = null;
        this.ultimoMouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        this._estadoLoginMemoria = new Map();

        this.cachearElementos();
        this.exponerHelperUrl();
        this.enlazarEventos();
    }

    cachearElementos() {
        this.fondo = document.getElementById("fondoInteractivo");
        this.luzMouse = document.getElementById("luzMouse");

        this.splashOverlay = document.getElementById("splashLogoOverlay");
        this.logoEscenario = document.getElementById("logoEscenario");
        this.logoInteractivo = document.getElementById("logoInteractivo");
        this.splashEstado = document.getElementById("splashEstado");
        this.btnEntrarLogin = document.getElementById("btnEntrarLogin");
        this.btnSaltarRegistro = document.getElementById("btnSaltarRegistro");

        this.formLogin = document.getElementById("formLogin");
        this.mensajeLoginError = document.getElementById("mensajeLoginError");

        this.btnRegistrar = document.getElementById("btnRegistrar");
        this.modalRegistro = document.getElementById("modalRegistro");
        this.btnCerrarModal = document.getElementById("btnCerrarModal");
        this.btnCancelarRegistro = document.getElementById("btnCancelarRegistro");
        this.formRegistro = document.getElementById("formRegistro");
        this.btnSolicitar = this.formRegistro ? this.formRegistro.querySelector('button[type="submit"]') : null;
        this.regRol = document.getElementById("regRol");

        this.modalAprobar = document.getElementById("modalAprobar");
        this.btnCerrarAprobar = document.getElementById("btnCerrarAprobar");
        this.btnCancelarAprobar = document.getElementById("btnCancelarAprobar");
        this.formAprobar = document.getElementById("formAprobar");
        this.aprCorreo = document.getElementById("aprCorreo");
        this.aprRol = document.getElementById("aprRol");
        this.aprUsuario = document.getElementById("aprUsuario");
        this.aprContrasena = document.getElementById("aprContrasena");
        this.btnConfirmarAprobar = document.getElementById("btnConfirmarAprobar");
    }

    obtenerUrlBackend() {
        if (typeof window.obtenerUrlBaseBackend === "function" && window.obtenerUrlBaseBackend !== this.obtenerUrlBackend) {
            return String(window.obtenerUrlBaseBackend() || "").trim().replace(/\/+$/, "");
        }
        if (typeof super.obtenerUrlBackend === "function") {
            const baseSuper = String(super.obtenerUrlBackend() || "").trim().replace(/\/+$/, "");
            if (baseSuper) return baseSuper;
        }
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:3000";
        }
        return "https://gesti-n-documento.onrender.com";
    }

    exponerHelperUrl() {
        if (typeof window.obtenerUrlBaseBackend !== "function") {
            window.obtenerUrlBaseBackend = () => this.obtenerUrlBackend();
        }
    }

    async pedirApi(ruta, opciones = {}) {
        const base = this.obtenerUrlBackend().replace(/\/+$/, "");
        const url = ruta.startsWith("http") ? ruta : `${base}${ruta.startsWith("/") ? "" : "/"}${ruta}`;

        if (typeof this.pedirJson === "function") {
            return this.pedirJson(url, {
                ...opciones,
                credentials: "include",
                headers: {
                    "Content-Type": "application/json",
                    ...(opciones.headers || {})
                }
            });
        }

        const resp = await fetch(url, {
            ...opciones,
            credentials: "include",
            headers: {
                "Content-Type": "application/json",
                ...(opciones.headers || {})
            }
        });
        const data = await resp.json().catch(() => ({}));
        return { ok: resp.ok, status: resp.status, data };
    }

    leerTextoSeguro(clave, defecto = "") {
        if (typeof this.leerTexto === "function") {
            return this.leerTexto(clave, defecto);
        }
        return this._estadoLoginMemoria.has(clave) ? String(this._estadoLoginMemoria.get(clave)) : defecto;
    }

    guardarTextoSeguro(clave, valor) {
        if (typeof this.guardarTexto === "function") {
            return this.guardarTexto(clave, valor);
        }
        this._estadoLoginMemoria.set(clave, String(valor ?? ""));
        return true;
    }

    limpiarSesionResidencial() {
        window.__SESION_ACTIVA__ = null;
        const seg = window.seguridadCentral;
        if (seg && typeof seg.cerrarSesion === "function") {
            try { seg.cerrarSesion("login_limpio"); } catch (_) {}
        }
    }

    obtenerIndiceFraseDiaria(total) {
        const hoy = new Date();
        const semilla = hoy.getFullYear() * 10000 + (hoy.getMonth() + 1) * 100 + hoy.getDate();
        return semilla % total;
    }

    derivarUsuarioDesdeCorreo(correo) {
        if (!correo || !correo.includes("@")) return (correo || "").trim();
        return correo.split("@")[0].trim();
    }

    obtenerUsuarioRegistrado() {
        const ultimo = this.leerTextoSeguro("ultimo_usuario_despedida", "");
        return ultimo.trim() ? ultimo.trim() : "";
    }

    obtenerUsuarioDespedida() {
        const despedida = this.leerTextoSeguro("ultimo_usuario_despedida", "");
        return despedida.trim() ? despedida.trim() : "Usuario";
    }

    mostrarErrorLogin(texto) {
        if (!this.mensajeLoginError) return;
        this.mensajeLoginError.textContent = texto;
        this.mensajeLoginError.classList.remove("hidden");
    }

    ocultarErrorLogin() {
        if (!this.mensajeLoginError) return;
        this.mensajeLoginError.textContent = "";
        this.mensajeLoginError.classList.add("hidden");
    }

    esCorreoReal(correo) {
        const limpio = correo.trim().toLowerCase();
        const regexBasico = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,10}$/;
        if (!regexBasico.test(limpio)) {
            return { valido: false, motivo: "El formato del correo electrónico no es válido." };
        }

        const [parteLocal, dominio] = limpio.split("@");
        const dominiosFalsos = [
            "test.com", "prueba.com", "fake.com", "falso.com", "correo.com",
            "example.com", "ejemplo.com", "temp.com", "tempmail.com", "mailinator.com",
            "10minutemail.com", "guerrillamail.com", "yopmail.com", "asdf.com",
            "qwerty.com", "abc.com", "xyz.com", "ninguno.com", "no.com", "sin.com"
        ];
        if (dominiosFalsos.includes(dominio)) {
            return { valido: false, motivo: "No se permiten correos de prueba o dominios ficticios." };
        }

        const localesFalsos = ["test", "prueba", "fake", "falso", "asdf", "qwerty", "admin123", "correo", "sin correo", "no tiene", "123", "1234", "12345"];
        if (localesFalsos.includes(parteLocal) || /^(.)\1{2,}$/.test(parteLocal)) {
            return { valido: false, motivo: "Ingrese un correo electrónico real y no un dato de prueba." };
        }

        const tld = dominio.split(".").pop();
        if (["test", "local", "invalid", "example", "fake"].includes(tld)) {
            return { valido: false, motivo: "El dominio del correo no parece real." };
        }

        return { valido: true, correo: limpio };
    }

    alternarModal(modalEl, visible, focoEl = null) {
        if (!modalEl) return;
        modalEl.classList.toggle("hidden", !visible);
        modalEl.classList.toggle("flex", visible);
        if (visible && focoEl) {
            setTimeout(() => focoEl.focus(), 50);
        }
    }

    abrirModal() {
        if (!this.formRegistro || !this.modalRegistro) return;
        this.formRegistro.reset();
        this.alternarModal(this.modalRegistro, true, document.getElementById("regCorreo"));
    }

    cerrarModal() {
        this.alternarModal(this.modalRegistro, false);
    }

    cerrarModalAprobar() {
        this.alternarModal(this.modalAprobar, false);
    }

    activarVueltaLogo() {
        if (!this.logoInteractivo) return;
        this.logoInteractivo.classList.remove("is-vuelta-rapida");
        void this.logoInteractivo.offsetWidth;
        this.logoInteractivo.classList.add("is-vuelta-rapida");
    }

    forzarOcultarSplash(destino = "login") {
        this.transicionEnCurso = false;
        if (this.logoInteractivo) {
            this.logoInteractivo.style.transform = "";
            this.logoInteractivo.classList.remove("is-vuelta-rapida");
        }
        if (this.splashOverlay) {
            this.splashOverlay.classList.add("is-hidden");
            this.splashOverlay.style.opacity = "0";
            this.splashOverlay.style.pointerEvents = "none";
            this.splashOverlay.style.display = "none";
        }

        if (destino === "registro") {
            this.abrirModal();
        } else {
            const inputUsuario = document.getElementById("usuario");
            const conocido = this.obtenerUsuarioRegistrado();
            if (inputUsuario && conocido && !inputUsuario.value) {
                inputUsuario.value = conocido;
            }
            (conocido ? document.getElementById("password") : inputUsuario)?.focus();
        }
    }

    ocultarSplashYContinuar(destino = "login") {
        this.forzarOcultarSplash(destino);
    }

    avanzarDesdeSplash(destino = "login", conGiro = true) {
        if (this.transicionEnCurso) return;
        this.transicionEnCurso = true;

        if (conGiro) {
            this.activarVueltaLogo();
            if (this.splashEstado) {
                this.splashEstado.textContent = destino === "registro"
                    ? "Abriendo registro..."
                    : "Abriendo login...";
            }
        }

        setTimeout(() => this.forzarOcultarSplash(destino), conGiro ? 280 : 30);
    }

    configurarSplashSinSalto({ vieneDeSalir = false } = {}) {
        const usuarioRegistrado = this.obtenerUsuarioRegistrado();
        const idxHoy = this.obtenerIndiceFraseDiaria(ModuloLogin.FRASES_BIENVENIDA_DIARIA.length);
        const idxDespedida = this.obtenerIndiceFraseDiaria(ModuloLogin.FRASES_DESPEDIDA.length);

        if (this.splashOverlay) {
            this.splashOverlay.style.display = "";
            this.splashOverlay.style.opacity = "";
            this.splashOverlay.style.pointerEvents = "";
        }

        if (vieneDeSalir) {
            if (this.splashEstado) {
                this.splashEstado.textContent = ModuloLogin.FRASES_DESPEDIDA[idxDespedida](this.obtenerUsuarioDespedida());
            }
            this.btnEntrarLogin?.classList.remove("hidden");
            this.btnSaltarRegistro?.classList.add("hidden");
            this.splashOverlay?.classList.remove("is-hidden");
            this.activarVueltaLogo();
            return;
        }

        if (!usuarioRegistrado) {
            if (this.splashEstado) {
                this.splashEstado.textContent = "Aún no tienes cuenta registrada. Pulsa Ir a Registrarse para crearla.";
            }
            this.btnEntrarLogin?.classList.add("hidden");
            this.btnSaltarRegistro?.classList.remove("hidden");
            this.splashOverlay?.classList.remove("is-hidden");
            this.activarVueltaLogo();
            return;
        }

        const inputUsuario = document.getElementById("usuario");
        if (inputUsuario && !inputUsuario.value) {
            inputUsuario.value = usuarioRegistrado;
        }
        if (this.splashEstado) {
            this.splashEstado.textContent = ModuloLogin.FRASES_BIENVENIDA_DIARIA[idxHoy](usuarioRegistrado);
        }
        this.btnEntrarLogin?.classList.remove("hidden");
        this.btnSaltarRegistro?.classList.add("hidden");
        this.splashOverlay?.classList.remove("is-hidden");
        this.activarVueltaLogo();
    }

    completarIngreso(usuarioData) {
        const rol = String(usuarioData?.rol || "").trim().toLowerCase();
        const user = String(usuarioData?.user || "").trim();
        if (!user || !ModuloLogin.ROLES_VALIDOS.includes(rol)) {
            this.mostrarErrorLogin("⚠ El usuario no tiene un rol válido asignado en la base de datos.");
            return;
        }
        if (usuarioData?.activo !== undefined && Number(usuarioData.activo) !== 1) {
            this.mostrarErrorLogin("⚠ Usuario no activo.");
            return;
        }

        const sesionNormalizada = {
            autenticado: true,
            user,
            usuario: user,
            email: usuarioData.email || "",
            correo: usuarioData.email || "",
            rol,
            debeCambiarClave: Boolean(usuarioData.debeCambiarClave),
            ...(usuarioData.token ? { token: usuarioData.token } : {})
        };
        window.__SESION_ACTIVA__ = sesionNormalizada;

        const seg = window.seguridadCentral;
        if (seg && typeof seg.establecerSesion === "function") {
            try { seg.establecerSesion(sesionNormalizada); } catch (_) {}
        }

        try {
            window.dispatchEvent(new CustomEvent("seguridad:sesion-actualizada", {
                detail: { sesion: sesionNormalizada }
            }));
        } catch (_) {}

        this.guardarTextoSeguro("ultimo_usuario_despedida", user);
        window.location.replace(ModuloLogin.DESTINO_POST_LOGIN);
    }

    pintarMovimientoParallax() {
        this.rafFondoId = null;
        const { x: clientX, y: clientY } = this.ultimoMouse;
        const nx = (clientX / window.innerWidth) - 0.5;
        const ny = (clientY / window.innerHeight) - 0.5;

        if (this.fondo) {
            const x = nx * -85;
            const y = ny * -85;
            const rotY = nx * 14;
            const rotX = ny * -14;
            const rotZ = nx * 8;
            this.fondo.style.transform = `perspective(900px) translate3d(${x}px, ${y}px, 0) rotateX(${rotX}deg) rotateY(${rotY}deg) rotateZ(${rotZ}deg) scale(1.2)`;
        }

        if (this.luzMouse) {
            this.luzMouse.style.setProperty("--mx", `${clientX}px`);
            this.luzMouse.style.setProperty("--my", `${clientY}px`);
        }

        if (this.logoInteractivo && this.splashOverlay && !this.splashOverlay.classList.contains("is-hidden")) {
            const tiltX = Math.max(-18, Math.min(18, ny * -26));
            const tiltY = Math.max(-22, Math.min(22, nx * 32));
            this.logoInteractivo.style.transform = `rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(1.06)`;
        }
    }

    enlazarEventos() {
        document.addEventListener("mousemove", (e) => {
            this.ultimoMouse = { x: e.clientX, y: e.clientY };
            if (!this.rafFondoId) {
                this.rafFondoId = requestAnimationFrame(() => this.pintarMovimientoParallax());
            }
        });

        document.addEventListener("mouseleave", () => {
            if (this.fondo) {
                this.fondo.style.transform = "perspective(900px) translate3d(0px, 0px, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale(1.2)";
            }
            if (this.logoInteractivo) {
                this.logoInteractivo.style.transform = "";
            }
        });

        window.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && this.splashOverlay && !this.splashOverlay.classList.contains("is-hidden")) {
                this.forzarOcultarSplash("login");
            }
        });

        this.logoEscenario?.addEventListener("click", (e) => {
            e.preventDefault();
            this.avanzarDesdeSplash(this.obtenerUsuarioRegistrado() ? "login" : "registro", true);
        });
        this.btnEntrarLogin?.addEventListener("click", (e) => {
            e.preventDefault();
            this.forzarOcultarSplash("login");
        });
        this.btnSaltarRegistro?.addEventListener("click", (e) => {
            e.preventDefault();
            this.forzarOcultarSplash("registro");
        });

        this.btnRegistrar?.addEventListener("click", () => this.abrirModal());
        this.btnCerrarModal?.addEventListener("click", () => this.cerrarModal());
        this.btnCancelarRegistro?.addEventListener("click", () => this.cerrarModal());

        this.btnCerrarAprobar?.addEventListener("click", () => this.cerrarModalAprobar());
        this.btnCancelarAprobar?.addEventListener("click", () => this.cerrarModalAprobar());

        this.formAprobar?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const usuarioAsignado = (this.aprUsuario?.value || "").trim() || this.derivarUsuarioDesdeCorreo(this.aprCorreo?.textContent || "");

            if (!this.tokenAprobacionActual) {
                alert("⚠ Token de aprobación no encontrado.");
                return;
            }
            if (!usuarioAsignado) {
                alert("⚠ No se pudo obtener un nombre de usuario desde el correo.");
                return;
            }

            if (this.btnConfirmarAprobar) {
                this.btnConfirmarAprobar.disabled = true;
                this.btnConfirmarAprobar.textContent = "Aprobando...";
            }

            const { ok, data } = await this.pedirApi("/api/usuarios/aprobar", {
                method: "POST",
                body: JSON.stringify({ token: this.tokenAprobacionActual, usuario: usuarioAsignado })
            });

            if (this.btnConfirmarAprobar) {
                this.btnConfirmarAprobar.disabled = false;
                this.btnConfirmarAprobar.textContent = "Aprobar";
            }

            if (!ok || data.status !== "success") {
                alert(`⚠ ${data.mensaje || "No se pudo aprobar la solicitud."}`);
                return;
            }

            this.guardarTextoSeguro("ultimo_usuario_despedida", usuarioAsignado);
            this.cerrarModalAprobar();
            window.history.replaceState({}, document.title, window.location.pathname);
            alert(`✔ ${data.mensaje}`);
        });

        this.formLogin?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const userIngresado = (document.getElementById("usuario")?.value || "").trim();
            const passIngresado = (document.getElementById("password")?.value || "").trim();

            this.ocultarErrorLogin();

            const { ok, data } = await this.pedirApi("/api/usuarios/login", {
                method: "POST",
                body: JSON.stringify({ usuario: userIngresado, contrasena: passIngresado })
            });

            if (!ok && !data.status) {
                this.mostrarErrorLogin(`⚠ ${data.mensaje || "No se pudo conectar con el servidor."}`);
                return;
            }
            if (data.motivo === "inactivo" || Number(data.activo) === 0) {
                this.mostrarErrorLogin("⚠ Usuario no activo.");
                return;
            }
            if (!ok || data.status !== "success" || Number(data.activo) !== 1) {
                this.mostrarErrorLogin("⚠ Credenciales incorrectas.");
                return;
            }
            const rol = String(data.rol || "").trim().toLowerCase();
            if (!ModuloLogin.ROLES_VALIDOS.includes(rol)) {
                this.mostrarErrorLogin("⚠ Cuenta sin rol válido en la base de datos.");
                return;
            }

            this.completarIngreso({
                user: data.usuario,
                email: data.correo,
                rol,
                activo: data.activo,
                debeCambiarClave: data.debeCambiarClave,
                token: data.token
            });
        });

        this.formRegistro?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const correoInput = (document.getElementById("regCorreo")?.value || "").trim();
            const nuevoRol = String(this.regRol?.value || "usuario").trim().toLowerCase();

            const validacionCorreo = this.esCorreoReal(correoInput);
            if (!validacionCorreo.valido) {
                alert(`⚠ ${validacionCorreo.motivo}`);
                return;
            }
            if (!ModuloLogin.ROLES_VALIDOS.includes(nuevoRol)) {
                alert("⚠ Seleccione un rol válido (administrador, usuario o lector).");
                return;
            }

            if (this.btnSolicitar) {
                this.btnSolicitar.disabled = true;
                this.btnSolicitar.textContent = "Enviando...";
            }

            const { ok, data } = await this.pedirApi("/api/usuarios/registro", {
                method: "POST",
                body: JSON.stringify({ correo: validacionCorreo.correo, rol: nuevoRol })
            });

            if (this.btnSolicitar) {
                this.btnSolicitar.disabled = false;
                this.btnSolicitar.textContent = "Solicitar";
            }

            if (!ok) {
                alert(`⚠ ${data.mensaje || "No se pudo enviar la solicitud."}`);
                return;
            }

            this.guardarTextoSeguro("ultimo_usuario_despedida", this.derivarUsuarioDesdeCorreo(validacionCorreo.correo));
            this.cerrarModal();
            alert(`✔ Solicitud enviada para "${validacionCorreo.correo}" con rol "${nuevoRol}". Queda pendiente de aprobación.`);
        });
    }

    async iniciar() {
        const params = new URLSearchParams(window.location.search);
        const activarTokenUrl = (params.get("activarToken") || "").trim();
        const tokenUrl = (params.get("aprobarToken") || "").trim();
        const vieneDeSalir = params.get("salir") === "1";

        if (vieneDeSalir || (!activarTokenUrl && !tokenUrl)) {
            this.limpiarSesionResidencial();
        }

        if (!activarTokenUrl && !tokenUrl) {
            this.configurarSplashSinSalto({ vieneDeSalir });
            if (vieneDeSalir) {
                window.history.replaceState({}, document.title, window.location.pathname);
            }
        } else {
            this.forzarOcultarSplash("login");
        }

        if (activarTokenUrl) {
            this.mostrarErrorLogin("Activando cuenta y guardando en MySQL...");
            const { ok, data } = await this.pedirApi("/api/usuarios/activar", {
                method: "POST",
                body: JSON.stringify({ token: activarTokenUrl })
            });
            window.history.replaceState({}, document.title, window.location.pathname);

            if (!ok || data.status !== "success") {
                this.mostrarErrorLogin(`⚠ ${data.mensaje || "El enlace de activación no es válido o ya fue usado."}`);
            } else {
                alert(`✔ ${data.mensaje || "Cuenta activada en MySQL."}`);
                this.completarIngreso({
                    user: data.usuario,
                    email: data.correo,
                    rol: data.rol,
                    activo: data.activo,
                    debeCambiarClave: data.debeCambiarClave,
                    token: data.token
                });
                return;
            }
        }

        if (tokenUrl) {
            this.tokenAprobacionActual = tokenUrl;
            const { ok, data } = await this.pedirApi(`/api/usuarios/solicitud?token=${encodeURIComponent(tokenUrl)}`, {
                method: "GET"
            });

            if (!ok || data.status !== "success") {
                alert(`⚠ ${data.mensaje || "La solicitud no es válida o ya fue aprobada."}`);
            } else {
                if (this.aprCorreo) this.aprCorreo.textContent = data.correo;
                if (this.aprRol) this.aprRol.textContent = data.rol;
                this.formAprobar?.reset();
                if (this.aprUsuario) this.aprUsuario.value = this.derivarUsuarioDesdeCorreo(data.correo);
                if (this.aprContrasena) this.aprContrasena.value = data.contrasenaTemporal || "";
                this.alternarModal(this.modalAprobar, true, this.btnConfirmarAprobar);
            }
        }
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const moduloLogin = new ModuloLogin();
    window.moduloLogin = moduloLogin;
    moduloLogin.iniciar();
});