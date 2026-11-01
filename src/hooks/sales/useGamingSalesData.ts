import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  APPROVED_GAMING_STATUSES,
  summarizeGamingSales,
  type GamingCostRow,
  type GamingOrderRow,
  type GamingSalesEntry,
} from '../../../supabase/functions/_shared/profitCore';

/**
 * useGamingSalesData — ingresos y costos reales del negocio gaming
 * (recargas y gift cards), para sumarlos a los de streaming en Ventas y
 * mostrar la ganancia real de todo el negocio, no solo suscripciones.
 *
 * Solo cuentan los pedidos con pago aprobado (APPROVED_GAMING_STATUSES). El
 * cálculo vive en profitCore.ts, compartido con la Edge Function profit-api.
 */

export type { GamingSalesEntry };

export interface GamingSalesTotals {
  revenue: number;
  cost: number;
  profit: number;
  ordersCount: number;
  costedOrdersCount: number;
  /** Una entrada por pedido, para poder ubicarlas por fecha (ej. tendencia semanal). */
  entries: GamingSalesEntry[];
  loading: boolean;
}

export function useGamingSalesData(): GamingSalesTotals {
  const [orders, setOrders] = useState<GamingOrderRow[]>([]);
  const [costs, setCosts] = useState<GamingCostRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchGamingSales = async () => {
      const [{ data: ordersData, error: ordersError }, { data: costsData, error: costsError }] = await Promise.all([
        supabase
          .from('gaming_topup_orders')
          .select('id, unit_price, custom_price, quantity, created_at')
          .in('status', [...APPROVED_GAMING_STATUSES]),
        supabase
          .from('gaming_provider_costs')
          .select('linked_order_id, cost_per_unit')
          .not('linked_order_id', 'is', null),
      ]);

      if (!isMounted) return;
      if (!ordersError) setOrders((ordersData as GamingOrderRow[]) || []);
      if (!costsError) setCosts((costsData as GamingCostRow[]) || []);
      setLoading(false);
    };

    void fetchGamingSales();

    const scheduleRefetch = () => {
      // Debounce: una ráfaga de pedidos gaming seguidos no debe apilar un
      // fetch nuevo por cada evento.
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isMounted) void fetchGamingSales();
      }, 500);
    };

    const channel = supabase
      .channel('gaming-sales-totals')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_topup_orders' }, scheduleRefetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_provider_costs' }, scheduleRefetch)
      .subscribe();

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  return useMemo(() => ({ ...summarizeGamingSales(orders, costs), loading }), [orders, costs, loading]);
}
