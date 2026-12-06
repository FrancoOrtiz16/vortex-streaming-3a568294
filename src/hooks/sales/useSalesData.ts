import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { getPromoCodeTextsByIds } from '@/lib/promoCodes';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { fetchComboSubscriptionCosts } from '@/lib/subscriptionComboCosts';
import { APPROVED_SALES_STATUSES, type ComboCostsBySubscription } from '../../../supabase/functions/_shared/profitCore';

export interface SalesSubscription {
  id: string;
  user_id: string;
  service_name: string;
  status: string;
  created_at: string;
  proxima_fecha?: string;
  service_id?: string | null;
  discount_percentage?: number | null;
  promo_code_id?: string | null;
  /** Precio realmente cobrado, congelado al momento de la venta (código
   * promocional, crédito acumulado, o precio manual del admin). Antes esta
   * pantalla no lo leía y recalculaba el ingreso contra el precio de
   * catálogo/reseller vigente HOY, sobreestimando ventas con descuento o
   * con un precio manual distinto al de catálogo — ver
   * calculateSubscriptionProfit() en subscriptionCostUtils.ts, que sí lo
   * prioriza (misma fuente que usa AdminSubscriptionsNew). */
  custom_price?: number | null;
  /** Prueba gratuita creada manualmente desde el admin: la consulta de
   * abajo ya la excluye (`.eq('is_trial', false)`), así que en la práctica
   * ninguna fila con is_trial=true llega hasta acá — el campo se mantiene
   * solo para que el handler de Realtime pueda filtrarla también cuando
   * llega por un evento en vivo en vez de por el fetch inicial. */
  is_trial?: boolean | null;
}

export interface ServicePrice {
  [key: string]: number;
}

// Criterio de "venta aprobada" compartido con la Edge Function profit-api.
export { isApprovedSalesStatus } from '../../../supabase/functions/_shared/profitCore';

export interface ProviderCost {
  id: string;
  service_name: string;
  cost_per_account?: number | null;
  cost_per_profile?: number | null;
  profiles_per_account?: number | null;
  is_active: boolean;
  tipo?: string | null;
  service_id?: string | null;
  linked_subscription_id?: string | null;
  account_email?: string | null;
}

export function useSalesData() {
  const [subscriptions, setSubscriptions] = useState<SalesSubscription[]>([]);
  const [servicePrices, setServicePrices] = useState<ServicePrice>({});
  const [servicePricesById, setServicePricesById] = useState<Record<string, number>>({});
  const [profileMap, setProfileMap] = useState<Map<string, string>>(new Map());
  const [providerCosts, setProviderCosts] = useState<ProviderCost[]>([]);
  const [providerAccounts, setProviderAccounts] = useState<Array<{ service_name: string; credential_email: string | null }>>([]);
  const [decryptedEmailById, setDecryptedEmailById] = useState<Record<string, string>>({});
  const [serviceNameById, setServiceNameById] = useState<Record<string, string>>({});
  const [comboCosts, setComboCosts] = useState<ComboCostsBySubscription>({});
  const [comboItems, setComboItems] = useState<Array<{ combo_service_id: string; included_service_id: string }>>([]);
  const [resellerPriceMap, setResellerPriceMap] = useState<Record<string, number>>({});
  const [promoCodeTextById, setPromoCodeTextById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState('synced');

  const isMountedRef = useRef(true);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markUpdated = useCallback(() => {
    setSyncStatus('updated');
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }
    syncTimeoutRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setSyncStatus('synced');
      }
      syncTimeoutRef.current = null;
    }, 1200);
  }, []);

  const fetchSubscriptionsAndPrices = useCallback(async () => {
    try {
      setSyncStatus('syncing');
      const timeoutId = setTimeout(() => {
        if (isMountedRef.current) {
          setLoading(false);
          setSyncStatus('synced');
        }
      }, 8000);

      const [
        { data: subsData, error: subsError },
        { data: servicesData, error: servicesError },
        { data: costsData, error: costsError },
        { data: profilesData, error: profilesError },
        { data: accountsData, error: accountsError },
        { data: resellerPricesData, error: resellerPricesError },
        { data: comboItemsData, error: comboItemsError },
      ] = await Promise.all([
        // Las pruebas gratuitas (is_trial=true) no son ventas reales todavía
        // — no deben sumar a "Ventas recientes"/ingresos hasta que se
        // renueven pagas (ver approvePayment en orderService.ts, que limpia
        // is_trial al aprobar esa renovación).
        supabase.from('subscriptions').select('id, user_id, service_name, status, next_renewal, created_at, service_id, discount_percentage, promo_code_id, custom_price, is_trial').in('status', [...APPROVED_SALES_STATUSES]).eq('is_trial', false).order('created_at', { ascending: false }),
        supabase.from('services').select('id, name, price'),
        supabase.from('provider_costs').select('id, service_name, cost_per_account, cost_per_profile, profiles_per_account, tipo, is_active, service_id, linked_subscription_id, account_email, inventory_profile_id, provider_account_id'),
        supabase.from('profiles').select('user_id, display_name, email'),
        supabase.rpc('get_provider_accounts_decrypted'),
        supabase.from('reseller_prices').select('reseller_id, service_id, custom_price'),
        supabase.from('combo_items').select('combo_service_id, included_service_id'),
      ]);

      if (subsError) throw subsError;
      if (servicesError) throw servicesError;
      if (costsError) throw costsError;
      if (profilesError) throw profilesError;
      if (accountsError) throw accountsError;
      if (resellerPricesError) throw resellerPricesError;
      if (comboItemsError) throw comboItemsError;

      const costsBySubscription = await fetchComboSubscriptionCosts((subsData ?? []).map((sub) => sub.id));
      if (isMountedRef.current) {
        clearTimeout(timeoutId);
        setComboCosts(costsBySubscription);

        type SubscriptionRow = {
          id: string;
          user_id: string;
          service_name: string;
          status: string;
          created_at: string;
          next_renewal?: string;
          service_id?: string | null;
          discount_percentage?: number | null;
          promo_code_id?: string | null;
          custom_price?: number | null;
          is_trial?: boolean | null;
        };

        const mapped = (subsData as unknown as SubscriptionRow[] | null)?.map((s) => ({
          id: s.id,
          user_id: s.user_id,
          service_name: s.service_name,
          status: s.status,
          is_trial: s.is_trial ?? false,
          created_at: s.created_at,
          proxima_fecha: s.next_renewal,
          service_id: s.service_id,
          discount_percentage: s.discount_percentage ?? null,
          promo_code_id: s.promo_code_id ?? null,
          custom_price: s.custom_price ?? null,
        })) || [];
        setSubscriptions(mapped);

        const promoIds = mapped.map((s) => s.promo_code_id).filter((id): id is string => Boolean(id));
        if (promoIds.length > 0) {
          getPromoCodeTextsByIds(promoIds).then((map) => {
            if (isMountedRef.current) setPromoCodeTextById((prev) => ({ ...prev, ...map }));
          });
        }

        const subscriptionIds = mapped.map((s) => s.id).filter(Boolean);
        if (subscriptionIds.length > 0) {
          const { data: credsData, error: credsError } = await supabase.rpc(
            'get_subscriptions_credentials_batch',
            { _subscription_ids: subscriptionIds },
          );
          if (!credsError && credsData) {
            const emailMap: Record<string, string> = {};
            (credsData as any[]).forEach((row) => {
              if (row?.id && row?.credential_email) {
                emailMap[row.id] = String(row.credential_email).trim().toLowerCase();
              }
            });
            setDecryptedEmailById(emailMap);
          } else if (credsError) {
            console.error('[useSalesData] Error descifrando correos en batch:', credsError);
          }
        }

        const pMap = new Map<string, string>();
        ((profilesData as any[]) || []).forEach((p: any) => {
          if (p.user_id) {
            pMap.set(p.user_id, p.display_name || p.email || p.user_id.slice(0, 8).toUpperCase());
          }
        });
        setProfileMap(pMap);
        setProviderCosts((costsData as unknown as ProviderCost[] | null) || []);
        setProviderAccounts((accountsData as unknown as Array<{ service_name: string; credential_email: string | null }> | null) || []);

        const prices: ServicePrice = {};
        type ServiceRow = { name: string; price: number };
        ((servicesData as unknown as ServiceRow[] | null) || []).forEach((s) => {
          if (!s) return;
          prices[s.name.toLowerCase()] = s.price;
        });

        const pricesById: Record<string, number> = {};
        const namesById: Record<string, string> = {};
        type ServiceRowWithId = { id: string; name: string; price: number };
        ((servicesData as unknown as ServiceRowWithId[] | null) || []).forEach((s) => {
          if (!s?.id) return;
          pricesById[s.id] = s.price;
          namesById[s.id] = s.name;
        });
        setServicePricesById(pricesById);
        setServiceNameById(namesById);
        setComboItems((comboItemsData as unknown as Array<{ combo_service_id: string; included_service_id: string }> | null) || []);

        const resellerMap: Record<string, number> = {};
        type ResellerPriceRow = { reseller_id: string; service_id: string; custom_price: number | null };
        ((resellerPricesData as unknown as ResellerPriceRow[] | null) || []).forEach((rp) => {
          if (rp.reseller_id && rp.service_id && rp.custom_price !== null && rp.custom_price !== undefined) {
            resellerMap[`${rp.reseller_id}::${rp.service_id}`] = Number(rp.custom_price);
          }
        });
        setResellerPriceMap(resellerMap);

        setServicePrices(prices);

        setSyncStatus('synced');
        setLoading(false);
      }
    } catch (err) {
      console.error('[useSalesData] Fetch error:', err);
      if (isMountedRef.current) {
        toast.error('Error cargando métricas');
        setSyncStatus('error');
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchSubscriptionsAndPrices();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchSubscriptionsAndPrices]);

  useRealtimeRefresh(
    'admin-sales',
    ['subscriptions', 'payment_history', 'provider_costs', 'combo_subscription_items', 'services', 'profiles', 'gaming_topup_orders'],
    () => {
      void fetchSubscriptionsAndPrices();
    },
  );

  return {
    subscriptions,
    setSubscriptions,
    servicePrices,
    servicePricesById,
    profileMap,
    providerCosts,
    providerAccounts,
    decryptedEmailById,
    serviceNameById,
    comboItems,
    comboCosts,
    resellerPriceMap,
    promoCodeTextById,
    loading,
    syncStatus,
    markUpdated,
    fetchSubscriptionsAndPrices,
    isMountedRef,
  };
}
