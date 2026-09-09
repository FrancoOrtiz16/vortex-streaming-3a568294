import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './siteTour.css';
import { toast } from 'sonner';
import { trackEvent } from '@/lib/analytics';

/** Recorrido guiado sobre el propio panel de reseller (`/reseller`), mismo
 * mecanismo que `launchSiteTour()` para clientes en el home (driver.js
 * resaltando los elementos reales de la pantalla), pero con contenido
 * específico para reseller — no es el mismo tour de compra genérico. */
const DASHBOARD_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-hero',
    popover: {
      title: 'Tu panel de reseller 👋',
      description:
        'Acá administrás todas tus ventas: a quién le vendiste, cuánto ganás, qué está por vencer y qué falta confirmar. Te mostramos rápido cada parte.',
    },
  },
  {
    element: '#tour-reseller-kpis',
    popover: {
      title: 'Tu resumen general',
      description:
        'Total vendido, tu ganancia (venta menos costo), cuántas suscripciones vencen en 7 días o menos, y cuántas tienen un pago pendiente de confirmar.',
    },
  },
  {
    element: '#tour-reseller-attention',
    popover: {
      title: 'Requieren tu atención',
      description:
        'Lo urgente sin tener que buscarlo: suscripciones por vencer o con pago sin confirmar. "Renovar" la agrega al carrito con tu precio; "Contactar" te abre WhatsApp con el cliente.',
    },
  },
  {
    element: '#tour-reseller-filters',
    popover: {
      title: 'Filtros, búsqueda y orden',
      description:
        'Filtrá por estado (vence pronto, pendientes, expirados, cancelados), buscá por cliente/servicio/correo/teléfono, y ordená la lista como prefieras.',
    },
  },
  {
    element: '#tour-reseller-clients',
    popover: {
      title: 'Tus clientes y suscripciones',
      description:
        'Agrupados por cliente. Tocá uno para ver sus suscripciones, y una suscripción para ver credenciales, poner "Tu precio", el nombre/PIN/WhatsApp del cliente, y guardar, enviar mensaje o renovar.',
    },
  },
  {
    element: '#tour-reseller-gaming',
    popover: {
      title: 'Tus recargas gaming',
      description:
        'Mismo sistema pero para pedidos de recarga de juegos: vas viendo tu costo y le ponés el precio de venta a cada pedido.',
    },
  },
  {
    element: '#tour-reseller-messages',
    popover: {
      title: 'Plantillas de WhatsApp',
      description:
        'Acá editás los mensajes que se usan al enviar credenciales, avisar una renovación o confirmar que un pago fue aprobado — con variables como el nombre del cliente o el servicio.',
    },
  },
  {
    element: '#tour-account-menu',
    popover: {
      title: 'Comparativa de precios',
      description:
        'Desde tu perfil, arriba a la derecha, entrás a "Comparativa de Precios" (streaming) y "Comparativa de Precios Gaming": ahí ves tu costo al lado de tu precio de venta, y podés copiar toda tu lista de precios para mandar por WhatsApp.',
    },
  },
];

const PRICE_STREAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios de streaming',
      description:
        'Acá ves, servicio por servicio, lo que te cuesta a ti al lado de lo que le cobrás al cliente — para que armes tu margen con toda la info a la vista.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description:
        '"Precio configurado" es tu costo. "Tu precio de venta" lo escribís vos — mientras tipeás, vas viendo tu margen calculado en vivo. Se guarda solo al salir del campo, no hace falta ningún botón.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description:
        'Genera un mensaje con toda tu lista de precios (ya convertidos a bolívares con la tasa del día) para pegarlo directo en un chat o grupo de WhatsApp.',
    },
  },
];

const PRICE_GAMING_STEPS: DriveStep[] = [
  {
    element: '#tour-reseller-price-intro',
    popover: {
      title: 'Comparativa de precios de gaming',
      description:
        'Mismo sistema que la comparativa de streaming, pero agrupada por juego: tu costo al lado de tu precio de venta para cada recarga.',
    },
  },
  {
    element: '#tour-reseller-price-table',
    popover: {
      title: 'Precio configurado vs. tu precio de venta',
      description:
        'Editá "Tu precio de venta" para cada juego — se guarda solo al salir del campo, y vas viendo tu margen calculado en vivo.',
    },
  },
  {
    element: '#tour-reseller-price-copy',
    popover: {
      title: 'Copiar precios',
      description: 'Genera el mensaje con toda tu lista de precios de gaming, listo para mandar por WhatsApp.',
    },
  },
];

function runResellerTour(steps: DriveStep[], userId: string | null, pathname: string, completionMessage: string) {
  const preparedSteps = steps.map((step) => ({ ...step, skipMissingElement: true }));

  const driverObj = driver({
    showProgress: true,
    progressText: '{{current}} de {{total}}',
    nextBtnText: 'Siguiente',
    prevBtnText: 'Atrás',
    doneBtnText: 'Listo',
    stagePadding: 6,
    // Algunas secciones (ej. clientes/gaming) solo existen en el DOM
    // después de que termine de cargar la data — igual que en siteTour.ts.
    waitForElement: 3000,
    steps: preparedSteps,
    onDestroyed: (_element, _step, opts) => {
      const reachedEnd = opts?.index === preparedSteps.length - 1;
      if (!reachedEnd) return;
      toast.success(completionMessage);
      trackEvent('reseller_tutorial_completed', pathname, userId);
    },
  });

  driverObj.drive();
}

export function launchResellerDashboardTour(userId: string | null) {
  runResellerTour(DASHBOARD_STEPS, userId, '/reseller', '¡Listo! Ya repasaste tu panel 🙌');
}

export function launchResellerPriceTour(userId: string | null) {
  runResellerTour(PRICE_STREAMING_STEPS, userId, '/reseller/precios', '¡Listo! Ya sabés cómo armar tus precios 🙌');
}

export function launchResellerGamingPriceTour(userId: string | null) {
  runResellerTour(PRICE_GAMING_STEPS, userId, '/reseller/precios-gaming', '¡Listo! Ya sabés cómo armar tus precios de gaming 🙌');
}
