/**
 * subscriptionManager — Distinción explícita entre 'Nueva Instancia' y 'Renovación'.
 *
 * - createNewSubscriptionInstance: SIEMPRE crea una fila nueva en `subscriptions`.
 *   Un mismo usuario puede tener N filas para el mismo servicio (multi-instancia).
 * - renewExistingSubscription: actualiza una suscripción existente por su id.
 */
import { supabase } from '@/integrations/supabase/client';
import { fetchProfileWhatsAppPhone, isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { calculateNextRenewal, PLAN_TYPE_TO_DAYS, planTypeToDays } from '@/lib/durationManager';
import { isUserAdmin } from '@/lib/userRoles';
import { RENEWAL_DURATION_DAYS } from '@/lib/renewalPlanOptions';

export interface NewInstanceInput {
  userId: string;
  serviceName: string;
  serviceId?: string | null;
  status?: string;
  receiptUrl?: string | null;
  requestedEmail?: string | null;
  /** Contraseña que el cliente eligió para este producto, cuando el
   * servicio tiene `requires_password` activo — se guarda cifrada (ver
   * trigger encrypt_requested_password en supabase/migrations). */
  requestedPassword?: string | null;
  /** Precio realmente cobrado en esta compra (ya con descuento aplicado), para auditoría. */
  customPrice?: number | null;
  /** % de descuento por código promocional o crédito acumulado del dueño de un código. */
  discountPercentage?: number | null;
  /** Código promocional usado en esta compra, si aplica — solo para auditoría. */
  promoCodeId?: string | null;
  /** Tiempo elegido en el carrito, mayor al plan (CartProduct.purchase_days):
   * la suscripción conserva su plan (service_id) y dura estos días. El
   * trigger enforce_subscription_price_on_insert valida el precio contra
   * este tiempo (20261031000000_purchase_plan_choice.sql). */
  purchaseDays?: number | null;
  /** Si el checkout ya resolvió sesión/rol admin/teléfono para este carrito
   * (un solo fetch para las N unidades × M ítems que se estén creando),
   * pasarlos acá evita repetir esas 3 consultas por cada unidad — antes se
   * volvían a pedir en cada llamada, aunque el resultado es el mismo para
   * todo el checkout. Si no se pasa, se resuelven como siempre. */
  precheckedAuth?: { currentUserId: string; isAdmin: boolean; hasPhone: boolean };
}

async function resolvePlanTypeForSubscription(serviceId: string | null, serviceName: string) {
  const trimmedName = (serviceName || '').trim();

  if (serviceId) {
    const { data, error } = await supabase
      .from('services')
      .select('plan_type, id, name')
      .eq('id', serviceId)
      .maybeSingle();

    if (error) throw error;
    if (data?.plan_type) {
      const planType = String(data.plan_type).trim();
      if (!Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)) {
        throw new Error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año, 18 Meses.');
      }
      return { planType, durationDays: planTypeToDays(planType) };
    }
  }

  if (trimmedName) {
    const { data, error } = await supabase
      .from('services')
      .select('plan_type, id, name')
      .ilike('name', trimmedName)
      .maybeSingle();

    if (error) throw error;
    if (data?.plan_type) {
      const planType = String(data.plan_type).trim();
      if (!Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)) {
        throw new Error('El Tipo de Plan del servicio no es reconocido por el sistema. Valores válidos: 15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año, 18 Meses.');
      }
      return { planType, durationDays: planTypeToDays(planType) };
    }
  }

  throw new Error('El servicio no tiene un Tipo de Plan configurado en el catálogo. Configúralo en el inventario antes de continuar.');
}

export function createVortexCode(serviceName: string) {
  const prefix = serviceName
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');

  const suffix = crypto?.randomUUID?.()?.split('-')[0].toUpperCase() ||
    Math.random().toString(36).substring(2, 10).toUpperCase();

  return `VORTEX-${prefix}-${suffix}`;
}

export async function createNewSubscriptionInstance({
  userId,
  serviceName,
  serviceId = null,
  status = 'pending_approval',
  receiptUrl = null,
  requestedEmail = null,
  requestedPassword = null,
  customPrice = null,
  discountPercentage = null,
  promoCodeId = null,
  purchaseDays = null,
  precheckedAuth,
}: NewInstanceInput) {
  if (!userId || !serviceName) {
    return { data: null, error: { message: 'userId y serviceName requeridos' } };
  }

  // Seguridad: verificar sesión actual y perfil con teléfono/WhatsApp
  let currentUserId: string | null = null;
  try {
    if (precheckedAuth) {
      currentUserId = precheckedAuth.currentUserId;
      if (currentUserId !== userId) {
        return { data: null, error: { message: 'El usuario autenticado no coincide con userId proporcionado' } };
      }
      if (!precheckedAuth.isAdmin && !precheckedAuth.hasPhone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    } else {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getUser();
    if (sessionErr || !sessionData || !sessionData.user) {
      return { data: null, error: { message: 'Sesión no detectada. Inicia sesión para continuar.' } };
    }

    currentUserId = sessionData.user.id;
    if (currentUserId !== userId) {
      return { data: null, error: { message: 'El usuario autenticado no coincide con userId proporcionado' } };
    }

    // Eximir administradores de la comprobación del teléfono
    const admin = await isUserAdmin(currentUserId);
    if (!admin) {
      const phone = await fetchProfileWhatsAppPhone(currentUserId);
      if (!phone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    } else {
      console.debug('[subscriptionManager] Admin detected - saltando verificación de WhatsApp');
    }
    }
  } catch (err: any) {
    console.error('[subscriptionManager] Error validando sesión/perfil:', err);
    return { data: null, error: { message: 'Error validando sesión/perfil' } };
  }

  // La duración SIEMPRE se resuelve fresca contra services.plan_type acá —
  // nunca contra un valor que el llamador pase (por eso NewInstanceInput ya
  // no tiene un campo `durationDays`: existía pero esta función nunca lo
  // leía, un parámetro fantasma que sugería un control que no tenía). Mismo
  // criterio que el resto del checkout con precios: si el catálogo cambió
  // entre que el cliente agregó el ítem al carrito y pagó, la fuente de
  // verdad es el catálogo actual, no lo que quedó cacheado en el carrito.
  let resolvedPlan: { planType: string; durationDays: number };
  try {
    resolvedPlan = await resolvePlanTypeForSubscription(serviceId ?? null, serviceName);
  } catch (err: any) {
    console.error('[subscriptionManager] resolvePlanTypeForSubscription error:', err);
    return { data: null, error: { message: err?.message || 'No se pudo determinar el plan del servicio' } };
  }

  // Única excepción: un tiempo elegido en el carrito, de la misma lista
  // fija que ofrece el selector y que vuelve a validar el trigger de precio.
  const chosenDays = purchaseDays
    && purchaseDays > resolvedPlan.durationDays
    && (RENEWAL_DURATION_DAYS as readonly number[]).includes(purchaseDays)
    ? purchaseDays
    : null;
  const durationDays = chosenDays ?? resolvedPlan.durationDays;

  const nextRenewalDate = calculateNextRenewal({
    isFirstApproval: true,
    currentExpiry: null,
    durationDays,
  });

  const basePayload = {
    user_id: currentUserId as string,
    service_name: serviceName,
    service_id: serviceId ?? null,
    status,
    next_renewal: nextRenewalDate.toISOString(),
    duration_days: durationDays,
    receipt_url: receiptUrl,
    credential_email: null,
    credential_password: null,
    profile_name: null,
    profile_pin: null,
    requested_email: requestedEmail?.trim() || null,
    // Precio cobrado y auditoría de descuento por código promocional —
    // columnas nuevas (supabase/promo_codes_setup.sql), aún no reflejadas
    // en los tipos generados de Supabase.
    custom_price: customPrice,
    discount_percentage: discountPercentage,
    promo_code_id: promoCodeId,
  };
  const payloadWithPassword = { ...basePayload, requested_password: requestedPassword?.trim() || null };
  if (chosenDays) {
    // Columna de 20261031000000: sin ella no se debe reintentar sin el dato
    // (se crearía por los días elegidos con el precio del plan entero), así
    // que acá no hay fallback — PlanDurationSelector no ofrece elegir si falta.
    const { data, error } = await supabase
      .from('subscriptions')
      .insert([{ ...payloadWithPassword, purchase_days: chosenDays } as never])
      .select('id, user_id, service_name, status, next_renewal, duration_days, custom_price')
      .maybeSingle();
    if (error) {
      console.error('[subscriptionManager] createNewSubscriptionInstance error:', error);
    }
    return { data, error };
  }

  let { data, error } = await supabase
    .from('subscriptions')
    .insert([payloadWithPassword as any])
    .select('id, user_id, service_name, status, next_renewal, duration_days, custom_price')
    .maybeSingle();

  // `requested_password` puede no existir todavía si la migración no se
  // corrió a mano en el editor SQL. Como el payload SIEMPRE incluye esta
  // columna (aunque sea null), un insert de CUALQUIER producto —no solo los
  // que piden contraseña— fallaría hasta que se corra la migración, si no
  // se reintenta sin ella acá. El dato se pierde en ese reintento; queda
  // logueado para poder detectar si esto sigue pasando.
  if (error && isSchemaCacheMissingColumnError(error)) {
    if (requestedPassword) {
      console.warn('[subscriptionManager] requested_password no existe todavía en la base — se perdió la contraseña de este pedido. Correr la migración pendiente en el SQL Editor de Supabase.');
    }
    ({ data, error } = await supabase
      .from('subscriptions')
      .insert([basePayload as any])
      .select('id, user_id, service_name, status, next_renewal, duration_days, custom_price')
      .maybeSingle());
  }

  if (error) {
    console.error('[subscriptionManager] createNewSubscriptionInstance error:', error);
  }
  return { data, error };
}

export async function renewExistingSubscription(subscriptionId: string) {
  if (!subscriptionId) return { data: null, error: { message: 'subscriptionId requerido' } };
  
  try {
    // Primero, obtener la suscripción actual para conocer la duración
    const { data: currentSub, error: fetchError } = await supabase
      .from('subscriptions')
      .select('duration_days, next_renewal, status')
      .eq('id', subscriptionId)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }
    if (!currentSub) {
      return { data: null, error: { message: 'Suscripción no encontrada o no accesible para el usuario actual' } };
    }
    // Entre que el cliente agregó la renovación al carrito y confirmó el
    // pago, un admin pudo haber cancelado la suscripción — no "revivirla"
    // en silencio pisando ese estado.
    if ((currentSub as { status?: string }).status === 'cancelled') {
      return { data: null, error: { message: 'Esta suscripción fue cancelada y ya no se puede renovar. Contacta a soporte.' } };
    }

    // En la fase de renovación pendiente, solo cambiar el estado.
    // Conservar next_renewal actual para calcular la suma acumulativa
    // cuando se apruebe el pago.
    const { data, error } = await supabase
      .from('subscriptions')
      .update({ 
        status: 'pending_approval',
        // Marca explícita: esta suscripción ya existía y el cliente pidió
        // renovarla. approvePayment usa esta marca para extender la fecha
        // desde el vencimiento actual (regla de renovación) en lugar de
        // tratarla como compra nueva.
        renewal_requested_at: new Date().toISOString(),
      } as any)
      .eq('id', subscriptionId)
      .select('id, status, next_renewal, duration_days')
      .maybeSingle();

    if (error) {
      console.error('[subscriptionManager] renewExistingSubscription error:', error);
      return { data: null, error };
    }
    if (!data) {
      return { data: null, error: { message: 'No se pudo actualizar la renovación: suscripción no encontrada o RLS bloquea el acceso' } };
    }
    return { data, error: null };
  } catch (err: any) {
    console.error('[subscriptionManager] renewExistingSubscription catch:', err);
    return { data: null, error: err };
  }
}