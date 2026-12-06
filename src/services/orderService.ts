import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';
import { getVETDateParts } from '@/lib/trafficLightUtils';
import { APPROVE_PAYMENT_NOTES_SOURCE } from '@/lib/recentApproval';
import { planTypeToRenewalDays, proportionalRenewalPrice } from '@/lib/renewalPlanOptions';
import { mergeResellerPriceRows, resolveResellerUnitPrice, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';
import { isUserReseller } from '@/lib/userRoles';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

/**
 * orderService — Lógica aislada de pagos/órdenes (Sandboxing).
 * Maneja:
 * - Aprobación/rechazo de pagos
 * - Gestión de suscripciones pendientes
 */

/**
 * Tiempo de renovación que el cliente eligió en el carrito, si fue distinto
 * del plan de su suscripción (payment_history.renewal_days, ver
 * PlanDurationSelector y src/lib/renewalPlanOptions.ts). Se busca en el pago
 * de renovación de ESTA solicitud (desde renewal_requested_at). null = se
 * renueva con el plan de la suscripción, como siempre.
 *
 * El monto (para la fila 'approved' de payment_history) sigue la misma regla
 * que el carrito: precio vigente del servicio del catálogo con ese tiempo
 * (renewal_service_id, o renewal_plan_variant si el pago no lo trae) o,
 * solo si no existe, proporcional al plan de la suscripción — en ambos
 * casos con el precio de reseller si corresponde.
 */
async function resolveRenewalPlanChoice(
  subscriptionId: string,
  subscriptionServiceId: string,
  renewalRequestedAt: string | null | undefined,
  userId: string | null,
): Promise<{ durationDays: number; serviceId: string | null; amount: number } | null> {
  let query = supabase
    .from('payment_history')
    .select('renewal_days, renewal_service_id' as 'id')
    .eq('subscription_id', subscriptionId)
    .eq('is_renewal', true)
    .not('renewal_days' as 'id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1);
  // renewal_requested_at lo fija el reloj del navegador y created_at el del
  // servidor: se tolera un desfase de reloj de hasta 12 h para no descartar
  // el pago recién creado (las renovaciones previas quedan mucho antes).
  if (renewalRequestedAt) {
    const requestedMs = new Date(renewalRequestedAt).getTime();
    if (Number.isFinite(requestedMs)) {
      query = query.gte('created_at', new Date(requestedMs - 12 * 60 * 60_000).toISOString());
    }
  }
  const { data, error } = await query;
  if (error) {
    // Columnas sin crear (migración 20261004020000 pendiente): renovación normal.
    if (!isSchemaCacheMissingColumnError(error)) {
      console.warn('[approvePayment] No se pudo leer el tiempo de renovación elegido:', error);
    }
    return null;
  }
  const row = data?.[0] as unknown as { renewal_days?: number | null; renewal_service_id?: string | null } | undefined;
  const durationDays = Number(row?.renewal_days ?? 0);
  if (!(durationDays > 0)) return null;
  let chosenServiceId = row?.renewal_service_id ?? null;
  // Si el pago no trae variante pero el catálogo tiene ese tiempo, se usa
  // su precio (misma regla que validate_payment_amount): nunca proporcional
  // cuando el precio ya está configurado.
  if (!chosenServiceId) {
    const { data: variantId, error: variantError } = await supabase.rpc('renewal_plan_variant' as never, {
      p_base_service_id: subscriptionServiceId,
      p_days: durationDays,
    } as never);
    if (variantError) {
      console.warn('[approvePayment] No se pudo buscar la variante del catálogo:', variantError);
    } else if (typeof variantId === 'string' && variantId) {
      chosenServiceId = variantId;
    }
  }
  const priceServiceId = chosenServiceId ?? subscriptionServiceId;
  const amount = await resolvePlanChoiceAmount(priceServiceId, durationDays, userId);

  return { durationDays, serviceId: chosenServiceId, amount };
}

/**
 * Precio de `durationDays` días con el servicio `priceServiceId` para este
 * usuario: su precio vigente (de reseller si corresponde), proporcional si
 * el servicio es de otro tiempo. 0 si no se pudo leer el servicio.
 */
async function resolvePlanChoiceAmount(priceServiceId: string, durationDays: number, userId: string | null): Promise<number> {
  let { data: service, error: serviceError } = await supabase
    .from('services')
    .select('id, plan_type, duration_days, price, promo_regular_price' as 'id, plan_type, duration_days, price')
    .eq('id', priceServiceId)
    .maybeSingle();
  if (serviceError && isSchemaCacheMissingColumnError(serviceError)) {
    ({ data: service, error: serviceError } = await supabase
      .from('services')
      .select('id, plan_type, duration_days, price')
      .eq('id', priceServiceId)
      .maybeSingle());
  }
  const typedService = (serviceError ? null : service) as
    | { plan_type: string | null; duration_days: number | null; price: number; promo_regular_price?: number | null }
    | null;

  let amount = 0;
  if (typedService) {
    let unit = Number(typedService.price ?? 0);
    if (userId && (await isUserReseller(userId))) {
      const [defaultsRes, ownRes] = await Promise.all([
        supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent').eq('service_id', priceServiceId),
        supabase.from('reseller_prices').select('service_id, custom_price, discount_percent').eq('reseller_id', userId).eq('service_id', priceServiceId),
      ]);
      const merged = mergeResellerPriceRows(
        (defaultsRes.data ?? []) as ResellerPriceOverrideRow[],
        (ownRes.data ?? []) as ResellerPriceOverrideRow[],
      );
      unit = resolveResellerUnitPrice(merged[priceServiceId], unit, typedService.promo_regular_price ?? null);
    }
    const serviceDays = planTypeToRenewalDays(typedService.plan_type, typedService.duration_days) ?? durationDays;
    amount = proportionalRenewalPrice(unit, serviceDays, durationDays);
  }

  return amount;
}

/**
 * Días elegidos en el carrito al comprar esta suscripción, si no fueron los
 * del plan (subscriptions.purchase_days, ver PlanDurationSelector). Consulta
 * aparte para que la aprobación no falle si la columna todavía no existe
 * (migración 20261031000000 pendiente): en ese caso, null.
 */
async function fetchPurchaseDays(subscriptionId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('purchase_days' as 'id')
    .eq('id', subscriptionId)
    .maybeSingle();
  if (error) {
    if (!isSchemaCacheMissingColumnError(error)) {
      console.warn('[approvePayment] No se pudo leer el tiempo de compra elegido:', error);
    }
    return null;
  }
  const days = Number((data as unknown as { purchase_days?: number | null } | null)?.purchase_days ?? 0);
  return days > 0 ? days : null;
}

export interface OrderActionResult {
  ok: boolean;
  error?: string;
  subscriptionId?: string;
  deliveryCompleted?: boolean;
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

    if (currentSub.status === 'procesando_credenciales') {
      const { data: completed, error } = await supabase.rpc('admin_fulfill_binance_manual_subscription', { p_subscription_id: subscriptionId });
      if (error && error.code !== 'PGRST202') throw new Error(error.message);
      if (completed) return { ok: true, deliveryCompleted: true };
    }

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
    // Si se compró por otro tiempo (purchase_days), su primer ciclo dura
    // esos días, no los del plan — si no, la compra se tomaba como
    // renovación y se le volvían a sumar los días.
    const createdAt = currentSub.created_at ? new Date(currentSub.created_at) : null;
    const purchaseDays = await fetchPurchaseDays(subscriptionId);
    let isUntouchedFirstCycle = false;
    if (rawExpiry && createdAt) {
      const expectedFirstCycleExpiry = calculateNextRenewal({
        isFirstApproval: true,
        currentExpiry: null,
        durationDays: purchaseDays ?? durationDays,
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

    // STEP 4.5 — Tiempo de renovación elegido por el cliente en el carrito.
    // Solo cambia cuántos días se suman en ESTA renovación: la suscripción
    // conserva su plan (service_id), que sigue siendo la opción por defecto
    // la próxima vez.
    const renewalChoice = !isFirstApproval
      ? await resolveRenewalPlanChoice(subscriptionId, currentSub.service_id, renewalRequestedAt, currentSub.user_id)
      : null;
    const renewalDurationDays = renewalChoice?.durationDays ?? durationDays;
    if (renewalChoice) {
      console.debug('[approvePayment] STEP 4.5 — tiempo elegido en el carrito:', renewalChoice);
    }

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
        durationDays: renewalDurationDays,
      });
      console.debug(
        '[approvePayment] STEP 5 OK (renovación) — expiryPrevia:',
        rawExpiry ? rawExpiry.toISOString() : null,
        '| planDays:', renewalDurationDays,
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
    // Una suscripción comprada por otro tiempo (purchase_days) tiene en
    // custom_price el precio de ESE tiempo: al renovarla con el plan se
    // registra el precio del plan, el que cobró el carrito.
    const planRenewalAmount = !isFirstApproval && !renewalChoice && purchaseDays
      ? await resolvePlanChoiceAmount(currentSub.service_id, durationDays, currentSub.user_id)
      : 0;
    const amount = renewalChoice && renewalChoice.amount > 0
      ? renewalChoice.amount
      : planRenewalAmount > 0
        ? planRenewalAmount
        : wasTrial ? (serviceInfo?.price ?? 0) : (currentSub.custom_price ?? serviceInfo?.price ?? 0);
    const { error: paymentHistoryError } = await supabase
      .from('payment_history')
      .insert({
        user_id: currentSub.user_id,
        subscription_id: subscriptionId,
        amount,
        status: 'approved',
        is_renewal: !isFirstApproval,
        // Solo cuando el cliente eligió otro tiempo (si hay renewalChoice, la
        // columna ya existe en la base).
        ...(renewalChoice ? { renewal_days: renewalChoice.durationDays, renewal_service_id: renewalChoice.serviceId } : {}),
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
