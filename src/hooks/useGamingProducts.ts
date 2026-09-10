import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

const BASE_COLUMNS = 'id, game_name, package_name, denomination_amount, price, requires_player_id, player_id_label, requires_server_id, server_id_label, requires_email, image_url, image_scale, badge, sort_order, is_available, is_featured';

export interface GamingProduct {
  id: string;
  game_name: string;
  package_name: string;
  denomination_amount: number | null;
  price: number;
  category: string;
  requires_player_id: boolean;
  player_id_label: string;
  requires_server_id: boolean;
  server_id_label: string;
  requires_email: boolean;
  image_url: string | null;
  image_scale: number;
  badge: string | null;
  sort_order: number;
  is_available: boolean;
  is_featured: boolean;
}

export function useGamingProducts() {
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchProducts = async () => {
      if (!isMounted) return;
      setLoading(true);
      try {
        const withCategory = await supabase
          .from('gaming_products')
          .select(`${BASE_COLUMNS}, category`)
          .eq('is_available', true)
          .order('game_name', { ascending: true })
          .order('sort_order', { ascending: true });

        let data: any[] | null = withCategory.data;
        let error: any = withCategory.error;

        // La columna `category` (categoría Gift Card) puede no existir todavía
        // si la migración de supabase/migrations/MIGRATIONS_HISTORY.md aún no
        // se corrió a mano en el editor SQL — en ese caso se sigue mostrando
        // el catálogo normalmente, tratando todo como recarga ('topup').
        if (error && isSchemaCacheMissingColumnError(error)) {
          const fallback = await supabase
            .from('gaming_products')
            .select(BASE_COLUMNS)
            .eq('is_available', true)
            .order('game_name', { ascending: true })
            .order('sort_order', { ascending: true });
          data = fallback.data;
          error = fallback.error;
        }

        if (error) throw error;
        if (!isMounted) return;
        const rows = ((data as any[]) || []).map((row) => ({ category: 'topup', ...row })) as GamingProduct[];
        setProducts(rows);
      } catch (err) {
        console.error('[useGamingProducts] Fetch error:', err);
        if (!isMounted) return;
        setProducts([]);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchProducts();

    const channel = supabase
      .channel('gaming-products-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_products' }, () => {
        // Debounce: una ráfaga de recargas seguidas no debe apilar un fetch
        // nuevo por cada evento.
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
  }, []);

  return { products, loading };
}
