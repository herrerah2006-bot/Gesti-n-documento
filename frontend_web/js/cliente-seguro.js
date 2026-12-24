// Esta aplicación sirve interfaz y API por el mismo origen.
(() => {
  const original = window.fetch.bind(window);
  let actual = null;
  let actividad = true;
  let last = Date.now();
  const privada = location.pathname !== '/login.html';
  const canal = window.BroadcastChannel ? new BroadcastChannel('gd-sesion') : null;
  for (const tipo of ['keydown', 'pointerdown', 'wheel'])
    addEventListener(
      tipo,
      () => {
        actividad = true;
        last = Date.now();
      },
      { passive: true },
    );
  function limpiar() {
    for (const store of [sessionStorage, localStorage]) {
      for (const key of Object.keys(store))
        if (
          /^(gd_|docmanager_|respaldo_pdf_|borrador_|lista_de_archivos_|doc_activo_|sesion_usuario|usuario$|rol$|token$|__GUARDIA)/.test(
            key,
          )
        )
          store.removeItem(key);
    }
    window.indexedDB?.deleteDatabase('CuartosIndexamientoDB');
  }
  function salir() {
    if (window.__GD_SALIENDO__) return;
    window.__GD_SALIENDO__ = true;
    if (privada) document.documentElement.style.visibility = 'hidden';
    limpiar();
    location.replace('/login.html?salir=1');
  }
  if (canal)
    canal.onmessage = () => {
      actual = null;
      if (privada) salir();
    };
  addEventListener('pageshow', (e) => {
    if (e.persisted && privada) location.reload();
  });
  addEventListener('pagehide', () => {
    if (privada) document.documentElement.style.visibility = 'hidden';
  });
  const getToken = () =>
    original('/api/auth/csrf', { cache: 'no-store' }).then(async (r) => {
      if (!r.ok) throw Error('No se pudo inicializar la sesión.');
      return (await r.json()).csrf;
    });
  window.fetch = async (input, opts = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (['data:', 'blob:'].includes(url.protocol)) return original(input, opts);
    if (url.origin !== location.origin) throw Error('Solicitud externa no autorizada');
    if (!url.pathname.startsWith('/api/')) return original(input, opts);
    const method = (opts.method || input.method || 'GET').toUpperCase();
    const headers = new Headers(opts.headers || input.headers);
    if (actividad && url.pathname !== '/api/auth/sesion') {
      headers.set('X-GD-Activity', '1');
      actividad = false;
    }
    if (!['GET', 'HEAD'].includes(method)) {
      try {
        headers.set('X-GD-CSRF', await (actual ??= getToken()));
      } catch (e) {
        actual = null;
        throw e;
      }
    }
    const res = await original(input, {
      ...opts,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    });
    if (res.status === 403) actual = null;
    if (res.status === 401 && privada) salir();
    if (res.ok && /\/(login|logout|cambiar-clave)$/.test(url.pathname)) {
      actual = null;
      limpiar();
      canal?.postMessage('cambio');
    }
    return res;
  };
  if (privada) {
    setInterval(async () => {
      if (Date.now() - last >= 30 * 60000) {
        salir();
        return;
      }
      if (actividad) {
        try {
          const r = await fetch('/api/auth/actividad', { method: 'POST' });
          if (!r.ok) actividad = true;
        } catch {}
      } else {
        try {
          await fetch('/api/auth/sesion');
        } catch {}
      }
    }, 60000);
  }
  window.gdPdfURL = (url) => {
    if (!url) return false;
    if (String(url).startsWith('data:application/pdf;base64,JVBERi0')) return true;
    try {
      const u = new URL(url, location.origin);
      return (
        u.origin === location.origin &&
        (u.protocol === 'blob:' || /^\/api\/(?:drive\/archivo\/[\w-]+|reportes\/\d+\/pdf)$/.test(u.pathname))
      );
    } catch {
      return false;
    }
  };
  window.gdHTML = (html, ctx) => {
    const opts = {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'link', 'meta', 'base', 'object', 'embed', 'iframe'],
      FORBID_ATTR: ['srcdoc', 'formaction'],
    };
    if (['TR', 'TBODY', 'THEAD'].includes(ctx)) {
      const start = ctx === 'TR' ? '<table><tbody><tr>' : '<table><' + ctx + '>';
      const fragment = DOMPurify.sanitize(start + html, { ...opts, RETURN_DOM_FRAGMENT: true });
      return fragment.querySelector(ctx.toLowerCase())?.innerHTML || '';
    }
    return DOMPurify.sanitize(String(html), opts);
  };
})();
