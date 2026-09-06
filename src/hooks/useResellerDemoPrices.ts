import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getDurationLabel } from '@/components/reseller/resellerMessageTemplates';

export interface ResellerDemoPriceRow {
  serviceId: string;
  serviceName: string;
  groupName: string;
  categoryName: string;
  durationLabel: string | null;
  regularPrice: number;
  resellerPrice: number;
}

interface UseResellerDemoPricesResult {
  rows: ResellerDemoPriceRow[];
  loading: boolean;
}

type DemoPriceRpcRow = {
  service_id: string;
  service_name: string;
  group_name: string | null;
  category_name: string | null;
  plan_type: string | null;
  duration_days: number | null;
  regular_price: number | null;
  reseller_price: number | null;
};

/**
 * Precios demo de reseller para visitantes no autenticados (llama a la RPC
 * pública get_reseller_demo_prices, sin necesidad de sesión). Solo se
 * consulta cuando `enabled` es true, para no golpear la base en cada carga
 * del sitio — el diálogo lo activa recién cuando el visitante lo abre.
 */
export default function useResellerDemoPrices(enabled: boolean): UseResellerDemoPricesResult {
  const [rows, setRows] = useState<ResellerDemoPriceRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let isMounted = true;
    setLoading(true);

    supabase.rpc('get_reseller_demo_prices').then(({ data, error }) => {
      if (!isMounted) return;

      if (error) {
        console.error('[useResellerDemoPrices] error:', error);
        setRows([]);
        setLoading(false);
        return;
      }

      const nextRows: ResellerDemoPriceRow[] = ((data ?? []) as DemoPriceRpcRow[]).map((row) => ({
        serviceId: row.service_id,
        serviceName: row.service_name,
        groupName: row.group_name || row.service_name,
        categoryName: row.category_name || 'Otros',
        durationLabel: row.plan_type?.trim() || getDurationLabel(row.duration_days) || null,
        regularPrice: Number(row.regular_price ?? 0),
        resellerPrice: Number(row.reseller_price ?? 0),
      }));

      setRows(nextRows);
      setLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [enabled]);

  return { rows, loading };
}
