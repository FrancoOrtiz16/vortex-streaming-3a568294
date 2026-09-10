import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';

/**
 * Fuente única para `gaming_products` — antes GameLanding, GamingTopupGrid,
 * GamingTopupDialog, StandaloneCatalog y GamingResellerPricingSection
 * (admin) llamaban a `useGamingProducts()` cada uno por su cuenta, y cada
 * instancia abría su propia consulta + su propio canal de Realtime. Cuando
 * dos de esos componentes están montados a la vez (ej. el catálogo y el
 * grid de recargas que renderiza adentro), eso son 2 queries y 2 websockets
 * para el mismo dato. Este store hace 1 sola consulta y 1 solo canal.
 */

const BASE_COLUMNS =
  'id, game_name, package_name, denomination_amount, price, requires_player_id, player_id_label, requires_server_id, server_id_label, requires_email, image_url, image_scale, badge, sort_order, is_available, is_featured';

export interface GamingProduct {
  id: string;
  game_name: string;
  package_name: string;
  denomination_amount: number | null;
  price: number;
  category: string;
  requires_player_id: boolean;
  player_id_label: string;
  requires_server_id: boolean;
  server_id_label: string;
  requires_email: boolean;
  image_url: string | null;
  image_scale: number;
  badge: string | null;
  sort_order: number;
  is_available: boolean;
  is_featured: boolean;
}

type Listener = () => void;

let cachedRows: GamingProduct[] | null = null;
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();
let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const notify = () => listeners.forEach((listener) => listener());

async function fetchAndCache(): Promise<void> {
  try {
    const withCategory = await supabase
      .from('gaming_products')
      .select(`${BASE_COLUMNS}, category`)
      .eq('is_available', true)
      .order('game_name', { ascending: true })
      .order('sort_order', { ascending: true });

    let data: any[] | null = withCategory.data;
    let error: any = withCategory.error;

    // La columna `category` (categoría Gift Card) puede no existir todavía
    // si la migración no se corrió a mano en el editor SQL — en ese caso
    // se sigue mostrando el catálogo normalmente, tratando todo como
    // recarga ('topup').
    if (error && isSchemaCacheMissingColumnError(error)) {
      const fallback = await supabase
        .from('gaming_products')
        .select(BASE_COLUMNS)
        .eq('is_available', true)
        .order('game_name', { ascending: true })
        .order('sort_order', { ascending: true });
      data = fallback.data;
      error = fallback.error;
    }

    if (error) throw error;
    cachedRows = ((data as any[]) || []).map((row) => ({ category: 'topup', ...row })) as GamingProduct[];
  } catch (err) {
    console.error('[gamingProductsStore] Fetch error:', err);
    // Ante un fallo transitorio se conserva el último snapshot bueno en vez
    // de vaciarlo, para no romper pantallas que ya habían cargado bien.
  } finally {
    notify();
  }
}

function scheduleRefetch() {
  // Debounce: una ráfaga de recargas/cambios seguidos no debe apilar un
  // fetch nuevo por cada evento de Realtime.
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void fetchAndCache();
  }, 500);
}

function ensureRealtimeChannel() {
  if (realtimeChannel) return;
  realtimeChannel = supabase
    .channel('gaming-products-store-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_products' }, scheduleRefetch)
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

export function subscribeToGamingProducts(listener: Listener): () => void {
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

export function getGamingProductsSnapshot(): GamingProduct[] | null {
  return cachedRows;
}
