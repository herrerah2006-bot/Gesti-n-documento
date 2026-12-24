document.addEventListener('DOMContentLoaded', () => {
  if (window.seguridadCentral && typeof window.seguridadCentral.mostrarVistaPrivada === 'function') {
    window.seguridadCentral.mostrarVistaPrivada();
  }
});
