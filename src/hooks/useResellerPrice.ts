import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useResellerDemoMode } from '@/context/ResellerDemoModeContext';
import useResellerDemoPrices from '@/hooks/useResellerDemoPrices';
import { applyResellerPriceEntry, mergeResellerPriceRows, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';

interface UseResellerPriceResult {
  isReseller: boolean;
  /** true hasta que se sepa con certeza el rol y, si es reseller, ya se haya
   * resuelto su precio configurado — úsalo para no cobrar/mostrar de más
   * mientras tanto (ver getPrice). */
  loading: boolean;
  getPrice: (serviceId: string, regularPrice: number) => number;
}

/**
 * El rol (reseller o no) ya se resuelve una sola vez, al iniciar sesión, en
 * useAuth()/refreshProfile — este hook NO vuelve a consultarlo por su cuenta
 * (antes lo hacía, y esa segunda consulta corriendo en paralelo era la causa
 * de que la pantalla mostrara primero el precio de cliente normal y luego,
 * un instante después, el precio real del reseller). Solo espera a que
 * useAuth termine de cargar y, si el usuario es reseller, consulta una única
 * vez los precios configurados (defaults + su propia fila).
 */
export default function useResellerPrice(): UseResellerPriceResult {
  const { user, isReseller, loading: authLoading } = useAuth();
  // El modo demo (/hazte-reseller) es para visitantes SIN sesión — si un
  // cliente ya logueado (reseller o no) entra a esa página igual, tiene que
  // ver y pagar su propio precio real, nunca el precio demo público. Sin
  // este chequeo, "Agregar al carrito" en esa página escribía el precio
  // demo en el carrito persistente real de ese cliente.
  const demoModeRequested = useResellerDemoMode();
  const demoMode = demoModeRequested && !user;
  const [resellerPrices, setResellerPrices] = useState<Record<string, ResellerPriceOverrideRow>>({});
  const [pricesLoading, setPricesLoading] = useState(true);

  // Modo demo (página pública /hazte-reseller, sin sesión): los precios ya
  // vienen resueltos de la RPC pública get_reseller_demo_prices, así que no
  // hace falta tocar user_roles/reseller_prices acá.
  const { rows: demoRows, loading: demoLoading } = useResellerDemoPrices(demoMode);
  const demoPriceByService = useMemo(
    () => Object.fromEntries(demoRows.map((row) => [row.serviceId, row.resellerPrice])),
    [demoRows],
  );

  useEffect(() => {
    if (demoMode) return;
    if (authLoading) {
      setPricesLoading(true);
      return;
    }

    if (!user?.id || !isReseller) {
      setResellerPrices({});
      setPricesLoading(false);
      return;
    }

    let isMounted = true;
    setPricesLoading(true);

    const loadResellerPrices = async () => {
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
        setPricesLoading(false);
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
      setPricesLoading(false);
    };

    void loadResellerPrices();

    return () => {
      isMounted = false;
    };
  }, [demoMode, authLoading, user?.id, isReseller]);

  const getPrice = useCallback(
    (serviceId: string, regularPrice: number) => {
      if (demoMode) return demoPriceByService[serviceId] ?? regularPrice;
      return applyResellerPriceEntry(resellerPrices[serviceId], regularPrice);
    },
    [demoMode, demoPriceByService, resellerPrices],
  );

  return {
    isReseller: demoMode ? true : isReseller,
    loading: demoMode ? demoLoading : (authLoading || pricesLoading),
    getPrice,
  };
}
