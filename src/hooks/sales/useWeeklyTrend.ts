import { useMemo } from 'react';
import type { SalesSubscription } from './useSalesData';

export interface WeeklyTrendPoint {
  day: string;
  ventas: number;
  costos: number;
  ganancia: number;
}

const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function useWeeklyTrend(
  subscriptions: SalesSubscription[],
  getSubscriptionValue: (subscription: SalesSubscription & { service_id?: string | null }) => number,
  getProviderCost: (subscription: SalesSubscription & { service_id?: string | null }) => number,
) {
  const weeklyChartData = useMemo<WeeklyTrendPoint[]>(() => {
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const dayBuckets: Record<string, { ventas: number; costos: number }> = {};
    DAYS.forEach((day) => { dayBuckets[day] = { ventas: 0, costos: 0 }; });

    subscriptions.forEach((sub) => {
      const created = new Date(sub.created_at);
      if (created < weekStart || created >= weekEnd) return;
      const dayLabel = DAYS[(created.getDay() + 6) % 7];
      dayBuckets[dayLabel].ventas += getSubscriptionValue(sub as any);
      dayBuckets[dayLabel].costos += getProviderCost(sub as any);
    });

    return DAYS.map((day) => ({
      day,
      ventas: Math.round(dayBuckets[day].ventas),
      costos: Math.round(dayBuckets[day].costos),
      ganancia: Math.round(dayBuckets[day].ventas - dayBuckets[day].costos),
    }));
  }, [subscriptions, getSubscriptionValue, getProviderCost]);

  return { weeklyChartData };
}
