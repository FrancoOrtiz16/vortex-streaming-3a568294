export interface ResellerPriceOverrideRow {
  service_id: string | null;
  custom_price: number | null;
  discount_percent: number | null;
}

/**
 * Fusiona los defaults globales de reseller (reseller_price_defaults) con las
 * filas propias del reseller (reseller_prices), que mandan si existen. Los
 * defaults se aplican primero y luego los overrides, y una fila solo pisa el
 * valor anterior si trae custom_price o discount_percent no nulos (una fila
 * "vacía" no borra lo que puso el default) — misma regla que usa el panel
 * admin y el dashboard del reseller para resolver el precio efectivo.
 *
 * Devuelve un mapa service_id -> fila efectiva; cada consumidor aplica el
 * resultado contra su propio precio base con `applyResellerPriceEntry`.
 */
export function mergeResellerPriceRows(
  defaults: ResellerPriceOverrideRow[],
  overrides: ResellerPriceOverrideRow[],
): Record<string, ResellerPriceOverrideRow> {
  const merged: Record<string, ResellerPriceOverrideRow> = {};

  const applyRows = (rows: ResellerPriceOverrideRow[]) => {
    rows.forEach((row) => {
      if (!row.service_id) return;
      if (row.custom_price !== null && row.custom_price !== undefined) {
        merged[row.service_id] = { service_id: row.service_id, custom_price: row.custom_price, discount_percent: null };
        return;
      }
      if (row.discount_percent !== null && row.discount_percent !== undefined) {
        merged[row.service_id] = { service_id: row.service_id, custom_price: null, discount_percent: row.discount_percent };
      }
    });
  };

  applyRows(defaults);
  applyRows(overrides);

  return merged;
}

/** Aplica una fila de precio de reseller ya resuelta contra un precio base. */
export function applyResellerPriceEntry(
  entry: ResellerPriceOverrideRow | undefined,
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

/**
 * Precio unitario que paga un reseller por un servicio de streaming,
 * teniendo en cuenta las promociones de precio por tiempo limitado
 * (service_price_promotions). Durante una promo, `services.price` ES el
 * precio promo y `services.promo_regular_price` guarda el regular:
 *
 * - su precio de reseller normal se calcula sobre el precio REGULAR (si no,
 *   un `discount_percent` se aplicaría encima del precio promo);
 * - paga el precio promo, igual que el cliente particular, salvo que su
 *   precio normal sea todavía menor — nunca paga más que un cliente.
 *
 * Misma regla que validate_order_total / enforce_subscription_price_on_insert
 * / get_reseller_demo_prices (20260927000000_service_price_promotions.sql).
 */
export function resolveResellerUnitPrice(
  entry: ResellerPriceOverrideRow | undefined,
  currentPrice: number,
  promoRegularPrice?: number | null,
): number {
  if (promoRegularPrice === null || promoRegularPrice === undefined || Number.isNaN(promoRegularPrice)) {
    return applyResellerPriceEntry(entry, currentPrice);
  }
  return Math.min(applyResellerPriceEntry(entry, promoRegularPrice), currentPrice);
}
