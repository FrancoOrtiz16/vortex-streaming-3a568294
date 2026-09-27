import { describe, expect, it } from 'vitest';
import { applyResellerPriceEntry, mergeResellerPriceRows, resolveResellerUnitPrice } from './resellerPricing';
import { computeBasePriceChanges } from './resellerPriceChangeNotice';

describe('mergeResellerPriceRows', () => {
  it('applies the global default when there is no reseller override', () => {
    const result = mergeResellerPriceRows(
      [{ service_id: 'srv-1', custom_price: 10, discount_percent: null }],
      [],
    );

    expect(result['srv-1']).toEqual({ service_id: 'srv-1', custom_price: 10, discount_percent: null });
  });

  it('lets a reseller override replace the default price', () => {
    const result = mergeResellerPriceRows(
      [{ service_id: 'srv-1', custom_price: 10, discount_percent: null }],
      [{ service_id: 'srv-1', custom_price: 7, discount_percent: null }],
    );

    expect(result['srv-1'].custom_price).toBe(7);
  });

  it('does not let an empty override row erase the default', () => {
    const result = mergeResellerPriceRows(
      [{ service_id: 'srv-1', custom_price: 10, discount_percent: null }],
      [{ service_id: 'srv-1', custom_price: null, discount_percent: null }],
    );

    expect(result['srv-1'].custom_price).toBe(10);
  });

  it('lets a discount_percent override replace a custom_price default', () => {
    const result = mergeResellerPriceRows(
      [{ service_id: 'srv-1', custom_price: 10, discount_percent: null }],
      [{ service_id: 'srv-1', custom_price: null, discount_percent: 20 }],
    );

    expect(result['srv-1']).toEqual({ service_id: 'srv-1', custom_price: null, discount_percent: 20 });
  });

  it('ignores rows without a service_id', () => {
    const result = mergeResellerPriceRows(
      [{ service_id: null, custom_price: 10, discount_percent: null }],
      [],
    );

    expect(result).toEqual({});
  });
});

describe('applyResellerPriceEntry', () => {
  it('returns the regular price when there is no entry', () => {
    expect(applyResellerPriceEntry(undefined, 15)).toBe(15);
  });

  it('returns the custom price when present', () => {
    expect(applyResellerPriceEntry({ service_id: 'srv-1', custom_price: 9, discount_percent: null }, 15)).toBe(9);
  });

  it('applies the discount percent against the regular price', () => {
    expect(applyResellerPriceEntry({ service_id: 'srv-1', custom_price: null, discount_percent: 20 }, 100)).toBe(80);
  });

  it('falls back to the regular price when the entry has neither value', () => {
    expect(applyResellerPriceEntry({ service_id: 'srv-1', custom_price: null, discount_percent: null }, 15)).toBe(15);
  });
});

describe('computeBasePriceChanges', () => {
  it('notifies percentage-based resellers when the catalog base price changes', () => {
    expect(computeBasePriceChanges({
      productId: 'srv-1', previousBasePrice: 10, nextBasePrice: 12, resellerIds: ['reseller-1'],
      defaultPrice: { product_id: 'srv-1', custom_price: null, discount_percent: 20 }, resellerPrices: [],
    })).toEqual([{ product_id: 'srv-1', old_price: 8, new_price: 9.6, reseller_ids: ['reseller-1'] }]);
  });

  it('does not notify a reseller whose fixed price stays unchanged', () => {
    expect(computeBasePriceChanges({
      productId: 'srv-1', previousBasePrice: 10, nextBasePrice: 12, resellerIds: ['reseller-1'],
      resellerPrices: [{ reseller_id: 'reseller-1', product_id: 'srv-1', custom_price: 7, discount_percent: null }],
    })).toEqual([]);
  });
});

describe('resolveResellerUnitPrice', () => {
  const pct = { service_id: 'srv-1', custom_price: null, discount_percent: 20 };
  const fixed = { service_id: 'srv-1', custom_price: 9, discount_percent: null };

  it('behaves like applyResellerPriceEntry when there is no promotion', () => {
    expect(resolveResellerUnitPrice(pct, 10, null)).toBe(8);
    expect(resolveResellerUnitPrice(fixed, 10)).toBe(9);
  });

  it('charges the promo price when it is lower than the normal reseller price', () => {
    // Regular 10, promo 6: reseller 20% = 8 sobre el regular → paga 6.
    expect(resolveResellerUnitPrice(pct, 6, 10)).toBe(6);
    // Precio fijo 9 > promo 6 → paga 6, nunca más que el cliente.
    expect(resolveResellerUnitPrice(fixed, 6, 10)).toBe(6);
  });

  it('keeps the normal reseller price when it is still lower than the promo', () => {
    // Regular 10, promo 9: el 20% (8) se calcula sobre el regular, no sobre el promo.
    expect(resolveResellerUnitPrice(pct, 9, 10)).toBe(8);
  });

  it('charges the promo price to a reseller without configured price', () => {
    expect(resolveResellerUnitPrice(undefined, 7, 10)).toBe(7);
  });
});
