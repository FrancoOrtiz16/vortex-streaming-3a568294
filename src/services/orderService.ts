import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { getVETDateParts } from '@/lib/trafficLightUtils';
import { APPROVE_PAYMENT_NOTES_SOURCE } from '@/lib/recentApproval';

/**
 * orderService — Lógica aislada de pagos/órdenes (Sandboxing).
 * Maneja:
 * - Aprobación/rechazo de pagos
 * - Gestión de suscripciones pendientes
 */

export interface OrderActionResult {
  ok: boolean;
  error?: string;
  subscriptionId?: string;
}

/**
 * 1. APROBACIÓN DE PAGO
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
      .select('id, service_id, last_renewal, next_renewal, custom_price, user_id, status, created_at, renewal_requested_at, is_trial')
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
        error: 'El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año, 18 Meses.',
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
    const updatePayload: Record<string, any> = { status: 'active' };

    // Prueba gratuita que se renueva y se paga: pasa a ser una suscripción
    // paga normal. Se congela el precio de catálogo vigente en custom_price
    // (mismo fallback que usa el resto de este flujo) y se limpia is_trial
    // para que los dashboards de ventas/ranking empiecen a contarla — sin
    // esto, custom_price se quedaba en 0 para siempre y la suscripción
    // seguía reportándose como gratis después de pagarse.
    const wasTrial = Boolean(currentSub.is_trial);
    if (wasTrial) {
      updatePayload.custom_price = serviceInfo?.price ?? null;
      updatePayload.is_trial = false;
    }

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

      // "Hoy" según la fecha local de Venezuela (UTC-4), no UTC.
      const { year: vetY, month: vetM, day: vetD } = getVETDateParts(today);
      const lastRenewDate = new Date(Date.UTC(vetY, vetM - 1, vetD));
      updatePayload.last_renewal = lastRenewDate.toISOString();
      updatePayload.next_renewal = nextRenewDate.toISOString();
      // Consumir la marca de renovación para que una aprobación posterior
      // no vuelva a extender la fecha sin una nueva solicitud del cliente.
      updatePayload.renewal_requested_at = null;
    } else {
      console.debug('[approvePayment] STEP 5 OK (primera aprobación) — se preservan last_renewal/next_renewal existentes, solo se activa status');
    }

    // STEP 7 — Update subscription. El filtro `.eq('status', currentSub.status)`
    // hace el update condicional al status leído en STEP 1: si dos llamados
    // concurrentes (doble clic, dos pestañas) pasan el guard de STEP 1.5 con
    // el mismo status "pending_approval", solo el primero en escribir afecta
    // una fila; el segundo no actualiza nada y por lo tanto no debe registrar
    // un pago duplicado en payment_history.
    const { data, error } = await supabase
      .from('subscriptions')
      .update(updatePayload)
      .eq('id', subscriptionId)
      .eq('status', currentSub.status)
      .select('user_id, service_name')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      const { data: recheck } = await supabase
        .from('subscriptions')
        .select('status')
        .eq('id', subscriptionId)
        .maybeSingle();
      if (recheck && recheck.status !== currentSub.status) {
        console.warn('[approvePayment] STEP 7 — otra ejecución concurrente ya activó esta suscripción, se omite duplicado:', subscriptionId);
        return { ok: true };
      }
      console.debug('[approvePayment] STEP 7 FAIL — update devolvió vacío (posible RLS)');
      return {
        ok: false,
        error: 'No se pudo activar la suscripción. RLS puede estar bloqueando el acceso.',
      };
    }
    console.debug('[approvePayment] STEP 7 OK — suscripción activada');

    // STEP 7.5 — Register payment in payment_history for revenue tracking.
    // Si venía de una prueba gratuita, custom_price seguía en 0 — usar el
    // precio de catálogo (ya el mismo que se acaba de congelar arriba) en
    // vez de registrar este pago real también como $0.
    const amount = wasTrial ? (serviceInfo?.price ?? 0) : (currentSub.custom_price ?? serviceInfo?.price ?? 0);
    const { error: paymentHistoryError } = await supabase
      .from('payment_history')
      .insert({
        user_id: currentSub.user_id,
        subscription_id: subscriptionId,
        amount,
        status: 'approved',
        is_renewal: !isFirstApproval,
        // `source` también lo usa la marca "Aprobado/Renovado" del panel
        // (src/lib/recentApproval.ts) para encontrar estas filas.
        notes: JSON.stringify({ approved_at: new Date().toISOString(), source: APPROVE_PAYMENT_NOTES_SOURCE }),
      });
    if (paymentHistoryError) {
      console.error('[approvePayment] No se pudo registrar en payment_history:', paymentHistoryError);
      toast.error('No se pudo registrar el pago en el historial: ' + paymentHistoryError.message);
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
 * 2. RECHAZO DE PAGO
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
 * 3. OBTENER ÓRDENES PENDIENTES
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
 * 4. OBTENER ÓRDENES COMPLETADAS - Para sincronización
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