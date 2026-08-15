import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';

export interface AdminPendingCounts {
  paymentsToApprove: number;
  subscriptionsDueSoon: number;
  gamingOrdersPending: number;
  pendingReviews: number;
  inactiveProviderCosts: number;
  abandonedCarts: number;
  loading: boolean;
}

const EMPTY_COUNTS: Omit<AdminPendingCounts, 'loading'> = {
  paymentsToApprove: 0,
  subscriptionsDueSoon: 0,
  gamingOrdersPending: 0,
  pendingReviews: 0,
  inactiveProviderCosts: 0,
  abandonedCarts: 0,
};

export function useAdminPendingCounts() {
  const [counts, setCounts] = useState<AdminPendingCounts>({ ...EMPTY_COUNTS, loading: true });
  const isMountedRef = useRef(true);

  const fetchCounts = useCallback(async () => {
    try {
      const [
        { data: subsData, error: subsError },
        { count: reviewsCount, error: reviewsError },
        { count: gamingCount, error: gamingError },
        { count: inactiveCostsCount, error: costsError },
        { data: cartRows, error: cartError },
      ] = await Promise.all([
        supabase.from('subscriptions' as any).select('status, next_renewal'),
        supabase.from('service_reviews' as any).select('id', { count: 'exact', head: true }).eq('is_approved', false),
        supabase.from('gaming_topup_orders' as any).select('id', { count: 'exact', head: true }).eq('status', 'pending_approval'),
        supabase.from('provider_costs' as any).select('id', { count: 'exact', head: true }).eq('is_active', false),
        supabase.from('abandoned_carts_view' as any).select('converted'),
      ]);

      if (subsError) throw subsError;
      if (reviewsError) throw reviewsError;
      if (gamingError) throw gamingError;
      if (costsError) throw costsError;
      if (cartError) throw cartError;

      const subs = (subsData as unknown as Array<{ status: string; next_renewal?: string | null }> | null) || [];
      const paymentsToApprove = subs.filter(
        (s) => s.status === 'pending_approval' || s.status === 'procesando_credenciales'
      ).length;
      const subscriptionsDueSoon = subs.filter((s) => {
        if (s.status !== 'active' && s.status !== 'confirmed') return false;
        if (!s.next_renewal) return false;
        const days = getDaysUntilExpiry(s.next_renewal);
        return days >= 0 && days <= 7;
      }).length;

      const abandonedCarts = ((cartRows as unknown as Array<{ converted: boolean }> | null) || []).filter(
        (r) => !r.converted,
      ).length;

      if (isMountedRef.current) {
        setCounts({
          paymentsToApprove,
          subscriptionsDueSoon,
          gamingOrdersPending: gamingCount || 0,
          pendingReviews: reviewsCount || 0,
          inactiveProviderCosts: inactiveCostsCount || 0,
          abandonedCarts,
          loading: false,
        });
      }
    } catch (err) {
      console.error('[useAdminPendingCounts] error:', err);
      if (isMountedRef.current) {
        setCounts({ ...EMPTY_COUNTS, loading: false });
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchCounts();

    const channel = supabase
      .channel('admin-pending-counts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_reviews' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_topup_orders' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cart_snapshots' }, fetchCounts)
      .subscribe();

    return () => {
      isMountedRef.current = false;
      supabase.removeChannel(channel);
    };
  }, [fetchCounts]);

  return counts;
}
