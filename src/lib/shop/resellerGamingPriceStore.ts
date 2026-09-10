import { supabase } from '@/integrations/supabase/client';
import { mergeGamingResellerPriceRows, type GamingResellerPriceOverrideRow } from '@/lib/gamingResellerPricing';

/**
 * Equivalente gaming de `resellerPriceStore.ts` — fuente única para
 * `gaming_reseller_price_defaults`/`gaming_reseller_prices` del usuario
 * logueado. Antes `useResellerGamingPrice()` disparaba su propio fetch por
 * cada instancia (GamingTopupGrid se monta 2 veces a la vez en la vista
 * "Todas" del catálogo — una para recargas, otra para gift cards — más
 * GamingTopupDialog/GameLanding), multiplicando la misma consulta.
 */

type Listener = () => void;

let cachedUserId: string | null = null;
let cachedPrices: Record<string, GamingResellerPriceOverrideRow> | null = null;
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener());

async function fetchAndCache(userId: string): Promise<void> {
  try {
    const [defaultsRes, overridesRes] = await Promise.all([
      supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent'),
      supabase
        .from('gaming_reseller_prices')
        .select('gaming_product_id, custom_price, discount_percent')
        .eq('reseller_id', userId),
    ]);

    if (overridesRes.error) {
      console.error('[resellerGamingPriceStore] Error cargando precios de reseller:', overridesRes.error);
      cachedPrices = {};
      return;
    }
    if (defaultsRes.error) {
      console.error('[resellerGamingPriceStore] Error cargando defaults de reseller:', defaultsRes.error);
    }

    cachedPrices = mergeGamingResellerPriceRows(
      (defaultsRes.data ?? []) as GamingResellerPriceOverrideRow[],
      (overridesRes.data ?? []) as GamingResellerPriceOverrideRow[],
    );
  } catch (err) {
    console.error('[resellerGamingPriceStore] Fetch error:', err);
    cachedPrices = {};
  } finally {
    notify();
  }
}

export function subscribeToResellerGamingPrices(userId: string | null, listener: Listener): () => void {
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

export function getResellerGamingPricesSnapshot(): Record<string, GamingResellerPriceOverrideRow> | null {
  return cachedPrices;
}
