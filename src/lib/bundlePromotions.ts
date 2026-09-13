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
  headline: string | null;
  is_active: boolean;
  sort_order: number;
}

export async function fetchActiveBundlePromotions(): Promise<BundlePromotion[]> {
  const { data, error } = await supabase
    .from('bundle_promotions' as never)
    .select('id, trigger_service_id, reward_service_id, discount_percentage, headline, is_active, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error) {
    console.warn('[bundlePromotions] Error cargando promociones:', error);
    return [];
  }

  return ((data as unknown as BundlePromotion[]) ?? []).map((row) => ({
    ...row,
    discount_percentage: Number(row.discount_percentage) || 0,
  }));
}

/** Precio final de una unidad del producto en oferta, redondeado a centavos. */
export function applyBundleDiscount(price: number, discountPercentage: number) {
  return Math.round(price * (1 - discountPercentage / 100) * 100) / 100;
}
