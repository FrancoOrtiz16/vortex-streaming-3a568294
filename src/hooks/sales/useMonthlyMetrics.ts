import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';

export interface MonthlyMetricsResult {
  revenue: number;
  providerCost: number;
  profit: number;
  margin: number;
}

export function useMonthlyMetrics(
  subscriptions: SalesSubscription[],
  getSubscriptionValue: (subscription: SalesSubscription & { service_id?: string | null }) => number,
  providerCostTotal: number,
) {
  const [totalRevenue, setTotalRevenue] = useState<number>(0);
  const [totalProviderCost, setTotalProviderCost] = useState<number>(0);
  const [realProfit, setRealProfit] = useState<number>(0);
  const [margin, setMargin] = useState<number>(0);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    const prevMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}`;
  });
  const [periodMetrics, setPeriodMetrics] = useState<MonthlyMetricsResult>({
    revenue: 0,
    providerCost: 0,
    profit: 0,
    margin: 0,
  });
  const [loadingRealSales, setLoadingRealSales] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const computeMonthlyMetrics = useCallback(async (monthKey: string): Promise<MonthlyMetricsResult> => {
    const [year, month] = monthKey.split('-').map(Number);
    const startDate = new Date(year, month - 1, 1).toISOString();
    const endDate = new Date(year, month, 1).toISOString();

    const { data: paymentsData, error: paymentsError } = await supabase
      .from('payment_history' as any)
      .select('amount, subscription_id')
      .eq('status', 'approved')
      .eq('is_renewal', false)
      .gte('created_at', startDate)
      .lt('created_at', endDate);

    if (paymentsError) throw paymentsError;

    const payments = (paymentsData as any[]) || [];
    const newSalesRevenue = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    const newSaleSubscriptionIds = new Set(payments.map((p) => p.subscription_id).filter(Boolean));
    const activeSubscriptionsValue = subscriptions.reduce((sum, sub) => {
      if (sub.status !== 'active' && sub.status !== 'confirmed') return sum;
      if (newSaleSubscriptionIds.has(sub.id)) return sum;
      return sum + getSubscriptionValue(sub as any);
    }, 0);

    const revenue = newSalesRevenue + activeSubscriptionsValue;
    const providerCost = providerCostTotal;
    const profit = revenue - providerCost;
    const marginPct = revenue === 0 ? 0 : (profit / revenue) * 100;

    return { revenue, providerCost, profit, margin: marginPct };
  }, [subscriptions, getSubscriptionValue, providerCostTotal]);

  const currentMonthKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const refreshTopKpis = useCallback(async () => {
    try {
      const result = await computeMonthlyMetrics(currentMonthKey);
      if (isMountedRef.current) {
        setTotalRevenue(result.revenue);
        setTotalProviderCost(result.providerCost);
        setRealProfit(result.profit);
        setMargin(result.margin);
      }
    } catch (err) {
      console.error('[useMonthlyMetrics] refreshTopKpis error:', err);
    }
  }, [computeMonthlyMetrics, currentMonthKey]);

  const fetchRealSalesForMonth = useCallback(async (monthKey: string) => {
    setLoadingRealSales(true);
    try {
      const result = await computeMonthlyMetrics(monthKey);
      if (isMountedRef.current) {
        setPeriodMetrics(result);
      }
    } catch (err) {
      console.error('[useMonthlyMetrics] fetchRealSalesForMonth error:', err);
      if (isMountedRef.current) {
        setPeriodMetrics({ revenue: 0, providerCost: 0, profit: 0, margin: 0 });
      }
    } finally {
      if (isMountedRef.current) setLoadingRealSales(false);
    }
  }, [computeMonthlyMetrics]);

  useEffect(() => {
    refreshTopKpis();
  }, [refreshTopKpis]);

  useEffect(() => {
    fetchRealSalesForMonth(selectedMonth);
  }, [selectedMonth, fetchRealSalesForMonth]);

  const monthOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const nowDate = new Date();
    for (let i = 0; i < 6; i++) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('es-VE', { month: 'long', year: 'numeric' });
      opts.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
    }
    return opts;
  }, []);

  return {
    totalRevenue,
    totalProviderCost,
    realProfit,
    margin,
    selectedMonth,
    setSelectedMonth,
    periodMetrics,
    loadingRealSales,
    monthOptions,
    refreshTopKpis,
  };
}
