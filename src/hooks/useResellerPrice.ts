import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useResellerDemoMode } from '@/context/ResellerDemoModeContext';
import useResellerDemoPrices from '@/hooks/useResellerDemoPrices';
import { applyResellerPriceEntry, resolveResellerUnitPrice, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';
import { getResellerPricesSnapshot, subscribeToResellerPrices } from '@/lib/shop/resellerPriceStore';
import { getServicePromoRegularPrice } from '@/lib/shop/servicesStore';

interface UseResellerPriceResult {
  isReseller: boolean;
  /** true hasta que se sepa con certeza el rol y, si es reseller, ya se haya
   * resuelto su precio configurado — úsalo para no cobrar/mostrar de más
   * mientras tanto (ver getPrice). */
  loading: boolean;
  /** `currentPrice` es `services.price` (durante una promoción de precio,
   * el precio promo). `promoRegularPrice` es el precio regular si hay promo
   * activa; si no se pasa, se busca en el snapshot de servicesStore. */
  getPrice: (serviceId: string, currentPrice: number, promoRegularPrice?: number | null) => number;
  /** Lo que pagaría ESTA persona si no hubiera rebaja: el precio regular
   * público para un cliente; su precio de reseller normal para un reseller.
   * Es la base del precio tachado y del "-X%" — contra el regular público,
   * un reseller veía un % que no era su ahorro real. */
  getPriceWithoutPromo: (serviceId: string, currentPrice: number, promoRegularPrice?: number | null) => number;
}

/**
 * El rol (reseller o no) ya se resuelve una sola vez, al iniciar sesión, en
 * useAuth()/refreshProfile — este hook NO vuelve a consultarlo por su cuenta
 * (antes lo hacía, y esa segunda consulta corriendo en paralelo era la causa
 * de que la pantalla mostrara primero el precio de cliente normal y luego,
 * un instante después, el precio real del reseller).
 *
 * Los precios configurados (defaults + fila propia) se leen del store
 * compartido `resellerPriceStore.ts` — antes este hook los pedía por su
 * cuenta en cada instancia (una por cada ProductCard/ServiceCard del
 * catálogo), multiplicando la misma consulta por cada producto en pantalla.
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

  const applySnapshot = useCallback(() => {
    const snapshot = getResellerPricesSnapshot();
    if (!snapshot) return;
    setResellerPrices(snapshot);
    setPricesLoading(false);
  }, []);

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

    setPricesLoading(true);
    const unsubscribe = subscribeToResellerPrices(user.id, applySnapshot);
    // Si el snapshot ya estaba cacheado (otra tarjeta ya lo pidió antes), no
    // hay notify() que dispare applySnapshot — nos aseguramos de aplicarlo ya.
    applySnapshot();
    return unsubscribe;
  }, [demoMode, authLoading, user?.id, isReseller, applySnapshot]);

  const getPrice = useCallback(
    (serviceId: string, currentPrice: number, promoRegularPrice?: number | null) => {
      if (demoMode) return demoPriceByService[serviceId] ?? currentPrice;
      const promoRegular = promoRegularPrice !== undefined ? promoRegularPrice : getServicePromoRegularPrice(serviceId);
      return resolveResellerUnitPrice(resellerPrices[serviceId], currentPrice, promoRegular);
    },
    [demoMode, demoPriceByService, resellerPrices],
  );

  const getPriceWithoutPromo = useCallback(
    (serviceId: string, currentPrice: number, promoRegularPrice?: number | null) => {
      // Modo demo: la RPC no expone el precio normal del reseller, así que
      // no se muestra rebaja (tachado = precio actual).
      if (demoMode) return demoPriceByService[serviceId] ?? currentPrice;
      const promoRegular = promoRegularPrice !== undefined ? promoRegularPrice : getServicePromoRegularPrice(serviceId);
      return applyResellerPriceEntry(resellerPrices[serviceId], promoRegular ?? currentPrice);
    },
    [demoMode, demoPriceByService, resellerPrices],
  );

  return {
    getPriceWithoutPromo,
    isReseller: demoMode ? true : isReseller,
    loading: demoMode ? demoLoading : (authLoading || pricesLoading),
    getPrice,
  };
}
