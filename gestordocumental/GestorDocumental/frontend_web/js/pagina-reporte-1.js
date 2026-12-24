(() => {
  const ROLES_PERMITIDOS = new Set(['administrador', 'usuario', 'lector']);

  function normalizarRol(rol) {
    const limpio = String(rol || '')
      .trim()
      .toLowerCase();
    return ROLES_PERMITIDOS.has(limpio) ? limpio : '';
  }

  function formatearRol(rol) {
    const limpio = normalizarRol(rol);
    if (limpio === 'administrador') return 'Administrador';
    if (limpio === 'usuario') return 'Usuario';
    if (limpio === 'lector') return 'Lector';
    return '';
  }

  function salirALogin() {
    const seg = window.seguridadCentral || window.SeguridadCentral;
    if (seg && typeof seg.cerrarSesion === 'function') {
      try {
        seg.cerrarSesion('sesion_no_valida_reporte');
      } catch (_) {}
    }
    window.__SESION_ACTIVA__ = null;
    if (seg && typeof seg.redirigirALogin === 'function') {
      seg.redirigirALogin('login.html');
    } else {
      window.location.replace('login.html');
    }
  }

  function pintarHeaderSesion(sesion) {
    const nombre = String((sesion && (sesion.usuario || sesion.user || sesion.nombre)) || '').trim();
    const rol = normalizarRol(sesion && (sesion.rol || sesion.role));
    const elUsuario = document.getElementById('headerUsuarioTexto');
    const elRol = document.getElementById('headerRolBadge');
    const elAvatar = document.getElementById('headerInicialAvatar');

    if (!nombre || !rol) {
      salirALogin();
      return;
    }
    if (elUsuario) elUsuario.textContent = nombre;
    if (elRol) elRol.textContent = formatearRol(rol);
    if (elAvatar) elAvatar.textContent = nombre.charAt(0).toUpperCase() || 'U';
  }

  async function sincronizarSesionReporte() {
    try {
      const seg = window.seguridadCentral || window.SeguridadCentral;
      if (!seg) {
        salirALogin();
        return;
      }

      if (typeof seg.exigirSesionORedirigir === 'function') {
        const ok = await seg.exigirSesionORedirigir('login.html');
        if (!ok) return;
      }

      const data =
        typeof seg.esperarSesion === 'function'
          ? await seg.esperarSesion()
          : typeof seg.cargarSesion === 'function'
            ? await seg.cargarSesion()
            : seg.obtenerSesion?.();

      const rol = normalizarRol(data && (data.rol || data.role));
      const usuario = String((data && (data.usuario || data.user || data.nombre)) || '').trim();
      if (!data || !usuario || !rol || data.autenticado === false) {
        salirALogin();
        return;
      }

      const sesionNormalizada = { ...data, usuario, rol, autenticado: true };
      window.__SESION_ACTIVA__ = sesionNormalizada;
      document.documentElement.removeAttribute('data-auth-checking');
      pintarHeaderSesion(sesionNormalizada);
    } catch (_) {
      salirALogin();
    }
  }

  function abrirModalHistorialReporte() {
    if (typeof window.renderizarHistorialBorrado === 'function') {
      window.renderizarHistorialBorrado('listaHistorialReporte');
    }
    const modal = document.getElementById('modalHistorialReporte');
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function cerrarModalHistorialReporte() {
    const modal = document.getElementById('modalHistorialReporte');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  document.addEventListener('DOMContentLoaded', () => {
    sincronizarSesionReporte();

    const btnAbrir = document.getElementById('btnHistorialReporte');
    const btnCerrar = document.getElementById('btnCerrarHistorialReporte');
    const modal = document.getElementById('modalHistorialReporte');

    if (btnAbrir) btnAbrir.addEventListener('click', abrirModalHistorialReporte);
    if (btnCerrar) btnCerrar.addEventListener('click', cerrarModalHistorialReporte);
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) cerrarModalHistorialReporte();
      });
    }
  });

  window.addEventListener('pageshow', () => {
    sincronizarSesionReporte();
  });
})();
