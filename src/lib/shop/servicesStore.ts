import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { syncServicePromotions } from '@/lib/servicePricePromotions';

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
 * no disponible — el admin
 * necesita ver/editar todo el inventario). Filtrar 'public' en la propia
 * consulta (no solo en el cliente) evita mandarle a cada visitante anónimo
 * de más el detalle de servicios no publicados/agotados en la respuesta
 * de red, aunque la UI nunca los muestre.
 */

const SELECT_COLUMNS =
  'id, name, description, price, category, image_url, badge, plan_type, duration_days, plan_badge, screen_count, quality_label, sort_order, is_available, group_name, image_scale, account_type, tier_name, is_featured, is_upcoming, requires_email, requires_password, is_renewable, color, secondary_color, promo_regular_price, promo_ends_at, manual_out_of_stock, terms, automatic_delivery';
// Columnas que pueden faltar todavía en producción hasta que se corra a mano
// la migración que las agrega (ver MIGRATIONS_HISTORY.md) — se van sacando
// del select en cascada, la más nueva primero, cada una con su propio
// default, para no perder las que sí existen solo porque falta una más
// nueva. `promo_*` = promociones de precio por tiempo limitado
// (20260927000000_service_price_promotions.sql). `manual_out_of_stock` =
// interruptor de Admin → Stock (20261108020000_manual_out_of_stock.sql).
const OPTIONAL_COLUMN_STEPS: Array<{ columns: string[]; defaults: Record<string, unknown> }> = [
  { columns: ['automatic_delivery'], defaults: { automatic_delivery: false } },
  // `terms` = términos por servicio (20261123000000_service_terms.sql).
  { columns: ['terms'], defaults: { terms: null } },
  { columns: ['manual_out_of_stock'], defaults: { manual_out_of_stock: false } },
  { columns: ['promo_regular_price', 'promo_ends_at'], defaults: { promo_regular_price: null, promo_ends_at: null } },
  { columns: ['requires_password'], defaults: { requires_password: false } },
  { columns: ['is_renewable'], defaults: { is_renewable: true } },
];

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
  /** Precio regular mientras hay una promoción de precio activa (`price` es
   * el precio promo). null = sin promoción. */
  promo_regular_price: number | null;
  /** Fin de la promoción activa (ISO). null = sin promoción. */
  promo_ends_at: string | null;
  /** Apagado a mano en Admin → Stock: se ve "Agotado" y no se puede comprar. */
  manual_out_of_stock: boolean;
  automatic_delivery?: boolean;
  /** Términos propios del servicio (null = texto por defecto, ver serviceTerms.ts). */
  terms: string | null;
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
  // Activa/vence las promociones de precio que ya correspondan ANTES de leer
  // el catálogo: ya no hay pg_cron, así que esta es la vía principal y el
  // primer visitante tras el vencimiento tiene que ver el precio correcto.
  // Nunca tira y está limitada (una vez cada 30 s); además se espera como
  // máximo 2,5 s para que una red lenta no demore la carga del catálogo (si
  // tarda más, el canal Realtime de `services` refresca el precio después).
  await Promise.race([
    syncServicePromotions(),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);

  try {
    let omitted: string[] = [];
    let defaults: Record<string, unknown> = {};
    let result = await buildServicesQuery(SELECT_COLUMNS, variant);

    for (const step of OPTIONAL_COLUMN_STEPS) {
      if (!result.error || !isSchemaCacheMissingColumnError(result.error)) break;
      omitted = [...omitted, ...step.columns];
      defaults = { ...defaults, ...step.defaults };
      const columns = SELECT_COLUMNS.split(', ').filter((column) => !omitted.includes(column)).join(', ');
      result = await buildServicesQuery(columns, variant);
    }

    if (result.error) throw result.error;
    const rows = ((result.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({
      ...defaults,
      ...row,
      promo_regular_price:
        row.promo_regular_price === null || row.promo_regular_price === undefined ? null : Number(row.promo_regular_price),
    }));
    cachedRows[variant] = rows as unknown as ServiceRow[];
    cachedError[variant] = null;
    rebuildPromoRegularPriceIndex();
  } catch (err: any) {
    console.error(`[servicesStore:${variant}] Fetch error:`, err);
    cachedError[variant] = err?.message || 'Error al cargar el catálogo';
    // Ante un fallo transitorio se conserva el último snapshot bueno en vez
    // de vaciarlo, para no romper pantallas que ya habían cargado bien.
  } finally {
    notify();
  }
}

/** service_id -> precio regular de los servicios con promo activa, armado
 * con ambas variantes del snapshot. */
let promoRegularPriceById = new Map<string, number>();

function rebuildPromoRegularPriceIndex() {
  const next = new Map<string, number>();
  (Object.keys(cachedRows) as ServicesVariant[]).forEach((variant) => {
    (cachedRows[variant] ?? []).forEach((row) => {
      if (row.promo_regular_price !== null && row.promo_regular_price !== undefined) {
        next.set(row.id, row.promo_regular_price);
      }
    });
  });
  promoRegularPriceById = next;
}

/** Precio regular de un servicio si tiene una promoción de precio activa
 * según el último snapshot (null si no tiene, o si todavía no se cargó). */
export function getServicePromoRegularPrice(serviceId: string): number | null {
  return promoRegularPriceById.get(serviceId) ?? null;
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
