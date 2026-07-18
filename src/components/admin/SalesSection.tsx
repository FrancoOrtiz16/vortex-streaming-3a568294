import { useState, useEffect, useCallback, useMemo } from 'react';
import { DollarSign, Clock, TrendingUp, Package } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useSalesData } from '@/hooks/sales/useSalesData';
import { useMonthlyMetrics } from '@/hooks/sales/useMonthlyMetrics';
import { useWeeklyTrend } from '@/hooks/sales/useWeeklyTrend';
import { SalesKpiBento } from './sales/SalesKpiBento';
import { SalesTrendChart } from './sales/SalesTrendChart';
import { RecentSubscriptionsTable } from './sales/RecentSubscriptionsTable';
import type { SalesSubscription, ServicePrice, ProviderCost } from '@/hooks/sales/useSalesData';
import { getProviderCost as getProviderCostUtil, buildActiveSubscriptionCountByEmail } from '@/lib/sales/salesCostUtils';

export function SalesSection() {
  const salesData = useSalesData();
  const monthlyMetrics = useMonthlyMetrics();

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
    <div className="relative">
      <div
        className="pointer-events-none absolute inset-0 rounded-3xl"
        style={{
          background: 'radial-gradient(ellipse 700px 350px at 15% 0%, rgba(59,130,246,0.14), transparent 70%)',
        }}
      />
      <div className="relative">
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
          <SalesTrendChart data={weeklyTrend.weeklyChartData} />

          <RecentSubscriptionsTable
            subscriptions={recentSubscriptions}
            servicePrices={salesData.servicePrices}
            profileMap={salesData.profileMap}
          />
        </div>
      </div>
    </div>
  );
}
