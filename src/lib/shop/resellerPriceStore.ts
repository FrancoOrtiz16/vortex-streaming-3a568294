import { supabase } from '@/integrations/supabase/client';
import { mergeResellerPriceRows, type ResellerPriceOverrideRow } from '@/lib/resellerPricing';

/**
 * Fuente única para los precios de reseller (streaming) del usuario
 * logueado — antes `useResellerPrice()` disparaba su propio
 * `Promise.all` contra `reseller_price_defaults`/`reseller_prices` en
 * CADA instancia (una por cada `ProductCard`/`ServiceCard` renderizado,
 * más `HeroSection`/`CombosSection`/`StandaloneCatalog`). Con un catálogo
 * de 20-40 productos, un reseller logueado disparaba decenas de consultas
 * idénticas a las mismas dos tablas en el mismo instante. Cache de una
 * sola entrada (un usuario logueado por pestaña a la vez), mismo patrón
 * que `activeSubscriptionsStore.ts`.
 */

type Listener = () => void;

let cachedUserId: string | null = null;
let cachedPrices: Record<string, ResellerPriceOverrideRow> | null = null;
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener());

async function fetchAndCache(userId: string): Promise<void> {
  try {
    const [defaultsRes, overridesRes] = await Promise.all([
      supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent'),
      supabase
        .from('reseller_prices')
        .select('service_id, custom_price, discount_percent')
        .eq('reseller_id', userId),
    ]);

    if (overridesRes.error) {
      console.error('[resellerPriceStore] Error cargando precios de reseller:', overridesRes.error);
      cachedPrices = {};
      return;
    }
    if (defaultsRes.error) {
      console.error('[resellerPriceStore] Error cargando defaults de reseller:', defaultsRes.error);
    }

    cachedPrices = mergeResellerPriceRows(
      (defaultsRes.data ?? []) as ResellerPriceOverrideRow[],
      (overridesRes.data ?? []) as ResellerPriceOverrideRow[],
    );
  } catch (err) {
    console.error('[resellerPriceStore] Fetch error:', err);
    cachedPrices = {};
  } finally {
    notify();
  }
}

/** Se suscribe al store para el usuario dado (o null si no hay sesión/no es
 * reseller). Dispara el fetch si hace falta. Devuelve la función de limpieza. */
export function subscribeToResellerPrices(userId: string | null, listener: Listener): () => void {
  listeners.add(listener);

  if (!userId) {
    cachedUserId = null;
    cachedPrices = {};
  } else if (userId !== cachedUserId) {
    cachedUserId = userId;
    cachedPrices = null;
    inFlight = fetchAndCache(userId).finally(() => {
      inFlight = null;
    });
  } else if (!cachedPrices && !inFlight) {
    inFlight = fetchAndCache(userId).finally(() => {
      inFlight = null;
    });
  }

  return () => {
    listeners.delete(listener);
  };
}

export function getResellerPricesSnapshot(): Record<string, ResellerPriceOverrideRow> | null {
  return cachedPrices;
}
