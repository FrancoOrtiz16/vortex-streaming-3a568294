import { supabase } from '@/integrations/supabase/client';

const RESERVATION_TTL_MINUTES = 30;

/**
 * Intenta reservar atómicamente una unidad más de un servicio (la 1ª o
 * cualquier adicional) a nombre del cliente logueado, por
 * RESERVATION_TTL_MINUTES. La comparación no puede resolverse solo en el
 * frontend contra el stock cacheado: dos clientes distintos podrían leer
 * "1 disponible" al mismo tiempo y quedarse los dos con el mismo cupo. El
 * RPC bloquea las cuentas de proveedor de ese servicio hasta el final de la
 * transacción, así que solo uno de los dos claims concurrentes gana.
 * Devuelve false si ya no queda cupo — el llamador decide qué mostrar
 * (ver useStockClaim.ts).
 */
/** El RPC exige sesión (usa auth.uid() y guarda la reserva a nombre del
 * usuario). Llamarlo sin sesión devolvía "permission denied for function
 * claim_stock_unit" en los logs de Postgres en cada visitante anónimo que
 * agregaba al carrito; se evita la llamada en ese caso. La reserva real
 * ocurre cuando el visitante inicia sesión (obligatorio para comprar). */
async function hasSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session?.user?.id);
}

export async function claimStockUnit(serviceName: string): Promise<boolean> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return true;
  if (!(await hasSession())) return true;
  const { data, error } = await supabase.rpc('claim_stock_unit', {
    p_service_name_key: key,
    p_ttl_minutes: RESERVATION_TTL_MINUTES,
  });
  if (error) {
    console.error('[stockReservations] Error reclamando stock de', key, error);
    // Ante un error de red/servidor no bloqueamos la compra por un problema
    // ajeno al stock real — mismo criterio "sin datos → se asume disponible"
    // que ya usa el chequeo binario de ProductCard.
    return true;
  }
  return data === true;
}

/** Baja en 1 la reserva de este cliente para ese servicio (o la borra si llega a 0) — se usa al bajar la cantidad en el carrito sin sacarlo del todo. */
export async function releaseOneStockUnit(serviceName: string): Promise<void> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return;
  if (!(await hasSession())) return;
  const { error } = await supabase.rpc('release_one_stock_unit', { p_service_name_key: key });
  if (error) console.warn('[stockReservations] Error liberando 1 unidad de', key, error);
}

/** Libera toda la reserva de este cliente para ese servicio — al sacarlo del carrito del todo o al concretar la compra. */
export async function releaseStockReservation(serviceName: string): Promise<void> {
  const key = serviceName.trim().toLowerCase();
  if (!key) return;
  if (!(await hasSession())) return;
  const { error } = await supabase.rpc('release_stock_reservation', { p_service_name_key: key });
  if (error) console.warn('[stockReservations] Error liberando la reserva de', key, error);
}
