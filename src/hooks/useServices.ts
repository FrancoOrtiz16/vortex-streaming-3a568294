import { useCallback, useEffect, useState } from 'react';
import { getServicesSnapshot, subscribeToServices, type ServiceRow } from '@/lib/shop/servicesStore';

export interface Service {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  badge: string | null;
  plan_type: string;
  duration_days: number | null;
  is_available: boolean;
  sort_order: number;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
}

interface UseServicesOptions {
  includeUnavailable?: boolean;
}

const toService = (row: ServiceRow): Service => ({ ...row, plan_type: row.plan_type ?? '' });

/**
 * Lee del store compartido de `services` (ver servicesStore.ts) — ya no
 * hace su propia consulta ni abre su propio canal de Realtime, para no
 * triplicar la misma carga que useProducts/StandaloneCatalog.
 */
export function useServices(options: UseServicesOptions = {}) {
  const { includeUnavailable = false } = options;
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);

  const applySnapshot = useCallback(() => {
    const { rows, error } = getServicesSnapshot();
    if (!rows) {
      if (error) {
        console.error('[useServices] Fetch error:', error);
        setServices([]);
        setLoading(false);
      }
      return;
    }
    const filtered = includeUnavailable ? rows : rows.filter((r) => r.is_available && !r.is_upcoming);
    setServices(filtered.map(toService));
    setLoading(false);
  }, [includeUnavailable]);

  useEffect(() => {
    const unsubscribe = subscribeToServices(applySnapshot);
    // Si el snapshot ya estaba cacheado (otro hook lo pidió antes), no hay
    // notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [applySnapshot]);

  return { services, loading };
}
