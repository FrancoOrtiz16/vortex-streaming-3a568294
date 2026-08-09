import { useMemo, useState } from 'react';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';

export interface MonthlyMetricsResult {
  revenue: number;
  providerCost: number;
  profit: number;
  margin: number;
}

export function getPeriodRange(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  const startDate = new Date(year, month - 1, 1);
  const endDate = new Date(year, month, 1);
  return { startDate, endDate };
}

export function useMonthlyMetrics(
  subscriptions: SalesSubscription[],
  getSubscriptionValue: (subscription: SalesSubscription & { service_id?: string | null }) => number,
  providerCostTotal: number,
) {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const periodMetrics = useMemo<MonthlyMetricsResult>(() => {
    const { startDate, endDate } = getPeriodRange(selectedMonth);

    // Solo ventas nuevas del período: el precio siempre se toma del inventario
    // (precio del servicio o precio de reseller), nunca de un monto histórico.
    const revenue = subscriptions.reduce((sum, sub) => {
      const created = new Date(sub.created_at);
      if (created < startDate || created >= endDate) return sum;
      return sum + getSubscriptionValue(sub as any);
    }, 0);

    const providerCost = providerCostTotal;
    const profit = revenue - providerCost;
    const margin = revenue === 0 ? 0 : (profit / revenue) * 100;

    return { revenue, providerCost, profit, margin };
  }, [subscriptions, getSubscriptionValue, providerCostTotal, selectedMonth]);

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
    selectedMonth,
    setSelectedMonth,
    periodMetrics,
    monthOptions,
  };
}
