import { supabase } from '@/integrations/supabase/client';

/**
 * gamingOrderService — Aprobación/rechazo/entrega de pedidos de recarga gaming.
 * Mucho más simple que orderService.ts (streaming): no hay plan_type,
 * duration_days, combos ni fechas de renovación — solo un estado que avanza
 * pending_approval → processing → delivered (o rejected).
 */

export interface GamingOrderActionResult {
  ok: boolean;
  error?: string;
}

export async function approveGamingOrder(orderId: string): Promise<GamingOrderActionResult> {
  if (!orderId) return { ok: false, error: 'orderId requerido' };

  try {
    const { data: order, error: fetchError } = await supabase
      .from('gaming_topup_orders')
      .select('id, user_id, status, unit_price, custom_price, quantity, receipt_url')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!order) return { ok: false, error: 'Pedido no encontrado' };

    if (order.status !== 'pending_approval') {
      console.warn('[gamingOrderService] Pedido ya procesado, ignorando ejecución duplicada:', orderId);
      return { ok: true };
    }

    const { error: updateError } = await supabase
      .from('gaming_topup_orders')
      .update({ status: 'processing' })
      .eq('id', orderId);

    if (updateError) throw updateError;

    const amount = (order.custom_price ?? order.unit_price) * order.quantity;
    const { error: paymentHistoryError } = await supabase
      .from('payment_history')
      .insert({
        user_id: order.user_id,
        gaming_order_id: orderId,
        amount,
        receipt_url: order.receipt_url,
        status: 'approved',
        notes: JSON.stringify({ approved_at: new Date().toISOString(), source: 'approveGamingOrder' }),
      });

    if (paymentHistoryError) {
      console.error('[approveGamingOrder] No se pudo registrar en payment_history:', paymentHistoryError);
    }

    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.approveGamingOrder]', err);
    return { ok: false, error: err?.message || 'Error aprobando el pedido de recarga' };
  }
}

export async function rejectGamingOrder(orderId: string): Promise<GamingOrderActionResult> {
  if (!orderId) return { ok: false, error: 'orderId requerido' };

  try {
    const { error } = await supabase
      .from('gaming_topup_orders')
      .update({ status: 'rejected' })
      .eq('id', orderId);

    if (error) throw error;
    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.rejectGamingOrder]', err);
    return { ok: false, error: err?.message || 'Error rechazando el pedido de recarga' };
  }
}

export async function markGamingOrderDelivered(orderId: string, adminNotes?: string): Promise<GamingOrderActionResult> {
  if (!orderId) return { ok: false, error: 'orderId requerido' };

  try {
    const { data: userData } = await supabase.auth.getUser();

    const { error } = await supabase
      .from('gaming_topup_orders')
      .update({
        status: 'delivered',
        delivered_at: new Date().toISOString(),
        delivered_by: userData?.user?.id ?? null,
        admin_notes: adminNotes ?? null,
      })
      .eq('id', orderId);

    if (error) throw error;
    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.markGamingOrderDelivered]', err);
    return { ok: false, error: err?.message || 'Error marcando el pedido como entregado' };
  }
}
