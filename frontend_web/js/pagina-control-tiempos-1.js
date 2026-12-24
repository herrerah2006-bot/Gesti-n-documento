document.addEventListener('DOMContentLoaded', async () => {
  const ROLES_OPERATIVOS = ['administrador', 'usuario'];
  const seg = window.seguridadCentral || window.SeguridadCentral;

  const irALogin = () => {
    if (seg && typeof seg.cerrarSesion === 'function') {
      try {
        seg.cerrarSesion('sesion_no_valida_tiempos');
      } catch (_) {}
    }
    if (seg && typeof seg.redirigirALogin === 'function') {
      seg.redirigirALogin('login.html');
    } else {
      window.location.replace('login.html');
    }
  };

  if (!seg || typeof seg.exigirSesionORedirigir !== 'function') {
    irALogin();
    return;
  }

  const ok = await seg.exigirSesionORedirigir('login.html');
  if (!ok) return;

  const sesion = typeof seg.obtenerSesion === 'function' ? seg.obtenerSesion() : window.__SESION_ACTIVA__;
  const rol = String(sesion?.rol || sesion?.role || '')
    .trim()
    .toLowerCase();
  const usuario = String(sesion?.usuario || sesion?.user || sesion?.nombre || '').trim();

  if (!sesion || !usuario || !ROLES_OPERATIVOS.includes(rol)) {
    if (rol === 'lector') {
      window.location.replace('busqueda.html');
      return;
    }
    irALogin();
    return;
  }
});
