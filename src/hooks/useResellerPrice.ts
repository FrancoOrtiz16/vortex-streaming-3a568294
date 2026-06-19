import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface ResellerPriceRow {
  service_id: string;
  custom_price: number | null;
  discount_percent: number | null;
}

interface UseResellerPriceResult {
  isReseller: boolean;
  getPrice: (serviceId: string, regularPrice: number) => number;
}

export default function useResellerPrice(): UseResellerPriceResult {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);
  const [resellerPrices, setResellerPrices] = useState<Record<string, ResellerPriceRow>>({});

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
        console.error('[useResellerPrice] Failed to load user roles', rolesError);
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
        .from('reseller_prices')
        .select('service_id, custom_price, discount_percent')
        .eq('reseller_id', user.id);

      if (!isMounted) return;

      if (pricesError) {
        console.error('[useResellerPrice] Failed to load reseller prices', pricesError);
        setResellerPrices({});
        return;
      }

      const prices = (pricesData ?? []) as ResellerPriceRow[];
      const nextPrices: Record<string, ResellerPriceRow> = {};
      prices.forEach((priceRow) => {
        if (priceRow?.service_id) {
          nextPrices[priceRow.service_id] = priceRow;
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
    (serviceId: string, regularPrice: number) => {
      const priceEntry = resellerPrices[serviceId];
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
