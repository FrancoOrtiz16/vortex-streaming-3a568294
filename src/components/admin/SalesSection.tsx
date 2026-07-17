import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { DollarSign, Clock, TrendingUp, Package } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useSalesData } from '@/hooks/sales/useSalesData';
import { useMonthlyMetrics } from '@/hooks/sales/useMonthlyMetrics';
import { useWeeklyTrend } from '@/hooks/sales/useWeeklyTrend';
import { SalesKpiBento } from './sales/SalesKpiBento';
import type { SalesSubscription, ServicePrice, ProviderCost } from '@/hooks/sales/useSalesData';
import { getProviderCost as getProviderCostUtil, buildActiveSubscriptionCountByEmail } from '@/lib/sales/salesCostUtils';
import {
  ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

export function SalesSection() {
  const salesData = useSalesData();
  const monthlyMetrics = useMonthlyMetrics();
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const AnimatedCard: any = isMobile ? 'div' : motion.div;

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

  const monthlyRevenue = useMemo(() => {
    return salesData.subscriptions
      .filter((sub) => new Date(sub.created_at) >= thisMonth)
      .reduce((sum, sub) => {
        const price = salesData.servicePrices[sub.service_name.toLowerCase()] || 0;
        return sum + price;
      }, 0);
  }, [salesData.subscriptions, salesData.servicePrices, thisMonth]);

  const monthlyCosts = useMemo(() => {
    return salesData.providerCosts
      .filter((c) => c.is_active)
      .reduce((sum, c) => sum + (c.cost_per_account ?? 0), 0);
  }, [salesData.providerCosts]);

  const monthlyProfit = useMemo(() => {
    return monthlyRevenue - monthlyCosts;
  }, [monthlyRevenue, monthlyCosts]);

  const marginPercentage = useMemo(() => {
    if (monthlyRevenue === 0) return 0;
    return (monthlyProfit / monthlyRevenue) * 100;
  }, [monthlyProfit, monthlyRevenue]);

  // totalProviderCost is managed via state and updated by recomputeTotals

  const pendingCount = useMemo(() => {
    return salesData.subscriptions.filter(
      (sub) => sub.status === 'pending_approval' || sub.status === 'pending'
    ).length;
  }, [salesData.subscriptions]);

  const top3Services = useMemo(() => {
    if (salesData.subscriptions.length === 0) return [];
    const map: Record<string, { 
      count: number; revenue: number; profit: number 
    }> = {};
    
    salesData.subscriptions.forEach((sub) => {
      const price = salesData.servicePrices[sub.service_name.toLowerCase()] || 0;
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

      <SalesKpiBento
        totalRevenue={monthlyMetrics.totalRevenue}
        totalProviderCost={monthlyMetrics.totalProviderCost}
        realProfit={monthlyMetrics.realProfit}
        margin={monthlyMetrics.margin}
        periodMetrics={monthlyMetrics.periodMetrics}
        loadingRealSales={monthlyMetrics.loadingRealSales}
        selectedMonth={monthlyMetrics.selectedMonth}
        setSelectedMonth={monthlyMetrics.setSelectedMonth}
        monthOptions={monthlyMetrics.monthOptions}
        top3Services={top3Services}
      />

      {/* Formula display */}
      <div className="mt-3 sm:mt-4 text-xs text-muted-foreground px-1 sm:px-2">
        Ganancia = Ingresos (${monthlyRevenue.toFixed(2)}) - Costos proveedor ($
        {monthlyCosts.toFixed(2)})
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr] mt-3 sm:mt-4">
        <AnimatedCard
          {...(isMobile ? {} : {
            initial: { opacity: 0, y: 20 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.25, delay: 0.4 },
          })}
          className="admin-card p-3 sm:p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Tendencia — última semana</h3>
          <div className="h-[200px] sm:h-[160px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weeklyTrend.weeklyChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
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
                    borderRadius: '8px',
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
                <Legend
                  wrapperStyle={{
                    fontSize: '11px',
                    color: 'rgba(255,255,255,0.4)',
                    width: '100%',
                    paddingTop: '6px',
                  }}
                  iconSize={8}
                  formatter={(value) => 
                    value === 'ventas' ? 'Ingresos' 
                    : value === 'costos' ? 'Costos' 
                    : 'Ganancia real'
                  }
                />
                <Bar dataKey="ventas" fill="#1a6fff" opacity={0.8} radius={[3,3,0,0]} maxBarSize={32} />
                <Bar dataKey="costos" fill="#ef4444" opacity={0.6} radius={[3,3,0,0]} maxBarSize={32} />
                <Line
                  type="monotone"
                  dataKey="ganancia"
                  stroke="#22c55e"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  strokeDasharray="4 2"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex gap-4 text-[11px]">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: '#1a6fff' }} />
              <span className="text-muted-foreground">Ingresos</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: 'rgba(236, 18, 18, 0.4)' }} />
              <span className="text-muted-foreground">Costos</span>
            </div>
          </div>
        </AnimatedCard>

        <AnimatedCard
          {...(isMobile ? {} : {
            initial: { opacity: 0, y: 20 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.25, delay: 0.5 },
          })}
          className="admin-card p-3 sm:p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Suscripciones recientes</h3>
          <div className="overflow-x-auto">
            <table className="min-w-[420px] sm:min-w-full border-separate border-spacing-0">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Servicio
                  </th>
                  <th className="text-left px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Usuario
                  </th>
                  <th className="text-right px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Precio
                  </th>
                  <th className="hidden sm:table-cell text-left px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Fecha
                  </th>
                  <th className="text-center px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Estado
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentSubscriptions.map((subscription) => {
                  const price = salesData.servicePrices[subscription.service_name.toLowerCase()] || 0;
                  const clientName = salesData.profileMap.get(subscription.user_id)
                    || subscription.user_id.slice(0, 8).toUpperCase();
                  const statusLabel =
                    subscription.status === 'pending_approval' ? 'Pendiente' : subscription.status;
                  const statusClass =
                    subscription.status === 'active'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : subscription.status === 'pending' || subscription.status === 'pending_approval'
                        ? 'bg-amber-500/10 text-amber-300'
                        : 'bg-white/5 text-muted-foreground';

                  return (
                    <tr key={subscription.id} className="border-b border-white/5 last:border-0">
                      <td className="px-2 sm:px-3 py-3 text-sm text-foreground max-w-[140px] break-words">{subscription.service_name}</td>
                      <td className="px-2 sm:px-3 py-3 text-sm text-muted-foreground max-w-[140px] break-words">{clientName}</td>
                      <td className="px-2 sm:px-3 py-3 text-right font-semibold text-[#1a6fff] whitespace-nowrap">${price.toFixed(2)}</td>
                      <td className="hidden sm:table-cell px-3 py-3 text-sm text-muted-foreground whitespace-nowrap">
                        {new Date(subscription.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-2 sm:px-3 py-3 text-center">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${statusClass}`}>
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AnimatedCard>
      </div>
    </div>
  );
}
