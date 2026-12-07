import { CHECKOUT_SESSION_KEY } from './constants';
import type { PaymentMethod as PMType } from '../PaymentMethods';
import type { VesCheckoutQuote } from '@/lib/vesCheckoutRates';

export interface PersistedCheckoutState {
  selectedMethod: PMType | null;
  receiptUrl: string | null;
  currency: 'USD' | 'VES';
  vesQuote?: { userId: string; quote: VesCheckoutQuote } | null;
}

export const loadPersistedCheckoutState = (): PersistedCheckoutState | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedCheckoutState;
  } catch (error) {
    console.warn('[Checkout] Error leyendo estado persistido:', error);
    return null;
  }
};

export const savePersistedCheckoutState = (state: PersistedCheckoutState) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CHECKOUT_SESSION_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('[Checkout] Error guardando estado persistido:', error);
  }
};

export const clearPersistedCheckoutState = () => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(CHECKOUT_SESSION_KEY);
};
