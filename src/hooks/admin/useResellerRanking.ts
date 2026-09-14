import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { isApprovedSalesStatus } from '@/hooks/sales/useSalesData';
import { getPeriodRange } from '@/hooks/sales/useMonthlyMetrics';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

/** Piso de ventas nuevas en el mes para entrar al podio. */
export const MIN_SALES_TO_QUALIFY = 10;

/** Recompensa en USDT por puesto (1°, 2°, 3°) — ajustar acá si cambia el monto. */
export const REWARD_TIERS_USDT = [15, 10, 5] as const;

export interface ResellerRankingEntry {
  position: number;
  userId: string;
  displayName: string;
  salesCount: number;
  revenue: number;
  rewardUsdt: number;
}

export function useResellerRanking() {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [ranking, setRanking] = useState<ResellerRankingEntry[]>([]);
  const [qualifying, setQualifying] = useState<ResellerRankingEntry[]>([]);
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
        setQualifying([]);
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

      const { startDate, endDate } = getPeriodRange(selectedMonth);

      // Mismo criterio de "venta aprobada" que el resto del panel (ver
      // isApprovedSalesStatus en useSalesData.ts) — si una suscripción se
      // cancela/rechaza, su status deja de ser 'active'/'confirmed' y esta
      // consulta la excluye sola, sin necesidad de recalcular nada al
      // cerrar el mes.
      const { data: subsData, error: subsError } = await supabase
        .from('subscriptions')
        .select('user_id, status, created_at, reseller_sale_price, custom_price')
        .in('user_id', resellerIds)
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

      const allEntries = resellerIds
        .map((userId) => {
          const stats = statsByUserId.get(userId) || { count: 0, revenue: 0 };
          return {
            userId,
            displayName: nameByUserId.get(userId) || userId.slice(0, 8).toUpperCase(),
            salesCount: stats.count,
            revenue: stats.revenue,
          };
        })
        .filter((entry) => entry.salesCount >= MIN_SALES_TO_QUALIFY)
        .sort((a, b) => (b.salesCount - a.salesCount) || (b.revenue - a.revenue));

      const withPosition: ResellerRankingEntry[] = allEntries.map((entry, index) => ({
        ...entry,
        position: index + 1,
        rewardUsdt: REWARD_TIERS_USDT[index] ?? 0,
      }));

      setQualifying(withPosition);
      setRanking(withPosition.slice(0, 3));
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
    qualifying,
    totalResellers,
    loading,
    fetchError,
  };
}
