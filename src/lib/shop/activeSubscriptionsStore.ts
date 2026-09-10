import { getUserSubscriptions } from '@/integrations/supabase/subscriptions-helpers';

/**
 * Fuente única para "las suscripciones del usuario logueado" — antes
 * StandaloneCatalog y CombosSection llamaban a getUserSubscriptions(user.id)
 * cada uno por su cuenta, ambos montados a la vez en la home (Index.tsx
 * renderiza <CombosSection /> y <CatalogVault />/<StandaloneCatalog />
 * juntos), así que cada visita de un usuario logueado disparaba la misma
 * consulta dos veces. Es un cache de una sola entrada (un usuario logueado
 * por pestaña a la vez), no una lista por id.
 */

export interface ActiveSubscriptionRow {
  id: string;
  service_id: string | null;
  service_name: string;
  status: string;
  next_renewal?: string;
}

type Listener = () => void;

let cachedUserId: string | null = null;
let cachedRows: ActiveSubscriptionRow[] | null = null;
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener());

async function fetchAndCache(userId: string): Promise<void> {
  try {
    const { data, error } = await getUserSubscriptions(userId);
    cachedRows = !error && data ? (data as ActiveSubscriptionRow[]) : [];
  } catch (err) {
    console.error('[activeSubscriptionsStore] Fetch error:', err);
    cachedRows = [];
  } finally {
    notify();
  }
}

/** Se suscribe al store para el usuario dado (o null si no hay sesión).
 * Dispara el fetch si hace falta (usuario nuevo, o snapshot vacío para el
 * mismo usuario). Devuelve la función de limpieza. */
export function subscribeToActiveSubscriptions(userId: string | null, listener: Listener): () => void {
  listeners.add(listener);

  if (!userId) {
    cachedUserId = null;
    cachedRows = [];
  } else if (userId !== cachedUserId) {
    cachedUserId = userId;
    cachedRows = null;
    inFlight = fetchAndCache(userId).finally(() => {
      inFlight = null;
    });
  } else if (!cachedRows && !inFlight) {
    inFlight = fetchAndCache(userId).finally(() => {
      inFlight = null;
    });
  }

  return () => {
    listeners.delete(listener);
  };
}

export function getActiveSubscriptionsSnapshot(): ActiveSubscriptionRow[] | null {
  return cachedRows;
}
