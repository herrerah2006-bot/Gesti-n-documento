document.addEventListener('DOMContentLoaded', async () => {
  const ROLES_VALIDOS = ['administrador', 'usuario', 'lector'];
  const seg = window.seguridadCentral || window.SeguridadCentral;

  const irALogin = () => {
    if (seg && typeof seg.cerrarSesion === 'function') {
      try {
        seg.cerrarSesion('sesion_no_valida_busqueda');
      } catch (_) {}
    }
    if (seg && typeof seg.redirigirALogin === 'function') {
      seg.redirigirALogin('login.html');
    } else {
      window.location.replace('login.html');
    }
  };

  const obtenerSesionActivaVista = () => {
    if (seg && typeof seg.obtenerSesion === 'function') {
      const s = seg.obtenerSesion();
      if (s) return s;
    }
    return window.__SESION_ACTIVA__ || null;
  };

  const pintarHeaderYRolBusqueda = () => {
    const sesion = obtenerSesionActivaVista();
    const rol = String(sesion?.rol || sesion?.role || '')
      .trim()
      .toLowerCase();
    const nombreMostrar = String(sesion?.usuario || sesion?.user || sesion?.nombre || '').trim();

    if (!sesion || !nombreMostrar || !ROLES_VALIDOS.includes(rol)) {
      irALogin();
      return;
    }

    const esAdmin = rol === 'administrador';
    const elUsuario = document.getElementById('headerUsuarioTexto');
    const elBadge = document.getElementById('headerRolBadge');
    const elAvatar = document.getElementById('headerInicialAvatar');
    const avisoRol = document.getElementById('avisoRolBusqueda');
    const btnBorrarTabla = document.getElementById('btnBorrarTablaContratos');

    if (elUsuario) elUsuario.textContent = nombreMostrar;
    if (elBadge) elBadge.textContent = rol;
    if (elAvatar) elAvatar.textContent = nombreMostrar.charAt(0).toUpperCase();

    if (avisoRol) {
      if (esAdmin) {
        avisoRol.textContent = 'Modo Administrador: consulta y borrado de tabla.';
        avisoRol.className = 'text-amber-700 font-medium';
      } else if (rol === 'usuario') {
        avisoRol.textContent = 'Modo Usuario: consulta y búsqueda operativa.';
        avisoRol.className = 'text-indigo-700 font-medium';
      } else {
        avisoRol.textContent = 'Modo Lector: solo consulta de registros.';
        avisoRol.className = 'text-gray-500';
      }
    }

    btnBorrarTabla?.classList.toggle('hidden', !esAdmin);
  };

  if (seg && typeof seg.exigirSesionORedirigir === 'function') {
    const ok = await seg.exigirSesionORedirigir('login.html');
    if (!ok) return;
  } else {
    irALogin();
    return;
  }

  pintarHeaderYRolBusqueda();
  window.addEventListener('seguridad:sesion-actualizada', pintarHeaderYRolBusqueda);
});
