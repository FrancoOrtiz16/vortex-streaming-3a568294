import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';

export interface AdminPendingCounts {
  paymentsToApprove: number;
  subscriptionsDueSoon: number;
  gamingOrdersPending: number;
  pendingReviews: number;
  inactiveProviderCosts: number;
  abandonedCarts: number;
  providerSubmissionsPending: number;
  loading: boolean;
}

const EMPTY_COUNTS: Omit<AdminPendingCounts, 'loading'> = {
  paymentsToApprove: 0,
  subscriptionsDueSoon: 0,
  gamingOrdersPending: 0,
  pendingReviews: 0,
  inactiveProviderCosts: 0,
  abandonedCarts: 0,
  providerSubmissionsPending: 0,
};

// Store módulo-level compartido (mismo patrón que cartStore.ts): AdminAccess,
// AdminSidebar y AdminBottomNav montan este hook al mismo tiempo en cada
// página del panel — antes cada uno traía sus propios datos y abría su
// propio canal de Realtime escuchando las mismas 5 tablas, triplicando el
// fetch inicial y los websockets. Ahora comparten un solo fetch y un solo
// canal, contado por referencia (se abre con el primer suscriptor y se
// cierra cuando se va el último).
let sharedCounts: AdminPendingCounts = { ...EMPTY_COUNTS, loading: true };
let sharedChannel: ReturnType<typeof supabase.channel> | null = null;
let subscriberCount = 0;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

async function fetchCounts() {
  try {
    const [
      { data: subsData, error: subsError },
      { count: reviewsCount, error: reviewsError },
      { count: gamingCount, error: gamingError },
      { count: inactiveCostsCount, error: costsError },
      { data: cartRows, error: cartError },
    ] = await Promise.all([
      supabase.from('subscriptions').select('status, next_renewal'),
      supabase.from('service_reviews').select('id', { count: 'exact', head: true }).eq('is_approved', false),
      supabase.from('gaming_topup_orders').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval'),
      supabase.from('provider_costs').select('id', { count: 'exact', head: true }).eq('is_active', false),
      supabase.from('abandoned_carts_view').select('converted'),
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

    // Envíos del portal de proveedores por aprobar. Va aparte y sin lanzar
    // error: la tabla no existe hasta que se corre su SQL, y eso no debe
    // dejar en cero el resto de los contadores.
    let providerSubmissionsPending = 0;
    try {
      const { count, error } = await supabase
        .from('provider_submissions' as never)
        .select('id', { count: 'exact', head: true })
        .eq('status' as never, 'pending' as never);
      if (!error) providerSubmissionsPending = count || 0;
    } catch {
      providerSubmissionsPending = 0;
    }

    const abandonedCarts = ((cartRows as unknown as Array<{ converted: boolean }> | null) || []).filter(
      (r) => !r.converted,
    ).length;

    sharedCounts = {
      paymentsToApprove,
      subscriptionsDueSoon,
      gamingOrdersPending: gamingCount || 0,
      pendingReviews: reviewsCount || 0,
      inactiveProviderCosts: inactiveCostsCount || 0,
      abandonedCarts,
      providerSubmissionsPending,
      loading: false,
    };
  } catch (err) {
    console.error('[useAdminPendingCounts] error:', err);
    sharedCounts = { ...EMPTY_COUNTS, loading: false };
  }
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  subscriberCount += 1;

  if (subscriberCount === 1) {
    sharedCounts = { ...EMPTY_COUNTS, loading: true };
    void fetchCounts();
    sharedChannel = supabase
      .channel('admin-pending-counts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_reviews' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_topup_orders' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cart_snapshots' }, fetchCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_submissions' }, fetchCounts)
      .subscribe();
  }

  return () => {
    listeners.delete(listener);
    subscriberCount -= 1;
    if (subscriberCount === 0 && sharedChannel) {
      supabase.removeChannel(sharedChannel);
      sharedChannel = null;
    }
  };
}

function getSnapshot() {
  return sharedCounts;
}

const disabledCounts = { ...EMPTY_COUNTS, loading: false };
const getDisabledCounts = () => disabledCounts;
const skipSubscribe = () => () => {};

export function useAdminPendingCounts(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : skipSubscribe, enabled ? getSnapshot : getDisabledCounts, getDisabledCounts);
}
