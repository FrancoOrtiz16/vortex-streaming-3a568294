import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import {
  applyGamingResellerPriceEntry,
  type GamingResellerPriceOverrideRow,
} from '@/lib/gamingResellerPricing';
import {
  getResellerGamingPricesSnapshot,
  subscribeToResellerGamingPrices,
} from '@/lib/shop/resellerGamingPriceStore';

interface UseResellerGamingPriceResult {
  isReseller: boolean;
  getPrice: (gamingProductId: string, regularPrice: number) => number;
}

/**
 * El rol (reseller o no) ya se resuelve una sola vez, al iniciar sesión, en
 * useAuth()/refreshProfile — este hook NO vuelve a consultarlo por su
 * cuenta. Los precios configurados se leen del store compartido
 * `resellerGamingPriceStore.ts` — antes este hook los pedía por su cuenta
 * en cada instancia (GamingTopupGrid se monta 2 veces a la vez en la vista
 * "Todas" del catálogo), multiplicando la misma consulta.
 */
export default function useResellerGamingPrice(): UseResellerGamingPriceResult {
  const { user, isReseller, loading: authLoading } = useAuth();
  const [resellerPrices, setResellerPrices] = useState<Record<string, GamingResellerPriceOverrideRow>>({});

  const applySnapshot = useCallback(() => {
    const snapshot = getResellerGamingPricesSnapshot();
    if (!snapshot) return;
    setResellerPrices(snapshot);
  }, []);

  useEffect(() => {
    if (authLoading) return;

    if (!user?.id || !isReseller) {
      setResellerPrices({});
      return;
    }

    const unsubscribe = subscribeToResellerGamingPrices(user.id, applySnapshot);
    // Si el snapshot ya estaba cacheado (otra tarjeta ya lo pidió antes), no
    // hay notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [authLoading, user?.id, isReseller, applySnapshot]);

  const getPrice = useCallback(
    (gamingProductId: string, regularPrice: number) => applyGamingResellerPriceEntry(resellerPrices[gamingProductId], regularPrice),
    [resellerPrices],
  );

  return { isReseller, getPrice };
}
