import { useState, useEffect } from 'react';
import { supabase, supabaseIsConfigured } from '@/integrations/supabase/client';
import { fallbackProducts } from '@/data/fallbackProducts';
import type { ProductCategory } from '@/data/products';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  image: string;
  badge: string | null;
  plan_type: string | null;
  orden_prioridad: number | null;
  is_available: boolean;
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

interface ServiceRow {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  badge: string | null;
  plan_type: string | null;
  orden_prioridad: number | null;
  is_available: boolean;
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

export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchProducts = async () => {
      if (!isMounted) return;
      setLoading(true);
      setError(null);

      if (!supabaseIsConfigured) {
        const fallback: Product[] = fallbackProducts.map(item => ({
          id: item.id,
          name: item.name,
          description: '',
          price: Number(item.price ?? 0),
          category: item.category,
          image: item.image_url,
          badge: item.badge ?? null,
          plan_type: null,
          orden_prioridad: null,
          is_available: true,
          group_name: null,
          image_scale: 100,
          account_type: null,
          tier_name: null,
          is_featured: false,
          is_upcoming: false,
          requires_email: false,
          is_renewable: true,
          color: null,
          secondary_color: null,
        }));

        setProducts(fallback);
        setError('Catálogo en modo de respaldo. Verifica VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
        setLoading(false);
        return;
      }

      try {
        const withRenewable = await supabase
          .from('services')
          .select('id, name, description, price, category, image_url, badge, plan_type, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, is_renewable, color, secondary_color')
          .eq('is_available', true)
          .eq('is_upcoming', false)
          .order('sort_order', { ascending: true });

        let data: Array<Record<string, unknown>> | null = withRenewable.data;
        let supabaseError = withRenewable.error;

        // `is_renewable` puede no existir todavía si la migración no se
        // corrió a mano en el editor SQL — se reintenta sin ella.
        if (supabaseError && isSchemaCacheMissingColumnError(supabaseError)) {
          const fallback = await supabase
            .from('services')
            .select('id, name, description, price, category, image_url, badge, plan_type, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, color, secondary_color')
            .eq('is_available', true)
            .eq('is_upcoming', false)
            .order('sort_order', { ascending: true });
          data = (fallback.data ?? []).map((row) => ({ ...row, is_renewable: true }));
          supabaseError = fallback.error;
        }

        if (supabaseError) throw supabaseError;

        const normalized: Product[] = (data ?? []).map((item: any) => ({
          id: item.id || '',
          name: item.name || 'Sin nombre',
          description: item.description || '',
          price: Number(item.price ?? 0),
          category: (item.category === 'gaming_subscription' ? 'gaming_subscription' : 'streaming') as ProductCategory,
          image: item.image_url || '/placeholder.svg',
          badge: item.badge ?? null,
          plan_type: item.plan_type ?? null,
          orden_prioridad: item.sort_order ?? null,
          is_available: item.is_available ?? false,
          group_name: item.group_name ?? null,
          image_scale: item.image_scale ?? 100,
          account_type: item.account_type ?? null,
          tier_name: item.tier_name ?? null,
          is_featured: Boolean(item.is_featured ?? false),
          is_upcoming: Boolean(item.is_upcoming ?? false),
          requires_email: Boolean(item.requires_email ?? false),
          is_renewable: item.is_renewable ?? true,
          color: item.color ?? null,
          secondary_color: item.secondary_color ?? null,
        }));

        if (!isMounted) return;
        setProducts(normalized);
      } catch (err: any) {
        console.error('[useProducts] Fetch error:', err);
        if (!isMounted) return;
        setError(err?.message || 'Error al cargar el catálogo');
        setProducts([]);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchProducts();

    const channel = supabase
      .channel('products-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => {
        // Debounce: una ráfaga de compras/cambios seguidos en `services` no
        // debe apilar un fetch nuevo por cada evento.
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          if (isMounted) fetchProducts();
        }, 500);
      })
      .subscribe();

    return () => {
      isMounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [retryKey]);

  return { products, loading, error, retry: () => setRetryKey(key => key + 1) };
}
