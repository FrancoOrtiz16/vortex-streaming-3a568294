import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface GamingProduct {
  id: string;
  game_name: string;
  package_name: string;
  denomination_amount: number | null;
  price: number;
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

    const fetchProducts = async () => {
      if (!isMounted) return;
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('gaming_products')
          .select('id, game_name, package_name, denomination_amount, price, requires_player_id, player_id_label, requires_server_id, server_id_label, requires_email, image_url, image_scale, badge, sort_order, is_available, is_featured')
          .eq('is_available', true)
          .order('game_name', { ascending: true })
          .order('sort_order', { ascending: true });

        if (error) throw error;
        if (!isMounted) return;
        setProducts((data as GamingProduct[]) || []);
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
        fetchProducts();
      })
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  return { products, loading };
}
