import { useCallback, useEffect, useState } from 'react';
import {
  getGamingProductsSnapshot,
  subscribeToGamingProducts,
  type GamingProduct,
} from '@/lib/shop/gamingProductsStore';

export type { GamingProduct };

/**
 * Lee del store compartido de `gaming_products` (ver
 * gamingProductsStore.ts) — ya no hace su propia consulta ni abre su
 * propio canal de Realtime, para no multiplicar la misma carga en cada
 * pantalla/diálogo de gaming que use este hook a la vez.
 */
export function useGamingProducts() {
  const [products, setProducts] = useState<GamingProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const applySnapshot = useCallback(() => {
    const rows = getGamingProductsSnapshot();
    if (!rows) return;
    setProducts(rows);
    setLoading(false);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToGamingProducts(applySnapshot);
    // Si el snapshot ya estaba cacheado (otro hook lo pidió antes), no hay
    // notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [applySnapshot]);

  return { products, loading };
}
