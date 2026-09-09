/**
 * gamingTopupManager — Creación de pedidos de recarga gaming.
 *
 * A diferencia de subscriptionManager, no hay plan_type/duration_days ni
 * fecha de renovación: cada pedido es una entrega única a un Player ID
 * externo, sin credenciales ni vigencia.
 */
import { supabase } from '@/integrations/supabase/client';
import { fetchProfileWhatsAppPhone, isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { createVortexCode } from '@/lib/subscriptionManager';
import { resolveLegitimateGamingUnitPrice } from '@/lib/gamingPricing';
import { isUserAdmin } from '@/lib/userRoles';

export interface NewGamingTopupOrderInput {
  userId: string;
  gamingProductId: string;
  productName: string;
  playerId?: string | null;
  serverId?: string | null;
  email?: string | null;
  /** Categoría del producto en gaming_products ('topup' | 'gift_card'), se guarda como snapshot en el pedido. */
  category?: string | null;
  quantity?: number;
  unitPrice: number;
  customPrice?: number | null;
  receiptUrl?: string | null;
  /** % de descuento por código promocional o crédito acumulado del dueño de un código. */
  expectedDiscountPercentage?: number | null;
  /** Código promocional usado en esta compra, si aplica — solo para auditoría. */
  promoCodeId?: string | null;
  /** Ver mismo campo en subscriptionManager.ts — evita repetir sesión/rol
   * admin/teléfono por cada unidad de recargas gaming del checkout. */
  precheckedAuth?: { currentUserId: string; isAdmin: boolean; hasPhone: boolean };
}

export async function createGamingTopupOrder({
  userId,
  gamingProductId,
  productName,
  playerId = null,
  serverId = null,
  email = null,
  category = null,
  quantity = 1,
  unitPrice,
  customPrice = null,
  receiptUrl = null,
  expectedDiscountPercentage = null,
  promoCodeId = null,
  precheckedAuth,
}: NewGamingTopupOrderInput) {
  if (!userId || !gamingProductId || !productName) {
    return { data: null, error: { message: 'userId, gamingProductId y productName son requeridos' } };
  }
  // Las gift cards no necesitan Player ID ni correo: se identifican por el
  // usuario autenticado y sus datos se entregan por WhatsApp al perfil.
  if (category !== 'gift_card' && !playerId?.trim() && !email?.trim()) {
    return { data: null, error: { message: 'Se requiere al menos un identificador (Player ID o correo electrónico)' } };
  }

  let currentUserId: string | null = null;
  let admin = false;
  try {
    if (precheckedAuth) {
      currentUserId = precheckedAuth.currentUserId;
      if (currentUserId !== userId) {
        return { data: null, error: { message: 'El usuario autenticado no coincide con userId proporcionado' } };
      }
      admin = precheckedAuth.isAdmin;
      if (!admin && !precheckedAuth.hasPhone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    } else {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getUser();
      if (sessionErr || !sessionData?.user) {
        return { data: null, error: { message: 'Sesión no detectada. Inicia sesión para continuar.' } };
      }

      currentUserId = sessionData.user.id;
      if (currentUserId !== userId) {
        return { data: null, error: { message: 'El usuario autenticado no coincide con userId proporcionado' } };
      }

      admin = await isUserAdmin(currentUserId);
      if (!admin) {
        const phone = await fetchProfileWhatsAppPhone(currentUserId);
        if (!phone) {
          return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
        }
      }
    }

    // El precio llega calculado en el navegador (carrito) — se verifica
    // contra el catálogo antes de aceptar el pedido, para que un precio
    // manipulado en el cliente nunca llegue a crear una orden.
    if (!admin) {
      const { price: legitimatePrice, error: priceError } = await resolveLegitimateGamingUnitPrice(
        currentUserId,
        gamingProductId,
        expectedDiscountPercentage
      );
      const claimedPrice = customPrice ?? unitPrice;
      if (legitimatePrice === null || Math.abs(claimedPrice - legitimatePrice) > 0.01) {
        console.error('[gamingTopupManager] Precio de recarga no coincide con el catálogo:', {
          claimedPrice, legitimatePrice, priceError,
        });
        return { data: null, error: { message: 'El precio de este producto cambió. Actualiza la página e intenta de nuevo.' } };
      }
    }
  } catch (err: any) {
    console.error('[gamingTopupManager] Error validando sesión/perfil:', err);
    return { data: null, error: { message: 'Error validando sesión/perfil' } };
  }

  const basePayload = {
    user_id: currentUserId as string,
    gaming_product_id: gamingProductId,
    product_name: productName,
    player_id: playerId?.trim() || null,
    server_id: serverId?.trim() || null,
    email: email?.trim() || null,
    quantity,
    unit_price: unitPrice,
    custom_price: customPrice,
    status: 'pending_approval',
    receipt_url: receiptUrl,
    order_code: createVortexCode(productName),
    // Columnas nuevas (supabase/promo_codes_setup.sql), aún no reflejadas
    // en los tipos generados de Supabase.
    discount_percentage: expectedDiscountPercentage,
    promo_code_id: promoCodeId,
  };

  let { data, error } = await supabase
    .from('gaming_topup_orders')
    .insert([{ ...basePayload, category: category === 'gift_card' ? 'gift_card' : 'topup' } as any])
    .select('id, user_id, product_name, player_id, server_id, email, quantity, status, order_code, custom_price, unit_price')
    .maybeSingle();

  // La columna `category` puede no existir todavía si la migración de
  // supabase/migrations/MIGRATIONS_HISTORY.md no se corrió a mano — se
  // reintenta sin ella para no bloquear la compra de recargas normales.
  if (error && isSchemaCacheMissingColumnError(error)) {
    ({ data, error } = await supabase
      .from('gaming_topup_orders')
      .insert([basePayload as any])
      .select('id, user_id, product_name, player_id, server_id, email, quantity, status, order_code, custom_price, unit_price')
      .maybeSingle());
  }

  if (error) {
    console.error('[gamingTopupManager] createGamingTopupOrder error:', error);
  }
  return { data, error };
}
