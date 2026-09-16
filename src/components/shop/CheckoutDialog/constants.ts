export const CHECKOUT_SESSION_KEY = 'vortex_checkout_session_state_v1';

/** Correo/Pay ID personal de Binance donde reciben los pagos. */
export const BINANCE_PAY_ID = 'fg30606212@gmail.com';
/** Enlace para abrir la app/web de Binance Pay (sin monto prellenado). */
export const BINANCE_PAY_APP_URL = 'https://www.binance.com/es/my/payment/send';

/**
 * Detecta un sistema operativo móvil real (no solo viewport angosto).
 * En Android/iOS este link es un universal link que el propio SO intercepta
 * para abrir la app de Binance en vez de la web, pero solo si la navegación
 * es en la misma pestaña — abierto con target="_blank" el SO no siempre
 * dispara ese intercambio y termina cayendo a la versión web.
 */
export const isMobileOS = () =>
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Detecta el método "Binance Pay" (cuenta personal, verificación manual). */
export const isBinancePayMethod = (method?: { method_type?: string; method_name?: string } | null) => {
  if (!method) return false;
  const raw = `${method.method_type ?? ''} ${method.method_name ?? ''}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return /binance[\s_-]*pay/.test(raw);
};

/** Detecta el método "PayPal" (se le suma la comisión de paymentFees.ts). */
export const isPayPalMethod = (method?: { method_type?: string; method_name?: string } | null) => {
  if (!method) return false;
  const raw = `${method.method_type ?? ''} ${method.method_name ?? ''}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return /paypal/.test(raw);
};
