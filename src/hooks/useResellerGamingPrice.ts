import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface GamingResellerPriceRow {
  gaming_product_id: string;
  custom_price: number | null;
  discount_percent: number | null;
}

interface UseResellerGamingPriceResult {
  isReseller: boolean;
  getPrice: (gamingProductId: string, regularPrice: number) => number;
}

export default function useResellerGamingPrice(): UseResellerGamingPriceResult {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);
  const [resellerPrices, setResellerPrices] = useState<Record<string, GamingResellerPriceRow>>({});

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

      const { data: pricesData, error: pricesError } = await supabase
        .from('gaming_reseller_prices')
        .select('gaming_product_id, custom_price, discount_percent')
        .eq('reseller_id', user.id);

      if (!isMounted) return;

      if (pricesError) {
        console.error('[useResellerGamingPrice] Failed to load reseller prices', pricesError);
        setResellerPrices({});
        return;
      }

      const prices = (pricesData ?? []) as GamingResellerPriceRow[];
      const nextPrices: Record<string, GamingResellerPriceRow> = {};
      prices.forEach((priceRow) => {
        if (priceRow?.gaming_product_id) {
          nextPrices[priceRow.gaming_product_id] = priceRow;
        }
      });
      setResellerPrices(nextPrices);
    };

    void loadResellerPrices();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  const getPrice = useCallback(
    (gamingProductId: string, regularPrice: number) => {
      const priceEntry = resellerPrices[gamingProductId];
      if (!priceEntry) {
        return regularPrice;
      }

      if (priceEntry.custom_price !== null && !Number.isNaN(priceEntry.custom_price)) {
        return priceEntry.custom_price;
      }

      if (
        priceEntry.discount_percent !== null &&
        !Number.isNaN(priceEntry.discount_percent)
      ) {
        return regularPrice * (1 - priceEntry.discount_percent / 100);
      }

      return regularPrice;
    },
    [resellerPrices],
  );

  return { isReseller, getPrice };
}
