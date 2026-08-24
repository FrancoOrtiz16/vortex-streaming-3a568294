// TEST-SYNC-001
/**
 * ROLLBACK & SIMPLIFICATION: Subscriptions Helper Functions
 * Using ONLY native Supabase fields that exist in the actual table
 * 
 * Confirmed fields in subscriptions table:
 * - id (UUID, auto-generated) 
 * - user_id (UUID)
 * - service_name (STRING)
 * - email_cuenta (TEXT, optional)
 * - password_cuenta (TEXT, optional)
 * - status (STRING: pending_approval, active, expired)
 * - proxima_fecha (TIMESTAMP, optional)
 * - created_at (TIMESTAMP, auto-set by Supabase)
 * - updated_at (TIMESTAMP, auto-set by Supabase)
 */

import { supabase } from './client';
import { toast } from 'sonner';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import { getDaysUntilExpiry, formatUTCDate } from '@/lib/trafficLightUtils';

async function isUserAdmin(userId: string | null) {
  if (!userId) return false;
  try {
    const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
    if (error) return false;
    const roles = (data || []).map((r: any) => r.role);
    return roles.includes('admin');
  } catch (err) {
    console.error('[Subscriptions] isUserAdmin error:', err);
    return false;
  }
}

export async function isUserReseller(userId: string | null) {
  if (!userId) return false;
  try {
    const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
    if (error) return false;
    const roles = (data || []).map((r: any) => r.role);
    return roles.includes('reseller');
  } catch (err) {
    console.error('[Subscriptions] isUserReseller error:', err);
    return false;
  }
}

// Simple type: only the fields that actually exist
export interface SimpleSubscriptionPayload {
  user_id: string;
  service_name: string;
  email_cuenta?: string | null;
  password_cuenta?: string | null;
  perfil?: string | null;
  pin?: string | null;
  status?: string;
  proxima_fecha?: string; // alias interno → next_renewal
  duration_days?: number;
}

export interface SimpleSubscriptionUpdatePayload {
  status?: string;
  proxima_fecha?: string;
  duration_days?: number;
  email_cuenta?: string | null;
  password_cuenta?: string | null;
  perfil?: string | null;
  pin?: string | null;
}

function logPGRST204Error(error: any, payload: Record<string, unknown> | Record<string, unknown>[]) {
  if (error?.code === 'PGRST204') {
    console.error('[Subscriptions] Schema cache missing columns detected. Payload keys:',
      Array.isArray(payload)
        ? Array.from(new Set(payload.flatMap(Object.keys)))
        : Object.keys(payload)
    );
    console.error('[Subscriptions] PGRST204 details:', error);
  }
}

/**
 * Create a single subscription with minimal fields
 * Supabase will auto-generate: id, created_at, updated_at
 */
function toRealColumns(p: Partial<SimpleSubscriptionPayload>) {
  const real: Record<string, any> = {};
  if (p.user_id !== undefined) real.user_id = p.user_id;
  if (p.service_name !== undefined) real.service_name = p.service_name;
  if (p.status !== undefined) real.status = p.status;
  if (p.proxima_fecha !== undefined) real.next_renewal = p.proxima_fecha;
  if (p.duration_days !== undefined) real.duration_days = p.duration_days;
  if (p.email_cuenta !== undefined) real.credential_email = p.email_cuenta;
  if (p.password_cuenta !== undefined) real.credential_password = p.password_cuenta;
  if (p.perfil !== undefined) real.profile_name = p.perfil;
  if (p.pin !== undefined) real.profile_pin = p.pin;
  return real;
}

const SELECT_ALL = 'id, user_id, service_id, service_name, credential_email, credential_password, profile_name, profile_pin, status, duration_days, next_renewal, last_renewal, created_at, updated_at, receipt_url';

export async function createSimpleSubscription(payload: SimpleSubscriptionPayload) {
  try {
    console.debug('[Subscriptions] Creating simple subscription:', {
      user_id: payload.user_id?.slice(0, 8) + '...',
      service_name: payload.service_name,
      status: payload.status || 'pending_approval'
    });
    // Validar sesión y perfil: asegurar que el usuario autenticado coincide y tiene teléfono
    const { data: sessionData, error: sessionErr } = await supabase.auth.getUser();
    if (sessionErr || !sessionData || !sessionData.user) {
      return { data: null, error: { message: 'Sesión no detectada. Inicia sesión para continuar.' } };
    }
    const currentUserId = sessionData.user.id;
    if (!payload.user_id || currentUserId !== payload.user_id) {
      return { data: null, error: { message: 'Usuario inválido para crear suscripción' } };
    }

    // Eximir administradores de la comprobación del teléfono
    const admin = await isUserAdmin(currentUserId);
    if (!admin) {
      const phone = await fetchProfileWhatsAppPhone(currentUserId);
      if (!phone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    } else {
      console.debug('[Subscriptions] Admin detected - saltando verificación de WhatsApp');
    }

    const row = toRealColumns({ ...payload, user_id: currentUserId, status: payload.status || 'pending_approval' });
    const { data, error } = await supabase
      .from('subscriptions')
      .insert([row as any])
      .select(SELECT_ALL);

    if (error) {
      logPGRST204Error(error, row);
      console.error('[Subscriptions] Insert error:', error);
      return { data: null, error };
    }

    console.debug('[Subscriptions] Created successfully:', (data as any)?.[0]?.id?.slice(0, 8) + '...');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] createSimpleSubscription catch:', err);
    return { data: null, error: err };
  }
}

/**
 * Create multiple subscriptions in bulk
 * Each gets auto-generated UUID
 */
export async function createSimpleBulkSubscriptions(payloads: SimpleSubscriptionPayload[]) {
  try {
    if (!payloads || payloads.length === 0) {
      console.warn('[Subscriptions] Empty payloads array');
      return { data: null, error: null };
    }

    console.debug('[Subscriptions] Creating bulk subscriptions:', payloads.length);
    // Validar sesión y perfil antes de crear en bulk
    const { data: sessionData, error: sessionErr } = await supabase.auth.getUser();
    if (sessionErr || !sessionData || !sessionData.user) {
      return { data: null, error: { message: 'Sesión no detectada. Inicia sesión para continuar.' } };
    }
    const currentUserId = sessionData.user.id;

    // Asegurar que todos los payloads pertenezcan al usuario autenticado
    const invalid = payloads.find(p => !p.user_id || p.user_id !== currentUserId);
    if (invalid) {
      return { data: null, error: { message: 'Todos los payloads deben pertenecer al usuario autenticado' } };
    }

    // Eximir administradores de la comprobación del teléfono
    const admin = await isUserAdmin(currentUserId);
    if (!admin) {
      const phone = await fetchProfileWhatsAppPhone(currentUserId);
      if (!phone) {
        return { data: null, error: { message: 'Para procesar la compra añade tu número de WhatsApp en el perfil.' } };
      }
    } else {
      console.debug('[Subscriptions] Admin detected - saltando verificación de WhatsApp (bulk)');
    }

    const cleanedPayloads = payloads.map(p => toRealColumns({ ...p, user_id: currentUserId, status: p.status || 'pending_approval' }));
    const { data, error } = await supabase
      .from('subscriptions')
      .insert(cleanedPayloads as any)
      .select(SELECT_ALL);

    if (error) {
      logPGRST204Error(error, cleanedPayloads);
      console.error('[Subscriptions] Bulk insert error:', error);
      return { data, error };
    }

    console.debug('[Subscriptions] Bulk created successfully:', data?.length, 'items');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] createSimpleBulkSubscriptions catch:', err);
    return { data: null, error: err };
  }
}

/**
 * Get subscriptions for a user
 */
export async function getUserSubscriptions(userId: string) {
  try {
    if (!userId) {
      console.warn('[Subscriptions] Empty userId');
      return { data: null, error: { message: 'No user ID' } };
    }

    console.debug('[Subscriptions] Fetching for user:', userId.slice(0, 8) + '...');

    const { data, error } = await supabase
      .from('subscriptions')
      .select(SELECT_ALL)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[Subscriptions] Fetch error:', error);
      return { data, error };
    }

    console.debug('[Subscriptions] Fetched:', data?.length, 'items');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] getUserSubscriptions catch:', err);
    return { data: null, error: err };
  }
}

/**
 * Get all subscriptions (admin)
 */
export async function getAllSubscriptionsAdmin() {
  try {
    console.debug('[Subscriptions] Fetching all subscriptions (admin)');

    const { data, error } = await supabase
      .from('subscriptions')
      .select(SELECT_ALL)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[Subscriptions] Admin fetch error:', error);
      return { data, error };
    }

    console.debug('[Subscriptions] Admin fetched:', data?.length, 'items');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] getAllSubscriptionsAdmin catch:', err);
    return { data: null, error: err };
  }
}

/**
 * Delete a subscription
 */
export async function deleteSimpleSubscription(subscriptionId: string) {
  try {
    if (!subscriptionId) {
      console.warn('[Subscriptions] Empty subscription ID');
      return { error: { message: 'No subscription ID' } };
    }

    console.debug('[Subscriptions] Deleting:', subscriptionId.slice(0, 8) + '...');

    const { error } = await supabase
      .from('subscriptions')
      .delete()
      .eq('id', subscriptionId);

    if (error) {
      console.error('[Subscriptions] Delete error:', error);
      return { error };
    }

    console.debug('[Subscriptions] Deleted successfully');
    return { error: null };
  } catch (err) {
    console.error('[Subscriptions] deleteSimpleSubscription catch:', err);
    return { error: err };
  }
}

/**
 * Update subscription status
 */
export async function updateSimpleSubscriptionStatus(subscriptionId: string, status: string) {
  try {
    if (!subscriptionId || !status) {
      console.warn('[Subscriptions] Missing params');
      return { data: null, error: { message: 'Missing params' } };
    }

    console.debug('[Subscriptions] Updating status:', subscriptionId.slice(0, 8) + '...', '→', status);

    const { data, error } = await supabase
      .from('subscriptions')
      .update({ status })
      .eq('id', subscriptionId)
      .select(SELECT_ALL);

    if (error) {
      console.error('[Subscriptions] Update error:', error);
      return { data, error };
    }

    console.debug('[Subscriptions] Updated successfully');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] updateSimpleSubscriptionStatus catch:', err);
    return { data: null, error: err };
  }
}

export async function createNotification(payload: {
  user_id: string;
  subscription_id?: string;
  message: string;
}) {
  console.debug('[Notifications] Skipped (table not available):', payload);
  return { data: null, error: null };
}

export async function getUserNotifications(userId: string) {
  void userId;
  return { data: [], error: null };
}

export async function markNotificationAsRead(notificationId: string) {
  void notificationId;
  return { data: null, error: null };
}

export async function createSubscriptionExpirationNotification(
  userId: string,
  subscriptionId: string,
  serviceName: string,
) {
  try {
    // Si la suscripción está en pausa por reposición, no generar notificación de vencimiento.
    if (subscriptionId) {
      const { data: statusRow } = await supabase
        .from('subscriptions')
        .select('status')
        .eq('id', subscriptionId)
        .maybeSingle();
      if ((statusRow as any)?.status === 'esperando_reposicion') {
        return {
          data: null,
          error: { message: 'La suscripción está en pausa por reposición; no se envía notificación de vencimiento.' },
        };
      }
    }

    // Fetch profile data (name and phone)
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('display_name, phone, email')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();

    if (profileError) {
      console.warn('[Subscriptions] Error fetching profile for wa link', profileError);
      return { data: null, error: profileError };
    }

    const clientName = profile?.display_name || (profile?.email ? String(profile.email).split('@')[0] : 'Cliente');
    const phone = profile?.phone ?? null;

    // Fetch subscription next_renewal and credential email to include in the message
    let nextRenewal: string | null = null;
    let credentialEmail: string | null = null;
    // Un combo no guarda su credencial en `subscriptions` (esa columna queda
    // null): cada servicio incluido tiene la suya propia en
    // combo_subscription_items, así que hay que listarlas por separado en
    // vez de caer en el fallback genérico de "no disponible".
    let comboItems: Array<{ service_name: string; credential_email: string | null }> = [];
    if (subscriptionId) {
      const { data: sub, error: subError } = await supabase
        .from('subscriptions')
        .select('next_renewal')
        .eq('id', subscriptionId)
        .maybeSingle();
      if (!subError && sub) {
        nextRenewal = (sub as any).next_renewal ?? null;
      }

      const { data: comboData, error: comboError } = await supabase
        .rpc('get_combo_items_credentials', { _subscription_id: subscriptionId });
      if (!comboError && comboData && comboData.length > 0) {
        comboItems = comboData.map((item: any) => ({
          service_name: item.service_name ?? '',
          credential_email: item.credential_email ?? null,
        }));
      } else {
        const { data: creds, error: credsError } = await getSubscriptionCredentials(subscriptionId);
        if (!credsError && creds && creds.length > 0) {
          const firstCredential = creds[0] as { credential_email?: string | null } | undefined;
          credentialEmail = firstCredential?.credential_email ?? null;
        }
      }
    }
    const isCombo = comboItems.length > 0;

    const expiryDate = nextRenewal ? formatUTCDate(nextRenewal) : 'pronto';

    // Compute days remaining using existing util to respect VET timezone semantics
    const daysLeft = getDaysUntilExpiry(nextRenewal);

    // Build personalized message per requirements
    let header = '';
    if (daysLeft <= 0) {
      header = '⏳ *¡ÚLTIMO DÍA PARA RENOVAR SU SERVICIO!* ⏳\n\n';
    } else if (daysLeft === 1) {
      header = '⏳ *Recordatorio de renovación* ⏳\n\n';
    } else {
      header = '⏳ *Recordatorio de renovación* ⏳\n\n';
    }

    let alertLine = '';
    if (daysLeft < 0) {
      alertLine = `🚨 *Su servicio ya venció.* No pierda su historial de series, películas y música.`;
    } else if (daysLeft === 0) {
      alertLine = `🚨 *Su servicio vence hoy.* No pierda su historial de series, películas y música.`;
    } else if (daysLeft === 1) {
      alertLine = `🚨 *Su servicio vencerá mañana.* No pierda su historial de series, películas y música.`;
    } else {
      alertLine = `🚨 *Su servicio vencerá en ${daysLeft} días.* No pierda su historial de series, películas y música.`;
    }

    const accountLine = `📧 Cuenta:`;
    const accountValue = isCombo
      ? `${comboItems.map((item) => `🔸 ${item.service_name}: ${item.credential_email || 'Pendiente'}`).join('\n')}\n🗓️ Exp: ${expiryDate}`
      : `🔸 ${credentialEmail || profile?.email || 'no disponible'} | 🗓️ Exp: ${expiryDate}`;

    const renewalLine = daysLeft < 0
      ? `🔄 Renueve ahora para recuperar su acceso.`
      : daysLeft === 0
        ? `🔄 Hoy es su última oportunidad para renovarlo.`
        : daysLeft === 1
          ? `🔄 Mañana vence, renueve antes de que expire.`
          : `🔄 Aproveche para renovarlo antes de que expire.`;

    const destinationPath = (await isUserReseller(userId)) ? '/reseller' : '/dashboard';
    const cta = `💳 Renueve ahora en nuestra web: https://vortex-streaming.lovable.app${destinationPath}`;

    const message = `${header}Hola estimado(a) *${clientName}*, queremos recordarle que su servicio de *${serviceName}* está por expirar.\n\n${accountLine}\n${accountValue}\n\n${alertLine}\n${renewalLine}\n${cta}\nSi no desea renovarlo, simplemente ignore este mensaje.\n📌 Gracias por su tiempo. 🙌`;

    if (!phone) {
      return { data: null, error: { message: 'No phone available for user' } };
    }

    const wa_link = getWhatsAppUrl(message, phone);
    return { data: { wa_link, message, phone }, error: null };
  } catch (err: any) {
    console.error('[Subscriptions] createSubscriptionExpirationNotification error', err);
    const message = err instanceof Error ? err.message : JSON.stringify(err ?? 'Unknown error');
    return { data: null, error: { message } };
  }
}

/**
 * Get credentials via RPC (if exists)
 */
export async function getSubscriptionCredentials(subscriptionId: string) {
  try {
    if (!subscriptionId) {
      console.warn('[Subscriptions] Empty subscription ID');
      return { data: null, error: { message: 'No subscription ID' } };
    }

    const { data, error } = await supabase.rpc('get_subscription_credentials', {
      _subscription_id: subscriptionId
    });

    if (error) {
      console.warn('[Subscriptions] RPC error (expected if function not exists):', error.message);
      return { data: null, error };
    }

    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] getSubscriptionCredentials catch:', err);
    return { data: null, error: err };
  }
}

/**
 * Update a subscription record with credentials, renewal or status changes.
 */
export async function updateSimpleSubscription(subscriptionId: string, payload: SimpleSubscriptionUpdatePayload) {
  try {
    if (!subscriptionId) {
      console.warn('[Subscriptions] Empty subscription ID');
      return { data: null, error: { message: 'No subscription ID' } };
    }

    console.debug('[Subscriptions] Updating subscription:', subscriptionId.slice(0, 8) + '...', payload);

    const { data, error } = await supabase
      .from('subscriptions')
      .update(toRealColumns(payload) as any)
      .eq('id', subscriptionId)
      .select(SELECT_ALL);

    if (error) {
      console.error('[Subscriptions] Update error:', error);
      return { data: null, error };
    }

    console.debug('[Subscriptions] Updated successfully');
    return { data, error: null };
  } catch (err) {
    console.error('[Subscriptions] updateSimpleSubscription catch:', err);
    return { data: null, error: err };
  }
}
