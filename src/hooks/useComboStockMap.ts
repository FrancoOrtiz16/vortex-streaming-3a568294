import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isPageVisible, onPageVisible } from '@/lib/pageVisibility';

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
  // Con la pestaña oculta no se consulta (deja descansar la base); al
  // volver a la pestaña se refresca si el dato ya está viejo.
  setInterval(() => {
    if (enabledCount > 0 && isPageVisible()) void fetchComboStock();
  }, CACHE_MS);
  onPageVisible(() => {
    if (enabledCount > 0 && Date.now() - fetchedAt > CACHE_MS) void fetchComboStock();
  });
}

function fetchComboStock(): Promise<void> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const [stockRes, manualRes, itemsRes] = await Promise.all([
        supabase.rpc('get_combo_stock'),
        // Servicios apagados a mano en Admin → Stock. Puede fallar si la
        // columna todavía no existe (20261108020000): se ignora.
        supabase.from('services').select('id').eq('manual_out_of_stock' as 'id', true as never),
        supabase.from('combo_items').select('combo_service_id, included_service_id'),
      ]);
      if (stockRes.error) {
        console.error('[useComboStockMap] Error loading get_combo_stock:', stockRes.error);
        return;
      }
      const rows = ((stockRes.data ?? []) as ComboStockRow[]).map((row) => ({ ...row }));
      // Un combo que incluye un servicio apagado (o que está apagado él
      // mismo) queda agotado, igual que valida el trigger
      // block_manual_out_of_stock_purchase en la base.
      const manualIds = new Set(((manualRes.error ? [] : manualRes.data) ?? []).map((row) => (row as { id: string }).id));
      if (manualIds.size > 0) {
        const blockedCombos = new Set(manualIds);
        ((itemsRes.error ? [] : itemsRes.data) ?? []).forEach((item) => {
          const { combo_service_id, included_service_id } = item as { combo_service_id: string; included_service_id: string };
          if (manualIds.has(included_service_id)) blockedCombos.add(combo_service_id);
        });
        blockedCombos.forEach((comboId) => {
          const existing = rows.find((row) => row.combo_service_id === comboId);
          // (Un id que no es combo queda como fila de más, pero solo se
          // busca por el id de una tarjeta de combo.)
          if (existing) existing.profiles_available = 0;
          else rows.push({ combo_service_id: comboId, profiles_available: 0 });
        });
      }
      comboStockRows = rows;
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
