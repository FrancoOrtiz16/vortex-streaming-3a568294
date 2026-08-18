import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { applyResellerPriceEntry, mergeResellerPriceRows, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';

interface UseResellerPriceResult {
  isReseller: boolean;
  getPrice: (serviceId: string, regularPrice: number) => number;
}

export default function useResellerPrice(): UseResellerPriceResult {
  const { user } = useAuth();
  const [isReseller, setIsReseller] = useState(false);
  const [resellerPrices, setResellerPrices] = useState<Record<string, ResellerPriceOverrideRow>>({});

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

      // Los defaults globales se aplican primero; la fila propia del
      // reseller (si existe) manda. Un reseller sin fila propia para un
      // servicio no debe pagar el precio normal de cliente si hay un
      // default configurado para todos los resellers.
      const [defaultsRes, overridesRes] = await Promise.all([
        supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent'),
        supabase
          .from('reseller_prices')
          .select('service_id, custom_price, discount_percent')
          .eq('reseller_id', user.id),
      ]);

      if (!isMounted) return;

      if (overridesRes.error) {
        console.error('[useResellerPrice] Failed to load reseller prices', overridesRes.error);
        setResellerPrices({});
        return;
      }
      if (defaultsRes.error) {
        console.error('[useResellerPrice] Failed to load reseller price defaults', defaultsRes.error);
      }

      setResellerPrices(
        mergeResellerPriceRows(
          (defaultsRes.data ?? []) as ResellerPriceOverrideRow[],
          (overridesRes.data ?? []) as ResellerPriceOverrideRow[],
        ),
      );
    };

    void loadResellerPrices();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  const getPrice = useCallback(
    (serviceId: string, regularPrice: number) => applyResellerPriceEntry(resellerPrices[serviceId], regularPrice),
    [resellerPrices],
  );

  return { isReseller, getPrice };
}
