import { supabase } from '@/integrations/supabase/client';
import { createNewSubscriptionInstance, renewExistingSubscription } from '@/lib/subscriptionManager';

/**
 * orderService — Lógica aislada de pagos/órdenes (Sandboxing).
 * Maneja:
 * - Aprobación/rechazo de pagos
 * - Sincronización automática de órdenes → suscripciones
 * - Gestión de suscripciones pendientes
 */

/**
 * Stripea sufijos de plan del nombre de producto.
 * Convierte "Prime Video + Max — 1 Mes" → "Prime Video + Max"
 * Cubre patrones: "— 1 Mes", "(1 Mes)", "- 30 días", etc.
 */
function extractBaseServiceName(productName: string): string {
  return productName
    .replace(/\s*[—–-]\s*\d+\s*(Mes|mes|Meses|meses|día|días|Día|Días)s?\s*$/gi, '')
    .replace(/\s*\(\d+\s*(Mes|mes|Meses|meses|día|días|Día|Días)s?\)\s*$/gi, '')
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

    // Fusión: una sola query que incluye category (sin duration_days de services)
    const { data: serviceData, error: serviceError } = await supabase
      .from('services')
      .select('id, category')
      .ilike('name', baseServiceName)
      .maybeSingle();
    if (serviceError) throw serviceError;

    const durationDays = 30; // Valor por defecto: duration_days se define por suscripción, no por servicio
    const isCombo = serviceData?.category === 'Combos';

    if (isCombo && serviceData?.id) {
      const { data: comboItems, error: comboItemsError } = await supabase
        .from('combo_items')
        .select('included_service_id')
        .eq('combo_service_id', serviceData.id)
        .order('sort_order', { ascending: true });
      if (comboItemsError) throw comboItemsError;

      const includedServiceIds = (comboItems || [])
        .map((item) => item.included_service_id)
        .filter(Boolean);

      if (includedServiceIds.length === 0) {
        return { ok: false, error: 'No se encontraron servicios incluidos para el combo' };
      }

      const { data: includedServices, error: includedServicesError } = await supabase
        .from('services')
        .select('id, name')
        .in('id', includedServiceIds);
      if (includedServicesError) throw includedServicesError;

      const serviceById = (includedServices || []).reduce<Record<string, { name: string }>>(
        (acc, service) => {
          if (service?.id) acc[service.id] = service as { name: string };
          return acc;
        },
        {},
      );

      const createdSubscriptions: Array<{ id: string; serviceName: string }> = [];
      for (const includedServiceId of includedServiceIds) {
        const serviceRow = serviceById[includedServiceId];
        if (!serviceRow?.name) {
          throw new Error(`Servicio incluido no encontrado: ${includedServiceId}`);
        }

        for (let i = 0; i < quantity; i++) {
          const { data: subscriptionData, error: createError } = await createNewSubscriptionInstance({
            userId,
            serviceName: serviceRow.name,
            serviceId: includedServiceId,
            status: 'pending_approval',
            durationDays,
          });
          if (createError) {
            throw createError;
          }
          if (!subscriptionData?.id) {
            throw new Error('No se pudo crear la suscripción incluida del combo');
          }

          createdSubscriptions.push({
            id: subscriptionData.id,
            serviceName: serviceRow.name,
          });
        }
      }

      if (createdSubscriptions.length === 0) {
        return { ok: false, error: 'No se pudo crear ninguna suscripción para el combo' };
      }

      const comboSubscriptionId = createdSubscriptions[0].id;
      const comboSubscriptionItems = createdSubscriptions.map((subscription) => ({
        combo_subscription_id: comboSubscriptionId,
        subscription_id: subscription.id,
        service_name: subscription.serviceName,
      }));

      const { error: comboLinkError } = await supabase
        .from('combo_subscription_items')
        .insert(comboSubscriptionItems);
      if (comboLinkError) throw comboLinkError;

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
        serviceName: baseServiceName,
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
      .select('id, duration_days, next_renewal')
      .eq('id', subscriptionId)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }
    if (!currentSub) {
      return { ok: false, error: 'Suscripción no encontrada o no accesible para el usuario actual' };
    }

    let durationDays = currentSub.duration_days ?? null;

    if (!durationDays || durationDays <= 0) {
      return {
        ok: false,
        error: 'No se pudo determinar la duración del servicio para esta suscripción',
      };
    }

    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const today = new Date();
    const todayUtc = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    );

    const toUtcDayOnly = (value: Date) =>
      new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));

    const addUtcDays = (value: Date, amount: number) =>
      new Date(Date.UTC(
        value.getUTCFullYear(),
        value.getUTCMonth(),
        value.getUTCDate() + amount,
      ));

    const isPendingMarker = (value: Date) => {
      const yearDiff = value.getUTCFullYear() - todayUtc.getUTCFullYear();
      return yearDiff >= 50;
    };

    let nextRenewDate: Date;
    let lastRenewDate: Date;

    if (currentSub.next_renewal && !isPendingMarker(new Date(currentSub.next_renewal))) {
      const parsedExpiry = toUtcDayOnly(new Date(currentSub.next_renewal));
      const daysOverdue = Math.max(
        0,
        Math.floor((todayUtc.getTime() - parsedExpiry.getTime()) / MS_PER_DAY),
      );

      if (daysOverdue > 0) {
        const adjustedDays = Math.max(1, durationDays - daysOverdue);
        nextRenewDate = addUtcDays(todayUtc, adjustedDays);
      } else {
        nextRenewDate = addUtcDays(parsedExpiry, durationDays);
      }
    } else {
      nextRenewDate = addUtcDays(todayUtc, durationDays);
    }

    lastRenewDate = todayUtc;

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
    console.debug('[orderService] Fecha de aprobación:', nextRenewDate.toISOString());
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

    // Si se proporciona subscriptionId, verificar si pertenece a un combo
    if (subscriptionId) {
      const { data: comboItem, error: comboError } = await supabase
        .from('combo_subscription_items')
        .select('combo_subscription_id')
        .eq('subscription_id', subscriptionId)
        .maybeSingle();

      if (comboError) throw comboError;

      if (comboItem) {
        // Esta suscripción pertenece a un combo
        const comboSubscriptionId = comboItem.combo_subscription_id;

        // Obtener todas las suscripciones del combo
        const { data: comboSubscriptions, error: fetchComboError } = await supabase
          .from('combo_subscription_items')
          .select('subscription_id')
          .eq('combo_subscription_id', comboSubscriptionId);

        if (fetchComboError) throw fetchComboError;

        const subscriptionIds = (comboSubscriptions || []).map((item) => item.subscription_id);

        // Verificar que TODAS estén en status 'active'
        const { data: subscriptionStatuses, error: statusError } = await supabase
          .from('subscriptions')
          .select('id, status')
          .in('id', subscriptionIds);

        if (statusError) throw statusError;

        const allActive = subscriptionStatuses?.every((sub) => sub.status === 'active');

        if (!allActive) {
          console.debug(
            '[orderService] Combo no está completamente activo aún. Saliendo sin marcar orden como completada.',
          );
          return { ok: true };
        }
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