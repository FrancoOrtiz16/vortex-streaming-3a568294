import { useCallback, useMemo } from 'react';
import { useSalesData } from '@/hooks/sales/useSalesData';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';
import { useMonthlyMetrics, getPeriodRange } from '@/hooks/sales/useMonthlyMetrics';
import { useGamingSalesData } from '@/hooks/sales/useGamingSalesData';
import { getProviderCost as getProviderCostUtil } from '@/lib/sales/salesCostUtils';
import { getSubscriptionValue as getSubscriptionValueUtil } from '@/lib/sales/salesRevenueUtils';
import {
  computeBusinessProfit,
  getActiveProviderCostTotal,
  sumGamingEntriesInRange,
} from '../../../supabase/functions/_shared/profitCore';

/**
 * Números del negocio del mes seleccionado (ingresos, costo de proveedor,
 * ganancia y margen de todo el negocio, top 3 de servicios y ventas
 * recientes). Lo usan "Ventas" (SalesSection) y el inicio del panel
 * (OverviewSection), así los dos muestran siempre las mismas cifras.
 */
export function useBusinessSummary() {
  const salesData = useSalesData();

  const getProviderCost = useCallback(
    (subscription: SalesSubscription & { service_id?: string | null }): number | null => getProviderCostUtil(
      subscription,
      salesData.providerCosts,
      salesData.decryptedEmailById,
      salesData.comboItems,
      salesData.serviceNameById,
      salesData.comboCosts,
    ),
    [
      salesData.providerCosts,
      salesData.decryptedEmailById,
      salesData.comboItems,
      salesData.serviceNameById,
      salesData.comboCosts,
    ]
  );

  const providerCostTotal = useMemo(
    () => getActiveProviderCostTotal(salesData.providerCosts),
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
  const gamingSales = useGamingSalesData();

  // Gaming son ventas puntuales (recargas/gift cards), así que sí importa en
  // qué fecha se hicieron: solo cuentan las del mes seleccionado, a
  // diferencia de suscripciones (ver comentario de abajo).
  const gamingPeriodTotals = useMemo(() => {
    const { startDate, endDate } = getPeriodRange(monthlyMetrics.selectedMonth);
    return sumGamingEntriesInRange(gamingSales.entries, startDate, endDate);
  }, [gamingSales.entries, monthlyMetrics.selectedMonth]);

  // Ganancia real de TODO el negocio (ver computeBusinessProfit). La misma
  // fórmula la expone la Edge Function profit-api para la billetera web.
  const {
    revenue: totalRevenue,
    providerCost: totalProviderCost,
    profit: totalProfit,
    margin: totalMargin,
  } = computeBusinessProfit(monthlyMetrics.periodMetrics, gamingPeriodTotals);

  const top3Services = useMemo(() => {
    const { startDate, endDate } = getPeriodRange(monthlyMetrics.selectedMonth);
    const periodSubs = salesData.subscriptions.filter((sub) => {
      const created = new Date(sub.created_at);
      return created >= startDate && created < endDate;
    });
    if (periodSubs.length === 0) return [];

    const map: Record<string, {
      count: number; revenue: number; profit: number
    }> = {};

    periodSubs.forEach((sub) => {
      const price = getSubscriptionValue(sub as any);
      const cost = getProviderCost(sub as any);

      if (!map[sub.service_name]) {
        map[sub.service_name] = { count: 0, revenue: 0, profit: 0 };
      }
      map[sub.service_name].count += 1;
      map[sub.service_name].revenue += price;
      // Ventas sin costo clasificado no suman a la ganancia — sumar 0 la
      // inflaría como si el costo real fuera cero en vez de desconocido.
      if (cost !== null) {
        map[sub.service_name].profit += price - cost;
      }
    });

    return Object.entries(map)
      .sort((a, b) => b[1].profit - a[1].profit)
      .slice(0, 5)
      .map(([name, data]) => ({ name, ...data }));
  }, [salesData.subscriptions, monthlyMetrics.selectedMonth, getSubscriptionValue, getProviderCost]);

  const recentSubscriptions = useMemo(() => {
    return [...salesData.subscriptions]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 10);
  }, [salesData.subscriptions]);

  return {
    salesData,
    getProviderCost,
    getSubscriptionValue,
    providerCostTotal,
    activeProviderCostsCount,
    monthlyMetrics,
    gamingSales,
    gamingPeriodTotals,
    totalRevenue,
    totalProviderCost,
    totalProfit,
    totalMargin,
    top3Services,
    recentSubscriptions,
  };
}
