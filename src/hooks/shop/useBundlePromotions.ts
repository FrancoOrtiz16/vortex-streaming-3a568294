import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { fetchActiveBundlePromotions, type BundlePromotion } from '@/lib/bundlePromotions';

/**
 * Promociones de complemento activas ("si lleva X, puede añadir Y con % off").
 * Se mantienen al día en vivo: si el admin activa, cambia o apaga una promo,
 * la tienda la refleja sin recargar.
 */
export function useBundlePromotions() {
  const [promotions, setPromotions] = useState<BundlePromotion[]>([]);

  useEffect(() => {
    let mounted = true;

    const load = () => {
      void fetchActiveBundlePromotions().then((rows) => {
        if (mounted) setPromotions(rows);
      });
    };

    load();

    const channel = supabase
      .channel('shop_bundle_promotions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bundle_promotions' }, load)
      .subscribe();

    return () => {
      mounted = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  return promotions;
}
