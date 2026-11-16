import { PREVIEW_WRITE_GUARD_ENABLED, supabase } from '@/integrations/supabase/client';
import { isLovablePreviewEnvironment } from '@/lib/lovablePreview';

/**
 * Promoción de precio por tiempo limitado de un servicio de streaming
 * (Admin → Promociones). Mientras está `active`, la base ya reemplazó
 * `services.price` por `promo_price` y guardó el regular en
 * `services.promo_regular_price`; al vencer lo restaura
 * sync_service_promotions (la llama la web bajo demanda, ver
 * supabase/migrations/20260927000000_service_price_promotions.sql).
 *
 * Por eso el frontend NO calcula un "precio efectivo": `services.price` ya
 * es el precio vigente para todos. Lo único que necesita saber de la promo
 * es el precio regular, para el precio de reseller
 * (resolveResellerUnitPrice en resellerPricing.ts) y para mostrarlo tachado.
 */
export interface ServicePricePromotion {
  id: string;
  service_id: string;
  promo_price: number;
  starts_at: string;
  ends_at: string;
  status: 'scheduled' | 'active' | 'ended' | 'cancelled';
  regular_price: number | null;
  label: string | null;
  created_at: string;
  activated_at: string | null;
  finished_at: string | null;
}

const SYNC_THROTTLE_MS = 30_000;
let lastSyncAt = 0;
let inFlightSync: Promise<void> | null = null;

/**
 * Activa/vence las promos que correspondan. Es la ÚNICA vía: ya no hay
 * pg_cron (se quitó para que la base pueda dormir sin tráfico, ver
 * 20261116000000_unschedule_sync_service_promotions.sql). Se llama al cargar
 * el catálogo, antes de pagar y desde Admin → Promociones. No se llama en
 * preview de Lovable mientras el bloqueo de escrituras esté prendido
 * (PREVIEW_WRITE_GUARD_ENABLED: previewWriteGuard bloquearía la escritura y
 * mostraría un toast en cada carga del catálogo). Nunca tira: un fallo solo
 * se loguea.
 */
export function syncServicePromotions(options: { force?: boolean } = {}): Promise<void> {
  if (PREVIEW_WRITE_GUARD_ENABLED && isLovablePreviewEnvironment()) return Promise.resolve();
  if (inFlightSync) return inFlightSync;
  if (!options.force && Date.now() - lastSyncAt < SYNC_THROTTLE_MS) return Promise.resolve();

  lastSyncAt = Date.now();
  inFlightSync = (async () => {
    try {
      const { error } = await supabase.rpc('sync_service_promotions' as never);
      if (error) console.warn('[servicePricePromotions] No se pudo sincronizar promociones:', error.message);
    } catch (err) {
      console.warn('[servicePricePromotions] Error sincronizando promociones:', err);
    } finally {
      inFlightSync = null;
    }
  })();
  return inFlightSync;
}

/**
 * service_id -> precio regular, solo de los servicios con una promo activa.
 * Devuelve {} ante cualquier error (p. ej. si la migración todavía no se
 * corrió y la columna no existe), para no romper la pantalla que lo use.
 */
export async function fetchPromoRegularPrices(): Promise<Record<string, number>> {
  try {
    const { data, error } = await supabase
      .from('services')
      .select('id, promo_regular_price' as never)
      .not('promo_regular_price' as never, 'is', null);
    if (error || !data) return {};
    const map: Record<string, number> = {};
    (data as unknown as Array<{ id: string; promo_regular_price: number | null }>).forEach((row) => {
      if (row.promo_regular_price !== null && row.promo_regular_price !== undefined) {
        map[row.id] = Number(row.promo_regular_price);
      }
    });
    return map;
  } catch {
    return {};
  }
}

/**
 * ¿Hay que mostrar la rebaja a quien mira? Compara lo que paga ahora contra
 * lo que pagaría sin rebaja (useResellerPrice().getPriceWithoutPromo). Un
 * reseller cuyo precio normal ya era menor que el promo no ve rebaja.
 */
export function isPromoSaving(priceWithoutPromo: number, currentPrice: number): boolean {
  return priceWithoutPromo - currentPrice > 0.005;
}

/** Porcentaje de rebaja redondeado, para el badge "-X%". */
export function promoDiscountPercent(regularPrice: number, promoPrice: number): number {
  if (!(regularPrice > 0) || !(promoPrice < regularPrice)) return 0;
  return Math.round((1 - promoPrice / regularPrice) * 100);
}

const PROMO_END_FORMAT = new Intl.DateTimeFormat('es-VE', {
  timeZone: 'America/Caracas',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** "27/09, 11:59 p. m." en hora de Venezuela, para "Oferta hasta el …". */
export function formatPromoEnd(isoDate: string): string {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? '' : PROMO_END_FORMAT.format(date);
}

const PROMO_END_SHORT_FORMAT = new Intl.DateTimeFormat('es-VE', {
  timeZone: 'America/Caracas',
  day: 'numeric',
  month: 'short',
});

/** "29 sept" en hora de Venezuela, para el pie compacto de las tarjetas. */
export function formatPromoEndShort(isoDate: string): string {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? '' : PROMO_END_SHORT_FORMAT.format(date).replace('.', '');
}
