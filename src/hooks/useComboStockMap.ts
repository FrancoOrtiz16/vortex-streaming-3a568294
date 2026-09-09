import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface ComboStockRow {
  combo_service_id: string;
  profiles_available: number | null;
}

/** Mismo patrón que useProviderStockMap.ts: `get_combo_stock()` traía la
 * tabla completa una vez por cada tarjeta de combo del catálogo; acá se
 * cachea a nivel de módulo y se comparte entre todas las instancias. */
let comboStockRows: ComboStockRow[] = [];
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const CACHE_MS = 20_000;
// Cuántas instancias montadas del hook tienen enabled=true ahora mismo —
// separado de `listeners` (que incluye también las que no lo necesitan),
// para no pollear get_combo_stock() cuando ninguna tarjeta de combo está
// realmente en pantalla.
let enabledCount = 0;

function notify() {
  listeners.forEach((listener) => listener());
}

// Mismo motivo que useProviderStockMap.ts: antes el stock de combos
// quedaba congelado si el cliente no navegaba/remontaba la tarjeta.
if (typeof window !== 'undefined') {
  setInterval(() => {
    if (enabledCount > 0) void fetchComboStock();
  }, CACHE_MS);
}

function fetchComboStock(): Promise<void> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_combo_stock');
      if (error) {
        console.error('[useComboStockMap] Error loading get_combo_stock:', error);
        return;
      }
      comboStockRows = (data ?? []) as ComboStockRow[];
      fetchedAt = Date.now();
      notify();
    } catch (err) {
      console.error('[useComboStockMap] Error checking get_combo_stock:', err);
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return comboStockRows;
}

/** `enabled`: solo dispara el fetch (compartido) si algún consumidor activo
 * realmente necesita los datos — en ProductCard, únicamente tarjetas de
 * combo lo necesitan. */
export function useComboStockMap(enabled: boolean): ComboStockRow[] {
  useEffect(() => {
    if (!enabled) return;
    enabledCount += 1;
    if (Date.now() - fetchedAt > CACHE_MS) {
      void fetchComboStock();
    }
    return () => {
      enabledCount -= 1;
    };
  }, [enabled]);

  return useSyncExternalStore(subscribe, getSnapshot);
}
