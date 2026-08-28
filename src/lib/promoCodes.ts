/**
 * promoCodes — códigos promocionales/referidos.
 *
 * Las tablas (`promo_codes`, `promo_code_redemptions`) y las RPC
 * (`preview_promo_code`, `redeem_promo_code`, `consume_pending_discount`) son
 * nuevas y todavía no existen en los tipos generados de Supabase (requieren
 * correr supabase/promo_codes_setup.sql en el proyecto real primero) — por
 * eso los casts `as any` en este archivo, igual que el resto del código ya
 * trata a `app_settings`.
 *
 * Todo el canje/consumo pasa por funciones SECURITY DEFINER en la base para
 * que sea atómico (sin condiciones de carrera en el límite de usos) y no se
 * pueda manipular desde el cliente — este archivo es solo un wrapper fino.
 */
import { supabase } from '@/integrations/supabase/client';

export interface PromoCode {
  id: string;
  code: string;
  owner_user_id: string;
  reward_percentage: number;
  max_uses: number;
  uses_count: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export const PROMO_REASON_MESSAGES: Record<string, string> = {
  not_found: 'Código no encontrado',
  inactive: 'Este código ya no está activo',
  max_uses_reached: 'Este código alcanzó su límite de usos',
  self_referral: 'No puedes usar tu propio código',
  already_used: 'Ya usaste este código antes',
  reseller_ineligible: 'Los códigos promocionales no aplican para resellers',
};

export interface PromoPreviewResult {
  valid: boolean;
  reason: string | null;
  promoCodeId: string | null;
  discountPercentage: number | null;
}

export async function previewPromoCode(
  code: string,
  customerUserId: string,
  cartItemCount: number,
): Promise<PromoPreviewResult | { error: string }> {
  const { data, error } = await (supabase.rpc as any)('preview_promo_code', {
    p_code: code,
    p_customer_user_id: customerUserId,
    p_cart_item_count: cartItemCount,
  });
  if (error) return { error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { error: 'No se pudo validar el código' };
  return {
    valid: Boolean(row.valid),
    reason: row.reason ?? null,
    promoCodeId: row.promo_code_id ?? null,
    discountPercentage: row.discount_percentage !== null && row.discount_percentage !== undefined
      ? Number(row.discount_percentage)
      : null,
  };
}

export interface PromoRedeemResult {
  discountPercentage: number;
  promoCodeId: string;
}

/** Se llama solo después de que la orden/suscripciones ya se crearon con éxito. */
export async function redeemPromoCode(
  code: string,
  customerUserId: string,
  orderId: string,
  cartItemCount: number,
): Promise<PromoRedeemResult | { error: string }> {
  const { data, error } = await (supabase.rpc as any)('redeem_promo_code', {
    p_code: code,
    p_customer_user_id: customerUserId,
    p_order_id: orderId,
    p_cart_item_count: cartItemCount,
  });
  if (error) return { error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { error: 'No se pudo canjear el código' };
  return { discountPercentage: Number(row.discount_percentage), promoCodeId: row.promo_code_id };
}

/** Lectura simple del saldo acumulado — no gasta nada, solo para mostrar el banner. */
export async function getOwnerPendingDiscount(userId: string): Promise<number> {
  const { data, error } = await (supabase.from('profiles') as any)
    .select('pending_discount_percentage')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return 0;
  return Number(data.pending_discount_percentage) || 0;
}

/** Lee y resetea a 0 el saldo del dueño de forma atómica. Se llama solo tras una compra exitosa. */
export async function consumeOwnerPendingDiscount(userId: string): Promise<number> {
  const { data, error } = await (supabase.rpc as any)('consume_pending_discount', { p_user_id: userId });
  if (error) {
    console.warn('[promoCodes] consume_pending_discount error:', error.message);
    return 0;
  }
  return Number(data) || 0;
}

/**
 * Resuelve `promo_code_id → código` en batch, para mostrar en pantallas de
 * admin (Suscripciones, Ventas, Pedidos Gaming) qué código se usó en cada
 * compra sin tener que consultar uno por uno.
 */
export async function getPromoCodeTextsByIds(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (uniqueIds.length === 0) return {};

  const { data, error } = await (supabase.from('promo_codes' as any) as any)
    .select('id, code')
    .in('id', uniqueIds);

  if (error || !data) return {};

  const map: Record<string, string> = {};
  (data as { id: string; code: string }[]).forEach((row) => { map[row.id] = row.code; });
  return map;
}
