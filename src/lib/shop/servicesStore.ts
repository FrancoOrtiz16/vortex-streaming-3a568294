import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

/**
 * Fuente única para la tabla `services`: antes `useProducts`, `useServices`
 * y `StandaloneCatalog` pedían esta misma tabla cada uno por su cuenta, con
 * su propio canal de Realtime — cada visita a la home disparaba 3 queries
 * y abría 3 websockets para el mismo dato. Este store hace 1 sola consulta
 * y 1 solo canal, compartidos por los tres (y por cualquier otro consumidor
 * futuro): cada hook solo filtra/mapea el snapshot ya cacheado.
 */

const SELECT_COLUMNS =
  'id, name, description, price, category, image_url, badge, plan_type, duration_days, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, is_renewable, color, secondary_color';
const SELECT_COLUMNS_NO_RENEWABLE = SELECT_COLUMNS.replace('is_renewable, ', '');

export interface ServiceRow {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  badge: string | null;
  plan_type: string | null;
  duration_days: number | null;
  sort_order: number;
  is_available: boolean;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
}

type Listener = () => void;

let cachedRows: ServiceRow[] | null = null;
let cachedError: string | null = null;
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();
let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const notify = () => listeners.forEach((listener) => listener());

async function fetchAndCache(): Promise<void> {
  try {
    const withRenewable = await supabase
      .from('services')
      .select(SELECT_COLUMNS)
      .order('sort_order', { ascending: true });

    let data: Array<Record<string, unknown>> | null = withRenewable.data;
    let error = withRenewable.error;

    // `is_renewable` puede no existir todavía si la migración no se corrió
    // a mano en el editor SQL — se reintenta sin ella (mismo fallback que
    // ya usaban useProducts/useServices/StandaloneCatalog por separado).
    if (error && isSchemaCacheMissingColumnError(error)) {
      const fallback = await supabase
        .from('services')
        .select(SELECT_COLUMNS_NO_RENEWABLE)
        .order('sort_order', { ascending: true });
      data = (fallback.data ?? []).map((row) => ({ ...row, is_renewable: true }));
      error = fallback.error;
    }

    if (error) throw error;
    cachedRows = (data as unknown as ServiceRow[]) ?? [];
    cachedError = null;
  } catch (err: any) {
    console.error('[servicesStore] Fetch error:', err);
    cachedError = err?.message || 'Error al cargar el catálogo';
    // Ante un fallo transitorio se conserva el último snapshot bueno en vez
    // de vaciarlo, para no romper pantallas que ya habían cargado bien.
  } finally {
    notify();
  }
}

function scheduleRefetch() {
  // Debounce: una ráfaga de cambios seguidos en `services` no debe apilar
  // un fetch nuevo por cada evento de Realtime.
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void fetchAndCache();
  }, 500);
}

function ensureRealtimeChannel() {
  if (realtimeChannel) return;
  realtimeChannel = supabase
    .channel('services-store-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, scheduleRefetch)
    .subscribe();
}

function teardownRealtimeChannel() {
  if (!realtimeChannel) return;
  supabase.removeChannel(realtimeChannel);
  realtimeChannel = null;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

/** Se suscribe al store: dispara el fetch inicial si hace falta, abre el
 * canal de Realtime compartido si es el primer suscriptor, y llama a
 * `listener` cada vez que el snapshot cambia. Devuelve la función de
 * limpieza (llamar en el cleanup del useEffect del hook consumidor). */
export function subscribeToServices(listener: Listener): () => void {
  listeners.add(listener);
  ensureRealtimeChannel();
  if (!cachedRows && !inFlight) {
    inFlight = fetchAndCache().finally(() => {
      inFlight = null;
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) teardownRealtimeChannel();
  };
}

export function getServicesSnapshot(): { rows: ServiceRow[] | null; error: string | null } {
  return { rows: cachedRows, error: cachedError };
}

/** Fuerza un refetch inmediato (ej. botón "Reintentar" de un hook). */
export function refetchServices(): Promise<void> {
  return fetchAndCache();
}
