import { useEffect, useCallback, useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import { useSalesData } from '@/hooks/sales/useSalesData';
import { useMonthlyMetrics } from '@/hooks/sales/useMonthlyMetrics';
import { useWeeklyTrend } from '@/hooks/sales/useWeeklyTrend';
import { RecentSubscriptionsTable } from './sales/RecentSubscriptionsTable';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';
import { getProviderCost as getProviderCostUtil, buildActiveSubscriptionCountByEmail } from '@/lib/sales/salesCostUtils';
import { getSubscriptionValue as getSubscriptionValueUtil } from '@/lib/sales/salesRevenueUtils';

const SERVICE_AVATAR_PALETTE = [
  { bg: 'rgba(139,92,246,0.15)', text: '#E9D5FF' },
  { bg: 'rgba(59,130,246,0.15)', text: '#BFDBFE' },
  { bg: 'rgba(16,185,129,0.15)', text: '#A7F3D0' },
  { bg: 'rgba(239,68,68,0.15)', text: '#FECACA' },
  { bg: 'rgba(234,179,8,0.15)', text: '#FDE68A' },
];

function getServiceAvatarStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return SERVICE_AVATAR_PALETTE[Math.abs(hash) % SERVICE_AVATAR_PALETTE.length];
}

function getServiceInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function SalesSection() {
  const salesData = useSalesData();

  const now = useMemo(() => new Date(), []);
  const thisMonth = useMemo(() => new Date(now.getFullYear(), now.getMonth(), 1), [now]);

  const activeSubscriptionCountByEmail = useMemo(
    () => buildActiveSubscriptionCountByEmail(salesData.subscriptions, salesData.decryptedEmailById),
    [salesData.subscriptions, salesData.decryptedEmailById]
  );

  const getProviderCost = useCallback(
    (subscription: SalesSubscription & { service_id?: string | null }): number => getProviderCostUtil(
      subscription,
      salesData.providerCosts,
      salesData.providerAccounts,
      salesData.decryptedEmailById,
      activeSubscriptionCountByEmail,
    ),
    [salesData.providerCosts, salesData.providerAccounts, salesData.decryptedEmailById, activeSubscriptionCountByEmail]
  );

  const providerCostTotal = useMemo(
    () => salesData.providerCosts
      .filter((c) => c.is_active)
      .reduce((sum, c) => sum + (c.cost_per_account ?? 0), 0),
    [salesData.providerCosts]
  );

  const getSubscriptionValue = useCallback(
    (subscription: SalesSubscription & { service_id?: string | null }): number => getSubscriptionValueUtil(
      subscription,
      salesData.servicePricesById,
      salesData.servicePrices,
      salesData.resellerPriceMap,
    ),
    [salesData.servicePricesById, salesData.servicePrices, salesData.resellerPriceMap]
  );

  const monthlyMetrics = useMonthlyMetrics(salesData.subscriptions, getSubscriptionValue, providerCostTotal);
  const weeklyTrend = useWeeklyTrend(salesData.subscriptions, getProviderCost);

  useEffect(() => {
    console.debug('[SalesSection] Setting up Realtime channel');

    const channel = supabase.channel('subscriptions-changes');

    const handleSubscriptionRealtime = (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      const newRecord = (payload as { new?: SalesSubscription }).new;
      const oldRecord = (payload as { old?: SalesSubscription }).old;
      console.debug('[SalesSection] Realtime subscription event:', eventType, newRecord, oldRecord);
      if (!salesData.isMountedRef.current) return;

      salesData.setSubscriptions((prev) => {
        if (eventType === 'INSERT' && newRecord) {
          return [newRecord, ...prev];
        }
        if (eventType === 'UPDATE' && newRecord) {
          return prev.map((sub) => (sub.id === newRecord.id ? newRecord : sub));
        }
        if (eventType === 'DELETE' && oldRecord) {
          return prev.filter((sub) => sub.id !== oldRecord.id);
        }
        return prev;
      });

      salesData.markUpdated();
    };

    const handleServicesRealtime = async (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      console.debug('[SalesSection] Realtime services event:', eventType, payload);
      if (!salesData.isMountedRef.current) return;
      await salesData.fetchSubscriptionsAndPrices();
      salesData.markUpdated();
    };

    const handleProviderCostsRealtime = async (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      console.debug('[SalesSection] Realtime provider_costs event:', eventType, payload);
      if (!salesData.isMountedRef.current) return;
      await salesData.fetchSubscriptionsAndPrices();
      await monthlyMetrics.refreshTopKpis();
      salesData.markUpdated();
    };

    const handlePaymentHistoryRealtime = () => {
      console.debug('[SalesSection] Realtime payment_history event');
      if (!salesData.isMountedRef.current) return;
      void monthlyMetrics.refreshTopKpis();
      void weeklyTrend.fetchWeeklyTrend();
      salesData.markUpdated();
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, handleServicesRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, handleProviderCostsRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_history' }, handlePaymentHistoryRealtime)
      .subscribe((status) => {
        console.debug('[SalesSection] Realtime channel status:', status);
      });

    return () => {
      console.debug('[SalesSection] Cleaning up Realtime channel');
      supabase.removeChannel(channel);
    };
  }, [salesData.fetchSubscriptionsAndPrices, salesData.markUpdated, monthlyMetrics.refreshTopKpis, weeklyTrend.fetchWeeklyTrend]);

  // totalProviderCost is managed via state and updated by recomputeTotals

  const top3Services = useMemo(() => {
    if (salesData.subscriptions.length === 0) return [];
    const map: Record<string, { 
      count: number; revenue: number; profit: number 
    }> = {};
    
    salesData.subscriptions.forEach((sub) => {
      const price = (sub.service_id && salesData.servicePricesById[sub.service_id] !== undefined)
        ? salesData.servicePricesById[sub.service_id]
        : (salesData.servicePrices[sub.service_name.toLowerCase()] || 0);
      const cost = getProviderCost(sub as any);
      const profit = price - cost;
      
      if (!map[sub.service_name]) {
        map[sub.service_name] = { count: 0, revenue: 0, profit: 0 };
      }
      map[sub.service_name].count += 1;
      map[sub.service_name].revenue += price;
      map[sub.service_name].profit += profit;
    });
    
    return Object.entries(map)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 3)
      .map(([name, data]) => ({ name, ...data }));
  }, [salesData.subscriptions, salesData.servicePrices, getProviderCost]);

  const recentSubscriptions = useMemo(() => {
    return [...salesData.subscriptions]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [salesData.subscriptions]);

  const costSharePercent = useMemo(() => {
    if (monthlyMetrics.totalRevenue <= 0) return 0;
    return Math.min(100, Math.max(0, (monthlyMetrics.totalProviderCost / monthlyMetrics.totalRevenue) * 100));
  }, [monthlyMetrics.totalProviderCost, monthlyMetrics.totalRevenue]);

  const profitSharePercent = useMemo(() => {
    if (monthlyMetrics.totalRevenue <= 0) return 0;
    return Math.max(0, 100 - costSharePercent);
  }, [costSharePercent, monthlyMetrics.totalRevenue]);

  return (
    <div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 sm:mb-6">
          <div className="flex items-center gap-3">
            <TrendingUp className="w-5 h-5 text-primary" />
            <div>
              <h2 className="font-display font-bold text-xl">Ventas</h2>
              <p className="text-sm text-muted-foreground">Resumen del rendimiento y pedidos recientes</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <div
              className={`w-2 h-2 rounded-full ${
                salesData.syncStatus === 'synced'
                  ? 'bg-emerald-400'
                  : salesData.syncStatus === 'updated'
                    ? 'bg-primary'
                    : 'bg-destructive'
              }`}
            />
            <span className="text-muted-foreground">
              {salesData.syncStatus === 'synced' && 'En sincronización'}
              {salesData.syncStatus === 'updated' && 'Actualizado'}
              {salesData.syncStatus === 'error' && 'Error'}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_20px_1fr_20px_1fr] gap-0">
            <div className="rounded-2xl border p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #0f1f3a, #14284a)', borderColor: '#3B82F6' }}>
              <p className="text-[10px] uppercase tracking-[0.2em] text-blue-200/80 truncate">Ingresos brutos</p>
              <p className="mt-3 text-[28px] font-medium text-[#60A5FA] truncate">${monthlyMetrics.totalRevenue.toFixed(2)}</p>
            </div>
            <div className="flex items-center justify-center text-white/70 text-2xl">−</div>
            <div className="rounded-2xl border p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #331013, #401518)', borderColor: '#EF4444' }}>
              <p className="text-[10px] uppercase tracking-[0.2em] text-red-200/80 truncate">Costos proveedor</p>
              <p className="mt-3 text-[28px] font-medium text-[#F87171] truncate">${monthlyMetrics.totalProviderCost.toFixed(2)}</p>
            </div>
            <div className="flex items-center justify-center text-white/70 text-2xl">=</div>
            <div className="rounded-2xl border p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #0f2a1a, #133620)', borderColor: '#22C55E' }}>
              <p className="text-[10px] uppercase tracking-[0.2em] text-green-200/80 truncate">Ganancia real</p>
              <p className="mt-3 text-[28px] font-medium text-[#4ADE80] truncate">${monthlyMetrics.realProfit.toFixed(2)}</p>
            </div>
          </div>

          <div className="h-2 rounded-md overflow-hidden bg-white/[0.08] flex">
            <div
              className="h-full rounded-l-md"
              style={{ width: `${costSharePercent}%`, background: 'linear-gradient(90deg, #EF4444, #F87171)' }}
            />
            <div
              className="h-full rounded-r-md"
              style={{ width: `${profitSharePercent}%`, background: 'linear-gradient(90deg, #22C55E, #4ADE80)' }}
            />
          </div>

          <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <div className="min-w-0">
                <span className="kpi-label text-muted-foreground">Ventas reales del período</span>
                <p className="text-[11px] text-muted-foreground/70 mt-0.5 truncate">
                  Solo ventas nuevas (sin renovaciones)
                </p>
              </div>
              <select
                value={monthlyMetrics.selectedMonth}
                onChange={(e) => monthlyMetrics.setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-secondary text-xs border border-border focus:border-primary focus:outline-none flex-shrink-0"
              >
                {monthlyMetrics.monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            {monthlyMetrics.loadingRealSales ? (
              <p className="text-sm text-muted-foreground">Calculando...</p>
            ) : (
              <div className="grid gap-3">
                <div className="rounded-2xl bg-[#0F172A] p-4">
                  <div className="space-y-1">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-white/60 truncate">Ganancia real</p>
                    <p className="text-[30px] font-medium text-white truncate">${monthlyMetrics.periodMetrics.profit.toFixed(2)}</p>
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Margen</p>
                    <p className="text-[20px] font-medium text-white/75 truncate">{monthlyMetrics.periodMetrics.margin.toFixed(1)}%</p>
                  </div>
                  <div className="mt-4 border-t border-white/[0.08] pt-3 grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Ingresos brutos</p>
                      <p className="mt-1 text-[12px] text-white/70 truncate">${monthlyMetrics.periodMetrics.revenue.toFixed(2)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Costos proveedor</p>
                      <p className="mt-1 text-[12px] text-white/70 truncate">${monthlyMetrics.periodMetrics.providerCost.toFixed(2)}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground mb-3">Top 3 servicios</p>
            {top3Services.length === 0 ? (
              <p className="text-[13px] text-muted-foreground/60">Sin datos</p>
            ) : (
              <div className="space-y-2">
                {top3Services.map((svc, i) => {
                  const avatar = getServiceAvatarStyle(svc.name);
                  return (
                    <div key={svc.name} className="flex items-center gap-3 min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2 py-2">
                      <div className="w-7 h-7 rounded-full bg-[#8B5CF6] flex items-center justify-center text-[12px] font-semibold text-white flex-shrink-0">
                        {i + 1}
                      </div>
                      <div className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center text-[11px] font-medium flex-shrink-0" style={{ backgroundColor: avatar.bg, color: avatar.text }}>
                        {getServiceInitials(svc.name)}
                      </div>
                      <span className="text-[12px] text-white font-medium flex-1 min-w-0 truncate">{svc.name}</span>
                      <span className="text-[11px] text-muted-foreground/60 flex-shrink-0 whitespace-nowrap">{svc.count} ventas</span>
                      <span className="text-[11px] text-[#60A5FA] flex-shrink-0 whitespace-nowrap">${svc.revenue.toFixed(2)}</span>
                      <span className="text-[12px] text-emerald-400 font-medium flex-shrink-0 whitespace-nowrap">${svc.profit.toFixed(2)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr] mt-3 sm:mt-4">
          <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4 h-full flex flex-col">
            <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Tendencia — última semana</h3>
            <div className="flex-1 min-h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weeklyTrend.weeklyChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="incomeGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#60A5FA" />
                      <stop offset="100%" stopColor="#3B82F6" />
                    </linearGradient>
                    <linearGradient id="costGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F87171" />
                      <stop offset="100%" stopColor="#EF4444" />
                    </linearGradient>
                    <linearGradient id="profitGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4ADE80" />
                      <stop offset="100%" stopColor="#22C55E" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: '#07070f',
                      border: '0.5px solid rgba(255,255,255,0.1)',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                    labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
                    formatter={(value: number, name: string) => [
                      '$' + value.toFixed(2),
                      name === 'ventas' ? 'Ingresos'
                        : name === 'costos' ? 'Costos'
                        : 'Ganancia real'
                    ]}
                  />
                  <Bar dataKey="ventas" fill="url(#incomeGradient)" radius={[6, 6, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="costos" fill="url(#costGradient)" radius={[6, 6, 0, 0]} maxBarSize={28} />
                  <Line
                    type="monotone"
                    dataKey="ganancia"
                    stroke="#22C55E"
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 4 }}
                    strokeDasharray="4 2"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-[11px]">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#60A5FA]" />
                <span className="text-muted-foreground">Ingresos</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#F87171]" />
                <span className="text-muted-foreground">Costos</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#4ADE80]" />
                <span className="text-muted-foreground">Ganancia</span>
              </div>
            </div>
          </div>

          <RecentSubscriptionsTable
            subscriptions={recentSubscriptions}
            servicePrices={salesData.servicePrices}
            profileMap={salesData.profileMap}
            resellerPriceMap={salesData.resellerPriceMap}
          />
        </div>
      </div>
  );
}
