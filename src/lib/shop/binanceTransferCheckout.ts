import type { CartItem } from '@/store/cartStore';

export function transferDeliveryNoticeKey(userId: string, paymentId: string, status = 'delivered') {
  const key = `vortex:binance-notice:${userId}:${paymentId}`;
  return status === 'awaiting_credentials' ? `${key}:awaiting_credentials` : key;
}

const observedCheckouts = new Set<string>();

export function observeTransferCheckout(paymentId: string) {
  observedCheckouts.add(paymentId);
  return () => { observedCheckouts.delete(paymentId); };
}

export function binanceCartFingerprint(items: CartItem[]) {
  return JSON.stringify(items.map(({ product, quantity }) => [
    product.cart_key ?? product.id, quantity, product.purchase_days, product.renewal_days,
  ]));
}

export function isTransferCheckoutObserved(paymentId: string) {
  return observedCheckouts.has(paymentId);
}

export function hasPendingBinanceCheckout(userId: string): boolean {
  try {
    return Boolean(JSON.parse(localStorage.getItem(`vortex:binance-checkout:${userId}`) ?? 'null')?.id);
  } catch {
    return false;
  }
}
