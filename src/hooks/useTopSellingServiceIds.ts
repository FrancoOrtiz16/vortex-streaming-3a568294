import { useEffect, useState } from 'react';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';

// Cada cuánto se vuelve a pedir el ranking. Un visitante anónimo no puede
// escuchar por Realtime los cambios de `subscriptions` (RLS los filtra), así
// que se refresca por intervalo y al volver a la pestaña.
const REFRESH_MS = 60_000;

/**
 * Ids de los servicios más vendidos en los últimos `daysWindow` días, en
 * orden (RPC `get_public_top_sellers`, que solo devuelve ids y posición —
 * nunca cantidades ni montos). Devuelve `null` si la RPC no está disponible
 * (ej. la migración todavía no se corrió en Supabase), para que quien lo use
 * caiga a su orden de siempre en vez de mostrar el cuadro vacío.
 */
export function useTopSellingServiceIds(limit = 3, daysWindow = 7): string[] | null {
  const [ids, setIds] = useState<string[] | null>(null);

  useEffect(() => {
    if (!supabaseIsConfigured) return;
    let cancelled = false;

    const load = async () => {
      const { data, error } = await supabase.rpc('get_public_top_sellers', {
        days_window: daysWindow,
        limit_count: limit,
      });
      if (cancelled) return;
      if (error) {
        // Se conserva el último ranking bueno ante un fallo transitorio.
        console.warn('[useTopSellingServiceIds] No se pudo cargar el ranking de ventas:', error.message);
        return;
      }
      setIds((data ?? []).map((row) => row.service_id));
    };

    void load();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [limit, daysWindow]);

  return ids;
}
