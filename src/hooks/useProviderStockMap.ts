import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isPageVisible, onPageVisible } from '@/lib/pageVisibility';

/**
 * `get_public_stock()` trae la tabla de stock completa (no filtrada por
 * producto) — antes cada `ProductCard` del catálogo la pedía por su cuenta
 * en su propio useEffect, disparando una llamada idéntica por cada
 * tarjeta renderizada (una por cada servicio del catálogo, en la pantalla
 * de más tráfico del sitio). Acá se cachea a nivel de módulo y se comparte
 * entre todas las instancias que monten el hook al mismo tiempo — mismo
 * patrón que cartStore.ts (estado de módulo + listeners vía
 * useSyncExternalStore), sin necesidad de subir el fetch a un componente
 * padre y tener que pasarlo como prop por todos los lugares que renderizan
 * ProductCard.
 */
let stockMap = new Map<string, number>();
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const CACHE_MS = 20_000;

function notify() {
  listeners.forEach((listener) => listener());
}

// Antes solo se revisaba el cache al montar cada instancia del hook — si el
// cliente dejaba el catálogo abierto sin navegar (sin desmontar/remontar
// ProductCard), el stock quedaba congelado indefinidamente. Con esto, en
// vez de eso, se reconsulta cada CACHE_MS mientras haya al menos un
// ProductCard/CartPage montado en pantalla — así una reserva liberada por
// otro cliente (ver stockReservations.ts) se refleja sola, sin depender de
// que alguien navegue o recargue la página.
if (typeof window !== 'undefined') {
  // Con la pestaña oculta no se consulta (deja descansar la base); al
  // volver a la pestaña se refresca si el dato ya está viejo.
  setInterval(() => {
    if (listeners.size > 0 && isPageVisible()) void fetchStock();
  }, CACHE_MS);
  onPageVisible(() => {
    if (listeners.size > 0 && Date.now() - fetchedAt > CACHE_MS) void fetchStock();
  });
}

function fetchStock(): Promise<void> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_public_stock');
      if (error) {
        console.error('[useProviderStockMap] Error loading provider_stock:', error);
        return;
      }

      const providerStock = (data ?? []) as Array<{
        service_name?: string | null;
        profiles_available?: number | null;
      }>;

      const nextMap = new Map<string, number>();
      providerStock.forEach((item) => {
        const name = (item.service_name ?? '').trim().toLowerCase();
        if (name) nextMap.set(name, item.profiles_available ?? 0);
      });
      stockMap = nextMap;
      fetchedAt = Date.now();
      notify();
    } catch (err) {
      console.error('[useProviderStockMap] Error checking provider_stock:', err);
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
  return stockMap;
}

export function useProviderStockMap(): Map<string, number> {
  useEffect(() => {
    if (Date.now() - fetchedAt > CACHE_MS) {
      void fetchStock();
    }
  }, []);

  return useSyncExternalStore(subscribe, getSnapshot);
}

/**
 * Fuerza un refetch inmediato, ignorando el cache de 30s — se usa justo
 * después de reservar el último cupo (ver stockReservations.ts) para que la
 * propia pestaña del cliente vea "sin stock" al instante en vez de esperar
 * el próximo ciclo de cache.
 */
export function invalidateProviderStock() {
  fetchedAt = 0;
  void fetchStock();
}
