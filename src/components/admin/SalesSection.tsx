import { useEffect, useCallback, useMemo, useState } from 'react';
import { ChevronDown, Download, Loader2 } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useCurrency } from '@/context/CurrencyContext';
import { useSalesData } from '@/hooks/sales/useSalesData';
import { useMonthlyMetrics } from '@/hooks/sales/useMonthlyMetrics';
import { useWeeklyTrend } from '@/hooks/sales/useWeeklyTrend';
import { RecentSubscriptionsTable } from './sales/RecentSubscriptionsTable';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';
import { getProviderCost as getProviderCostUtil, buildActiveSubscriptionCountByEmail } from '@/lib/sales/salesCostUtils';
import { getSubscriptionValue as getSubscriptionValueUtil } from '@/lib/sales/salesRevenueUtils';
import { getServiceStyles } from '@/lib/serviceStyles';
import { exportSubscriptionsToExcel } from '@/lib/subscriptionExcelExport';

function getServiceInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function SalesSection() {
  const salesData = useSalesData();
  const { convertToVES } = useCurrency();
  const [exporting, setExporting] = useState(false);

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

  const activeProviderCostsCount = useMemo(
    () => salesData.providerCosts.filter((c) => c.is_active).length,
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
    const channel = supabase.channel('subscriptions-changes');

    const handleSubscriptionRealtime = (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      const newRecord = (payload as { new?: SalesSubscription }).new;
      const oldRecord = (payload as { old?: SalesSubscription }).old;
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

    const handleServicesRealtime = async () => {
      if (!salesData.isMountedRef.current) return;
      await salesData.fetchSubscriptionsAndPrices();
      salesData.markUpdated();
    };

    const handleProviderCostsRealtime = async () => {
      if (!salesData.isMountedRef.current) return;
      await salesData.fetchSubscriptionsAndPrices();
      await monthlyMetrics.refreshTopKpis();
      salesData.markUpdated();
    };

    const handlePaymentHistoryRealtime = () => {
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
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [salesData.fetchSubscriptionsAndPrices, salesData.markUpdated, monthlyMetrics.refreshTopKpis, weeklyTrend.fetchWeeklyTrend]);

  const top3Services = useMemo(() => {
    if (salesData.subscriptions.length === 0) return [];
    const map: Record<string, {
      count: number; revenue: number; profit: number
    }> = {};

    salesData.subscriptions.forEach((sub) => {
      const price = getSubscriptionValue(sub as any);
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
      .sort((a, b) => b[1].profit - a[1].profit)
      .slice(0, 3)
      .map(([name, data]) => ({ name, ...data }));
  }, [salesData.subscriptions, getSubscriptionValue, getProviderCost]);

  const recentSubscriptions = useMemo(() => {
    return [...salesData.subscriptions]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [salesData.subscriptions]);

  const costSharePercent = useMemo(() => {
    if (monthlyMetrics.periodMetrics.revenue <= 0) return 0;
    return Math.min(100, Math.max(0, (monthlyMetrics.periodMetrics.providerCost / monthlyMetrics.periodMetrics.revenue) * 100));
  }, [monthlyMetrics.periodMetrics]);

  const profitSharePercent = useMemo(() => {
    if (monthlyMetrics.periodMetrics.revenue <= 0) return 0;
    return Math.max(0, 100 - costSharePercent);
  }, [costSharePercent, monthlyMetrics.periodMetrics.revenue]);

  const revenueInBs = useMemo(
    () => convertToVES(monthlyMetrics.periodMetrics.revenue),
    [convertToVES, monthlyMetrics.periodMetrics.revenue]
  );

  const handleExportExcel = useCallback(async () => {
    setExporting(true);
    try {
      const rows = salesData.subscriptions.map((sub) => ({
        id: sub.id,
        client_label: salesData.profileMap.get(sub.user_id) || null,
        user_id: sub.user_id,
        service_name: sub.service_name,
        credential_email: salesData.decryptedEmailById[sub.id] || null,
        next_renewal: sub.proxima_fecha || null,
        created_at: sub.created_at,
        status: sub.status,
        price: getSubscriptionValue(sub as any),
      }));
      await exportSubscriptionsToExcel(rows, `ventas-${monthlyMetrics.selectedMonth}.xlsx`);
    } catch (err) {
      console.error('[SalesSection] Error exportando Excel:', err);
      toast.error('No se pudo generar el Excel');
    } finally {
      setExporting(false);
    }
  }, [salesData.subscriptions, salesData.profileMap, salesData.decryptedEmailById, getSubscriptionValue, monthlyMetrics.selectedMonth]);

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-4 sm:mb-6">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 mb-1">General</p>
          <h2 className="font-display font-bold text-2xl">Ventas</h2>
          <p className="text-sm text-muted-foreground mt-1">Ingresos, costos y margen del período.</p>
          <p className="text-[11px] text-muted-foreground/50 mt-2">
            Solo ventas nuevas del período. Las renovaciones se cuentan aparte.
          </p>
        </div>
        <div className="flex flex-col items-stretch sm:items-end gap-2 flex-shrink-0">
          <div className="relative">
            <select
              value={monthlyMetrics.selectedMonth}
              onChange={(e) => monthlyMetrics.setSelectedMonth(e.target.value)}
              className="appearance-none pl-3 pr-8 py-2 rounded-xl bg-[#101216] text-sm border border-white/[0.08] focus:border-primary focus:outline-none w-full sm:w-[180px]"
            >
              {monthlyMetrics.monthOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting}
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#101216] border border-white/[0.08] text-sm font-medium hover:bg-white/[0.06] disabled:opacity-60 w-full sm:w-[180px]"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Exportar Excel
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 sm:gap-0 sm:grid-cols-[1fr_20px_1fr_20px_1fr]">
          <div className="rounded-2xl border p-2.5 sm:p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #0f1f3a, #14284a)', borderColor: '#3B82F6' }}>
            <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.1em] sm:tracking-[0.2em] text-blue-200/80 leading-tight">Ingresos brutos</p>
            <p className="mt-2 sm:mt-3 text-lg sm:text-[28px] font-medium text-[#60A5FA] truncate">${monthlyMetrics.periodMetrics.revenue.toFixed(2)}</p>
            <p className="text-[10px] sm:text-[11px] text-blue-200/50 mt-1 truncate">
              {revenueInBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.
            </p>
          </div>
          <div className="hidden sm:flex items-center justify-center text-white/70 text-2xl">−</div>
          <div className="rounded-2xl border p-2.5 sm:p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #331013, #401518)', borderColor: '#EF4444' }}>
            <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.1em] sm:tracking-[0.2em] text-red-200/80 leading-tight">Costos proveedor</p>
            <p className="mt-2 sm:mt-3 text-lg sm:text-[28px] font-medium text-[#F87171] truncate">${monthlyMetrics.periodMetrics.providerCost.toFixed(2)}</p>
            <p className="text-[10px] sm:text-[11px] text-red-200/50 mt-1 truncate">{activeProviderCostsCount} servicios activos</p>
          </div>
          <div className="hidden sm:flex items-center justify-center text-white/70 text-2xl">=</div>
          <div className="rounded-2xl border p-2.5 sm:p-4 flex flex-col justify-center min-w-0" style={{ background: 'linear-gradient(135deg, #0f2a1a, #133620)', borderColor: '#22C55E' }}>
            <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.1em] sm:tracking-[0.2em] text-green-200/80 leading-tight">Ganancia real</p>
            <p className="mt-2 sm:mt-3 text-lg sm:text-[28px] font-medium text-[#4ADE80] truncate">${monthlyMetrics.periodMetrics.profit.toFixed(2)}</p>
            <p className="text-[10px] sm:text-[11px] text-emerald-300/70 mt-1 truncate">Margen {monthlyMetrics.periodMetrics.margin.toFixed(0)}%</p>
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
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr] mt-4">
        <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4 h-full flex flex-col">
          <h3 className="font-display font-semibold text-sm">Tendencia — última semana</h3>
          <p className="text-[11px] text-muted-foreground/60 mb-3 sm:mb-4">Ingresos contra costo de proveedor</p>
          <div className="flex-1 min-h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyTrend.weeklyChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barGap={4}>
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
                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  formatter={(value: number, name: string) => [
                    '$' + value.toFixed(2),
                    name === 'ventas' ? 'Ingresos'
                      : name === 'costos' ? 'Costos'
                      : 'Ganancia'
                  ]}
                />
                <Bar dataKey="ventas" fill="#3B82F6" radius={[4, 4, 0, 0]} maxBarSize={16} />
                <Bar dataKey="costos" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={16} />
                <Bar dataKey="ganancia" fill="#22C55E" radius={[4, 4, 0, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-[11px]">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#3B82F6]" />
              <span className="text-muted-foreground">Ingresos</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#EF4444]" />
              <span className="text-muted-foreground">Costos</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#22C55E]" />
              <span className="text-muted-foreground">Ganancia</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
          <h3 className="font-display font-semibold text-sm">Top 3 servicios</h3>
          <p className="text-[11px] text-muted-foreground/60 mb-3">Por ganancia del período</p>
          {top3Services.length === 0 ? (
            <p className="text-[13px] text-muted-foreground/60">Sin datos</p>
          ) : (
            <div className="space-y-2">
              {top3Services.map((svc, i) => {
                const style = getServiceStyles(svc.name);
                return (
                  <div key={svc.name} className="flex items-center gap-3 min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2 py-2">
                    <div className="w-6 h-6 rounded-full bg-[#8B5CF6] flex items-center justify-center text-[11px] font-semibold text-white flex-shrink-0">
                      {i + 1}
                    </div>
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[11px] font-semibold flex-shrink-0"
                      style={{ background: style.background, color: style.accent, border: `0.5px solid ${style.border}` }}
                    >
                      {getServiceInitials(svc.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12.5px] text-white font-medium truncate">{svc.name}</p>
                      <p className="text-[11px] text-muted-foreground/60 truncate">
                        {svc.count} venta{svc.count === 1 ? '' : 's'} · ${svc.revenue.toFixed(2)} facturado
                      </p>
                    </div>
                    <span className="text-[13px] text-emerald-400 font-semibold flex-shrink-0 whitespace-nowrap">${svc.profit.toFixed(2)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4">
        <RecentSubscriptionsTable
          subscriptions={recentSubscriptions}
          servicePrices={salesData.servicePrices}
          profileMap={salesData.profileMap}
          resellerPriceMap={salesData.resellerPriceMap}
          getProviderCost={getProviderCost}
        />
      </div>
    </div>
  );
}
