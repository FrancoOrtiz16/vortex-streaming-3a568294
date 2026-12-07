import { describe, expect, it } from 'vitest';
import type { CartItem } from '@/store/cartStore';
import { getVesCheckoutTotals } from './vesCheckoutRates';

function line(price: number, renewal = false, productType?: 'gaming_topup'): CartItem {
  return {
    quantity: 1,
    product: { id: 'test', name: 'Servicio', description: '', image: '', price, category: 'Streaming', renewal, product_type: productType },
  };
}

describe('checkout exchange rates', () => {
  it('uses the special rate only for new purchases in a mixed cart', () => {
    const amounts = getVesCheckoutTotals([line(10), line(10, true), line(5, false, 'gaming_topup')], 25, [], 1000, 800);
    expect(amounts).toMatchObject({ purchaseVes: 12000, renewalVes: 10000, totalVes: 22000, savingsVes: 3000 });
  });

  it('keeps the normal rate for a cart of renewals', () => {
    const amounts = getVesCheckoutTotals([line(10, true)], 10, [], 1000, 800);
    expect(amounts).toMatchObject({ purchaseVes: 0, renewalVes: 10000, totalVes: 10000, savingsVes: 0 });
  });

  it('apportions the existing quantity discount before applying the rates', () => {
    const discounts = [{ key: 'quantity', label: 'Cantidad', amount: 2, alreadyInPrice: false }];
    const amounts = getVesCheckoutTotals([line(10), line(10, true)], 18, discounts, 1000, 800);
    expect(amounts).toMatchObject({ purchaseVes: 7200, renewalVes: 9000, totalVes: 16200, savingsVes: 1800 });
  });

  it('rounds the total once at the normal rate when a promotion has ended', () => {
    const amounts = getVesCheckoutTotals([line(0.01), line(0.01, true)], 0.02, [], 500.5, 500.5);
    expect(amounts).toMatchObject({ totalVes: 10.01, savingsVes: 0 });
  });
});
