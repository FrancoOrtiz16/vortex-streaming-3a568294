export interface GamingResellerPriceOverrideRow {
  gaming_product_id: string | null;
  custom_price: number | null;
  discount_percent: number | null;
}

/**
 * Fusiona los defaults globales de reseller para recargas gaming
 * (gaming_reseller_price_defaults) con las filas propias del reseller
 * (gaming_reseller_prices), que mandan si existen. Misma regla que
 * mergeResellerPriceRows() en resellerPricing.ts (streaming), pero para el
 * catálogo de gaming — antes esta lógica solo vivía inline en la pantalla
 * de comparativa de precios; los otros dos consumidores del precio real de
 * reseller para gaming (useResellerGamingPrice.ts, usado en la compra; y
 * resolveLegitimateGamingUnitPrice en gamingPricing.ts, la fuente de verdad
 * server-side) ignoraban los defaults por completo.
 */
export function mergeGamingResellerPriceRows(
  defaults: GamingResellerPriceOverrideRow[],
  overrides: GamingResellerPriceOverrideRow[],
): Record<string, GamingResellerPriceOverrideRow> {
  const merged: Record<string, GamingResellerPriceOverrideRow> = {};

  const applyRows = (rows: GamingResellerPriceOverrideRow[]) => {
    rows.forEach((row) => {
      if (!row.gaming_product_id) return;
      if (row.custom_price !== null && row.custom_price !== undefined) {
        merged[row.gaming_product_id] = { gaming_product_id: row.gaming_product_id, custom_price: row.custom_price, discount_percent: null };
        return;
      }
      if (row.discount_percent !== null && row.discount_percent !== undefined) {
        merged[row.gaming_product_id] = { gaming_product_id: row.gaming_product_id, custom_price: null, discount_percent: row.discount_percent };
      }
    });
  };

  applyRows(defaults);
  applyRows(overrides);

  return merged;
}

/** Aplica una fila de precio de reseller gaming ya resuelta contra un precio base. */
export function applyGamingResellerPriceEntry(
  entry: GamingResellerPriceOverrideRow | undefined,
  regularPrice: number,
): number {
  if (!entry) return regularPrice;

  if (entry.custom_price !== null && entry.custom_price !== undefined && !Number.isNaN(entry.custom_price)) {
    return entry.custom_price;
  }

  if (entry.discount_percent !== null && entry.discount_percent !== undefined && !Number.isNaN(entry.discount_percent)) {
    return regularPrice * (1 - entry.discount_percent / 100);
  }

  return regularPrice;
}
