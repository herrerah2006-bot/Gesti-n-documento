(function () {
  let totalEsperado = 0;
  let cargadosActuales = 0;
  let baseColaInicial = 0;
  let pendienteAlSalir = false;
  let modalObservado = null;
  let obsModal = null;
  let obsCola = null;
  let rafCola = 0;

  function mostrarOverlay() {
    const overlay = document.getElementById('overlayCargaDocumento');
    if (!overlay) return;
    if (overlay.parentElement !== document.body) {
      document.body.appendChild(overlay);
    }
    overlay.classList.remove('hidden');
    overlay.style.setProperty('display', 'flex', 'important');
    overlay.style.setProperty('position', 'fixed', 'important');
    overlay.style.setProperty('inset', '0', 'important');
    overlay.style.setProperty('z-index', '999999', 'important');
    overlay.style.setProperty('visibility', 'visible', 'important');
    overlay.style.setProperty('opacity', '1', 'important');
  }

  function ocultarOverlay() {
    const overlay = document.getElementById('overlayCargaDocumento');
    const barra = document.getElementById('barraCargaCentralDoc');
    const txtPct = document.getElementById('porcentajeCargaCentralDoc');
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.style.setProperty('display', 'none', 'important');
    }
    if (barra) barra.style.width = '0%';
    if (txtPct) txtPct.textContent = '0%';
    if (obsCola) {
      obsCola.disconnect();
      obsCola = null;
    }
  }

  function actualizarBarraReal(pct, detalle = '') {
    mostrarOverlay();
    const barra = document.getElementById('barraCargaCentralDoc');
    const txtPct = document.getElementById('porcentajeCargaCentralDoc');
    const txtSub = document.getElementById('subtextoCargaDocumento');
    const valor = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));

    if (barra) barra.style.width = `${valor}%`;
    if (txtPct) txtPct.textContent = `${valor}%`;
    if (txtSub && detalle) txtSub.textContent = detalle;

    if (valor >= 100) {
      pendienteAlSalir = false;
      totalEsperado = 0;
      cargadosActuales = 0;
      requestAnimationFrame(ocultarOverlay);
    }
  }

  function reportarDocumentoCargado(nombre = '') {
    if (!pendienteAlSalir) return;
    if (totalEsperado <= 0) {
      const cola = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos.length : 0;
      totalEsperado = Math.max(1, cola - baseColaInicial);
    }
    cargadosActuales = Math.min(totalEsperado, cargadosActuales + 1);
    const pct = (cargadosActuales / totalEsperado) * 100;
    const etiqueta = nombre
      ? `${cargadosActuales} de ${totalEsperado}: ${nombre}`
      : `${cargadosActuales} de ${totalEsperado} documentos`;
    actualizarBarraReal(pct, etiqueta);
  }

  function sincronizarProgresoPorCola() {
    if (!pendienteAlSalir || totalEsperado <= 0) return;
    const colaActual = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos.length : 0;
    const nuevos = Math.max(0, colaActual - baseColaInicial);
    if (nuevos > cargadosActuales) {
      cargadosActuales = Math.min(totalEsperado, nuevos);
      const pct = (cargadosActuales / totalEsperado) * 100;
      actualizarBarraReal(pct, `${cargadosActuales} de ${totalEsperado} documentos`);
    }
  }

  function armarObservadorCola() {
    const contCola = document.getElementById('listaDocumentos');
    if (!contCola || obsCola) return;
    obsCola = new MutationObserver(() => {
      if (rafCola) return;
      rafCola = requestAnimationFrame(() => {
        rafCola = 0;
        sincronizarProgresoPorCola();
      });
    });
    obsCola.observe(contCola, { childList: true });
  }

  function esElementoVisible(el) {
    if (!el) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    return el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  }

  function activarBarraAlSalirDeVentana() {
    if (!pendienteAlSalir) return;
    const total = Math.max(1, totalEsperado);
    const pctInicial = cargadosActuales > 0 ? (cargadosActuales / total) * 100 : 0;
    actualizarBarraReal(pctInicial, `${cargadosActuales} de ${total} documentos`);
    sincronizarProgresoPorCola();
  }

  function vigilarCierreDeModal(modal) {
    if (obsModal) {
      obsModal.disconnect();
      obsModal = null;
    }
    if (!modal) {
      activarBarraAlSalirDeVentana();
      return;
    }
    modalObservado = modal;
    obsModal = new MutationObserver(() => {
      if (!document.body.contains(modalObservado) || !esElementoVisible(modalObservado)) {
        obsModal.disconnect();
        obsModal = null;
        modalObservado = null;
        activarBarraAlSalirDeVentana();
      }
    });
    obsModal.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
      childList: true,
      subtree: true,
    });
  }

  function esBotonImportarSeleccionados(el) {
    if (!el || typeof el.closest !== 'function') return null;
    const btn = el.closest("button, [role='button'], span, a");
    if (!btn) return null;
    return (btn.textContent || '').trim().toLowerCase().includes('importar seleccionados') ? btn : null;
  }

  document.addEventListener(
    'click',
    (e) => {
      const btn = esBotonImportarSeleccionados(e.target);
      if (!btn) return;
      const modal = btn.closest("[role='dialog'], .fixed, .modal") || null;
      const marcados = modal ? modal.querySelectorAll("input[type='checkbox']:checked").length : 0;
      baseColaInicial = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos.length : 0;
      totalEsperado = marcados > 0 ? marcados : 1;
      cargadosActuales = 0;
      pendienteAlSalir = true;

      armarObservadorCola();
      vigilarCierreDeModal(modal);
      if (!esElementoVisible(modal)) {
        activarBarraAlSalirDeVentana();
      }
    },
    true,
  );

  window.addEventListener(
    'drive:documentos-importados',
    (e) => {
      const detalle = e && e.detail ? e.detail.documentos || e.detail.files || e.detail : null;
      const lista = Array.isArray(detalle) ? detalle : detalle ? [detalle] : [];
      if (lista.length > 0) {
        totalEsperado = lista.length;
      }
      if (!pendienteAlSalir) {
        baseColaInicial = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos.length : 0;
        cargadosActuales = 0;
        pendienteAlSalir = true;
        armarObservadorCola();
      }
      const primer = lista[0];
      const nombre = primer ? String(primer.nombre || primer.name || primer.title || '').trim() : '';
      reportarDocumentoCargado(nombre);
    },
    true,
  );

  window.addEventListener(
    'documento_cargado_visor',
    (e) => {
      const nombre = e && e.detail && e.detail.nombre ? String(e.detail.nombre).trim() : '';
      if (!pendienteAlSalir) return;
      reportarDocumentoCargado(nombre);
    },
    true,
  );

  window.setProgresoCargaDocumento = function (pct, detalle = '') {
    if (!pendienteAlSalir && Number(pct) > 0 && Number(pct) < 100) {
      pendienteAlSalir = true;
      armarObservadorCola();
    }
    if (pendienteAlSalir) {
      actualizarBarraReal(pct, detalle);
    }
  };

  window.iniciarCargaDocumento = function (nombreArchivo = '', totalDocs = 1) {
    baseColaInicial = Array.isArray(window.listaDeArchivos) ? window.listaDeArchivos.length : 0;
    totalEsperado = Math.max(1, Number(totalDocs) || 1);
    cargadosActuales = 0;
    pendienteAlSalir = true;
    armarObservadorCola();
    actualizarBarraReal(
      0,
      nombreArchivo ? `0 de ${totalEsperado}: ${nombreArchivo}` : `0 de ${totalEsperado} documentos`,
    );
  };

  window.terminarCargaDocumento = function (nombreArchivo = '') {
    if (!pendienteAlSalir) return;
    cargadosActuales = Math.max(1, totalEsperado);
    actualizarBarraReal(100, nombreArchivo ? `Listo: ${nombreArchivo}` : '100% completado');
  };

  window.forzarVisibleOverlayCarga = function () {
    if (pendienteAlSalir) mostrarOverlay();
  };
})();
