import { describe, expect, it } from 'vitest';
import { applyResellerPriceEntry, mergeResellerPriceRows } from './resellerPricing';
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
