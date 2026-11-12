import { driver, type DriveStep, type Popover } from 'driver.js';
import 'driver.js/dist/driver.css';
import './siteTour.css';
import { toast } from 'sonner';
import { trackEvent } from '@/lib/analytics';

/**
 * Recorrido guiado único que atraviesa las 3 pantallas del reseller
 * (/reseller → /reseller/precios → /reseller/precios-gaming), mismo
 * mecanismo que `launchSiteTour()` para clientes en el home (driver.js
 * resaltando los elementos reales), pero llevando de verdad al reseller a
 * cada pantalla en vez de solo describirla desde lejos — al llegar al
 * final del dashboard, el propio botón "Siguiente" navega a la
 * comparativa de precios y sigue el tour ahí, y de esa a la de gaming.
 *
 * driver.js dibuja su overlay directo sobre document.body (no dentro del
 * árbol de React), así que sobrevive sin problema a la navegación de
 * React Router entre estas 3 rutas — no hace falta recrearlo.
 */

const DASHBOARD_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-hero',
    popover: {
      title: 'Tu panel de reseller 👋',
      description:
        'Acá administrás a quién le vendiste, cuánto ganás, qué está por vencer y qué pago falta confirmar. Te mostramos cada parte y, al final, te llevamos también a las 2 comparativas de precios.',
    },
  },
  {
    element: '#tour-reseller-kpis',
    popover: {
      title: 'Tu resumen general (4 tarjetas)',
      description:
        '"Total vendido" y "Tu ganancia" (venta menos costo) se recalculan solos con cada cambio. "Por renovar" cuenta lo que vence en 7 días, y "Pendientes" los pagos sin confirmar.',
    },
  },
  {
    element: '#tour-reseller-attention',
    popover: {
      title: '"Requieren tu atención"',
      description:
        'Lo urgente sin tener que buscarlo: suscripciones por vencer o con pago sin confirmar. "Renovar" la agrega al carrito con tu precio; "Contactar" te abre WhatsApp con ese cliente.',
    },
  },
  {
    element: '#tour-reseller-filters',
    popover: {
      title: 'Filtros, búsqueda y orden',
      description:
        'Filtrá por estado (vence pronto, sin precio, por confirmar, expiradas, canceladas), buscá por cliente/servicio/correo/teléfono, y ordená la lista como prefieras.',
    },
  },
  {
    element: '#tour-reseller-clients',
    popover: {
      title: 'Tus clientes, agrupados',
      description:
        'Tus ventas agrupadas por cliente. Tocá un nombre para ver sus suscripciones, y una suscripción para ver sus credenciales (con botón de copiar), próxima renovación y estado.',
    },
  },
  {
    element: '#tour-reseller-clients',
    popover: {
      title: 'Editar precio, cliente y avisar por WhatsApp',
      description:
        'Del lado editable: "Tu precio" (con costo y ganancia en vivo), nombre, PIN y WhatsApp del cliente — tocá "Guardar cambios" para que quede. "Enviar mensaje" abre WhatsApp con la plantilla correcta ya redactada (credenciales, aviso de renovación, o aprobación). "Renovar" la agrega al carrito con tu precio.',
    },
  },
  {
    element: '#tour-reseller-gaming',
    // Si todavía no vendiste ninguna recarga gaming, ResellerGamingOrders no
    // renderiza nada y este contenedor queda con tamaño cero — no hay nada
    // real para resaltar ahí. En vez de dejar el popover flotando sin
    // apuntar a nada, se salta directo al siguiente paso.
    onHighlightStarted: (element, _step, opts) => {
      const rect = element?.getBoundingClientRect();
      if (rect && rect.width === 0 && rect.height === 0) {
        opts.driver.moveNext();
      }
    },
    popover: {
      title: 'Tus recargas gaming',
      description:
        'Tus pedidos de recarga, con estado y costo según tu precio de reseller. Poné el precio de venta y tocá "Guardar" — la ganancia se recalcula sola. Solo aparece si ya tenés algún pedido.',
    },
  },
  {
    element: '#tour-reseller-messages',
    popover: {
      title: 'Plantillas de mensajes de WhatsApp',
      description:
        'Editá las 3 plantillas que usa "Enviar mensaje" (credenciales, aviso de renovación y aprobación) con variables como el nombre del cliente. "Restaurar" vuelve al texto original. Ahora vamos a la comparativa de precios.',
    },
  },
];

const PRICE_STREAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios — Streaming',
      description:
        'Tu costo al lado de tu precio de venta, para armar tu margen sin ir servicio por servicio en el panel.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description:
        '"Precio configurado" es tu costo. "Tu precio de venta" lo editás vos, con el margen calculado en vivo — se guarda solo al salir del campo.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description:
        'Genera un mensaje con toda tu lista de precios (en Bs. con la tasa del día), lista para pegar en WhatsApp. Ahora vamos a la comparativa de gaming.',
    },
  },
];

const PRICE_GAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios — Gaming',
      description: 'Misma idea que la de streaming, pero agrupada por juego en vez de por servicio.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description: 'Mismo sistema: tu costo al lado de tu precio de venta, editable y con margen en vivo.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description:
        'Genera tu lista de precios de gaming lista para WhatsApp. Ya viste las 3 pantallas — repetí el tutorial cuando quieras.',
    },
  },
];

function withNavigation(
  step: DriveStep,
  navigate: (path: string) => void,
  hooks: { toNext?: string; toPrev?: string },
): DriveStep {
  const popover: Popover = { ...step.popover };

  // Al cambiar de página con el scroll bajado, el navegador no lo resetea
  // solo (sigue siendo el mismo document/window) — sin esto, driver.js
  // calcula la posición del popover contra un scroll que ya no corresponde
  // a la página nueva, y termina tapando el header en vez de apuntar a la
  // sección de arriba.
  if (hooks.toNext) {
    popover.onNextClick = (_element, _s, opts) => {
      navigate(hooks.toNext as string);
      window.scrollTo(0, 0);
      opts.driver.moveNext();
    };
  }
  if (hooks.toPrev) {
    popover.onPrevClick = (_element, _s, opts) => {
      navigate(hooks.toPrev as string);
      window.scrollTo(0, 0);
      opts.driver.movePrevious();
    };
  }

  return { ...step, popover };
}

function buildFullSteps(navigate: (path: string) => void): DriveStep[] {
  const dashboard = [...DASHBOARD_STEPS];
  const priceStreaming = [...PRICE_STREAMING_STEPS];
  const priceGaming = [...PRICE_GAMING_STEPS];

  dashboard[dashboard.length - 1] = withNavigation(dashboard[dashboard.length - 1], navigate, {
    toNext: '/reseller/precios',
  });
  priceStreaming[0] = withNavigation(priceStreaming[0], navigate, { toPrev: '/reseller' });
  priceStreaming[priceStreaming.length - 1] = withNavigation(
    priceStreaming[priceStreaming.length - 1],
    navigate,
    { toNext: '/reseller/precios-gaming' },
  );
  priceGaming[0] = withNavigation(priceGaming[0], navigate, { toPrev: '/reseller/precios' });

  return [...dashboard, ...priceStreaming, ...priceGaming];
}

export type ResellerTourStart = 'dashboard' | 'precios' | 'precios-gaming';

/**
 * `navigate` viene de `useNavigate()` del componente que dispara el tour
 * (cada una de las 3 páginas ya lo usa). `startAt` deja arrancar el
 * recorrido completo desde cualquiera de las 3 pantallas sin tener que
 * volver primero al dashboard — sigue incluyendo lo que viene después.
 */
export function launchResellerTour(
  navigate: (path: string) => void,
  userId: string | null,
  startAt: ResellerTourStart = 'dashboard',
) {
  const steps = buildFullSteps(navigate).map((step) => ({ ...step, skipMissingElement: true }));

  const startIndex =
    startAt === 'dashboard'
      ? 0
      : startAt === 'precios'
        ? DASHBOARD_STEPS.length
        : DASHBOARD_STEPS.length + PRICE_STREAMING_STEPS.length;

  const driverObj = driver({
    showProgress: true,
    progressText: '{{current}} de {{total}}',
    nextBtnText: 'Siguiente',
    prevBtnText: 'Atrás',
    doneBtnText: 'Listo',
    stagePadding: 6,
    // Más alto que en siteTour.ts a propósito: entre pasos hay una
    // navegación real de página (chunk lazy de la ruta nueva + fetch de
    // datos), no solo una sección que tarda en pintar.
    waitForElement: 8000,
    steps,
    onDestroyed: (_element, _step, opts) => {
      const reachedEnd = opts?.index === steps.length - 1;
      if (!reachedEnd) return;
      toast.success('¡Listo! Ya repasaste tu panel completo y tus dos comparativas de precios 🙌');
      trackEvent('reseller_tutorial_completed', '/reseller', userId);
    },
  });

  driverObj.drive(startIndex);
}
