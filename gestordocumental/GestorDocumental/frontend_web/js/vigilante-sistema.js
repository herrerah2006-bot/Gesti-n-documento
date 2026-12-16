(function () {
    const INTERVALO_VIGIA_MS = 25000;
    const INTERVALO_PURGA_MS = 60 * 60 * 1000;
    const VENTANA_PAPELERA_MS = 24 * 60 * 60 * 1000;
    const CLAVE_HISTORIAL_BORRADOS = "historial_borrados";
    const CLAVE_ULTIMA_LIMPIEZA_HISTORIAL = "ultima_limpieza_historial_24h";

    const almacenVigilanteMemoria = new Map();

    function leerMemoriaVigilante(clave, defecto = null) {
        if (almacenVigilanteMemoria.has(clave)) {
            return almacenVigilanteMemoria.get(clave);
        }
        if (clave === CLAVE_HISTORIAL_BORRADOS) {
            if (typeof window.obtenerHistorialBorrado === "function") {
                try {
                    const h = window.obtenerHistorialBorrado();
                    if (Array.isArray(h)) return h;
                } catch (_) {}
            }
            if (Array.isArray(window.__HISTORIAL_BORRADOS__)) {
                return window.__HISTORIAL_BORRADOS__;
            }
        }
        return defecto;
    }

    function guardarMemoriaVigilante(clave, valor) {
        almacenVigilanteMemoria.set(clave, valor);
        if (clave === CLAVE_HISTORIAL_BORRADOS) {
            window.__HISTORIAL_BORRADOS__ = valor;
        }
        return true;
    }

    let backendActivo = true;
    let ultimoChequeoOk = Date.now();
    let reintentandoConexion = false;
    let obsCola = null;

    function obtenerBaseBackend() {
        if (typeof window.obtenerUrlBaseBackend === "function") {
            return window.obtenerUrlBaseBackend();
        }
        if (window.location.protocol === "http:" || window.location.protocol === "https:") {
            return window.location.origin;
        }
        return "https://gesti-n-documento.onrender.com";
    }

    function mostrarEstadoVigilante(mensaje, tipo = "info") {
        if (!document.body) return;
        let banner = document.getElementById("bannerVigilanteSistema");
        if (!banner) {
            banner = document.createElement("div");
            banner.id = "bannerVigilanteSistema";
            banner.style.cssText = [
                "position:fixed",
                "bottom:12px",
                "right:12px",
                "z-index:99999",
                "max-width:340px",
                "padding:8px 12px",
                "border-radius:8px",
                "font-size:11px",
                "font-weight:600",
                "box-shadow:0 8px 20px rgba(15,23,42,0.22)",
                "transition:opacity 0.2s ease",
                "display:none"
            ].join(";");
            document.body.appendChild(banner);
        }

        if (tipo === "alerta") {
            banner.style.background = "#fef2f2";
            banner.style.color = "#991b1b";
            banner.style.border = "1px solid #fca5a5";
        } else if (tipo === "ok") {
            banner.style.background = "#f0fdf4";
            banner.style.color = "#166534";
            banner.style.border = "1px solid #86efac";
        } else {
            banner.style.background = "#eff6ff";
            banner.style.color = "#1e40af";
            banner.style.border = "1px solid #93c5fd";
        }

        banner.textContent = mensaje;
        banner.style.display = "block";
        banner.style.opacity = "1";

        clearTimeout(banner._timerOcultar);
        banner._timerOcultar = setTimeout(() => {
            banner.style.opacity = "0";
            setTimeout(() => {
                banner.style.display = "none";
            }, 220);
        }, 4000);
    }

    function parsearFechaLocal(valor) {
        if (!valor || typeof valor !== "string") return NaN;
        const limpio = valor.replace(/\u202f|\u00a0/g, " ").trim();

        const m = limpio.match(
            /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?)?$/i
        );
        if (m) {
            const dia = Number(m[1]);
            const mes = Number(m[2]) - 1;
            const anio = Number(m[3]);
            let hora = m[4] ? Number(m[4]) : 0;
            const min = m[5] ? Number(m[5]) : 0;
            const seg = m[6] ? Number(m[6]) : 0;
            const meridiano = (m[7] || "").toLowerCase().replace(/\s+/g, "");

            if (meridiano.startsWith("p") && hora < 12) hora += 12;
            if (meridiano.startsWith("a") && hora === 12) hora = 0;

            const fechaObj = new Date(anio, mes, dia, hora, min, seg);
            if (!Number.isNaN(fechaObj.getTime())) return fechaObj.getTime();
        }

        const nativo = Date.parse(limpio);
        return Number.isNaN(nativo) ? NaN : nativo;
    }

    function obtenerTimestampRegistro(item) {
        if (!item || typeof item !== "object") return NaN;
        if (typeof item.timestamp === "number" && Number.isFinite(item.timestamp)) return item.timestamp;
        if (typeof item.eliminadoEn === "number" && Number.isFinite(item.eliminadoEn)) return item.eliminadoEn;
        if (typeof item.id === "number" && Number.isFinite(item.id) && item.id > 1000000000000) return item.id;
        if (item.fecha) {
            const parsed = parsearFechaLocal(item.fecha);
            if (!Number.isNaN(parsed)) return parsed;
        }
        return NaN;
    }

    function notificarHistorialPurga() {
        try {
            window.dispatchEvent(new CustomEvent("historial-borrados-purgado"));
        } catch (_) {}
    }

    function purgarHistorialCada24Horas() {
        const ahora = Date.now();
        const histPrev = leerMemoriaVigilante(CLAVE_HISTORIAL_BORRADOS, []);
        const hist = Array.isArray(histPrev) ? histPrev : [];
        let purgados = 0;

        const vigentes = hist.filter((item) => {
            if (!item) return false;
            const marcaTiempo = obtenerTimestampRegistro(item);
            if (Number.isNaN(marcaTiempo)) {
                purgados += 1;
                return false;
            }
            const vigente = (ahora - marcaTiempo) < VENTANA_PAPELERA_MS;
            if (!vigente) purgados += 1;
            return vigente;
        });

        if (vigentes.length !== hist.length) {
            guardarMemoriaVigilante(CLAVE_HISTORIAL_BORRADOS, vigentes);
            notificarHistorialPurga();
        }

        guardarMemoriaVigilante(CLAVE_ULTIMA_LIMPIEZA_HISTORIAL, ahora);
        return purgados;
    }

    function recolectarUrlsProtegidas() {
        const urls = new Set();
        const lista = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos : [];

        lista.forEach((doc) => {
            if (doc && typeof doc.url === "string" && doc.url.startsWith("blob:")) {
                urls.add(doc.url);
            }
        });

        document.querySelectorAll(
            "#contenedorLienzoVisor iframe, #contenedorLienzoVisor embed, #contenedorLienzoVisor object, #contenedorLienzoVisor img, [data-visor-activo] iframe, [data-visor-activo] embed, [data-visor-activo] object, [data-visor-activo] img"
        ).forEach((el) => {
            const src = el.getAttribute("src") || el.getAttribute("data") || "";
            if (src.startsWith("blob:")) urls.add(src);
        });

        const hist = leerMemoriaVigilante(CLAVE_HISTORIAL_BORRADOS, []);
        const ahora = Date.now();
        if (Array.isArray(hist)) {
            hist.forEach((entry) => {
                const ts = obtenerTimestampRegistro(entry);
                const edad = Number.isNaN(ts) ? VENTANA_PAPELERA_MS + 1 : ahora - ts;
                if (edad <= VENTANA_PAPELERA_MS && entry && entry.datos) {
                    const datosArr = Array.isArray(entry.datos) ? entry.datos : [entry.datos];
                    datosArr.forEach((d) => {
                        if (d && typeof d.url === "string" && d.url.startsWith("blob:")) {
                            urls.add(d.url);
                        }
                    });
                }
            });
        }

        return urls;
    }

    function limpiezaSeguraMemoria() {
        let limpiados = purgarHistorialCada24Horas();
        const urlsProtegidas = recolectarUrlsProtegidas();

        const lista = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos : [];
        lista.forEach((doc) => {
            if (!doc || typeof doc.url !== "string" || !doc.url.startsWith("blob:")) return;
            const sinDueno = !doc.nombre && !doc.name && !doc.id;
            if (sinDueno && !urlsProtegidas.has(doc.url)) {
                try {
                    URL.revokeObjectURL(doc.url);
                    doc.url = "";
                    limpiados += 1;
                } catch (_) {}
            }
        });

        document.querySelectorAll("iframe[src^='blob:'], embed[src^='blob:'], object[data^='blob:'], img[src^='blob:']").forEach((el) => {
            if (el.closest("#contenedorLienzoVisor, [data-visor-activo]")) return;
            const url = el.getAttribute("src") || el.getAttribute("data") || "";
            if (url && !urlsProtegidas.has(url)) {
                try {
                    URL.revokeObjectURL(url);
                    el.remove();
                    limpiados += 1;
                } catch (_) {}
            }
        });

        if (limpiados > 0) {
            mostrarEstadoVigilante(`Limpieza segura: ${limpiados} residuos o borrados (>24h) depurados.`, "info");
        }
    }

    async function despertarOComprobarServidor(forzarAviso = false) {
        if (reintentandoConexion) return backendActivo;
        reintentandoConexion = true;
        const base = obtenerBaseBackend().replace(/\/+$/, "");

        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 5000);

            let resp = await fetch(`${base}/`, {
                method: "GET",
                cache: "no-store",
                signal: ctrl.signal
            }).catch(() => null);

            if (!resp || resp.status === 404 || resp.status === 405) {
                resp = await fetch(`${base}/api/usuarios`, {
                    method: "GET",
                    cache: "no-store",
                    signal: ctrl.signal
                }).catch(() => resp);
            }

            clearTimeout(t);

            const ok = Boolean(resp && resp.status < 500);
            if (ok) {
                const volvio = !backendActivo;
                backendActivo = true;
                ultimoChequeoOk = Date.now();
                if (volvio || forzarAviso) {
                    mostrarEstadoVigilante("Servidor activo y respondiendo.", "ok");
                }
            } else {
                backendActivo = false;
                mostrarEstadoVigilante(
                    `Servidor respondió (${resp ? resp.status : "sin respuesta"}). Reintentando...`,
                    "alerta"
                );
            }
        } catch (_) {
            backendActivo = false;
            mostrarEstadoVigilante("Servidor caído o despertando. Reintentando conexión...", "alerta");
        } finally {
            reintentandoConexion = false;
        }

        return backendActivo;
    }

    function vigilarRespuestaBotones() {
        const selectores = [
            "#btnImportar",
            "#btnIndexadoSuperior",
            "#btnIndexadoPanel",
            "#btnHistorialReporte",
            "[data-vigilar-accion]",
            "button[type='submit']"
        ];
        const botones = new Set();
        selectores.forEach((sel) => {
            document.querySelectorAll(sel).forEach((el) => botones.add(el));
        });

        botones.forEach((btn) => {
            if (!btn || btn.dataset.vigilado === "1") return;
            btn.dataset.vigilado = "1";

            btn.addEventListener("click", async () => {
                if (btn.id === "btnHistorialReporte") {
                    purgarHistorialCada24Horas();
                }
                if (btn.hasAttribute("data-vigilar-accion") && btn.hasAttribute("disabled")) {
                    btn.removeAttribute("disabled");
                }
                if (!backendActivo || Date.now() - ultimoChequeoOk > INTERVALO_VIGIA_MS * 2) {
                    await despertarOComprobarServidor(false);
                }
            });
        });
    }

    window.addEventListener("error", (ev) => {
        if (ev && ev.message && /ChunkLoadError|Loading CSS chunk|Failed to fetch/i.test(ev.message)) {
            despertarOComprobarServidor(false);
        }
    });

    window.addEventListener("unhandledrejection", (ev) => {
        const razon = ev && ev.reason ? String(ev.reason.message || ev.reason) : "";
        if (/fetch|network|timeout|abort|502|503|504/i.test(razon)) {
            despertarOComprobarServidor(false);
        }
    });

    function iniciarVigilanciaGlobal() {
        vigilarRespuestaBotones();
        despertarOComprobarServidor(false);
        limpiezaSeguraMemoria();

        if (!obsCola && document.body) {
            obsCola = new MutationObserver(() => {
                vigilarRespuestaBotones();
            });
            obsCola.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            iniciarVigilanciaGlobal();
            setInterval(() => {
                despertarOComprobarServidor(false);
                limpiezaSeguraMemoria();
            }, INTERVALO_VIGIA_MS);
            setInterval(purgarHistorialCada24Horas, INTERVALO_PURGA_MS);
        });
    } else {
        iniciarVigilanciaGlobal();
        setInterval(() => {
            despertarOComprobarServidor(false);
            limpiezaSeguraMemoria();
        }, INTERVALO_VIGIA_MS);
        setInterval(purgarHistorialCada24Horas, INTERVALO_PURGA_MS);
    }

    window.addEventListener("pageshow", purgarHistorialCada24Horas);

    window.purgarHistorialCada24Horas = purgarHistorialCada24Horas;
    window.VigilanteSistema = {
        verificarServidor: () => despertarOComprobarServidor(true),
        limpiarSeguro: limpiezaSeguraMemoria,
        purgarHistorial24h: purgarHistorialCada24Horas
    };
})();