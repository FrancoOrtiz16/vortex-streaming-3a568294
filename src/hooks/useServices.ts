import { useCallback, useEffect, useState } from 'react';
import { getServicesSnapshot, subscribeToServices, type ServiceRow, type ServicesVariant } from '@/lib/shop/servicesStore';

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
  plan_badge: string | null;
  screen_count: number | null;
  quality_label: string | null;
  is_available: boolean;
  sort_order: number;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
  requires_password: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
  /** Precio regular mientras hay una promoción de precio activa (`price` es
   * el precio promo). null = sin promoción. */
  promo_regular_price: number | null;
  promo_ends_at: string | null;
  /** Apagado a mano en Admin → Stock: se ve "Agotado" y no se puede comprar. */
  manual_out_of_stock: boolean;
  automatic_delivery?: boolean;
  terms: string | null;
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

  const variant: ServicesVariant = includeUnavailable ? 'full' : 'public';

  const applySnapshot = useCallback(() => {
    const { rows, error } = getServicesSnapshot(variant);
    if (!rows) {
      if (error) {
        console.error('[useServices] Fetch error:', error);
        setServices([]);
        setLoading(false);
      }
      return;
    }
    setServices(rows.map(toService));
    setLoading(false);
  }, [variant]);

  useEffect(() => {
    const unsubscribe = subscribeToServices(variant, applySnapshot);
    // Si el snapshot ya estaba cacheado (otro hook lo pidió antes), no hay
    // notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [variant, applySnapshot]);

  return { services, loading };
}
