import { supabase } from '@/integrations/supabase/client';
import { applyGamingResellerPriceEntry, mergeGamingResellerPriceRows, type GamingResellerPriceOverrideRow } from '@/lib/gamingResellerPricing';

/**
 * Tope de descuento por código promocional/crédito acumulado para TODA
 * recarga gaming (`gaming_products`, sea `category` 'topup' o 'gift_card'):
 * el margen ya es más ajustado que en streaming, así que un 20-30% de código
 * encima lo deja negativo. Streaming no pasa por esta función y sigue
 * recibiendo el % completo. Único valor compartido con `cartStore.ts` y
 * `CheckoutDialog/submitOrder.ts` para que el carrito muestre lo mismo que
 * termina cobrando `resolveLegitimateGamingUnitPrice`.
 */
export const GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE = 5;

/**
 * Comisión de servicio que se suma en el carrito SOLO a las recargas gaming
 * (`product_type === 'gaming_topup'` con `gaming_category` distinto de
 * 'gift_card'). Las gift cards quedan exactamente como estaban: precio del
 * catálogo, sin comisión. Streaming nunca la paga; los resellers tampoco (ya
 * compran a su tarifa).
 */
export const GAMING_COMMISSION_PERCENTAGE = 8;

/**
 * Productos gaming exentos de la comisión: Zinli se vende al precio del
 * catálogo tal cual (pedido explícito del dueño del negocio).
 */
export function isCommissionExemptGamingProduct(productName: string | undefined | null) {
  return /zinli/i.test(productName ?? '');
}

/**
 * gamingPricing — precio real (verificado contra la base de datos) de una
 * recarga gaming para un usuario puntual.
 *
 * El precio que llega desde el checkout (carrito/estado de React) es un
 * número calculado en el navegador y nunca debe usarse para cobrar: se
 * recalcula acá, tanto al crear el pedido como al aprobarlo, así ambos
 * puntos usan exactamente la misma regla (catálogo, o precio de reseller si
 * corresponde) y no pueden divergir.
 */
export async function resolveLegitimateGamingUnitPrice(
  userId: string,
  gamingProductId: string | null,
  /** % de descuento por código promocional o crédito acumulado (ver src/lib/promoCodes.ts).
   *  Solo se aplica a clientes normales — un reseller nunca lo recibe, sin importar
   *  lo que mande el llamador, porque esa rama retorna antes de llegar acá. */
  discountPercentage?: number | null,
): Promise<{ price: number | null; error?: string }> {
  if (!gamingProductId) return { price: null, error: 'El pedido no tiene un producto de catálogo asociado' };

  const { data: product, error: productError } = await supabase
    .from('gaming_products')
    .select('price')
    .eq('id', gamingProductId)
    .maybeSingle();

  if (productError || !product) {
    return { price: null, error: 'No se pudo verificar el precio del producto en el catálogo' };
  }

  const regularPrice = Number(product.price) || 0;

  const { data: rolesData } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId);
  const isReseller = (rolesData || []).some((r: { role: string }) => r.role === 'reseller');
  if (!isReseller) {
    const pct = discountPercentage && discountPercentage > 0
      ? Math.min(discountPercentage, GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE)
      : 0;
    return { price: regularPrice * (1 - pct / 100) };
  }

  // Los defaults globales se aplican primero; la fila propia del reseller
  // (si existe) manda — mismo criterio que useResellerPrice.ts (streaming)
  // y useResellerGamingPrice.ts. Antes acá solo se leía
  // gaming_reseller_prices: un reseller sin fila propia para un producto
  // pagaba precio completo aunque hubiera un default configurado para
  // todos, y como esta es la función que fija el precio REAL cobrado (acá
  // y en la aprobación), el sobrecobro era silencioso y real.
  const [defaultsRes, overrideRes] = await Promise.all([
    // Filtrado al producto puntual, igual que la consulta hermana de abajo:
    // esta función resuelve el precio de UN solo producto (acá y en la
    // aprobación), así que traer el catálogo entero de defaults en cada
    // compra/aprobación era un fetch innecesario en un camino que corre
    // seguido — mergeGamingResellerPriceRows ya solo mira la fila de este
    // producto de todos modos.
    supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent').eq('gaming_product_id', gamingProductId),
    supabase
      .from('gaming_reseller_prices')
      .select('gaming_product_id, custom_price, discount_percent')
      .eq('reseller_id', userId)
      .eq('gaming_product_id', gamingProductId)
      .maybeSingle(),
  ]);

  const merged = mergeGamingResellerPriceRows(
    (defaultsRes.data ?? []) as GamingResellerPriceOverrideRow[],
    overrideRes.data ? [overrideRes.data as GamingResellerPriceOverrideRow] : [],
  );

  return { price: applyGamingResellerPriceEntry(merged[gamingProductId], regularPrice) };
}
