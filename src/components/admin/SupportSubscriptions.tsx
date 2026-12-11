import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { fetchSubscriptionRecentApprovals } from '@/lib/subscriptionRecentApprovals';
import type { ServiceRowData } from '@/types/serviceRowData';
import { groupSubscriptionRows, type SubscriptionFilter, type SubscriptionSort } from './subscriptionGroups';
import { SubscriptionKpiCards } from './SubscriptionKpiCards';
import { SubscriptionFiltersBar } from './SubscriptionFiltersBar';
import { SubscriptionPageHeading } from './SubscriptionPageHeading';
import { UserSubscriptionGroupComponent, type SubscriptionReminderContext } from './UserSubscriptionGroupComponent';
import { SupportSubscriptionDrawer } from './SupportSubscriptionDrawer';

export type SupportSubscriptionRow = ServiceRowData & { created_at: string; duration_days: number | null; owner_is_reseller: boolean };
interface Dashboard {
  counts: Record<SubscriptionFilter | 'active' | 'unique', number>;
  has_more: boolean;
  rows: SupportSubscriptionRow[];
}

const uuid = (value: string | null) => value && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? value : undefined;
function routeFilter(query: URLSearchParams): SubscriptionFilter | 'credentials' {
  if (query.get('filtro') === 'vence') return 'dueSoon';
  if (query.get('filtro') === 'pagos') return 'pending';
  switch (query.get('status')) {
    case 'pending_approval': return 'pending';
    case 'procesando_credenciales': return 'credentials';
    case 'esperando_reposicion': return 'waitingReplacement';
    case 'expired': return 'expired';
    case 'cancelled': return 'cancelled';
    default: return 'all';
  }
}
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleDateString('es-VE', { timeZone: 'UTC' }) : 'N/A';
const fetchReminder = async (id: string) => {
  const { data, error } = await supabase.rpc('support_subscription_reminder', { p_subscription_id: id });
  if (error || !data) throw error ?? new Error('Recordatorio no disponible');
  return data as unknown as SubscriptionReminderContext;
};

export function SupportSubscriptions({ userId, canReviewReceipts }: { userId: string; canReviewReceipts: boolean }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const initialSearch = params.get('q') ?? '';
  const initialFilter = routeFilter(params);
  const customer = uuid(params.get('customer'));
  const focus = uuid(params.get('focus'));
  const [search, setSearch] = useState(initialSearch);
  const [query, setQuery] = useState(initialSearch);
  const [filter, setFilter] = useState(initialFilter);
  const [sort, setSort] = useState<SubscriptionSort>('soon');
  const [scope, setScope] = useState<'all' | 'renewals'>('all');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<SupportSubscriptionRow | null>(null);

  useEffect(() => { setSearch(initialSearch); setPage(0); }, [initialSearch]);
  useEffect(() => { setFilter(initialFilter); setPage(0); }, [initialFilter, customer, focus]);
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(0); }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const dashboard = useQuery({
    queryKey: ['support', userId, 'queue', 'subscription-dashboard', query, filter, sort, scope, page, customer, focus],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('support_subscription_dashboard', {
        p_search: query, p_filter: filter, p_sort: sort, p_renewals: scope === 'renewals', p_offset: page * 40,
        p_customer: customer, p_id: focus,
      });
      if (error) throw error;
      return data as unknown as Dashboard;
    },
  });
  const subscriptionIds = useMemo(() => dashboard.data?.rows.map((row) => row.id) ?? [], [dashboard.data?.rows]);
  const approvals = useQuery({
    enabled: subscriptionIds.length > 0,
    queryKey: ['support', userId, 'queue', 'subscription-approvals', subscriptionIds],
    queryFn: () => fetchSubscriptionRecentApprovals(subscriptionIds),
    retry: false,
  });
  const groups = useMemo(() => groupSubscriptionRows(dashboard.data?.rows ?? [], sort, true), [dashboard.data?.rows, sort]);
  const counts = dashboard.data?.counts;
  const viewFilter = filter === 'credentials' ? 'pending' : filter;
  const changeFilter = (value: SubscriptionFilter) => { setFilter(value); setPage(0); };
  const edit = (row: ServiceRowData) => setSelected(dashboard.data?.rows.find((item) => item.id === row.id) ?? null);
  const goToReceipts = (id: string, pending: boolean) => navigate(`/admin-access/receipts?subscription=${encodeURIComponent(id)}${pending ? '' : '&status=approved'}`);

  return (
    <div className="space-y-4 sm:space-y-5 md:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SubscriptionPageHeading error={dashboard.isError ? 'No se pudieron cargar las suscripciones.' : null} />
        <button type="button" className="admin-btn" disabled={dashboard.isFetching} onClick={() => { void dashboard.refetch(); if (subscriptionIds.length) void approvals.refetch(); }}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Actualizar
        </button>
      </div>
      <SubscriptionKpiCards activeSubscriptionsCount={counts?.active ?? 0} pendingCount={counts?.pending ?? 0}
        dueSoonCount={counts?.dueSoon ?? 0} uniqueServicesCount={counts?.unique ?? 0} filter={viewFilter} onFilterChange={changeFilter} />
      <SubscriptionFiltersBar search={search} onSearchChange={setSearch} filter={viewFilter} onFilterChange={changeFilter}
        pendingRenewalScope={scope} onPendingRenewalScopeChange={(value) => { setScope(value); setPage(0); }}
        totalCount={counts?.all ?? 0} dueSoonCount={counts?.dueSoon ?? 0} pendingCount={counts?.pending ?? 0}
        expiredCount={counts?.expired ?? 0} cancelledCount={counts?.cancelled ?? 0} waitingReplacementCount={counts?.waitingReplacement ?? 0}
        onExpandAll={() => setOpen(Object.fromEntries(groups.map((group) => [group.user_id, true])))}
        onCollapseAll={() => setOpen(Object.fromEntries(groups.map((group) => [group.user_id, false])))}
        sortBy={sort} onSortChange={(value) => { setSort(value); setPage(0); }} />
      {(customer || focus) && <button className="admin-btn" type="button" onClick={() => setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('customer'); next.delete('focus');
        return next;
      })}>Ver todas las suscripciones</button>}
      <div className="space-y-2.5">
        {groups.map((group) => <UserSubscriptionGroupComponent key={group.user_id} group={group} isAdmin={false}
          isOpen={open[group.user_id] ?? Boolean(customer || focus || query)}
          onToggleExpand={(id) => setOpen((prev) => ({ ...prev, [id]: !(prev[id] ?? Boolean(customer || focus || query)) }))}
          formatDate={formatDate} onEditSubscription={edit} loadSupportReminder={fetchReminder}
          recentApprovalBySubId={approvals.data}
          openReceiptModal={canReviewReceipts ? (id) => { if (id) goToReceipts(id, dashboard.data?.rows.find((row) => row.id === id)?.status === 'pending_approval'); } : undefined}
          onApprovePayment={canReviewReceipts ? (id) => goToReceipts(id, true) : undefined} />)}
        {dashboard.isPending && <p role="status" className="support-table-message">Cargando suscripciones…</p>}
        {dashboard.isSuccess && !groups.length && <p className="support-table-message">No se encontraron suscripciones.</p>}
      </div>
      {(page > 0 || dashboard.data?.has_more) && <div className="admin-paginator">
        <span>Página {page + 1}</span><div className="support-actions">
          {page > 0 && <button className="admin-btn" type="button" onClick={() => setPage(page - 1)}>Anterior</button>}
          {dashboard.data?.has_more && <button className="admin-btn" type="button" onClick={() => setPage(page + 1)}>Siguiente</button>}
        </div>
      </div>}
      {selected && <SupportSubscriptionDrawer key={selected.id} subscription={selected} userId={userId} onClose={() => setSelected(null)} />}
    </div>
  );
}
