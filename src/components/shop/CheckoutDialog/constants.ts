import { stripDiacriticsLower } from '@/lib/textNormalize';

export const CHECKOUT_SESSION_KEY = 'vortex_checkout_session_state_v1';

/** Correo/Pay ID personal de Binance donde reciben los pagos. */
export const BINANCE_PAY_ID = 'fg30606212@gmail.com';

/** Detecta el método «Binance Pay». */
export const isBinancePayMethod = (method?: { method_type?: string; method_name?: string } | null) => {
  if (!method) return false;
  const raw = stripDiacriticsLower(`${method.method_type ?? ''} ${method.method_name ?? ''}`);
  return /binance[\s_-]*pay/.test(raw);
};

/** Detecta el método "PayPal" (se le suma la comisión de paymentFees.ts). */
export const isPayPalMethod = (method?: { method_type?: string; method_name?: string } | null) => {
  if (!method) return false;
  const raw = stripDiacriticsLower(`${method.method_type ?? ''} ${method.method_name ?? ''}`);
  return /paypal/.test(raw);
};
