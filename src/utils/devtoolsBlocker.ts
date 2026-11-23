const OVERLAY_ID = 'devtools-blocker-overlay-v1';
const CHECK_INTERVAL_MS = 800;
const DEVTOOLS_THRESHOLD_PX = 160;

const blockEvent = (event: Event) => {
  event.stopImmediatePropagation();
  event.preventDefault();
};

const removeBlockerOverlay = () => {
  const overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) {
    return;
  }

  overlay.remove();
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  window.removeEventListener('keydown', blockEvent, true);
  window.removeEventListener('contextmenu', blockEvent, true);
  window.removeEventListener('mousedown', blockEvent, true);
  window.removeEventListener('touchstart', blockEvent, true);
};

const createBlockerOverlay = () => {
  if (typeof document === 'undefined' || document.getElementById(OVERLAY_ID)) {
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.style.position = 'fixed';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.width = '100vw';
  overlay.style.height = '100vh';
  overlay.style.zIndex = '999999999';
  overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.98)';
  overlay.style.color = '#fff';
  overlay.style.display = 'flex';
  overlay.style.alignItems = 'center';
  overlay.style.justifyContent = 'center';
  overlay.style.textAlign = 'center';
  overlay.style.padding = '2rem';
  overlay.style.fontFamily = 'Inter, ui-sans-serif, system-ui, sans-serif';
  overlay.style.letterSpacing = '0.02em';
  overlay.style.lineHeight = '1.5';
  overlay.style.pointerEvents = 'auto';

  overlay.innerHTML = `
    <div style="max-width: 36rem;">
      <h1 style="font-size: 2rem; margin-bottom: 1rem;">Acceso Restringido</h1>
      <p style="font-size: 1rem; color: rgba(255,255,255,0.8);">
        Se ha detectado el uso de herramientas de desarrollador. Por seguridad, la página está bloqueada y no se permite ninguna interacción.
      </p>
    </div>
  `;

  document.body.replaceChildren(overlay);
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  document.documentElement.style.pointerEvents = 'none';
  overlay.style.pointerEvents = 'auto';
  window.addEventListener('keydown', blockEvent, true);
  window.addEventListener('contextmenu', blockEvent, true);
  window.addEventListener('mousedown', blockEvent, true);
  window.addEventListener('touchstart', blockEvent, true);
};

/**
 * Celulares y tablets: no se pueden abrir herramientas de desarrollador desde
 * el propio equipo, y en iPhone las barras de Safari / del navegador de
 * WhatsApp hacían que la diferencia de tamaño de la ventana superara el
 * umbral, mostrando "Acceso Restringido" a clientes normales. Ahí no se
 * vigila nada.
 */
const isTouchDevice = (): boolean => {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod|Android|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua)) return true;
  // iPadOS se presenta como Mac: se reconoce por la pantalla táctil.
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return window.matchMedia?.('(pointer: coarse)').matches === true && navigator.maxTouchPoints > 0;
};

interface Gaps {
  width: number;
  height: number;
  dpr: number;
}

const readGaps = (): Gaps | null => {
  // Algunos navegadores devuelven 0 (ventanas emergentes, vistas embebidas).
  if (!window.outerWidth || !window.outerHeight) return null;
  return {
    width: window.outerWidth - window.innerWidth,
    height: window.outerHeight - window.innerHeight,
    dpr: window.devicePixelRatio || 1,
  };
};

/**
 * Computadora: se considera abierto solo si la diferencia entre el tamaño de
 * la ventana y el área visible CRECIÓ más del umbral respecto de cómo estaba
 * al abrir la página (barras propias del navegador no cuentan). Ya no se usa
 * el truco de console.log con un getter: Safari y Firefox lo disparan aunque
 * la consola esté cerrada.
 */
const detectDevToolsOpen = (baseline: Gaps): boolean => {
  const now = readGaps();
  if (!now) return false;
  const widthGrew = now.width - Math.max(0, baseline.width) > DEVTOOLS_THRESHOLD_PX;
  const heightGrew = now.height - Math.max(0, baseline.height) > DEVTOOLS_THRESHOLD_PX;
  return widthGrew || heightGrew;
};

/**
 * Inicializa un bloqueo de página cuando se detecta que DevTools está abierto.
 * No hace nada si el usuario es admin, ni en celulares/tablets.
 */
export function initDevToolsBlocker(isAdmin: boolean) {
  if (typeof window === 'undefined' || isAdmin || isTouchDevice()) {
    return undefined;
  }

  const isLovableEditor =
    window.location.hostname.includes('lovable.app') ||
    window.location.hostname.includes('localhost') ||
    window.self !== window.top;

  if (!isLovableEditor) {
    let baseline = readGaps();
    if (!baseline) return undefined;
    let lastState = false;
    let strikes = 0;

    const check = () => {
      if (document.hidden || document.visibilityState === 'hidden' || !baseline) {
        return;
      }
      const now = readGaps();
      // Zoom del navegador: cambia el área visible sin herramientas abiertas.
      if (now && Math.abs(now.dpr - baseline.dpr) > 0.01) {
        baseline = now;
        strikes = 0;
        return;
      }
      // Tiene que mantenerse dos revisiones seguidas (evita falsas alarmas
      // al cambiar el tamaño de la ventana o rotar la pantalla).
      strikes = detectDevToolsOpen(baseline) ? strikes + 1 : 0;
      if (strikes >= 2 && !lastState) {
        lastState = true;
        createBlockerOverlay();
        try {
          window.focus();
        } catch {
          // ignore
        }
      }
    };

    const intervalId = window.setInterval(check, CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      removeBlockerOverlay();
    };
  }

  return undefined;
}
