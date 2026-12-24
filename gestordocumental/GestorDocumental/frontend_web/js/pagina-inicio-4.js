const ROLES_PERMITIDOS = ['administrador', 'usuario', 'lector'];
const URL_BACKEND_INICIO = window.CONFIG_API?.BACKEND_URL || window.location.origin;
let ultimoUsuarioIndexamientoMemoria =
  typeof window.__ULTIMO_USUARIO_INDEXAMIENTO__ === 'string' ? window.__ULTIMO_USUARIO_INDEXAMIENTO__ : '';

function redirigirALogin() {
  if (window.__GUARDIA_REDIRIGIENDO__) return;
  try {
    const ultimo = Number(sessionStorage.getItem('__GUARDIA_INICIO_TS__') || '0');
    const ahora = Date.now();
    if (ahora - ultimo < 4000) return;
    sessionStorage.setItem('__GUARDIA_INICIO_TS__', String(ahora));
  } catch (_) {}
  window.__GUARDIA_REDIRIGIENDO__ = true;
  window.location.replace('login.html');
}

function esSesionActivaYValida(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.autenticado === false || s.activo === false || s.activo === 0 || s.habilitado === false) return false;
  const estado = String(s.estado ?? s.estatus ?? s.status ?? '')
    .trim()
    .toLowerCase();
  if (estado && ['inactivo', 'suspendido', 'bloqueado', 'baja', 'eliminado', 'false', '0'].includes(estado)) {
    return false;
  }
  const usuario = String(s.usuario || s.user || '').trim();
  const rol = String(s.rol || s.role || '')
    .trim()
    .toLowerCase();
  return Boolean(usuario && ROLES_PERMITIDOS.includes(rol));
}

async function verificarSesionServidor() {
  await (window.__GUARDIA_SESION_PROMISE__ || Promise.resolve(null));
  const resGuardia = window.__GUARDIA_SESION_RESULT__;

  if (resGuardia?.estado === 'no_autorizado') {
    return { estado: 'no_autorizado', sesion: null };
  }

  if (resGuardia?.estado === 'ok' && esSesionActivaYValida(resGuardia.sesion)) {
    const g = resGuardia.sesion;
    return {
      estado: 'ok',
      sesion: {
        user: String(g.usuario || g.user).trim(),
        email: g.correo || g.email || '',
        rol: String(g.rol || g.role)
          .trim()
          .toLowerCase(),
        debeCambiarClave: Boolean(g.debeCambiarClave),
      },
    };
  }

  try {
    if (!window.seguridadCentral) return { estado: 'error_temporal', sesion: null };

    const s =
      typeof window.seguridadCentral.esperarSesion === 'function'
        ? await window.seguridadCentral.esperarSesion()
        : typeof window.seguridadCentral.cargarSesion === 'function'
          ? await window.seguridadCentral.cargarSesion()
          : window.seguridadCentral.obtenerSesion?.();

    const rolSeg = String(s?.rol || '')
      .trim()
      .toLowerCase();
    if (!esSesionActivaYValida(s) || !ROLES_PERMITIDOS.includes(rolSeg)) {
      return { estado: 'error_temporal', sesion: null };
    }

    return {
      estado: 'ok',
      sesion: {
        user: String(s.usuario).trim(),
        email: s.correo || '',
        rol: rolSeg,
        debeCambiarClave: Boolean(s.debeCambiarClave),
      },
    };
  } catch (_) {
    return { estado: 'error_temporal', sesion: null };
  }
}

document.getElementById('btnImportar')?.addEventListener('click', (e) => {
  e.preventDefault();
  if (typeof iniciarImportacionDrive === 'function') {
    iniciarImportacionDrive();
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  const resultado = await verificarSesionServidor();
  if (resultado.estado === 'no_autorizado') {
    redirigirALogin();
    return;
  }

  if (!resultado.sesion) {
    document.documentElement.removeAttribute('data-auth-checking');
    document.body.style.display = 'flex';
    const avisoTmp = document.getElementById('avisoRolIndex');
    if (avisoTmp) avisoTmp.textContent = 'Verificando sesión con el servidor...';
    return;
  }

  const sesion = resultado.sesion;
  const rol = sesion.rol;
  if (rol === 'lector') {
    window.location.replace('busqueda.html');
    return;
  }

  document.documentElement.removeAttribute('data-auth-checking');
  document.body.style.display = 'flex';
  window.sesionActivaServidor = sesion;

  try {
    new AIExtractorButton('.metadata-header');
  } catch {}

  const esAdmin = rol === 'administrador';
  const nombreMostrar = sesion.user;

  async function refrescarContadorSiDesdeMysql(usuario) {
    const clave = String(usuario || nombreMostrar || '').trim();
    if (!clave) return;
    if (typeof sincronizarContadorSiDesdeServidor === 'function') {
      await sincronizarContadorSiDesdeServidor(clave).catch(() => {});
    }
  }

  await refrescarContadorSiDesdeMysql(nombreMostrar);

  document.getElementById('headerUsuarioTexto').textContent = nombreMostrar;
  document.getElementById('headerRolBadge').textContent = rol;
  document.getElementById('headerInicialAvatar').textContent = nombreMostrar.charAt(0).toUpperCase();

  function liberarMemoriaVisorYCola() {
    if (Array.isArray(window.listaDeArchivos)) {
      window.listaDeArchivos.forEach((doc) => {
        if (doc && typeof doc.url === 'string' && doc.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(doc.url);
          } catch {}
        }
      });
      window.listaDeArchivos.length = 0;
    }

    const formIdx = document.getElementById('formIndexacion');
    if (formIdx) formIdx.reset();

    const listaDocs = document.getElementById('listaDocumentos');
    if (listaDocs) listaDocs.innerHTML = '';

    const nombreVisor = document.getElementById('nombreDocumentoVisor');
    if (nombreVisor) nombreVisor.textContent = 'Seleccione un documento';

    const lienzo = document.getElementById('contenedorLienzoVisor');
    if (lienzo) {
      lienzo.innerHTML = window.gdHTML(
        `
                        <div id="estadoVacioVisor" class="bg-white shadow-2xl border border-gray-400 p-8 max-w-xl w-full text-center rounded">
                            <div class="border-2 border-dashed border-indigo-300 p-16 rounded bg-indigo-50/50">
                                <p class="text-indigo-900 font-bold mb-1">Sin documento seleccionado</p>
                                <p class="text-xs text-gray-500">Importe o seleccione un documento escaneado de la lista izquierda.</p>
                            </div>
                        </div>
                    `,
        lienzo.tagName,
      );
    }
  }

  const marcaSesionAnterior = ultimoUsuarioIndexamientoMemoria;
  if (sesion.debeCambiarClave || (marcaSesionAnterior && marcaSesionAnterior !== nombreMostrar)) {
    liberarMemoriaVisorYCola();
  }
  ultimoUsuarioIndexamientoMemoria = nombreMostrar;
  window.__ULTIMO_USUARIO_INDEXAMIENTO__ = nombreMostrar;

  window.addEventListener('beforeunload', () => {
    if (Array.isArray(window.listaDeArchivos)) {
      window.listaDeArchivos.forEach((doc) => {
        if (doc && typeof doc.url === 'string' && doc.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(doc.url);
          } catch {}
        }
      });
    }
  });

  const modalClaveApp = document.getElementById('modalCambioClaveApp');
  const formClaveApp = document.getElementById('formCambioClaveApp');
  const appCambioUsuario = document.getElementById('appCambioUsuario');
  const appCambioClaveActual = document.getElementById('appCambioClaveActual');
  const appCambioClaveNueva = document.getElementById('appCambioClaveNueva');
  const appCambioClaveConfirmar = document.getElementById('appCambioClaveConfirmar');
  const btnGuardarClaveApp = document.getElementById('btnGuardarClaveApp');
  const btnAbrirCambiarClave = document.getElementById('btnAbrirCambiarClave');
  const btnCerrarModalClaveApp = document.getElementById('btnCerrarModalClaveApp');
  const tituloModalClaveApp = document.getElementById('tituloModalClaveApp');
  const subtituloModalClaveApp = document.getElementById('subtituloModalClaveApp');

  let obligarCambio = Boolean(sesion.debeCambiarClave);

  function abrirModalClaveApp(esObligatorio) {
    obligarCambio = Boolean(esObligatorio);
    formClaveApp.reset();
    appCambioUsuario.value = sesion.user;
    if (obligarCambio) {
      tituloModalClaveApp.textContent = 'Cambio de Contraseña Obligatorio';
      subtituloModalClaveApp.textContent =
        'Por seguridad en tu primer ingreso, cambia la clave asignada por el sistema.';
      btnCerrarModalClaveApp.classList.add('hidden');
    } else {
      tituloModalClaveApp.textContent = 'Cambiar Contraseña';
      subtituloModalClaveApp.textContent = 'Actualiza tu contraseña dentro del sistema.';
      btnCerrarModalClaveApp.classList.remove('hidden');
    }
    modalClaveApp.classList.remove('hidden');
    modalClaveApp.classList.add('flex');
    appCambioClaveActual.focus();
  }

  function cerrarModalClaveApp() {
    if (obligarCambio) return;
    modalClaveApp.classList.add('hidden');
    modalClaveApp.classList.remove('flex');
  }

  btnAbrirCambiarClave?.addEventListener('click', () => abrirModalClaveApp(obligarCambio));
  btnCerrarModalClaveApp?.addEventListener('click', cerrarModalClaveApp);

  formClaveApp?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const claveActual = appCambioClaveActual.value;
    const nuevaClave = appCambioClaveNueva.value;
    const confirmarClave = appCambioClaveConfirmar.value;

    if ([...nuevaClave.trim()].length < 15) {
      alert('⚠ La nueva contraseña debe tener al menos 15 caracteres.');
      return;
    }

    if (nuevaClave !== confirmarClave) {
      alert('⚠ La nueva contraseña y su confirmación no coinciden.');
      return;
    }

    btnGuardarClaveApp.disabled = true;
    btnGuardarClaveApp.textContent = 'Guardando...';

    try {
      const resp = await fetch(`${URL_BACKEND_INICIO}/api/usuarios/cambiar-clave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          usuario: sesion.user,
          claveActual: claveActual,
          nuevaClave: nuevaClave,
        }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.status !== 'success') {
        alert(`⚠ ${data.mensaje || 'No se pudo cambiar la contraseña.'}`);
        return;
      }

      obligarCambio = false;
      sesion.debeCambiarClave = false;
      modalClaveApp.classList.add('hidden');
      modalClaveApp.classList.remove('flex');
      btnCerrarModalClaveApp.classList.remove('hidden');
      alert(data.mensaje);
      location.replace('/login.html');
    } catch (err) {
      console.error('Error al cambiar contraseña:', err);
      alert('⚠ Error de conexión al actualizar la contraseña.');
    } finally {
      btnGuardarClaveApp.disabled = false;
      btnGuardarClaveApp.textContent = 'Guardar Nueva Contraseña';
    }
  });

  if (obligarCambio) {
    abrirModalClaveApp(true);
  }

  const contNavObservar = document.getElementById('nav-container');
  const contAdminObservar = document.getElementById('contenedorAdminLateral');
  let aplicandoMenu = false;
  let rafMenu = 0;

  const obsNavMenu = new MutationObserver(() => {
    if (aplicandoMenu || rafMenu) return;
    rafMenu = requestAnimationFrame(() => {
      rafMenu = 0;
      mejorarTarjetaUsuarioMenu();
    });
  });

  function conectarObservadoresMenu() {
    if (contNavObservar) obsNavMenu.observe(contNavObservar, { childList: true, subtree: true });
    if (contAdminObservar) obsNavMenu.observe(contAdminObservar, { childList: true, subtree: true });
  }

  function limpiarTextosInvalidosMenu(contenedor) {
    if (!contenedor) return;
    const hojas = Array.from(contenedor.querySelectorAll('div, span, p, small, a, button'));
    hojas.forEach((el) => {
      if (el.closest('#tarjetaUsuarioMenu')) return;
      if (el.children.length > 0) return;
      const txt = (el.textContent || '').trim().toLowerCase();
      if (txt === 'invitado' || txt === 'sin rol' || txt === 'desconocido') {
        el.remove();
      }
    });
  }

  function mejorarTarjetaUsuarioMenu() {
    if (!contNavObservar || aplicandoMenu) return;
    aplicandoMenu = true;
    obsNavMenu.disconnect();

    try {
      limpiarTextosInvalidosMenu(contNavObservar);
      limpiarTextosInvalidosMenu(contAdminObservar);

      const tarjetaExistente = contNavObservar.querySelector('#tarjetaUsuarioMenu');
      if (tarjetaExistente) {
        const elNombre = tarjetaExistente.querySelector('.menu-user-name');
        const elRol = tarjetaExistente.querySelector('.menu-user-role');
        const elAvatar = tarjetaExistente.querySelector('.menu-user-avatar');
        const elMeta = tarjetaExistente.querySelector('.menu-user-meta');
        if (elNombre) elNombre.textContent = nombreMostrar;
        if (elRol) elRol.textContent = rol;
        if (elAvatar) elAvatar.textContent = nombreMostrar.charAt(0).toUpperCase();
        if (elMeta) elMeta.textContent = `Sesión activa · ${rol}`;
        return;
      }

      const textos = Array.from(contNavObservar.querySelectorAll('div, span, p, small'));
      const nodoUsuario = textos.find((el) => {
        if (el.children.length > 0) return false;
        const t = (el.textContent || '').trim().toLowerCase();
        return t === nombreMostrar.toLowerCase() || t === sesion.user.toLowerCase();
      });

      const cajaOriginal = nodoUsuario && nodoUsuario.parentElement ? nodoUsuario.parentElement : null;
      const inicial = nombreMostrar.charAt(0).toUpperCase();

      const card = document.createElement('div');
      card.id = 'tarjetaUsuarioMenu';
      card.className = 'menu-user-card';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-expanded', 'false');

      card.innerHTML = window.gdHTML(
        `
                        <div class="menu-user-main">
                            <div class="menu-user-avatar">${inicial}</div>
                            <div class="menu-user-info">
                                <span class="menu-user-name">${nombreMostrar}</span>
                                <span class="menu-user-role-wrap">
                                    <span class="menu-user-dot"></span>
                                    <span class="menu-user-role">${rol}</span>
                                </span>
                            </div>
                            <span class="menu-user-chevron">▾</span>
                        </div>
                        <div class="menu-user-dropdown">
                            <div class="menu-user-meta">Sesión activa · ${rol}</div>
                            <button type="button" id="btnAccionClaveMenu" class="menu-user-btn">Cambiar contraseña</button>
                        </div>
                    `,
        card.tagName,
      );

      card.addEventListener('click', (e) => {
        if (e.target && e.target.id === 'btnAccionClaveMenu') return;
        const abierta = card.classList.toggle('is-open');
        card.setAttribute('aria-expanded', String(abierta));
      });

      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          const abierta = card.classList.toggle('is-open');
          card.setAttribute('aria-expanded', String(abierta));
        }
      });

      card.querySelector('#btnAccionClaveMenu')?.addEventListener('click', (e) => {
        e.stopPropagation();
        abrirModalClaveApp(obligarCambio);
      });

      if (cajaOriginal && cajaOriginal !== contNavObservar) {
        cajaOriginal.replaceWith(card);
      } else {
        contNavObservar.appendChild(card);
      }
    } finally {
      aplicandoMenu = false;
      conectarObservadoresMenu();
    }
  }

  window.sincronizarSesionEnMenu = mejorarTarjetaUsuarioMenu;
  mejorarTarjetaUsuarioMenu();

  const aviso = document.getElementById('avisoRolIndex');
  if (esAdmin) {
    aviso.textContent = '';
    aviso.className = 'text-amber-700 font-medium';
    document.getElementById('btnAdminHistorialIndex').classList.remove('hidden');

    const fp = document.getElementById('fechaProceso');
    if (fp) {
      fp.readOnly = false;
      fp.classList.remove('bg-gray-100', 'cursor-not-allowed');
      fp.classList.add('bg-white');
    }
  } else {
    aviso.textContent = 'Modo Usuario: operación de indexación habilitada.';
  }

  const modalHist = document.getElementById('modalHistorialIndex');
  document.getElementById('btnAdminHistorialIndex')?.addEventListener('click', () => {
    if (!esAdmin) return;
    modalHist.classList.remove('hidden');
    modalHist.classList.add('flex');
  });

  document.getElementById('btnCerrarHistorialIndex')?.addEventListener('click', () => {
    modalHist.classList.add('hidden');
    modalHist.classList.remove('flex');
  });

  window.addEventListener('seguridad:sesion-actualizada', async () => {
    const sesionCache = window.seguridadCentral?.obtenerSesion?.();
    const rolCache = String(sesionCache?.rol || '')
      .trim()
      .toLowerCase();
    if (esSesionActivaYValida(sesionCache) && ROLES_PERMITIDOS.includes(rolCache)) {
      if (rolCache === 'lector') {
        window.location.replace('busqueda.html');
        return;
      }
      mejorarTarjetaUsuarioMenu();
      await refrescarContadorSiDesdeMysql(sesionCache.usuario);
      return;
    }
    const actualizada = await verificarSesionServidor();
    if (actualizada.estado === 'no_autorizado') {
      redirigirALogin();
    }
  });
});
