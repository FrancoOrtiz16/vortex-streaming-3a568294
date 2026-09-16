import { useMemo, useState } from 'react';
import { isApprovedSalesStatus, type SalesSubscription } from '@/hooks/sales/useSalesData';
import { getVETDateInputISO } from '@/lib/trafficLightUtils';

export interface MonthlyMetricsResult {
  revenue: number;
  providerCost: number;
  profit: number;
  margin: number;
}

/**
 * Límites del mes anclados a medianoche en Venezuela (UTC-4), igual que el
 * resto del código de fechas (ver trafficLightUtils.ts) — antes usaba
 * `new Date(year, month, day)`, que resuelve en la zona horaria del
 * navegador de quien mira el panel, no en la de Venezuela.
 */
export function getPeriodRange(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const startDate = new Date(getVETDateInputISO(`${year}-${String(month).padStart(2, '0')}-01`));
  const endDate = new Date(getVETDateInputISO(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01`));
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
    // Ingresos brutos = valor neto de TODAS las suscripciones activas en este momento
    // (no solo las vendidas en el período), tomando el precio siempre del inventario
    // (precio del servicio o precio de reseller), nunca de un monto histórico.
    const revenue = subscriptions.reduce((sum, sub) => {
      if (!isApprovedSalesStatus(sub.status)) return sum;
      return sum + getSubscriptionValue(sub as any);
    }, 0);

    const providerCost = providerCostTotal;
    const profit = revenue - providerCost;
    const margin = revenue === 0 ? 0 : (profit / revenue) * 100;

    return { revenue, providerCost, profit, margin };
  }, [subscriptions, getSubscriptionValue, providerCostTotal]);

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
