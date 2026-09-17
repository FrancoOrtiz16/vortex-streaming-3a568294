import { supabase } from '@/integrations/supabase/client';
import { resolveLegitimateGamingUnitPrice } from '@/lib/gamingPricing';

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
    const { data: order, error: fetchError } = await (supabase
      .from('gaming_topup_orders') as any)
      .select('id, user_id, status, unit_price, custom_price, quantity, receipt_url, gaming_product_id, discount_percentage')
      .eq('id', orderId)
      .maybeSingle() as { data: Record<string, any> | null; error: any };

    if (fetchError) throw fetchError;
    if (!order) return { ok: false, error: 'Pedido no encontrado' };

    if (order.status !== 'pending_approval') {
      console.warn('[gamingOrderService] Pedido ya procesado, ignorando ejecución duplicada:', orderId);
      return { ok: true };
    }

    // El descuento (si hubo código promocional/crédito acumulado) ya quedó
    // guardado en la fila al crear el pedido — se reutiliza el mismo valor
    // acá en vez de confiar en algo que llegue del cliente en este momento,
    // así la aprobación nunca puede divergir de lo que se creó.
    const { price: legitimateUnitPrice, error: priceError } = await resolveLegitimateGamingUnitPrice(
      order.user_id,
      order.gaming_product_id,
      order.discount_percentage ?? null
    );
    if (legitimateUnitPrice === null) {
      return { ok: false, error: priceError || 'No se pudo verificar el precio del pedido' };
    }

    // El precio no coincide con lo que el catálogo (o el precio de reseller
    // asignado a este usuario) dice que debería costar: no se aprueba solo,
    // hace falta revisión manual (podría ser un pedido manipulado).
    const claimedUnitPrice = order.custom_price ?? order.unit_price;
    if (Math.abs(claimedUnitPrice - legitimateUnitPrice) > 0.01) {
      console.warn(
        `[gamingOrderService] Precio del pedido ${orderId} no coincide con el catálogo (pedido: ${claimedUnitPrice}, real: ${legitimateUnitPrice}).`
      );
      return {
        ok: false,
        error: `El precio del pedido ($${claimedUnitPrice.toFixed(2)}) no coincide con el precio real del catálogo ($${legitimateUnitPrice.toFixed(2)}). Rechazá el pedido o revisalo manualmente antes de continuar.`,
      };
    }

    // Guard atómico: el select de arriba pudo haber leído 'pending_approval'
    // un instante antes de que otra pestaña/click aprobara el mismo pedido.
    // Condicionar el UPDATE al estado que se leyó hace que solo UNA de las
    // dos ejecuciones concurrentes matchee la fila y siga adelante — la
    // otra recibe count 0 y no duplica payment_history/gaming_provider_costs.
    const { data: updatedRows, error: updateError } = await supabase
      .from('gaming_topup_orders')
      .update({ status: 'processing' })
      .eq('id', orderId)
      .eq('status', 'pending_approval')
      .select('id');

    if (updateError) throw updateError;
    if (!updatedRows || updatedRows.length === 0) {
      console.warn('[gamingOrderService] Pedido ya procesado por otra ejecución concurrente, ignorando:', orderId);
      return { ok: true };
    }

    const amount = legitimateUnitPrice * order.quantity;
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

    // Cada compra aprobada (recarga o gift card) genera su propia fila en
    // Costos Proveedor Gaming, lista para que el admin cargue ahí mismo lo
    // que le costó comprarla en la plataforma del proveedor.
    if (order.gaming_product_id) {
      const { error: costError } = await supabase
        .from('gaming_provider_costs')
        .insert({
          gaming_product_id: order.gaming_product_id,
          linked_order_id: orderId,
          cost_per_unit: 0,
          is_active: true,
        });

      if (costError) {
        console.error('[approveGamingOrder] No se pudo registrar en gaming_provider_costs:', costError);
      }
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
    // El botón "Rechazar" solo se muestra para pedidos 'pending_approval'
    // (GamingOrderCard.tsx), pero la pestaña puede estar mostrando un estado
    // stale si otro admin ya aprobó/entregó el pedido — condicionar el
    // UPDATE evita revertir silenciosamente un pedido que ya avanzó.
    const { data: updatedRows, error } = await supabase
      .from('gaming_topup_orders')
      .update({ status: 'rejected' })
      .eq('id', orderId)
      .eq('status', 'pending_approval')
      .select('id');

    if (error) throw error;
    if (!updatedRows || updatedRows.length === 0) {
      return { ok: false, error: 'Este pedido ya fue procesado por otra sesión — actualiza la página antes de continuar.' };
    }
    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.rejectGamingOrder]', err);
    return { ok: false, error: err?.message || 'Error rechazando el pedido de recarga' };
  }
}

export async function deleteGamingOrder(orderId: string): Promise<GamingOrderActionResult> {
  if (!orderId) return { ok: false, error: 'orderId requerido' };

  try {
    // Se borran primero las filas que referencian al pedido (costo de
    // proveedor ligado y su historial de pago) para no chocar con la FK,
    // sin depender de si la base tiene configurado ON DELETE CASCADE.
    const { error: costsError } = await supabase
      .from('gaming_provider_costs')
      .delete()
      .eq('linked_order_id', orderId);
    if (costsError) {
      console.error('[deleteGamingOrder] No se pudo borrar el costo ligado:', costsError);
    }

    const { error: paymentHistoryError } = await supabase
      .from('payment_history')
      .delete()
      .eq('gaming_order_id', orderId);
    if (paymentHistoryError) {
      console.error('[deleteGamingOrder] No se pudo borrar el historial de pago:', paymentHistoryError);
    }

    const { error } = await supabase
      .from('gaming_topup_orders')
      .delete()
      .eq('id', orderId);

    if (error) throw error;
    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.deleteGamingOrder]', err);
    return { ok: false, error: err?.message || 'Error eliminando el pedido' };
  }
}

export async function markGamingOrderDelivered(
  orderId: string,
  adminNotes?: string,
  giftCardData?: string,
): Promise<GamingOrderActionResult> {
  if (!orderId) return { ok: false, error: 'orderId requerido' };

  try {
    const { data: userData } = await supabase.auth.getUser();

    // El botón "Entregar" solo se muestra para pedidos 'processing'
    // (GamingOrderCard.tsx) — mismo guard que rejectGamingOrder, para no
    // pisar delivered_at/delivered_by/gift_card_data de una entrega que
    // otra sesión ya hizo mientras esta pestaña seguía con el estado viejo.
    const { data: updatedRows, error } = await supabase
      .from('gaming_topup_orders')
      .update({
        status: 'delivered',
        delivered_at: new Date().toISOString(),
        delivered_by: userData?.user?.id ?? null,
        admin_notes: adminNotes ?? null,
        ...(giftCardData !== undefined ? { gift_card_data: giftCardData || null } : {}),
      })
      .eq('id', orderId)
      .eq('status', 'processing')
      .select('id');

    if (error) throw error;
    if (!updatedRows || updatedRows.length === 0) {
      return { ok: false, error: 'Este pedido ya fue procesado por otra sesión — actualiza la página antes de continuar.' };
    }
    return { ok: true };
  } catch (err: any) {
    console.error('[gamingOrderService.markGamingOrderDelivered]', err);
    return { ok: false, error: err?.message || 'Error marcando el pedido como entregado' };
  }
}
