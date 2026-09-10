import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  applyGamingResellerPriceEntry,
  mergeGamingResellerPriceRows,
  type GamingResellerPriceOverrideRow,
} from '@/lib/gamingResellerPricing';

interface UseResellerGamingPriceResult {
  isReseller: boolean;
  getPrice: (gamingProductId: string, regularPrice: number) => number;
}

/**
 * El rol (reseller o no) ya se resuelve una sola vez, al iniciar sesión, en
 * useAuth()/refreshProfile — este hook NO vuelve a consultarlo por su
 * cuenta. Antes sí lo hacía: exactamente el mismo bug que useResellerPrice.ts
 * (streaming) ya tuvo y arregló — una consulta duplicada a `user_roles` por
 * cada pantalla/diálogo de gaming que monta este hook (grid, diálogo de
 * recarga, landing del juego), multiplicando la carga sobre la base para un
 * dato que useAuth ya tiene resuelto y cacheado.
 */
export default function useResellerGamingPrice(): UseResellerGamingPriceResult {
  const { user, isReseller, loading: authLoading } = useAuth();
  const [resellerPrices, setResellerPrices] = useState<Record<string, GamingResellerPriceOverrideRow>>({});

  useEffect(() => {
    if (authLoading) return;

    if (!user?.id || !isReseller) {
      setResellerPrices({});
      return;
    }

    let isMounted = true;

    const loadResellerPrices = async () => {
      // Los defaults globales se aplican primero; la fila propia del
      // reseller (si existe) manda — mismo criterio que useResellerPrice.ts
      // (streaming). Antes acá solo se leía gaming_reseller_prices: un
      // reseller sin fila propia para un producto pagaba precio completo
      // aunque hubiera un default configurado para todos.
      const [defaultsRes, overridesRes] = await Promise.all([
        supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent'),
        supabase
          .from('gaming_reseller_prices')
          .select('gaming_product_id, custom_price, discount_percent')
          .eq('reseller_id', user.id),
      ]);

      if (!isMounted) return;

      if (overridesRes.error) {
        console.error('[useResellerGamingPrice] Failed to load reseller prices', overridesRes.error);
        setResellerPrices({});
        return;
      }
      if (defaultsRes.error) {
        console.error('[useResellerGamingPrice] Failed to load reseller price defaults', defaultsRes.error);
      }

      setResellerPrices(
        mergeGamingResellerPriceRows(
          (defaultsRes.data ?? []) as GamingResellerPriceOverrideRow[],
          (overridesRes.data ?? []) as GamingResellerPriceOverrideRow[],
        ),
      );
    };

    void loadResellerPrices();

    return () => {
      isMounted = false;
    };
  }, [authLoading, user?.id, isReseller]);

  const getPrice = useCallback(
    (gamingProductId: string, regularPrice: number) => applyGamingResellerPriceEntry(resellerPrices[gamingProductId], regularPrice),
    [resellerPrices],
  );

  return { isReseller, getPrice };
}
