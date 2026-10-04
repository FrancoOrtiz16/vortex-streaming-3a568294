import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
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
  /** Solo viene para el admin o para la fila propia del reseller (ver get_reseller_ranking). */
  userId: string | null;
  displayName: string;
  salesCount: number;
  /** Solo viene para el admin; para un reseller siempre es null (no ve lo facturado). */
  revenue: number | null;
  /** 0 si no llegó al piso de su puesto (ver POSITION_MIN_SALES). */
  rewardUsdt: number;
  /** true en la fila del reseller que está mirando. */
  isMe: boolean;
}

interface RankingRpcRow {
  rank_position: number;
  user_id: string | null;
  display_name: string;
  sales_count: number;
  revenue: number | string | null;
  is_me: boolean;
}

const TOP_SELLERS_LIMIT = 10;

/**
 * Ranking mensual de resellers. Lo usan el panel admin y el panel de
 * reseller: el cálculo vive en la base (RPC get_reseller_ranking, ver
 * supabase/migrations/20261004000000_get_reseller_ranking.sql) porque un
 * reseller no puede leer las ventas de los demás por RLS. La función
 * decide qué ve cada uno (el reseller no ve lo facturado, ni siquiera el suyo).
 */
export function useResellerRanking(options?: {
  /** Canal de realtime propio de cada pantalla. */
  channelName?: string;
  /** Contar el total de resellers (solo el admin puede leer user_roles de todos). */
  countResellers?: boolean;
  /** No mostrar toast de error (el panel de reseller oculta la tarjeta si falla). */
  silentErrors?: boolean;
}) {
  const channelName = options?.channelName ?? 'admin-reseller-ranking';
  const countResellers = options?.countResellers ?? true;
  const silentErrors = options?.silentErrors ?? false;

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [ranking, setRanking] = useState<ResellerRankingEntry[]>([]);
  const [topSellers, setTopSellers] = useState<ResellerRankingEntry[]>([]);
  const [myEntry, setMyEntry] = useState<ResellerRankingEntry | null>(null);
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

      if (countResellers) {
        const { count, error: rolesError } = await supabase
          .from('user_roles')
          .select('user_id', { count: 'exact', head: true })
          .eq('role', 'reseller');
        if (rolesError) throw rolesError;
        setTotalResellers(count ?? 0);
      }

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

      // Qué cuenta como venta (status aprobado, sin pruebas gratuitas, un
      // combo = 1 venta) y el orden (ventas, luego facturado) los resuelve
      // la función en la base — ver el comentario de la migración.
      // La función todavía no está en los tipos generados de Supabase.
      const { data, error } = await supabase.rpc('get_reseller_ranking' as never, {
        p_start: startDate.toISOString(),
        p_end: endDate.toISOString(),
        p_limit: TOP_SELLERS_LIMIT,
      } as never);
      if (error) throw error;

      // Orden único por volumen de ventas: quien más vendió es el candidato
      // a 1er lugar, el siguiente a 2do, etc. — nunca se reordena entre
      // puestos (ver comentario de POSITION_MIN_SALES más arriba).
      const entries: ResellerRankingEntry[] = (((data as unknown) || []) as RankingRpcRow[]).map((row) => {
        const index = row.rank_position - 1;
        return {
          position: row.rank_position,
          userId: row.user_id,
          displayName: row.display_name,
          salesCount: row.sales_count,
          revenue: row.revenue === null ? null : Number(row.revenue),
          // 0 si el candidato de ese puesto no llega al piso correspondiente
          // (ej. el más vendedor del mes tiene 9 ventas y el piso de 1er
          // lugar es 10): el puesto queda sin premio, no se lo lleva otro.
          rewardUsdt: row.sales_count >= (POSITION_MIN_SALES[index] ?? Infinity) ? (REWARD_TIERS_USDT[index] ?? 0) : 0,
          isMe: row.is_me,
        };
      });

      const top = entries.filter((entry) => entry.position <= TOP_SELLERS_LIMIT);
      setTopSellers(top);
      setRanking(top.slice(0, POSITION_MIN_SALES.length));
      setMyEntry(entries.find((entry) => entry.isMe) ?? null);
    } catch (err: any) {
      const message = err?.message || 'Error cargando el ranking de resellers';
      console.error('[useResellerRanking] fetch error', err);
      setFetchError(message);
      if (!silentErrors) toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, countResellers, silentErrors]);

  useEffect(() => {
    fetchRanking();
  }, [fetchRanking]);

  useRealtimeRefresh(channelName, ['subscriptions', 'user_roles', 'profiles'], () => {
    void fetchRanking();
  });

  return {
    selectedMonth,
    setSelectedMonth,
    monthOptions,
    ranking,
    topSellers,
    myEntry,
    totalResellers,
    loading,
    fetchError,
    /** Día del mes desde el que cuenta el ranking (undefined = desde el día 1). */
    startDayOverride: RANKING_START_DAY_OVERRIDE[selectedMonth],
  };
}
