/**
 * zoomRepaintFix — Mitigación (no solución garantizada) de glitches visuales
 * al hacer zoom-in / zoom-out de la página en Chrome.
 *
 * Chrome dispara un evento "resize" en `window` cuando el usuario cambia el zoom
 * (Ctrl + / Ctrl - / Ctrl 0). En algunos casos las capas GPU no se recomponen
 * y aparecen líneas, franjas o artefactos. Este helper detecta esos cambios
 * (resize sin cambio de orientación) y fuerza un repintado puntual del root
 * alternando brevemente una transform inocua.
 *
 * NO cambia el layout final; sólo obliga a Chrome a recalcular las capas.
 */

let installed = false;

export function installZoomRepaintFix() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  let lastOrientation = window.matchMedia?.('(orientation: portrait)').matches
    ? 'portrait'
    : 'landscape';
  let debounceId: number | null = null;

  const forceRepaint = () => {
    const root = document.documentElement;
    if (!root) return;
    const prevTransform = root.style.transform;
    const prevWillChange = root.style.willChange;
    root.style.willChange = 'transform';
    // translateZ(0) crea una nueva capa y fuerza recomposición sin mover nada visible.
    root.style.transform = 'translateZ(0)';
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    root.offsetHeight; // reflow
    requestAnimationFrame(() => {
      root.style.transform = prevTransform;
      root.style.willChange = prevWillChange;
    });
  };

  const handleResize = () => {
    const currentOrientation = window.matchMedia?.('(orientation: portrait)').matches
      ? 'portrait'
      : 'landscape';
    const orientationChanged = currentOrientation !== lastOrientation;
    lastOrientation = currentOrientation;
    if (orientationChanged) return; // resize por rotación, no por zoom

    if (debounceId !== null) window.clearTimeout(debounceId);
    debounceId = window.setTimeout(() => {
      debounceId = null;
      forceRepaint();
    }, 150);
  };

  window.addEventListener('resize', handleResize, { passive: true });
}