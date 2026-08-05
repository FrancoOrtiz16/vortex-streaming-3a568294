import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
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
      .select('id, duration_days, category, name, plan_type')
      .ilike('name', baseServiceName)
      .maybeSingle();
    if (serviceDataError) throw serviceDataError;

    if (!serviceData?.id) {
      return { ok: false, error: 'No se encontró el servicio en el catálogo para crear la suscripción.' };
    }

    const planType = serviceData.plan_type;
    if (!planType || String(planType).trim() === '') {
      return {
        ok: false,
        error: 'El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.',
      };
    }

    const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
      ? PLAN_TYPE_TO_DAYS[planType]
      : null;
    if (!durationDays || durationDays <= 0) {
      return {
        ok: false,
        error: 'El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.',
      };
    }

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
          serviceId: serviceData.id,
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
    console.debug('[approvePayment] STEP 0 — Iniciando aprobación para:', subscriptionId);

    // STEP 1 — Fetch subscription
    const { data: currentSub, error: fetchError } = await supabase
      .from('subscriptions')
      .select('id, service_id, last_renewal, next_renewal, custom_price, user_id, status, created_at, renewal_requested_at')
      .eq('id', subscriptionId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!currentSub) {
      console.debug('[approvePayment] STEP 1 FAIL — suscripción no encontrada');
      return { ok: false, error: 'Suscripción no encontrada' };
    }
    if (!currentSub.service_id) {
      console.debug('[approvePayment] STEP 1 FAIL — service_id nulo');
      return {
        ok: false,
        error: 'Esta suscripción no tiene un servicio vinculado del catálogo. Verifica que el producto tenga un ID de servicio asignado.',
      };
    }
    console.debug('[approvePayment] STEP 1 OK — sub:', currentSub);

    // STEP 1.5 — Guard de idempotencia: si la suscripción ya está activa,
    // este llamado es un doble clic o una segunda ejecución accidental,
    // NO una renovación legítima. Las renovaciones reales pasan primero
    // por renewExistingSubscription, que cambia el status a
    // 'pending_approval' antes de que approvePayment se ejecute.
    // Si ya está 'active', no se debe tocar ninguna fecha ni insertar
    // otro registro en payment_history.
    if (currentSub.status === 'active') {
      console.warn('[approvePayment] STEP 1.5 — Suscripción ya estaba activa, ignorando ejecución duplicada:', subscriptionId);
      return { ok: true };
    }
    console.debug('[approvePayment] STEP 1.5 OK — status actual permite continuar:', currentSub.status);

    // STEP 2 — Fetch plan_type from catalog
    const { data: serviceInfo, error: serviceError } = await supabase
      .from('services')
      .select('plan_type, price')
      .eq('id', currentSub.service_id)
      .maybeSingle();

    if (serviceError) throw serviceError;
    const planType = serviceInfo?.plan_type;
    if (!planType || String(planType).trim() === '') {
      console.debug('[approvePayment] STEP 2 FAIL — plan_type vacío para service_id:', currentSub.service_id);
      return {
        ok: false,
        error: 'El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de aprobar.',
      };
    }
    console.debug('[approvePayment] STEP 2 OK — plan_type:', planType);

    // STEP 3 — Convert plan_type to days
    const durationDays = Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)
      ? PLAN_TYPE_TO_DAYS[planType]
      : null;
    if (!durationDays || durationDays <= 0) {
      console.debug('[approvePayment] STEP 3 FAIL — plan_type no reconocido:', planType);
      return {
        ok: false,
        error: 'El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año.',
      };
    }
    console.debug('[approvePayment] STEP 3 OK — durationDays:', durationDays);

    // STEP 4 — Determine first approval vs renewal.
    // El campo last_renewal puede haber sido escrito por triggers/creaciones
    // legacy, por lo que no es señal fiable. Fuente de verdad: payment_history.
    // Si NO existe ningún pago aprobado previo para esta suscripción, se trata
    // de la primera aprobación (fecha = hoy + planDays). En caso contrario, es
    // renovación (se suma desde la fecha de expiración vigente).
    const rawExpiry = currentSub.next_renewal ? new Date(currentSub.next_renewal) : null;
    const today = new Date();
    const { count: priorApprovedCount, error: historyError } = await supabase
      .from('payment_history')
      .select('id', { count: 'exact', head: true })
      .eq('subscription_id', subscriptionId)
      .eq('status', 'approved');
    if (historyError) {
      console.warn('[approvePayment] STEP 4 warn — payment_history query error:', historyError);
    }
    const hasPriorApprovedPayment = (priorApprovedCount ?? 0) > 0;

    // Señal explícita: renewExistingSubscription marca renewal_requested_at
    // cuando el cliente pide renovar una suscripción ya existente.
    const renewalRequestedAt = (currentSub as any).renewal_requested_at as string | null | undefined;

    // Señal de respaldo para filas legacy sin historial de pagos:
    // una suscripción recién comprada y nunca renovada conserva
    // next_renewal == (fecha de creación + días del plan). Si la fecha
    // vigente NO coincide con ese primer ciclo, la suscripción ya fue
    // extendida antes ⇒ es una renovación.
    const createdAt = currentSub.created_at ? new Date(currentSub.created_at) : null;
    let isUntouchedFirstCycle = false;
    if (rawExpiry && createdAt) {
      const expectedFirstCycleExpiry = calculateNextRenewal({
        isFirstApproval: true,
        currentExpiry: null,
        durationDays,
        approvalDate: createdAt,
      });
      isUntouchedFirstCycle =
        expectedFirstCycleExpiry.getUTCFullYear() === rawExpiry.getUTCFullYear() &&
        expectedFirstCycleExpiry.getUTCMonth() === rawExpiry.getUTCMonth() &&
        expectedFirstCycleExpiry.getUTCDate() === rawExpiry.getUTCDate();
    }

    const isFirstApproval =
      !renewalRequestedAt && !hasPriorApprovedPayment && isUntouchedFirstCycle;
    console.debug(
      '[approvePayment] STEP 4 OK — isFirstApproval:', isFirstApproval,
      '| renewalRequestedAt:', renewalRequestedAt,
      '| priorApprovedCount:', priorApprovedCount,
      '| isUntouchedFirstCycle:', isUntouchedFirstCycle,
    );

    // STEP 5 — Calculate next renewal date (SOLO para renovaciones)
    // En primera aprobación, la fecha ya fue calculada y guardada por
    // createNewSubscriptionInstance al crear la suscripción. Recalcularla
    // aquí causaba una doble suma de días. No tocar fechas en compras nuevas.
    let updatePayload: Record<string, any> = { status: 'active' };

    if (!isFirstApproval) {
      const nextRenewDate = calculateNextRenewal({
        isFirstApproval: false,
        currentExpiry: rawExpiry,
        durationDays,
      });
      console.debug(
        '[approvePayment] STEP 5 OK (renovación) — expiryPrevia:',
        rawExpiry ? rawExpiry.toISOString() : null,
        '| planDays:', durationDays,
        '| nextRenewDate:', nextRenewDate.toISOString(),
      );

      // STEP 6 — Sanity check (solo aplica cuando sí se calcula fecha)
      if ((nextRenewDate.getUTCFullYear() - today.getUTCFullYear()) > 5) {
        console.debug('[approvePayment] STEP 6 FAIL — fecha fuera de rango:', nextRenewDate.toISOString());
        return {
          ok: false,
          error: 'Error interno: fecha calculada inválida. Revisa el plan_type del servicio en el catálogo.',
        };
      }

      const lastRenewDate = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
      );
      updatePayload.last_renewal = lastRenewDate.toISOString();
      updatePayload.next_renewal = nextRenewDate.toISOString();
      // Consumir la marca de renovación para que una aprobación posterior
      // no vuelva a extender la fecha sin una nueva solicitud del cliente.
      updatePayload.renewal_requested_at = null;
    } else {
      console.debug('[approvePayment] STEP 5 OK (primera aprobación) — se preservan last_renewal/next_renewal existentes, solo se activa status');
    }

    // STEP 7 — Update subscription
    const { data, error } = await supabase
      .from('subscriptions')
      .update(updatePayload)
      .eq('id', subscriptionId)
      .select('user_id, service_name')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      console.debug('[approvePayment] STEP 7 FAIL — update devolvió vacío (posible RLS)');
      return {
        ok: false,
        error: 'No se pudo activar la suscripción. RLS puede estar bloqueando el acceso.',
      };
    }
    console.debug('[approvePayment] STEP 7 OK — suscripción activada');

    // STEP 7.5 — Register payment in payment_history for revenue tracking
    const amount = currentSub.custom_price ?? serviceInfo?.price ?? 0;
    const { error: paymentHistoryError } = await supabase
      .from('payment_history')
      .insert({
        user_id: currentSub.user_id,
        subscription_id: subscriptionId,
        amount,
        status: 'approved',
        is_renewal: !isFirstApproval,
        notes: JSON.stringify({ approved_at: new Date().toISOString(), source: 'approvePayment' }),
      });
    if (paymentHistoryError) {
      console.error('[approvePayment] No se pudo registrar en payment_history:', paymentHistoryError);
      toast.error('DEBUG payment_history: ' + paymentHistoryError.message);
    }

    // STEP 8 — Mark order completed
    if (data.user_id && data.service_name) {
      await markOrderCompletedForSubscription(data.user_id, data.service_name, subscriptionId);
    }
    console.debug('[approvePayment] STEP 8 OK — flujo completo para:', subscriptionId);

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