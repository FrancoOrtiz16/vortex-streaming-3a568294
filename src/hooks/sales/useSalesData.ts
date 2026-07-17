import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export interface SalesSubscription {
  id: string;
  user_id: string;
  service_name: string;
  status: string;
  created_at: string;
  proxima_fecha?: string;
}

export interface ServicePrice {
  [key: string]: number;
}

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
}

export function useSalesData() {
  const [subscriptions, setSubscriptions] = useState<SalesSubscription[]>([]);
  const [servicePrices, setServicePrices] = useState<ServicePrice>({});
  const [profileMap, setProfileMap] = useState<Map<string, string>>(new Map());
  const [providerCosts, setProviderCosts] = useState<ProviderCost[]>([]);
  const [providerAccounts, setProviderAccounts] = useState<Array<{ service_name: string; credential_email: string | null }>>([]);
  const [decryptedEmailById, setDecryptedEmailById] = useState<Record<string, string>>({});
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
      ] = await Promise.all([
        supabase.from('subscriptions' as any).select('id, user_id, service_name, status, next_renewal, created_at').order('created_at', { ascending: false }),
        supabase.from('services' as any).select('name, price'),
        supabase.from('provider_costs' as any).select('id, service_name, cost_per_account, cost_per_profile, profiles_per_account, tipo, is_active, service_id, linked_subscription_id'),
        supabase.from('profiles' as any).select('user_id, display_name, email'),
        supabase.from('provider_accounts' as any).select('service_name, credential_email'),
      ]);

      if (subsError) throw subsError;
      if (servicesError) throw servicesError;
      if (costsError) throw costsError;
      if (profilesError) throw profilesError;
      if (accountsError) throw accountsError;

      if (isMountedRef.current) {
        clearTimeout(timeoutId);

        type SubscriptionRow = {
          id: string;
          user_id: string;
          service_name: string;
          status: string;
          created_at: string;
          next_renewal?: string;
        };

        const mapped = (subsData as unknown as SubscriptionRow[] | null)?.map((s) => ({
          id: s.id,
          user_id: s.user_id,
          service_name: s.service_name,
          status: s.status,
          created_at: s.created_at,
          proxima_fecha: s.next_renewal,
        })) || [];
        setSubscriptions(mapped);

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

  return {
    subscriptions,
    setSubscriptions,
    servicePrices,
    profileMap,
    providerCosts,
    providerAccounts,
    decryptedEmailById,
    loading,
    syncStatus,
    markUpdated,
    fetchSubscriptionsAndPrices,
    isMountedRef,
  };
}
