import { useCallback, useEffect, useState } from 'react';
import { supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import type { ProductCategory } from '@/data/products';
import { getServicesSnapshot, refetchServices, subscribeToServices, type ServiceRow } from '@/lib/shop/servicesStore';

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  image: string;
  badge: string | null;
  plan_type: string | null;
  duration_days: number | null;
  plan_badge: string | null;
  screen_count: number | null;
  quality_label: string | null;
  orden_prioridad: number | null;
  is_available: boolean;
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
}

const toProduct = (item: ServiceRow): Product => ({
  id: item.id || '',
  name: item.name || 'Sin nombre',
  description: item.description || '',
  price: Number(item.price ?? 0),
  category: (item.category === 'gaming_subscription' ? 'gaming_subscription' : 'streaming') as ProductCategory,
  image: item.image_url || '/placeholder.svg',
  badge: item.badge ?? null,
  plan_type: item.plan_type ?? null,
  duration_days: item.duration_days ?? null,
  plan_badge: item.plan_badge ?? null,
  screen_count: item.screen_count ?? null,
  quality_label: item.quality_label ?? null,
  orden_prioridad: item.sort_order ?? null,
  is_available: item.is_available ?? false,
  group_name: item.group_name ?? null,
  image_scale: item.image_scale ?? 100,
  account_type: item.account_type ?? null,
  tier_name: item.tier_name ?? null,
  is_featured: Boolean(item.is_featured ?? false),
  is_upcoming: Boolean(item.is_upcoming ?? false),
  requires_email: Boolean(item.requires_email ?? false),
  requires_password: Boolean(item.requires_password ?? false),
  is_renewable: item.is_renewable ?? true,
  color: item.color ?? null,
  secondary_color: item.secondary_color ?? null,
  promo_regular_price: item.promo_regular_price ?? null,
  promo_ends_at: item.promo_ends_at ?? null,
  manual_out_of_stock: Boolean(item.manual_out_of_stock ?? false),
});

const FALLBACK_PRODUCTS: Product[] = fallbackProducts.map((item) => ({
  id: item.id,
  name: item.name,
  description: '',
  price: Number(item.price ?? 0),
  category: item.category,
  image: item.image_url,
  badge: item.badge ?? null,
  plan_type: null,
  duration_days: null,
  plan_badge: null,
  screen_count: null,
  quality_label: null,
  orden_prioridad: null,
  is_available: true,
  group_name: null,
  image_scale: 100,
  account_type: null,
  tier_name: null,
  is_featured: false,
  is_upcoming: false,
  requires_email: false,
  requires_password: false,
  is_renewable: true,
  color: null,
  secondary_color: null,
  promo_regular_price: null,
  promo_ends_at: null,
  manual_out_of_stock: false,
}));

/**
 * Lee del store compartido de `services` (ver servicesStore.ts) — ya no
 * hace su propia consulta ni abre su propio canal de Realtime, para no
 * triplicar la misma carga que useServices/StandaloneCatalog.
 */
export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applySnapshot = useCallback(() => {
    const { rows, error: snapError } = getServicesSnapshot('public');
    if (!rows) {
      if (snapError) {
        setError(snapError);
        setProducts([]);
        setLoading(false);
      }
      return;
    }
    setProducts(rows.map(toProduct));
    setError(snapError);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabaseIsConfigured) {
      setProducts(FALLBACK_PRODUCTS);
      setError('Catálogo en modo de respaldo. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
      setLoading(false);
      return;
    }

    const unsubscribe = subscribeToServices('public', applySnapshot);
    // Si el snapshot ya estaba cacheado (otro hook lo pidió antes), no hay
    // notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [applySnapshot]);

  const retry = useCallback(() => {
    setLoading(true);
    void refetchServices('public');
  }, []);

  return { products, loading, error, retry };
}
