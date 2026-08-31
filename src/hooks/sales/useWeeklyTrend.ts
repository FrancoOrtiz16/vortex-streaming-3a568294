import { useMemo } from 'react';
import type { SalesSubscription } from './useSalesData';

export interface WeeklyTrendPoint {
  day: string;
  ventas: number;
  costos: number;
  ganancia: number;
}

export const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Lunes 00:00 a domingo 24:00 de la semana actual — mismo rango usado en toda la tendencia semanal de Ventas. */
export function getCurrentWeekRange() {
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 7);
  return { weekStart, weekEnd };
}

/** 'Lun'..'Dom' según el día de la semana de `date` (semana empezando en lunes). */
export function getWeekDayLabel(date: Date) {
  return DAYS[(date.getDay() + 6) % 7];
}

export function useWeeklyTrend(
  subscriptions: SalesSubscription[],
  getSubscriptionValue: (subscription: SalesSubscription & { service_id?: string | null }) => number,
  getProviderCost: (subscription: SalesSubscription & { service_id?: string | null }) => number | null,
) {
  const weeklyChartData = useMemo<WeeklyTrendPoint[]>(() => {
    const { weekStart, weekEnd } = getCurrentWeekRange();

    const dayBuckets: Record<string, { ventas: number; costos: number }> = {};
    DAYS.forEach((day) => { dayBuckets[day] = { ventas: 0, costos: 0 }; });

    subscriptions.forEach((sub) => {
      const created = new Date(sub.created_at);
      if (created < weekStart || created >= weekEnd) return;
      const dayLabel = getWeekDayLabel(created);
      dayBuckets[dayLabel].ventas += getSubscriptionValue(sub as any);
      // Ventas sin costo clasificado no suman al total de costos del día —
      // sumar 0 tiene el mismo efecto que excluirlas, pero de forma explícita.
      dayBuckets[dayLabel].costos += getProviderCost(sub as any) ?? 0;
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
