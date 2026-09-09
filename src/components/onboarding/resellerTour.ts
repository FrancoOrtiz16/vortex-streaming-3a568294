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
        'Este es el centro de control de tu negocio de reventa: acá administrás a quién le vendiste, cuánto le cobraste a cada uno, cuánto te queda de ganancia, qué está por vencer y qué pago todavía no confirmaste. Todo lo que vendas — streaming o recargas gaming — termina apareciendo acá. Este recorrido te va a mostrar cada parte, en orden, y al final te va a llevar también a las dos pantallas de comparativa de precios.',
    },
  },
  {
    element: '#tour-reseller-kpis',
    popover: {
      title: 'Tu resumen general (4 tarjetas)',
      description:
        '"Total vendido" es la suma de "Tu precio" de todas tus suscripciones activas — lo que le facturaste a tus clientes. "Tu ganancia" es ese total menos lo que a ti te cuesta cada servicio; si todavía no le pusiste "Tu precio" a alguna, esa se cuenta aparte como "sin precio de venta" en vez de sumar como ganancia cero, para no mentirte con el número. "Por renovar" cuenta las suscripciones que vencen en los próximos 7 días — tu lista de a quién contactar pronto. "Pendientes" son pagos que todavía no confirmaste. Las 4 se recalculan solas cada vez que editás un precio o guardás un cambio.',
    },
  },
  {
    element: '#tour-reseller-attention',
    popover: {
      title: '"Requieren tu atención"',
      description:
        'Es el resumen de lo urgente, para que no tengas que revisar toda tu lista de clientes buscándolo: suscripciones que están por vencer o que tienen un pago sin confirmar todavía. El botón "Renovar" agrega esa renovación a tu carrito con tu precio de reseller ya puesto y te manda directo a pagarla. El botón "Contactar" te abre WhatsApp con un mensaje ya armado para escribirle a ese cliente puntual, sin que tengas que redactarlo de nuevo cada vez.',
    },
  },
  {
    element: '#tour-reseller-filters',
    popover: {
      title: 'Filtros, búsqueda y orden',
      description:
        'Las pestañas de arriba filtran tu lista completa: "Todas", "Vence pronto", "Confirmaciones pendientes", "Expirados" y "Cancelados" — cada una te muestra cuántas suscripciones tenés en ese estado, así sabés de un vistazo dónde enfocarte. El buscador filtra por nombre de cliente, nombre de servicio, correo o teléfono — no hace falta escribir la palabra exacta completa. El selector de orden te deja acomodar la lista por: la que vence primero, las más recientes, cliente de A a Z, o la que te da mayor ganancia.',
    },
  },
  {
    element: '#tour-reseller-clients',
    popover: {
      title: 'Tus clientes, agrupados',
      description:
        'Todas tus ventas están agrupadas por el nombre de cliente que le pusiste (no por servicio) — así ves de un vistazo cuánto te está generando cada persona. Tocá el nombre de un cliente para desplegar todas sus suscripciones, y después tocá una suscripción puntual dentro del grupo para ver su detalle completo. Ahí adentro vas a ver, en modo solo lectura: el correo y contraseña de acceso (con un botón para copiarlos), la próxima fecha de renovación y el estado actual. Si esa suscripción es un combo, vas a ver una credencial separada por cada servicio incluido, no una sola.',
    },
  },
  {
    element: '#tour-reseller-clients',
    popover: {
      title: 'Editar precio, cliente y avisar por WhatsApp',
      description:
        'Dentro del mismo detalle de la suscripción, del lado editable, tenés: "Tu precio" (lo que le cobrás a ese cliente — mientras lo escribís vas viendo el costo y tu ganancia calculados en vivo, antes de guardar nada), el nombre del cliente, el PIN del perfil, y el WhatsApp del cliente. Después de cambiar algo, tocá "Guardar cambios" para que quede grabado — si no guardás, se pierde.<br><br>' +
        'El botón "Enviar mensaje" es el que más vas a usar día a día: abre un menú con 3 opciones, cada una pensada para un momento distinto de la relación con tu cliente. "Enviar credenciales" te sirve justo después de que le asignaste el correo/contraseña reales — le manda el acceso completo ya formateado, sin que tengas que escribir el mensaje de nuevo cada vez. "Notificar renovación" es para avisarle con anticipación que su servicio está por vencer, para que no te lo pierdas ni lo tome por sorpresa. "Renovación aprobada" se lo mandás apenas confirmás el pago de una renovación, para que sepa que ya quedó todo al día. Las 3 opciones abren WhatsApp con el texto de la plantilla correspondiente ya redactado y con los datos de ESE cliente puntual completados solos (nombre, servicio, correo) — vos solo revisás y mandás.<br><br>' +
        'Por último, "Renovar servicio" agrega esa renovación puntual al carrito con tu precio ya aplicado, mostrándote el costo antes de que confirmes el pago — es el mismo botón que hace lo mismo desde "Requieren tu atención", pero acá lo tenés disponible para cualquier suscripción, no solo las urgentes.',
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
        'Más abajo en el mismo panel está "Mis Recargas Gaming": tus pedidos de recarga de juegos, cada uno con su estado (Pendiente, En proceso, Entregado o Rechazado) y el costo que te corresponde según tu precio de reseller para ese producto. Funciona igual que las suscripciones de streaming: escribís el precio de venta al cliente para cada pedido y tocás "Guardar" — la ganancia total de todo el grupo se recalcula sola apenas guardás. Esta sección solo aparece cuando ya tenés al menos un pedido de recarga; si todavía no vendiste ninguna, no vas a ver nada acá — es normal.',
    },
  },
  {
    element: '#tour-reseller-messages',
    popover: {
      title: 'Plantillas de mensajes de WhatsApp',
      description:
        'Este botón abre el editor de las 3 plantillas que se usan cuando tocás "Enviar mensaje" en una suscripción: una para enviar las credenciales de acceso, otra para avisar que una renovación se acerca, y otra para confirmar que un pago fue aprobado. Podés reescribir cada una a tu gusto usando variables como el nombre del cliente, el servicio o el correo — el editor te muestra qué variables están disponibles para cada plantilla, y si te arrepentís de un cambio, "Restaurar" te devuelve el texto original. Ahora te llevamos a la comparativa de precios — tocá "Siguiente".',
    },
  },
];

const PRICE_STREAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios — Streaming',
      description:
        'Esta pantalla existe para que armes tu margen con toda la información a la vista, sin tener que ir servicio por servicio dentro del panel. Acá ves, de una, tu costo al lado del precio con el que revendés cada servicio de streaming del catálogo — Netflix, Disney+, combos, todo.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description:
        '"Precio configurado" es lo que a ti te cuesta ese servicio — no lo editás, lo definimos nosotros. "Tu precio de venta" es el campo que SÍ editás: escribí el precio al que querés revenderlo, y mientras lo tipeás vas viendo tu margen (en dólares y en bolívares con la tasa del día) calculado en vivo. No hay que tocar ningún botón de guardar — se guarda solo apenas salís del campo. Este precio que configurás acá es además el que se usa automáticamente en cualquier suscripción nueva que todavía no tenga un "Tu precio" puesto a mano en el panel principal.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description:
        'Este botón genera un mensaje de texto con absolutamente toda tu lista de precios de venta configurados (ya convertidos a bolívares con la tasa del día) y lo copia al portapapeles — pegalo directo en un chat o un grupo de WhatsApp para mandarle tu lista completa a tus clientes, sin tener que escribirla a mano. Ahora vamos a la comparativa de precios de gaming — tocá "Siguiente".',
    },
  },
];

const PRICE_GAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios — Gaming',
      description:
        'Es la misma idea que la comparativa de streaming que acabás de ver, pero para recargas de juegos: acá el catálogo está agrupado por juego en vez de por servicio de streaming.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description:
        'Igual que antes: "Precio configurado" es tu costo por esa recarga, y "Tu precio de venta" es lo que editás para definir cuánto le cobrás al cliente — se guarda solo al salir del campo, y vas viendo tu margen en vivo mientras escribís.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description:
        'Igual que en streaming, genera el mensaje con toda tu lista de precios de gaming configurados, listo para pegar en WhatsApp. Con esto ya recorriste las 3 pantallas de tu panel — cualquier duda, repetí este tutorial cuando quieras desde el botón "Repetir tutorial".',
    },
  },
];

function withNavigation(
  step: DriveStep,
  navigate: (path: string) => void,
  hooks: { toNext?: string; toPrev?: string },
): DriveStep {
  const popover: Popover = { ...step.popover };

  if (hooks.toNext) {
    popover.onNextClick = (_element, _s, opts) => {
      navigate(hooks.toNext as string);
      opts.driver.moveNext();
    };
  }
  if (hooks.toPrev) {
    popover.onPrevClick = (_element, _s, opts) => {
      navigate(hooks.toPrev as string);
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
