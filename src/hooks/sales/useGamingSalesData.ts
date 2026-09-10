import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * useGamingSalesData — ingresos y costos reales del negocio gaming
 * (recargas y gift cards), para sumarlos a los de streaming en Ventas y
 * mostrar la ganancia real de todo el negocio, no solo suscripciones.
 *
 * Solo cuentan los pedidos con pago aprobado ('processing' o 'delivered'):
 * ahí ya hubo ingreso real del cliente y, si se cargó, costo real pagado al
 * proveedor (ver gaming_provider_costs.linked_order_id, creado
 * automáticamente al aprobar el pedido — ver gamingOrderService.ts).
 */

interface GamingOrderRow {
  id: string;
  unit_price: number;
  custom_price: number | null;
  quantity: number;
  created_at: string;
}

interface GamingCostRow {
  linked_order_id: string | null;
  cost_per_unit: number;
}

export interface GamingSalesEntry {
  created_at: string;
  revenue: number;
  cost: number;
}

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
          .in('status', ['processing', 'delivered']),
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

  return useMemo(() => {
    const revenue = orders.reduce((sum, o) => sum + (o.custom_price ?? o.unit_price) * o.quantity, 0);

    const costByOrderId = new Map<string, number>();
    costs.forEach((c) => {
      if (!c.linked_order_id) return;
      costByOrderId.set(c.linked_order_id, (costByOrderId.get(c.linked_order_id) ?? 0) + Number(c.cost_per_unit));
    });

    let cost = 0;
    let costedOrdersCount = 0;
    const entries: GamingSalesEntry[] = orders.map((o) => {
      const orderRevenue = (o.custom_price ?? o.unit_price) * o.quantity;
      const orderCost = costByOrderId.get(o.id);
      if (orderCost !== undefined) {
        cost += orderCost;
        if (orderCost > 0) costedOrdersCount += 1;
      }
      return { created_at: o.created_at, revenue: orderRevenue, cost: orderCost ?? 0 };
    });

    return {
      revenue,
      cost,
      profit: revenue - cost,
      ordersCount: orders.length,
      costedOrdersCount,
      entries,
      loading,
    };
  }, [orders, costs, loading]);
}
