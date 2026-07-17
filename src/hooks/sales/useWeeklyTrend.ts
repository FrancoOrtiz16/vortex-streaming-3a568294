import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { SalesSubscription } from './useSalesData';

export interface WeeklyTrendPoint {
  day: string;
  ventas: number;
  costos: number;
  ganancia: number;
}

export function useWeeklyTrend(
  subscriptions: SalesSubscription[],
  getProviderCost: (subscription: SalesSubscription & { service_id?: string | null }) => number,
) {
  const [weeklyChartData, setWeeklyChartData] = useState<WeeklyTrendPoint[]>([]);
  const [weeklyChartLoading, setWeeklyChartLoading] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const now = useMemo(() => new Date(), []);
  const thisWeekStart = useMemo(() => {
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    return weekStart;
  }, [now]);

  const fetchWeeklyTrend = useCallback(async () => {
    try {
      setWeeklyChartLoading(true);
      const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
      const weekStartDate = new Date(thisWeekStart);
      weekStartDate.setHours(0, 0, 0, 0);
      const weekEndDate = new Date(weekStartDate);
      weekEndDate.setDate(weekEndDate.getDate() + 7);

      const { data: paymentsData, error: paymentsError } = await supabase
        .from('payment_history' as any)
        .select('amount, subscription_id, created_at')
        .eq('status', 'approved')
        .eq('is_renewal', false)
        .gte('created_at', weekStartDate.toISOString())
        .lt('created_at', weekEndDate.toISOString());

      if (paymentsError) throw paymentsError;

      const payments = (paymentsData as any[]) || [];
      const subsById = new Map(subscriptions.map((s) => [s.id, s]));

      const dayBuckets: Record<string, { ventas: number; costos: number }> = {};
      days.forEach((day) => { dayBuckets[day] = { ventas: 0, costos: 0 }; });

      payments.forEach((payment) => {
        const paymentDate = new Date(payment.created_at);
        const dayIndex = (paymentDate.getDay() + 6) % 7;
        const dayLabel = days[dayIndex];

        const amount = Number(payment.amount) || 0;
        dayBuckets[dayLabel].ventas += amount;

        const relatedSub = payment.subscription_id ? subsById.get(payment.subscription_id) : null;
        if (relatedSub) {
          dayBuckets[dayLabel].costos += getProviderCost(relatedSub as any);
        }
      });

      const result = days.map((day) => ({
        day,
        ventas: Math.round(dayBuckets[day].ventas),
        costos: Math.round(dayBuckets[day].costos),
        ganancia: Math.round(dayBuckets[day].ventas - dayBuckets[day].costos),
      }));

      if (isMountedRef.current) setWeeklyChartData(result);
    } catch (err) {
      console.error('[useWeeklyTrend] fetchWeeklyTrend error:', err);
    } finally {
      if (isMountedRef.current) setWeeklyChartLoading(false);
    }
  }, [thisWeekStart, subscriptions, getProviderCost]);

  useEffect(() => {
    fetchWeeklyTrend();
  }, [fetchWeeklyTrend]);

  return { weeklyChartData, weeklyChartLoading, fetchWeeklyTrend };
}
