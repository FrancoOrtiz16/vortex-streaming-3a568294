import { useCallback, useEffect, useRef, useState } from 'react';
import { APPROVE_PAYMENT_NOTES_SOURCE, recentApprovalSinceISO, type RecentApproval } from '@/lib/recentApproval';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { ServiceRowData } from '@/types/serviceRowData';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { fetchComboSubscriptionCosts, fetchLatestSaleMargins, type LatestSaleMargins } from '@/lib/subscriptionComboCosts';
import type { ComboCostsBySubscription } from '../../supabase/functions/_shared/profitCore';
import { getPromoCodeTextsByIds } from '@/lib/promoCodes';

// Cada cuánto se revisan las suscripciones activas por si ya vencieron,
// mientras el panel admin permanece abierto (no hay cron en el backend).
const EXPIRY_CHECK_INTERVAL_MS = 5 * 60 * 1000;

interface ProfileInfo {
  display_name: string | null;
  email: string | null;
  phone: string | null;
  profile_phone: string | null;
}

export function useSubscriptionsAdminData(onRowsLoaded?: (rows: ServiceRowData[]) => void) {
  const [rows, setRows] = useState<ServiceRowData[]>([]);
  const [highlightedRows, setHighlightedRows] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [services, setServices] = useState<Array<{ id: string; name: string; price: number; plan_type: string | null; category: string | null }>>([]);
  const [providerCosts, setProviderCosts] = useState<Array<{ id: string; service_name: string; cost_per_account: number | null; cost_per_profile: number | null; profiles_per_account: number | null; tipo: string | null; is_active: boolean; service_id?: string | null; account_email?: string | null; linked_subscription_id?: string | null }>>([]);
  const [providerAccounts, setProviderAccounts] = useState<Array<{ service_name: string; credential_email: string | null }>>([]);
  const [resellerPrices, setResellerPrices] = useState<Array<{ user_id: string; service_id: string; custom_price: number | null }>>([]);
  const [latestSaleMargins, setLatestSaleMargins] = useState<LatestSaleMargins>({});
  const [comboCosts, setComboCosts] = useState<ComboCostsBySubscription>({});
  const [comboItems, setComboItems] = useState<Array<{ combo_service_id: string; included_service_id: string }>>([]);
  const [decryptedEmailBySubId, setDecryptedEmailBySubId] = useState<Record<string, string>>({});
  /** Un combo no guarda su credencial en subscriptions.credential_email — cada servicio incluido tiene la suya en combo_subscription_items. */
  const [comboAccessBySubId, setComboAccessBySubId] = useState<Record<string, { emails: string[]; available: number }>>({});
  const [promoCodeTextById, setPromoCodeTextById] = useState<Record<string, string>>({});
  // Aprobaciones de las últimas RECENT_APPROVAL_HOURS (marca "Aprobado" /
  // "Renovado" en cada fila, ver src/lib/recentApproval.ts).
  const [recentApprovalBySubId, setRecentApprovalBySubId] = useState<Record<string, RecentApproval>>({});

  const isMountedRef = useRef(true);
  const profileCacheRef = useRef<Map<string, ProfileInfo>>(new Map());
  const highlightTimerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const rowsRef = useRef<ServiceRowData[]>([]);
  const paymentHistoryDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { rowsRef.current = rows; }, [rows]);

  // Pasa a "expired" las suscripciones activas cuya fecha de renovación ya
  // quedó al menos 1 día atrás. No hay cron en el backend, así que esto se
  // corre al cargar los datos y periódicamente mientras el panel admin
  // esté abierto (ver EXPIRY_CHECK_INTERVAL_MS).
  const checkAndExpireOverdue = useCallback(async (list: ServiceRowData[]) => {
    const overdueIds = list
      .filter((r) => (r.status === 'active' || r.status === 'confirmed') && r.next_renewal && getDaysUntilExpiry(r.next_renewal) <= -1)
      .map((r) => r.id);
    if (overdueIds.length === 0) return;

    const { error } = await supabase
      .from('subscriptions')
      .update({ status: 'expired' })
      .in('id', overdueIds);

    if (error) {
      console.error('[useSubscriptionsAdminData] Error auto-expirando suscripciones vencidas:', error);
      return;
    }

    if (isMountedRef.current) {
      setRows((prev) => prev.map((r) => (overdueIds.includes(r.id) ? { ...r, status: 'expired' } : r)));
    }
  }, []);

  const getProfileLabel = (profile: ProfileInfo | null, subscription: any) => {
    return profile?.display_name || profile?.email || subscription.user_id?.slice(0, 8) || 'Desconocido';
  };

  const clearHighlightTimer = (id: string) => {
    const existing = highlightTimerRef.current[id];
    if (existing) {
      clearTimeout(existing);
      delete highlightTimerRef.current[id];
    }
  };

  const highlightRow = (id: string) => {
    if (!id) return;
    clearHighlightTimer(id);
    setHighlightedRows((prev) => ({ ...prev, [id]: true }));
    highlightTimerRef.current[id] = setTimeout(() => {
      setHighlightedRows((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      delete highlightTimerRef.current[id];
    }, 1800);
  };

  const fetchServices = async () => {
    try {
      const { data, error } = await supabase
        .from('services')
        .select('id, name, price, plan_type, category')
        .eq('is_available', true)
        .order('name');

      if (error) throw error;
      setServices(data || []);
    } catch (err) {
      console.error('[useSubscriptionsAdminData] Error fetching services:', err);
    }
  };

  const mapSubscriptionRow = (subscription: any, profile?: ProfileInfo | null): ServiceRowData => {
    const prof = profile || profileCacheRef.current.get(subscription.user_id) || null;
    return {
      id: subscription.id,
      user_id: subscription.user_id,
      service_name: subscription.service_name,
      status: subscription.status,
      next_renewal: subscription.next_renewal,
      last_renewal: subscription.last_renewal,
      renewal_requested_at: subscription.renewal_requested_at ?? null,
      credential_email: subscription.credential_email,
      credential_password: subscription.credential_password,
      requested_email: subscription.requested_email ?? null,
      profile_name: subscription.profile_name,
      profile_pin: subscription.profile_pin,
      subscription_code: subscription.subscription_code ?? null,
      receipt_url: subscription.receipt_url ?? null,
      // El teléfono real del cliente que compró: con una cuenta genérica
      // usada para cargar suscripciones de clientes sin registro propio
      // (ver UserSubscriptionGroupComponent.tsx), `phone`/`profile_phone`
      // de abajo son los de la CUENTA, no los de ESE cliente puntual.
      client_phone: subscription.client_phone ?? null,
      phone: prof?.phone ?? prof?.profile_phone ?? undefined,
      profile_phone: prof?.profile_phone ?? prof?.phone ?? undefined,
      profile_display_name: prof?.display_name ?? null,
      profile_email: prof?.email ?? null,
      service_id: subscription.service_id ?? null,
      custom_price: subscription.custom_price ?? null,
      is_trial: subscription.is_trial ?? false,
      discount_percentage: subscription.discount_percentage ?? null,
      promo_code_id: subscription.promo_code_id ?? null,
      client_label: getProfileLabel(prof, subscription),
      order_id: null,
    };
  };

  const fetchAll = useCallback(async () => {
    try {
      setFetchError(null);
      setLoading(true);
      const [subsRes, profilesRes, costsRes, accountsRes, resellerPricesRes, comboItemsRes] = await Promise.all([
        supabase
          .from('subscriptions')
          .select('id, user_id, service_name, status, next_renewal, last_renewal, renewal_requested_at, credential_email, credential_password, requested_email, profile_name, profile_pin, client_phone, receipt_url, service_id, custom_price, discount_percentage, promo_code_id')
          .order('created_at', { ascending: false }),
        supabase.from('profiles').select('user_id, display_name, email, phone, profile_phone'),
        supabase.from('provider_costs').select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, tipo, is_active, service_id, account_email, linked_subscription_id, inventory_profile_id, provider_account_id'),
        supabase.rpc('get_provider_accounts_decrypted'),
        supabase.from('reseller_prices').select('user_id:reseller_id, service_id, custom_price'),
        supabase.from('combo_items').select('combo_service_id, included_service_id'),
      ]);

      if (subsRes.error) {
        const message = subsRes.error.message || 'Error cargando suscripciones';
        setFetchError(message);
        toast.error(message);
        return;
      }

      const profileMap = new Map<string, ProfileInfo>();
      (profilesRes.data || []).forEach((p: any) => profileMap.set(p.user_id, {
        display_name: p.display_name,
        email: p.email,
        phone: p.phone,
        profile_phone: p.profile_phone,
      }));
      profileCacheRef.current = profileMap;
      setProviderCosts((costsRes.data as any[]) || []);
      setProviderAccounts((accountsRes.data as any[]) || []);
      setResellerPrices((resellerPricesRes.data as any[]) || []);
      setComboItems((comboItemsRes.data as any[]) || []);

      const mapped: ServiceRowData[] = (subsRes.data || []).map((s: any) => {
        const prof = profileMap.get(s.user_id) ?? null;
        return mapSubscriptionRow(s, prof);
      });

      const mappedIds = mapped.map((row) => row.id);
      const [costsBySubscription, margins] = await Promise.all([
        fetchComboSubscriptionCosts(mappedIds),
        fetchLatestSaleMargins(mappedIds),
      ]);
      if (isMountedRef.current) {
        setComboCosts(costsBySubscription);
        setLatestSaleMargins(margins);
        setRows(mapped);
        onRowsLoaded?.(mapped);
      }
      checkAndExpireOverdue(mapped);

      const promoIds = mapped.map((r) => r.promo_code_id).filter((id): id is string => Boolean(id));
      if (promoIds.length > 0) {
        getPromoCodeTextsByIds(promoIds).then((map) => {
          if (isMountedRef.current) setPromoCodeTextById((prev) => ({ ...prev, ...map }));
        });
      }
      // No bloquea la carga: si falla, simplemente no se muestran las marcas.
      supabase
        .from('payment_history')
        .select('subscription_id, is_renewal, created_at')
        .eq('status', 'approved')
        .gte('created_at', recentApprovalSinceISO())
        .like('notes', `%"source":"${APPROVE_PAYMENT_NOTES_SOURCE}"%`)
        .order('created_at', { ascending: false })
        .then(({ data: approvalsData, error: approvalsError }) => {
          if (approvalsError) {
            console.warn('[useSubscriptionsAdminData] Error cargando aprobaciones recientes:', approvalsError);
            return;
          }
          const approvalMap: Record<string, RecentApproval> = {};
          (approvalsData || []).forEach((row) => {
            // Ordenado de más nueva a más vieja: queda la última aprobación.
            if (!row.subscription_id || approvalMap[row.subscription_id]) return;
            approvalMap[row.subscription_id] = { kind: row.is_renewal ? 'renewed' : 'approved', at: row.created_at };
          });
          if (isMountedRef.current) setRecentApprovalBySubId(approvalMap);
        });

      const subIds = mapped.map((r) => r.id);
      if (subIds.length > 0) {
        const { data: credsData, error: credsError } = await supabase.rpc(
          'get_subscriptions_credentials_batch',
          { _subscription_ids: subIds }
        );
        if (!credsError && credsData) {
          const emailMap: Record<string, string> = {};
          (credsData as { id: string; credential_email: string | null }[]).forEach((row) => {
            if (row.id && row.credential_email) emailMap[row.id] = row.credential_email;
          });
          if (isMountedRef.current) setDecryptedEmailBySubId(emailMap);
        } else if (credsError) {
          console.error('[useSubscriptionsAdminData] Error descifrando credenciales para búsqueda:', credsError);
        }

        // Credenciales de combo (una por servicio incluido), para que buscar
        // por el correo real de un servicio de un combo también lo encuentre.
        // credential_email está cifrado igual que en subscriptions, así que
        // hace falta la RPC de desencriptado en batch, no un select directo.
        const { data: comboCredsData, error: comboCredsError } = await supabase.rpc(
          'get_combo_items_credentials_batch',
          { _subscription_ids: subIds }
        );
        if (!comboCredsError && comboCredsData) {
          const accessBySubId: typeof comboAccessBySubId = {};
          comboCredsData.forEach((item) => {
            if (!item.subscription_id) return;
            const access = accessBySubId[item.subscription_id] ??= { emails: [], available: 0 };
            const email = item.credential_email?.trim();
            if (email) access.emails.push(email);
            if (email || item.credential_password) access.available += 1;
          });
          if (isMountedRef.current) setComboAccessBySubId(accessBySubId);
        } else if (comboCredsError) {
          console.error('[useSubscriptionsAdminData] Error descifrando credenciales de combo:', comboCredsError);
        }
      }
    } catch (err: any) {
      const message = err?.message || 'Error cargando suscripciones';
      console.error('[useSubscriptionsAdminData] fetch error', err);
      setFetchError(message);
      toast.error(message);
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [onRowsLoaded, checkAndExpireOverdue]);

  const fetchProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('user_id, display_name, email, phone, profile_phone')
      .eq('user_id', userId)
      .single();

    if (error) {
      console.warn('[useSubscriptionsAdminData] Error fetching profile for realtime update:', error);
      return null;
    }

    return data as ProfileInfo & { user_id: string };
  };

  useEffect(() => {
    isMountedRef.current = true;
    fetchServices();
    fetchAll();
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      checkAndExpireOverdue(rowsRef.current);
    }, EXPIRY_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [checkAndExpireOverdue]);

  useEffect(() => {
    const channel = supabase.channel('admin-subscriptions-realtime');

    const handleSubscriptionChange = async (payload: any) => {
      const { eventType, new: newRow, old: oldRow } = payload;

      // Un mismo canal tiene varias escuchas (subscriptions, orders,
      // payment_history...). Si un evento de OTRA tabla llega hasta acá, el
      // mapeo lo convierte en una "suscripción fantasma" (sin servicio, sin
      // fecha, con el status de esa otra tabla) que solo desaparece al
      // recargar. Confirmamos siempre la tabla real del evento.
      if (payload?.table && payload.table !== 'subscriptions') {
        handlePaymentHistoryChange();
        return;
      }

      if (eventType === 'INSERT' && newRow) {
        // Segunda red de seguridad: una suscripción real siempre trae id y
        // service_name. Si falta alguno, el payload no es una suscripción.
        if (!newRow.id || !newRow.service_name) return;
        const profile = newRow.user_id ? await fetchProfile(newRow.user_id) : null;
        const row = mapSubscriptionRow(newRow, profile);
        if (isMountedRef.current) {
          setRows((prev) => [row, ...prev]);
          highlightRow(row.id);
        }
        if (row.promo_code_id) {
          getPromoCodeTextsByIds([row.promo_code_id]).then((map) => {
            if (isMountedRef.current) setPromoCodeTextById((prev) => ({ ...prev, ...map }));
          });
        }
        return;
      }

      if (eventType === 'UPDATE' && newRow) {
        if (!newRow.id || !newRow.service_name) return;
        const profile = newRow.user_id ? await fetchProfile(newRow.user_id) : null;
        const row = mapSubscriptionRow(newRow, profile);
        if (isMountedRef.current) {
          setRows((prev) => {
            const hasExisting = prev.some((item) => item.id === row.id);
            if (hasExisting) {
              return prev.map((item) => (item.id === row.id ? row : item));
            }
            return [row, ...prev];
          });
          highlightRow(row.id);
        }
        if (row.promo_code_id) {
          getPromoCodeTextsByIds([row.promo_code_id]).then((map) => {
            if (isMountedRef.current) setPromoCodeTextById((prev) => ({ ...prev, ...map }));
          });
        }
        return;
      }

      if (eventType === 'DELETE' && oldRow) {
        if (isMountedRef.current) {
          setRows((prev) => prev.filter((item) => item.id !== oldRow.id));
        }
        return;
      }

      if (isMountedRef.current) {
        fetchAll();
      }
    };

    const handleProfileChange = async (payload: any) => {
      if (payload?.table && payload.table !== 'profiles') return;
      const profile = payload.new;
      if (!profile?.user_id) return;
      profileCacheRef.current.set(profile.user_id, {
        display_name: profile.display_name,
        email: profile.email,
        phone: profile.phone,
        profile_phone: profile.profile_phone,
      });

      if (!isMountedRef.current) return;
      setRows((prev) => {
        const updatedIds: string[] = [];
        const next = prev.map((item) => {
          if (item.user_id !== profile.user_id) return item;
          updatedIds.push(item.id);
          return {
            ...item,
            phone: profile.phone ?? profile.profile_phone ?? item.phone,
            profile_phone: profile.profile_phone ?? profile.phone ?? item.profile_phone,
            client_label: getProfileLabel(profile, item),
          };
        });

        updatedIds.forEach(highlightRow);
        return next;
      });

    };

    const handlePaymentHistoryChange = () => {
      if (!isMountedRef.current) return;
      // Una compra puede insertar varias filas de payment_history (una por
      // suscripción/pedido). Sin debounce, una ráfaga de compras seguidas
      // dispara un fetchAll() completo (pesado: descifra credenciales de
      // todas las suscripciones) por cada fila, apilando decenas de fetches.
      if (paymentHistoryDebounceRef.current) clearTimeout(paymentHistoryDebounceRef.current);
      paymentHistoryDebounceRef.current = setTimeout(() => {
        if (isMountedRef.current) fetchAll();
      }, 800);
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, handleProfileChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_history' }, handlePaymentHistoryChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, handlePaymentHistoryChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'combo_subscription_items' }, handlePaymentHistoryChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, handlePaymentHistoryChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'providers' }, handlePaymentHistoryChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'combo_items' }, handlePaymentHistoryChange)
      .subscribe();

    return () => {
      Object.values(highlightTimerRef.current).forEach(clearTimeout);
      if (paymentHistoryDebounceRef.current) clearTimeout(paymentHistoryDebounceRef.current);
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  return {
    rows,
    setRows,
    highlightedRows,
    loading,
    fetchError,
    services,
    providerCosts,
    providerAccounts,
    resellerPrices,
    comboItems,
    comboCosts,
    latestSaleMargins,
    decryptedEmailBySubId,
    comboAccessBySubId,
    promoCodeTextById,
    recentApprovalBySubId,
    fetchAll,
  };
}
