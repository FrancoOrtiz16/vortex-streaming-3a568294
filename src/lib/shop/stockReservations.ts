import { supabase } from '@/integrations/supabase/client';

const RESERVATION_TTL_MINUTES = 30;

/**
 * Reserva el último cupo disponible de un servicio a nombre del usuario
 * logueado por RESERVATION_TTL_MINUTES: mientras esté activa, get_public_stock()
 * la resta para todos los demás clientes (ver useLastSlotReservation.ts,
 * que la dispara cuando agregar una unidad más excedería el stock real).
 * Se libera sola pasado el TTL (expiración perezosa en la propia consulta
 * de stock, sin cron) o antes, vía releaseStockReservation.
 */
export async function reserveLastStockSlot(serviceName: string): Promise<void> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return;
  const { error } = await supabase.rpc('reserve_last_stock_slot', {
    p_service_name_key: key,
    p_ttl_minutes: RESERVATION_TTL_MINUTES,
  });
  if (error) throw error;
}

/** Best-effort: no hay nada que deshacer si falla, solo se limpiaría sola por TTL. */
export async function releaseStockReservation(serviceName: string): Promise<void> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return;
  const { error } = await supabase.rpc('release_stock_reservation', { p_service_name_key: key });
  if (error) console.warn('[stockReservations] Error liberando la reserva de', key, error);
}
