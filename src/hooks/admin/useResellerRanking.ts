import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { isApprovedSalesStatus } from '@/hooks/sales/useSalesData';
import { getVETDateInputISO } from '@/lib/trafficLightUtils';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

/**
 * Piso de ventas nuevas en el mes para cada puesto del podio (índice 0 =
 * 1er lugar, 1 = 2do, 2 = 3er). Cada puesto se evalúa contra quien lo
 * ocupa por volumen de ventas, sin reordenar entre puestos: si el que más
 * vendió no llega al piso de 1er lugar, ese puesto queda vacante ese mes
 * — no se le pasa a quien vendió menos aunque sí llegue al piso de 2do
 * lugar. Es una regla conocida y aceptada (ver conversación de diseño),
 * no un bug.
 */
export const POSITION_MIN_SALES = [10, 8, 5] as const;

/** Recompensa en USDT por puesto (1°, 2°, 3°) — ajustar acá si cambia el monto. */
export const REWARD_TIERS_USDT = [15, 10, 5] as const;

/**
 * Meses donde el ranking arranca más tarde que el día 1 (día del mes
 * inclusive). Septiembre 2026: el concurso empezó el 14, así que las ventas
 * previas de ese mes no cuentan. El resto de los meses cuenta desde el día 1.
 */
export const RANKING_START_DAY_OVERRIDE: Record<string, number> = {
  '2026-09': 14,
};

export interface ResellerRankingEntry {
  /** Puesto por volumen de ventas (1 = más vendió, 2 = segundo, etc.), independiente de si ganó premio. */
  position: number;
  userId: string;
  displayName: string;
  salesCount: number;
  revenue: number;
  /** 0 si no llegó al piso de su puesto (ver POSITION_MIN_SALES). */
  rewardUsdt: number;
}

export function useResellerRanking() {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [ranking, setRanking] = useState<ResellerRankingEntry[]>([]);
  const [topSellers, setTopSellers] = useState<ResellerRankingEntry[]>([]);
  const [totalResellers, setTotalResellers] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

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

  const fetchRanking = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);

      const { data: rolesData, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'reseller');
      if (rolesError) throw rolesError;

      const resellerIds = Array.from(new Set((rolesData || []).map((r: { user_id: string }) => r.user_id)));
      setTotalResellers(resellerIds.length);

      if (resellerIds.length === 0) {
        setRanking([]);
        setTopSellers([]);
        setLoading(false);
        return;
      }

      const { data: profilesData, error: profilesError } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', resellerIds);
      if (profilesError) throw profilesError;

      const nameByUserId = new Map<string, string>();
      (profilesData || []).forEach((p: { user_id: string; display_name: string | null; email: string | null }) => {
        nameByUserId.set(p.user_id, p.display_name || p.email || p.user_id.slice(0, 8).toUpperCase());
      });

      // Rango de fechas propio del ranking, anclado a medianoche en
      // Venezuela (UTC-4, ver trafficLightUtils.ts) — no se reutiliza
      // getPeriodRange de useMonthlyMetrics.ts a propósito, para no tocar
      // el cálculo de mes del dashboard de Ventas, que es un cálculo
      // aparte.
      const [year, month] = selectedMonth.split('-').map(Number);
      const overrideDay = RANKING_START_DAY_OVERRIDE[selectedMonth];
      const startDate = new Date(getVETDateInputISO(`${selectedMonth}-${String(overrideDay ?? 1).padStart(2, '0')}`));
      const nextYear = month === 12 ? year + 1 : year;
      const nextMonth = month === 12 ? 1 : month + 1;
      const endDate = new Date(getVETDateInputISO(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01`));

      // Mismo criterio de "venta aprobada" que el resto del panel (ver
      // isApprovedSalesStatus en useSalesData.ts) — si una suscripción se
      // cancela/rechaza, su status deja de ser 'active'/'confirmed' y esta
      // consulta la excluye sola, sin necesidad de recalcular nada al
      // cerrar el mes.
      // Una prueba gratuita (is_trial) no es una venta real todavía y no
      // debe sumar volumen ni recompensa al ranking (ver is_trial en
      // subscriptions y el mismo criterio aplicado en useSalesData.ts).
      const { data: subsData, error: subsError } = await supabase
        .from('subscriptions')
        .select('user_id, status, created_at, reseller_sale_price, custom_price')
        .in('user_id', resellerIds)
        .eq('is_trial', false)
        .gte('created_at', startDate.toISOString())
        .lt('created_at', endDate.toISOString());
      if (subsError) throw subsError;

      // Un combo es una sola fila en `subscriptions` (los servicios
      // incluidos viven en combo_subscription_items), así que contar filas
      // ya cuenta 1 venta por pedido, no una por servicio del combo.
      const statsByUserId = new Map<string, { count: number; revenue: number }>();
      (subsData || []).forEach((sub: { user_id: string; status: string; reseller_sale_price: number | null; custom_price: number | null }) => {
        if (!isApprovedSalesStatus(sub.status)) return;
        const current = statsByUserId.get(sub.user_id) || { count: 0, revenue: 0 };
        current.count += 1;
        current.revenue += Number(sub.reseller_sale_price ?? sub.custom_price ?? 0);
        statsByUserId.set(sub.user_id, current);
      });

      // Orden único por volumen de ventas: quien más vendió es el candidato
      // a 1er lugar, el siguiente a 2do, etc. — nunca se reordena entre
      // puestos (ver comentario de POSITION_MIN_SALES más arriba).
      const sortedBySales = resellerIds
        .map((userId) => {
          const stats = statsByUserId.get(userId) || { count: 0, revenue: 0 };
          return {
            userId,
            displayName: nameByUserId.get(userId) || userId.slice(0, 8).toUpperCase(),
            salesCount: stats.count,
            revenue: stats.revenue,
          };
        })
        .filter((entry) => entry.salesCount > 0)
        .sort((a, b) => (b.salesCount - a.salesCount) || (b.revenue - a.revenue));

      const withPosition: ResellerRankingEntry[] = sortedBySales.map((entry, index) => ({
        ...entry,
        position: index + 1,
        // 0 si el candidato de ese puesto no llega al piso correspondiente
        // (ej. el más vendedor del mes tiene 9 ventas y el piso de 1er
        // lugar es 10): el puesto queda sin premio, no se lo lleva otro.
        rewardUsdt: entry.salesCount >= (POSITION_MIN_SALES[index] ?? Infinity) ? (REWARD_TIERS_USDT[index] ?? 0) : 0,
      }));

      setTopSellers(withPosition.slice(0, 10));
      setRanking(withPosition.slice(0, POSITION_MIN_SALES.length));
    } catch (err: any) {
      const message = err?.message || 'Error cargando el ranking de resellers';
      console.error('[useResellerRanking] fetch error', err);
      setFetchError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    fetchRanking();
  }, [fetchRanking]);

  useRealtimeRefresh('admin-reseller-ranking', ['subscriptions', 'user_roles', 'profiles'], () => {
    void fetchRanking();
  });

  return {
    selectedMonth,
    setSelectedMonth,
    monthOptions,
    ranking,
    topSellers,
    totalResellers,
    loading,
    fetchError,
    /** Día del mes desde el que cuenta el ranking (undefined = desde el día 1). */
    startDayOverride: RANKING_START_DAY_OVERRIDE[selectedMonth],
  };
}
