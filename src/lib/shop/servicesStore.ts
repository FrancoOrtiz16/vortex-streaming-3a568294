import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

/**
 * Fuente única para la tabla `services`: antes `useProducts`, `useServices`
 * y `StandaloneCatalog` pedían esta misma tabla cada uno por su cuenta, con
 * su propio canal de Realtime — cada visita a la home disparaba 3 queries
 * y abría 3 websockets para el mismo dato. Este store hace como máximo 2
 * consultas (una por variante, ver abajo) y 1 solo canal, compartidos por
 * todos los consumidores.
 *
 * Dos variantes, no una: 'public' (is_available=true, is_upcoming=false,
 * lo que necesita cualquier visitante anónimo navegando el catálogo) y
 * 'full' (sin filtrar, solo para quien de verdad necesita ver también lo
 * no disponible — CombosSection calcula el ahorro contra el precio de
 * catálogo de los componentes del combo aunque estén agotados, y el admin
 * necesita ver/editar todo el inventario). Filtrar 'public' en la propia
 * consulta (no solo en el cliente) evita mandarle a cada visitante anónimo
 * de más el detalle de servicios no publicados/agotados en la respuesta
 * de red, aunque la UI nunca los muestre.
 */

const SELECT_COLUMNS =
  'id, name, description, price, category, image_url, badge, plan_type, duration_days, plan_badge, screen_count, quality_label, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, requires_password, is_renewable, color, secondary_color';
// `requires_password` e `is_renewable` son las dos columnas que puede
// faltar todavía en producción hasta que se corra a mano la migración que
// las agrega (ver MIGRATIONS_HISTORY.md) — se van sacando una por una del
// select en cascada, cada una con su propio default, para no perder
// `is_renewable` real solo porque `requires_password` (la más nueva de las
// dos) todavía no existe.
const SELECT_COLUMNS_NO_PASSWORD = SELECT_COLUMNS.replace('requires_password, ', '');
const SELECT_COLUMNS_NO_PASSWORD_NO_RENEWABLE = SELECT_COLUMNS_NO_PASSWORD.replace('is_renewable, ', '');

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
  plan_badge: string | null;
  screen_count: number | null;
  quality_label: string | null;
  sort_order: number;
  is_available: boolean;
  group_name: string | null;
  image_scale: number;
  account_type: string | null;
  tier_name: string | null;
  is_featured: boolean;
  is_upcoming: boolean;
  requires_email: boolean;
  requires_password: boolean;
  is_renewable: boolean;
  color: string | null;
  secondary_color: string | null;
}

export type ServicesVariant = 'public' | 'full';

type Listener = () => void;

const cachedRows: Record<ServicesVariant, ServiceRow[] | null> = { public: null, full: null };
const cachedError: Record<ServicesVariant, string | null> = { public: null, full: null };
const inFlight: Record<ServicesVariant, Promise<void> | null> = { public: null, full: null };
const listeners = new Set<Listener>();
let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const notify = () => listeners.forEach((listener) => listener());

function buildServicesQuery(columns: string, variant: ServicesVariant) {
  let query = supabase.from('services').select(columns).order('sort_order', { ascending: true });
  if (variant === 'public') {
    query = query.eq('is_available', true).eq('is_upcoming', false);
  }
  return query;
}

async function fetchAndCache(variant: ServicesVariant): Promise<void> {
  try {
    const withPassword = await buildServicesQuery(SELECT_COLUMNS, variant);

    let data: Array<Record<string, unknown>> | null = withPassword.data as unknown as Array<Record<string, unknown>> | null;
    let error = withPassword.error;

    // `requires_password` puede no existir todavía si la migración no se
    // corrió a mano en el editor SQL — se reintenta sin ella.
    if (error && isSchemaCacheMissingColumnError(error)) {
      const withoutPassword = await buildServicesQuery(SELECT_COLUMNS_NO_PASSWORD, variant);
      data = ((withoutPassword.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, requires_password: false }));
      error = withoutPassword.error;

      // `is_renewable` es la otra columna que puede faltar (bug histórico ya
      // documentado) — si TAMBIÉN falta, se reintenta sin ninguna de las dos.
      if (error && isSchemaCacheMissingColumnError(error)) {
        const withoutEither = await buildServicesQuery(SELECT_COLUMNS_NO_PASSWORD_NO_RENEWABLE, variant);
        data = ((withoutEither.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({ ...row, requires_password: false, is_renewable: true }));
        error = withoutEither.error;
      }
    }

    if (error) throw error;
    cachedRows[variant] = (data as unknown as ServiceRow[]) ?? [];
    cachedError[variant] = null;
  } catch (err: any) {
    console.error(`[servicesStore:${variant}] Fetch error:`, err);
    cachedError[variant] = err?.message || 'Error al cargar el catálogo';
    // Ante un fallo transitorio se conserva el último snapshot bueno en vez
    // de vaciarlo, para no romper pantallas que ya habían cargado bien.
  } finally {
    notify();
  }
}

function scheduleRefetch() {
  // Debounce: una ráfaga de cambios seguidos en `services` no debe apilar
  // un fetch nuevo por cada evento de Realtime. Solo se refresca la
  // variante que algún consumidor haya pedido alguna vez.
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    (Object.keys(cachedRows) as ServicesVariant[]).forEach((variant) => {
      if (cachedRows[variant] !== null) void fetchAndCache(variant);
    });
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

/** Se suscribe al store para la variante dada: dispara el fetch inicial si
 * hace falta, abre el canal de Realtime compartido si es el primer
 * suscriptor (de cualquier variante), y llama a `listener` cada vez que
 * cambia el snapshot. Devuelve la función de limpieza. */
export function subscribeToServices(variant: ServicesVariant, listener: Listener): () => void {
  listeners.add(listener);
  ensureRealtimeChannel();
  if (!cachedRows[variant] && !inFlight[variant]) {
    inFlight[variant] = fetchAndCache(variant).finally(() => {
      inFlight[variant] = null;
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) teardownRealtimeChannel();
  };
}

export function getServicesSnapshot(variant: ServicesVariant): { rows: ServiceRow[] | null; error: string | null } {
  return { rows: cachedRows[variant], error: cachedError[variant] };
}

/** Fuerza un refetch inmediato de una variante (ej. botón "Reintentar"). */
export function refetchServices(variant: ServicesVariant): Promise<void> {
  return fetchAndCache(variant);
}
