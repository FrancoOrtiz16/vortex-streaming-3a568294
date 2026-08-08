/**
 * gamingTopupManager — Creación de pedidos de recarga gaming.
 *
 * A diferencia de subscriptionManager, no hay plan_type/duration_days ni
 * fecha de renovación: cada pedido es una entrega única a un Player ID
 * externo, sin credenciales ni vigencia.
 */
import { supabase } from '@/integrations/supabase/client';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { createVortexCode } from '@/lib/subscriptionManager';

async function isUserAdmin(userId: string | null) {
  if (!userId) return false;
  try {
    const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
    if (error) return false;
    const roles = (data || []).map((r: any) => r.role);
    return roles.includes('admin');
  } catch (err) {
    console.error('[gamingTopupManager] isUserAdmin error:', err);
    return false;
  }
}

export interface NewGamingTopupOrderInput {
  userId: string;
  gamingProductId: string;
  productName: string;
  playerId?: string | null;
  serverId?: string | null;
  email?: string | null;
  quantity?: number;
  unitPrice: number;
  customPrice?: number | null;
  receiptUrl?: string | null;
}

export async function createGamingTopupOrder({
  userId,
  gamingProductId,
  productName,
  playerId = null,
  serverId = null,
  email = null,
  quantity = 1,
  unitPrice,
  customPrice = null,
  receiptUrl = null,
}: NewGamingTopupOrderInput) {
  if (!userId || !gamingProductId || !productName) {
    return { data: null, error: { message: 'userId, gamingProductId y productName son requeridos' } };
  }
  if (!playerId?.trim() && !email?.trim()) {
    return { data: null, error: { message: 'Se requiere al menos un identificador (Player ID o correo electrónico)' } };
  }

  let currentUserId: string | null = null;
  try {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getUser();
    if (sessionErr || !sessionData?.user) {
      return { data: null, error: { message: 'Sesión no detectada. Inicia sesión para continuar.' } };
    }

    currentUserId = sessionData.user.id;
    if (currentUserId !== userId) {
      return { data: null, error: { message: 'El usuario autenticado no coincide con userId proporcionado' } };
    }

    const admin = await isUserAdmin(currentUserId);
    if (!admin) {
      const phone = await fetchProfileWhatsAppPhone(currentUserId);
      if (!phone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    }
  } catch (err: any) {
    console.error('[gamingTopupManager] Error validando sesión/perfil:', err);
    return { data: null, error: { message: 'Error validando sesión/perfil' } };
  }

  const { data, error } = await supabase
    .from('gaming_topup_orders')
    .insert([{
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
    }])
    .select('id, user_id, product_name, player_id, server_id, email, quantity, status, order_code')
    .maybeSingle();

  if (error) {
    console.error('[gamingTopupManager] createGamingTopupOrder error:', error);
  }
  return { data, error };
}
