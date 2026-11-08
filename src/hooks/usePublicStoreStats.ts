import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Totales reales de la tienda para el hero: pedidos entregados (streaming,
 * renovaciones y gaming; un contador que nunca baja, ver
 * supabase/migrations/20261108010000_delivered_orders_log.sql) y
 * calificación promedio de las reseñas aprobadas (get_public_store_stats,
 * 20261108000000_public_store_stats.sql). null mientras
 * carga o si la función todavía no existe en la base — en ese caso no se
 * muestra ningún número, nunca uno inventado.
 */
export interface PublicStoreStats {
  deliveredOrders: number;
  reviewCount: number;
  /** null si todavía no hay reseñas aprobadas. */
  averageRating: number | null;
}

let statsPromise: Promise<PublicStoreStats | null> | null = null;

function fetchPublicStoreStats(): Promise<PublicStoreStats | null> {
  if (!statsPromise) {
    statsPromise = (async () => {
      const { data, error } = await supabase.rpc('get_public_store_stats' as never);
      if (error) {
        console.warn('[usePublicStoreStats] No se pudieron cargar los números de la tienda:', error.message);
        statsPromise = null;
        return null;
      }
      const result = data as unknown;
      const row = (Array.isArray(result) ? result[0] : result) as
        | { delivered_orders?: number | string | null; review_count?: number | string | null; average_rating?: number | string | null }
        | null;
      if (!row) return null;
      return {
        deliveredOrders: Number(row.delivered_orders ?? 0),
        reviewCount: Number(row.review_count ?? 0),
        averageRating: row.average_rating === null || row.average_rating === undefined ? null : Number(row.average_rating),
      };
    })();
  }
  return statsPromise;
}

export function usePublicStoreStats(): PublicStoreStats | null {
  const [stats, setStats] = useState<PublicStoreStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchPublicStoreStats().then((result) => {
      if (!cancelled) setStats(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return stats;
}
