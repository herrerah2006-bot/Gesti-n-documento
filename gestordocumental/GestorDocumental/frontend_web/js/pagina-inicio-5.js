(function () {
  function pintarHoyEnFechaProceso() {
    const el = document.getElementById('fechaProceso');
    if (!el) return;
    const hoy = new Date();
    const y = hoy.getFullYear();
    const m = String(hoy.getMonth() + 1).padStart(2, '0');
    const d = String(hoy.getDate()).padStart(2, '0');
    const valor = el.type === 'date' ? `${y}-${m}-${d}` : `${d}/${m}/${y}`;
    if (el.value !== valor) el.value = valor;
  }

  document.addEventListener('DOMContentLoaded', pintarHoyEnFechaProceso, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pintarHoyEnFechaProceso();
  });
})();
