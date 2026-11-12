import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './siteTour.css';
import { toast } from 'sonner';
import { trackEvent } from '@/lib/analytics';

export const TOUR_STEPS: DriveStep[] = [
  {
    element: '#tour-hero',
    popover: {
      title: '¡Bienvenido a Vortex Streaming! 👋',
      description:
        'Vendemos cuentas y pantallas de streaming al mejor precio, con precios en USD y en Bs. del día. Te mostramos rápido cómo comprar.',
    },
  },
  {
    element: '#catalogo',
    popover: {
      title: 'Elegí tu servicio',
      description:
        'Este es nuestro catálogo: Netflix, Disney+, Max, combos y más. Elegí el que quieras y agregalo al carrito.',
    },
  },
  {
    element: '[data-tour="duration-select"]',
    popover: {
      title: 'Elegí la duración',
      description:
        'Muchos servicios tienen varias duraciones (15 días, 1 Mes, 3 Meses...), cada una con su propio precio. Tocá este selector en la tarjeta del servicio para cambiarla antes de agregar al carrito.',
    },
  },
  {
    element: '#tour-cart-link',
    popover: {
      title: 'Tu carrito',
      description: 'Acá vas a ver lo que agregaste. Cuando estés listo, tocá el carrito para continuar con la compra.',
    },
  },
  {
    element: '#how-it-works',
    popover: {
      title: 'Así se paga',
      description:
        'Pago Móvil, Binance, Zelle o transferencia. Pagás por fuera y subís la captura desde el checkout — nunca cargás datos bancarios en la web. En 20–30 min verificamos el pago y tenés tus datos listos.',
    },
  },
  {
    element: '#tour-whatsapp',
    popover: {
      title: '¿Tenés dudas?',
      description: 'Escribinos por WhatsApp en cualquier momento, te respondemos rápido.',
    },
  },
  {
    element: '#tour-login-link',
    popover: {
      title: 'Por último...',
      description:
        'Iniciá sesión o registrate acá para poder comprar y ver tus credenciales, perfiles y renovaciones en tu panel. ¡Ya podés empezar! 🚀',
    },
  },
];

/**
 * Arranca el recorrido guiado. Se usa tanto desde el modal de bienvenida
 * (primera visita) como desde el botón "Repetir tutorial" de
 * HowItWorksSection — cualquiera puede repetirlo cuando quiera, no solo
 * quien todavía no vio el modal. `#tour-login-link` solo existe en el
 * DOM para un visitante anónimo (UserMenu.tsx no lo renderiza si ya inició
 * sesión), así que ese paso se excluye del recorrido para usuarios
 * logueados en vez de dejar que driver.js lo salte en silencio: si no lo
 * excluimos, el contador sigue diciendo "de 7" pero el botón "Siguiente"
 * ya se vuelve "Listo" un paso antes (en el de WhatsApp), porque para
 * driver.js ese ya es el último paso alcanzable.
 */
export function launchSiteTour(userId: string | null, pathname: string) {
  // Hasta 1060 px el carrito y el ingreso están en la barra inferior
  // (MobileTabBar) y los de la cabecera se ocultan.
  const onTabBar = window.matchMedia('(max-width: 1060px)').matches;
  const steps = TOUR_STEPS
    .filter((step) => !(userId && step.element === '#tour-login-link'))
    .map((step) => ({
      ...step,
      element: onTabBar && (step.element === '#tour-cart-link' || step.element === '#tour-login-link')
        ? `${step.element}-mobile`
        : step.element,
      skipMissingElement: true,
    }));

  const driverObj = driver({
    showProgress: true,
    progressText: '{{current}} de {{total}}',
    nextBtnText: 'Siguiente',
    prevBtnText: 'Atrás',
    doneBtnText: 'Listo',
    stagePadding: 6,
    // Si un paso todavía no está en el DOM (ej. el catálogo carga en
    // diferido), espera hasta 3s a que aparezca; si nunca aparece, lo
    // salta en vez de trabarse mostrando un popover sin nada resaltado.
    waitForElement: 3000,
    steps,
    onDestroyed: (_element, _step, opts) => {
      // El índice de estado se captura ANTES del reset interno de driver.js,
      // así que sigue apuntando al último paso activo aunque ya se haya
      // destruido el tour. Si coincide con el último paso, llegó al final
      // (clickeó "Listo") en vez de cerrar antes de tiempo.
      const reachedEnd = opts?.index === steps.length - 1;
      if (!reachedEnd) return;

      toast.success(
        userId
          ? '¡Listo! Ya repasaste cómo comprar 🙌'
          : '¡Ya sabés cómo comprar! Iniciá sesión o registrate cuando quieras 🙌',
      );
      trackEvent('tutorial_completed', pathname, userId);
    },
  });

  driverObj.drive();
}
