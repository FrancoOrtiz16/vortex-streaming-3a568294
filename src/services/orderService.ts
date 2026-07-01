import { supabase } from '@/integrations/supabase/client';
import { calculateNextRenewal, planTypeToDays } from '@/lib/durationManager';
import { createNewSubscriptionInstance, renewExistingSubscription } from '@/lib/subscriptionManager';

/**
 * orderService — Lógica aislada de pagos/órdenes (Sandboxing).
 * Maneja:
 * - Aprobación/rechazo de pagos
 * - Sincronización automática de órdenes → suscripciones
 * - Gestión de suscripciones pendientes
 */

function extractBaseServiceName(productName: string): string {
  return productName
    .replace(/\s*x\d+$/i, '')
    .replace(/\s*[—–]\s*.+$/, '')
    .replace(/\s*\([^)]+\)\s*$/, '')
    .trim();
}

export interface OrderActionResult {
  ok: boolean;
  error?: string;
  subscriptionId?: string;
}

export interface OrderData {
  id: string;
  user_id?: string;
  customer_email: string;
  product_name: string;
  total: number;
  status: string;
  created_at?: string;
  expiry_date?: string;
}

/**
 * 1. SINCRONIZACIÓN AUTOMÁTICA
 * Cuando una orden se completa, crear automáticamente una entrada en subscriptions
 */
export async function syncOrderToSubscription(
  order: OrderData,
): Promise<OrderActionResult> {
  if (!order.id) return { ok: false, error: 'Order ID requerido' };

  try {
    console.debug('[orderService] Sincronizando orden a suscripción:', order.id);

    let userId = order.user_id;
    if (!userId && order.customer_email) {
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('email', order.customer_email)
        .maybeSingle();

      if (profileError) throw profileError;
      if (profile?.user_id) {
        userId = profile.user_id;
      }
    }

    if (!userId) {
      return {
        ok: false,
        error: 'No se pudo vincular la orden a un usuario registrado. El cliente debe registrarse primero.',
      };
    }

    const renewalMatches = Array.from(
      order.product_name.matchAll(/Renovación:\s*VORTEX-([A-Z0-9]{8})/gi),
      (match) => match[1],
    );

    if (renewalMatches.length > 0) {
      console.debug('[orderService] Orden de renovación detectada:', renewalMatches.join(', '));
      let firstSubscriptionId: string | undefined;
      let matchedAny = false;

      for (const shortId of renewalMatches) {
        const normalizedShortId = shortId.toLowerCase();
        const { data: existingSubs, error: existingError } = await supabase
          .from('subscriptions')
          .select('id')
          .ilike('id', `${normalizedShortId}%`)
          .limit(1);

        if (existingError) throw existingError;

        if (!existingSubs || existingSubs.length === 0) {
          console.warn('[orderService] Renovación no encontrada en subscriptions para:', shortId);
          continue;
        }

        matchedAny = true;
        const subscriptionId = existingSubs[0].id;
        if (!firstSubscriptionId) firstSubscriptionId = subscriptionId;

        const { data: updateResult, error: updateError } = await renewExistingSubscription(subscriptionId);
        if (updateError) throw updateError;
        console.debug('[orderService] Suscripción de renovación marcada como pendiente de confirmación:', subscriptionId, updateResult);
      }

      if (!matchedAny) {
        return { ok: false, error: 'No se encontró ninguna suscripción asociada para esta renovación' };
      }

      const { error: orderError } = await supabase
        .from('orders')
        .update({ status: 'processing_credentials' })
        .eq('id', order.id);

      if (orderError) throw orderError;

      return {
        ok: true,
        subscriptionId: firstSubscriptionId,
      };
    }

    const quantityMatch = order.product_name.match(/x(\d+)/i);
    const quantity = quantityMatch ? Number(quantityMatch[1]) : 1;
    const baseServiceName = extractBaseServiceName(order.product_name);

    const { data: serviceData, error: serviceDataError } = await supabase
      .from('services')
      .select('id, duration_days, category, name')
      .ilike('name', baseServiceName)
      .maybeSingle();
    if (serviceDataError) throw serviceDataError;

    const durationDays = serviceData?.duration_days ?? 30;

    if (serviceData?.category === 'Combos' && serviceData?.id) {
      console.debug('[orderService] Combo detectado:', serviceData.name);

      const { data: comboItemsData, error: comboItemsError } = await supabase
        .from('combo_items')
        .select('included_service_id')
        .eq('combo_service_id', serviceData.id)
        .order('sort_order', { ascending: true });
      if (comboItemsError) throw comboItemsError;

      const includedServiceIds = (comboItemsData || [])
        .map((item) => item.included_service_id)
        .filter(Boolean);

      if (includedServiceIds.length === 0) {
        return { ok: false, error: 'El combo no tiene servicios configurados en combo_items.' };
      }

      const { data: includedServices, error: includedServicesError } = await supabase
        .from('services')
        .select('id, name')
        .in('id', includedServiceIds);
      if (includedServicesError) throw includedServicesError;

      const serviceById = (includedServices || []).reduce<Record<string, { id: string; name: string }>>(
        (acc, s) => { if (s?.id) acc[s.id] = s as { id: string; name: string }; return acc; },
        {},
      );

      for (let i = 0; i < quantity; i++) {
        const { data: comboSub, error: comboSubError } = await createNewSubscriptionInstance({
          userId,
          serviceName: serviceData.name,
          status: 'pending_approval',
          durationDays,
        });
        if (comboSubError) throw comboSubError;
        if (!comboSub?.id) throw new Error('No se pudo crear la suscripción del combo');

        const itemsToInsert = includedServiceIds.map((includedServiceId, index) => ({
          subscription_id: comboSub.id,
          service_id: includedServiceId,
          service_name: serviceById[includedServiceId]?.name ?? '',
          sort_order: index,
        }));

        const { error: insertError } = await supabase
          .from('combo_subscription_items')
          .insert(itemsToInsert);
        if (insertError) throw insertError;

        console.debug('[orderService] Combo creado:', serviceData.name, '| Items:', itemsToInsert.map(i => i.service_name).join(', '));
      }

      const { error: orderError } = await supabase
        .from('orders')
        .update({ status: 'processing_credentials' })
        .eq('id', order.id);
      if (orderError) throw orderError;

      return { ok: true };
    }

    let createdCount = 0;

    for (let i = 0; i < quantity; i++) {
      const { error: createError } = await createNewSubscriptionInstance({
        userId,
        serviceName: serviceData?.name ?? baseServiceName,
        serviceId: serviceData?.id,
        status: 'pending_approval',
        durationDays,
      });
      if (createError) {
        throw createError;
      }
      createdCount++;
    }

    if (createdCount === 0) {
      return { ok: false, error: 'No se pudo crear ninguna suscripción nueva' };
    }

    const { error: orderError } = await supabase
      .from('orders')
      .update({ status: 'processing_credentials' })
      .eq('id', order.id);

    if (orderError) throw orderError;

    return {
      ok: true,
    };
  } catch (err: any) {
    console.error('[orderService.syncOrderToSubscription]', err);
    return { ok: false, error: err?.message || 'Error sincronizando orden' };
  }
}

/**
 * 2. APROBACIÓN DE PAGO
 * Al aprobar en el panel de suscripciones, cambiar estado a 'active'
 * y establecer próxima fecha de renovación
 */
export async function approvePayment(subscriptionId: string): Promise<OrderActionResult> {
  if (!subscriptionId) return { ok: false, error: 'subscriptionId requerido' };

  try {
    console.debug('[orderService] Aprobando pago de suscripción:', subscriptionId);

    const { data: currentSub, error: fetchError } = await supabase
      .from('subscriptions')
      .select('id, duration_days, next_renewal, last_renewal, service_id')
      .eq('id', subscriptionId)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }
    if (!currentSub) {
      return { ok: false, error: 'Suscripción no encontrada o no accesible para el usuario actual' };
    }

    // Priority 1: fetch plan_type from service catalog via service_id (authoritative source)
    // Priority 2: fallback to duration_days stored in subscription (legacy subscriptions)
    let durationDays: number | null = null;

    if (currentSub.service_id) {
      const { data: serviceInfo } = await supabase
        .from('services')
        .select('plan_type')
        .eq('id', currentSub.service_id)
        .maybeSingle();

      if (serviceInfo?.plan_type) {
        durationDays = planTypeToDays(serviceInfo.plan_type);
        console.debug('[orderService] Duration from plan_type:', serviceInfo.plan_type, '→', durationDays, 'días');
      }
    }

    if (!durationDays || durationDays <= 0) {
      durationDays = currentSub.duration_days ?? null;
      console.debug('[orderService] Duration fallback from stored duration_days:', durationDays);
    }

    if (!durationDays || durationDays <= 0) {
      return {
        ok: false,
        error: 'No se pudo determinar la duración del servicio. Verifica que el servicio tenga un plan_type configurado en el catálogo.',
      };
    }

    // Determinar si es primera aprobación usando last_renewal (fuente confiable)
    // Si last_renewal es null, nunca ha sido aprobada → primera aprobación
    const isFirstApproval = !currentSub.last_renewal;
    const rawExpiry = currentSub.next_renewal
      ? new Date(currentSub.next_renewal)
      : null;

    // Safety net: if next_renewal is still the pending marker (100-year offset),
    // treat this as a first approval regardless of last_renewal value.
    // This protects against cases where a previous failed approval set last_renewal
    // but left next_renewal as the pending marker.
    const isPendingMarker = rawExpiry
      ? (rawExpiry.getUTCFullYear() - new Date().getUTCFullYear()) >= 50
      : false;

    const currentExpiry = isPendingMarker ? null : rawExpiry;

    const nextRenewDate = calculateNextRenewal({
      isFirstApproval: isFirstApproval || isPendingMarker,
      currentExpiry,
      durationDays,
    });

    const today = new Date();
    const lastRenewDate = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );

    const { data, error } = await supabase
      .from('subscriptions')
      .update({
        status: 'active',
        last_renewal: lastRenewDate.toISOString(),
        next_renewal: nextRenewDate.toISOString(),
      })
      .eq('id', subscriptionId)
      .select('user_id, service_name')
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      return { ok: false, error: 'No se pudo aprobar el pago: suscripción no encontrada o RLS bloquea el acceso' };
    }

    if (data.user_id && data.service_name) {
      await markOrderCompletedForSubscription(data.user_id, data.service_name, subscriptionId);
    }

    console.debug('[orderService] Pago aprobado para:', subscriptionId);
    console.debug('[orderService] Próxima renovación:', nextRenewDate.toISOString());
    return { ok: true };
  } catch (err: any) {
    console.error('[orderService.approvePayment]', err);
    return { ok: false, error: err?.message || 'Error aprobando pago' };
  }
}

export async function markOrderCompletedForSubscription(
  userId: string | null,
  serviceName: string,
  subscriptionId?: string,
): Promise<OrderActionResult> {
  if (!userId || !serviceName) {
    return { ok: false, error: 'userId y serviceName son requeridos' };
  }

  try {
    console.debug('[orderService] Marcando orden como completada para usuario:', userId, 'servicio:', serviceName);

    // Si la suscripción pertenece a un combo, marcar la orden directamente.
    // Los combos tienen UNA sola suscripción padre — no hay que esperar otras.
    if (subscriptionId) {
      const { data: comboItems } = await supabase
        .from('combo_subscription_items')
        .select('id')
        .eq('subscription_id', subscriptionId)
        .limit(1);

      if (comboItems && comboItems.length > 0) {
        const { error } = await supabase
          .from('orders')
          .update({ status: 'completed' })
          .eq('user_id', userId)
          .ilike('product_name', `%${serviceName}%`)
          .in('status', ['pending', 'pending_approval', 'processing_credentials']);

        if (error) throw error;
        console.debug('[orderService] Orden de combo marcada como completada para:', serviceName);
        return { ok: true };
      }
    }

    const { error } = await supabase
      .from('orders')
      .update({ status: 'completed' })
      .eq('user_id', userId)
      .ilike('product_name', `%${serviceName}%`)
      .in('status', ['pending', 'pending_approval', 'processing_credentials']);

    if (error) throw error;

    return { ok: true };
  } catch (err: any) {
    console.error('[orderService.markOrderCompletedForSubscription]', err);
    return { ok: false, error: err?.message || 'Error actualizando orden' };
  }
}

/**
 * 3. RECHAZO DE PAGO
 * Rechazar una suscripción pendiente
 */
export async function rejectPayment(subscriptionId: string): Promise<OrderActionResult> {
  if (!subscriptionId) return { ok: false, error: 'subscriptionId requerido' };

  try {
    console.debug('[orderService] Rechazando pago de suscripción:', subscriptionId);

    const { error } = await supabase
      .from('subscriptions')
      .update({ status: 'rejected' })
      .eq('id', subscriptionId);

    if (error) throw error;

    return { ok: true };
  } catch (err: any) {
    console.error('[orderService.rejectPayment]', err);
    return { ok: false, error: err?.message || 'Error rechazando pago' };
  }
}

/**
 * 4. OBTENER ÓRDENES PENDIENTES
 * Órdenes de un usuario que aún no se han procesado
 */
export async function getPendingOrdersForUser(userId: string) {
  if (!userId) return [];
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('id, status, total, product_name, created_at, customer_email')
      .eq('user_id', userId)
      .eq('status', 'pending');

    if (error) throw error;
    return data || [];
  } catch (err) {
    console.error('[orderService.getPendingOrdersForUser]', err);
    return [];
  }
}

/**
 * 5. OBTENER ÓRDENES COMPLETADAS - Para sincronización
 * Órdenes con estado 'completed' que aún no tienen suscripción asociada
 */
export async function getCompletedOrdersForSync() {
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('id, user_id, customer_email, product_name, total, status, created_at')
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return data || [];
  } catch (err) {
    console.error('[orderService.getCompletedOrdersForSync]', err);
    return [];
  }
}