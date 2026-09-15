import { supabase } from '@/integrations/supabase/client';

/**
 * Promoción de complemento configurada desde Admin → Promociones:
 * "si el cliente lleva el servicio X, puede añadir el servicio Y con Z% de
 * descuento". El descuento se aplica UNA sola vez por compra y nunca se suma
 * a un código promocional / crédito acumulado: se aplica el mayor de los dos
 * (ver getCartDiscount() en src/store/cartStore.ts y los triggers
 * validate_order_total / enforce_subscription_price_on_insert).
 */
export interface BundlePromotion {
  id: string;
  trigger_service_id: string;
  reward_service_id: string;
  discount_percentage: number;
  /** Descuento propio para revendedores, sobre SU precio. null o 0 = los
   * revendedores no ven esa oferta (ya compran con su precio especial). */
  reseller_discount_percentage: number | null;
  headline: string | null;
  is_active: boolean;
  sort_order: number;
}

export async function fetchActiveBundlePromotions(): Promise<BundlePromotion[]> {
  const { data, error } = await supabase
    .from('bundle_promotions' as never)
    .select('id, trigger_service_id, reward_service_id, discount_percentage, reseller_discount_percentage, headline, is_active, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error) {
    console.warn('[bundlePromotions] Error cargando promociones:', error);
    return [];
  }

  return ((data as unknown as BundlePromotion[]) ?? []).map((row) => ({
    ...row,
    discount_percentage: Number(row.discount_percentage) || 0,
    reseller_discount_percentage:
      row.reseller_discount_percentage === null || row.reseller_discount_percentage === undefined
        ? null
        : Number(row.reseller_discount_percentage) || 0,
  }));
}

/**
 * Porcentaje que corresponde a quien está comprando. Los revendedores usan
 * su propio porcentaje; si no está configurado (o es 0), no hay oferta —
 * misma regla que aplican los triggers validate_order_total y
 * enforce_subscription_price_on_insert.
 */
export function getBundleDiscountPercentage(promo: BundlePromotion, isReseller: boolean): number {
  if (!isReseller) return promo.discount_percentage;
  return Number(promo.reseller_discount_percentage) || 0;
}

/** Default sugerido para revendedores: la mitad del descuento del cliente,
 * con tope de 10 % para no erosionar el margen mayorista. */
export function suggestedResellerDiscount(clientPercentage: number): number {
  const half = Math.floor((Number(clientPercentage) || 0) / 2);
  return Math.max(0, Math.min(half, 10));
}

/** Precio final de una unidad del producto en oferta, redondeado a centavos. */
export function applyBundleDiscount(price: number, discountPercentage: number) {
  return Math.round(price * (1 - discountPercentage / 100) * 100) / 100;
}

/**
 * Resuelve el "Texto de la oferta" (headline) reemplazando el token
 * `{{descuento}}` por el % real de quien está mirando la oferta (cliente
 * directo o reseller, ya resuelto por getBundleDiscountPercentage()).
 *
 * Antes el headline era texto libre con el número tipeado a mano (ej.
 * "...con 40% OFF!"): correcto para el cliente directo pero mostraba el
 * mismo 40% al reseller aunque su descuento real fuera otro (ej. 10%).
 * Si el admin no usa el token, el texto queda igual que antes (no se
 * fuerza a nadie a reescribir promos existentes).
 */
export function formatOfferHeadline(headline: string, discountPercentage: number): string {
  return headline.replace(/\{\{\s*descuento\s*\}\}/gi, String(discountPercentage));
}
