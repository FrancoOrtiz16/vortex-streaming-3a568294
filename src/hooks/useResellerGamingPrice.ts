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

export default function useResellerGamingPrice(): UseResellerGamingPriceResult {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);
  const [resellerPrices, setResellerPrices] = useState<Record<string, GamingResellerPriceOverrideRow>>({});

  useEffect(() => {
    if (!user?.id) {
      setIsReseller(false);
      setResellerPrices({});
      return;
    }

    let isMounted = true;

    const loadResellerPrices = async () => {
      const { data: rolesData, error: rolesError } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);

      if (!isMounted) return;

      if (rolesError) {
        console.error('[useResellerGamingPrice] Failed to load user roles', rolesError);
        setIsReseller(false);
        setResellerPrices({});
        return;
      }

      const roles = (rolesData ?? []) as Array<{ role: string }>;
      const isUserReseller = roles.some((roleRow) => roleRow.role === 'reseller');
      setIsReseller(isUserReseller);

      if (!isUserReseller) {
        setResellerPrices({});
        return;
      }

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
  }, [user?.id]);

  const getPrice = useCallback(
    (gamingProductId: string, regularPrice: number) => applyGamingResellerPriceEntry(resellerPrices[gamingProductId], regularPrice),
    [resellerPrices],
  );

  return { isReseller, getPrice };
}
