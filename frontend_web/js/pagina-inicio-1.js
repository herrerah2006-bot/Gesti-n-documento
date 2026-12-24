(() => {
  const URL_LOGIN = 'login.html';
  const CLAVE_FRENO = '__GUARDIA_INICIO_TS__';

  const obtenerUrlBaseAuth = () => {
    if (typeof window.obtenerUrlBaseBackend === 'function') {
      return String(window.obtenerUrlBaseBackend() || '').replace(/\/+$/, '');
    }
    if (window.CONFIG_API?.BACKEND_URL) {
      return String(window.CONFIG_API.BACKEND_URL).replace(/\/+$/, '');
    }
    return ['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? window.location.origin
      : window.location.origin;
  };

  const puedeRedirigirSinBucle = () => {
    try {
      const ultimo = Number(sessionStorage.getItem(CLAVE_FRENO) || '0');
      const ahora = Date.now();
      if (ahora - ultimo < 4000) return false;
      sessionStorage.setItem(CLAVE_FRENO, String(ahora));
    } catch (_) {}
    return true;
  };

  const limpiarFrenoBucle = () => {
    try {
      sessionStorage.removeItem(CLAVE_FRENO);
    } catch (_) {}
  };

  const redirigirLoginSeguro = () => {
    if (window.__GUARDIA_REDIRIGIENDO__) return;
    if (!puedeRedirigirSinBucle()) return;
    window.__GUARDIA_REDIRIGIENDO__ = true;
    window.location.replace(URL_LOGIN);
  };

  const esUsuarioInactivo = (s) => {
    if (!s || typeof s !== 'object') return false;
    if (s.autenticado === false) return true;
    const estado = String(s.estado ?? s.estatus ?? s.status ?? '')
      .trim()
      .toLowerCase();
    if (estado && ['inactivo', 'suspendido', 'bloqueado', 'baja', 'eliminado', 'false', '0'].includes(estado)) {
      return true;
    }
    if (s.activo === false || s.activo === 0 || s.habilitado === false) return true;
    return false;
  };

  const esUsuarioActivoReal = (payload) => {
    const s = payload?.sesion || payload?.data || payload;
    if (!s || typeof s !== 'object') return false;
    if (payload?.autenticado === false || esUsuarioInactivo(s)) return false;

    const rol = String(s.rol || s.role || '')
      .trim()
      .toLowerCase();
    const usuario = String(s.usuario || s.usuario_cedula || s.user || s.correo || '').trim();
    return Boolean(usuario && ['administrador', 'usuario', 'lector'].includes(rol));
  };

  window.__GUARDIA_SESION_PROMISE__ = (async () => {
    try {
      const resp = await fetch(`${obtenerUrlBaseAuth()}/api/auth/sesion`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });

      if (resp.status === 401 || resp.status === 403) {
        window.__GUARDIA_SESION_RESULT__ = { estado: 'no_autorizado', sesion: null };
        redirigirLoginSeguro();
        return null;
      }

      if (!resp.ok) {
        window.__GUARDIA_SESION_RESULT__ = { estado: 'error_temporal', sesion: null };
        document.documentElement.removeAttribute('data-auth-checking');
        return null;
      }

      const data = await resp.json().catch(() => null);
      if (!esUsuarioActivoReal(data)) {
        window.__GUARDIA_SESION_RESULT__ = { estado: 'no_autorizado', sesion: null };
        redirigirLoginSeguro();
        return null;
      }

      limpiarFrenoBucle();
      const sesion = data?.sesion || data;
      window.__SESION_ACTIVA__ = sesion;
      window.sesionActivaServidor = sesion;
      window.__GUARDIA_SESION_RESULT__ = { estado: 'ok', sesion };
      document.documentElement.removeAttribute('data-auth-checking');
      return sesion;
    } catch (_) {
      window.__GUARDIA_SESION_RESULT__ = { estado: 'error_temporal', sesion: null };
      document.documentElement.removeAttribute('data-auth-checking');
      return null;
    }
  })();
})();
