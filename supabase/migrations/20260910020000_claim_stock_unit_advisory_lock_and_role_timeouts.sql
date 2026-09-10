-- Rediseño post-incidente 2026-09-10: reducir el alcance del lock de
-- claim_stock_unit() y agregar límites de seguridad a nivel de rol para
-- que ninguna consulta/transacción pueda volver a colgar la base
-- indefinidamente, sea cual sea la causa.
--
-- IMPORTANTE: este archivo no se aplica solo contra producción — hay que
-- pegarlo a mano en el SQL Editor de Supabase, igual que el resto de las
-- funciones/triggers de este proyecto (ver MIGRATIONS_HISTORY.md).

-- 1) Índice que faltaba para el housekeeping de reservas vencidas.
-- claim_stock_unit() corre `delete from stock_reservations where
-- expires_at < now()` en CADA llamada — sin este índice es un seq scan
-- completo de la tabla en cada compra, más caro cuanto más crece la tabla.
create index if not exists idx_stock_reservations_expires_at
  on public.stock_reservations (expires_at);

-- 2) claim_stock_unit() con un lock más liviano y de alcance más chico.
-- Antes: `select ... for update` bloqueaba TODAS las filas de
-- provider_accounts de ese servicio hasta el commit — bajo una ráfaga de
-- compras del mismo servicio, cada claim esperaba al anterior en fila, Y
-- de paso competía sin necesidad con cualquier UPDATE de un admin sobre
-- esas mismas cuentas (edición de catálogo, por ejemplo).
-- Ahora: un advisory lock transaccional (pg_advisory_xact_lock), con clave
-- = el propio nombre del servicio. Sigue dando la misma exclusión mutua
-- que de verdad hace falta (dos clientes no pueden leer "1 disponible" al
-- mismo tiempo y quedarse los dos con el cupo), pero:
--   - No toca ninguna fila real de provider_accounts, así que no compite
--     con ediciones de catálogo del admin ni con ninguna otra consulta.
--   - Es más barato de tomar/soltar que un lock sobre N filas de heap.
--   - Sigue respetando `lock_timeout` (ya en 5s desde la migración
--     anterior): si no consigue el lock rápido, falla en vez de encolarse
--     sin límite — y stockReservations.ts ya trata cualquier error del
--     RPC como "no bloquear la compra", así que esto sigue siendo seguro.
-- El housekeeping de reservas vencidas se movió ANTES de tomar el lock:
-- no necesita exclusión mutua (es un delete de filas ya vencidas de
-- cualquier usuario), así que ya no alarga la sección crítica que sí
-- necesita serializarse por servicio.
create or replace function public.claim_stock_unit(p_service_name_key text, p_ttl_minutes integer default 30)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
 set lock_timeout to '5s'
as $function$
declare
  v_key text := trim(lower(p_service_name_key));
  v_current_qty integer;
  v_available bigint;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  -- Housekeeping oportunista (fuera del lock, no necesita serializarse):
  -- no hay cron en este proyecto, así que se limpian reservas vencidas de
  -- cualquier usuario en cada claim para que la tabla no acumule filas
  -- muertas indefinidamente.
  delete from public.stock_reservations where expires_at < now();

  -- Serializa los reclamos concurrentes de ESTE servicio puntual (otros
  -- servicios no se ven afectados) sin bloquear ninguna fila real.
  perform pg_advisory_xact_lock(hashtextextended('claim_stock_unit:' || v_key, 0));

  select coalesce(quantity, 0) into v_current_qty
  from public.stock_reservations
  where service_name_key = v_key and user_id = auth.uid();

  select profiles_available into v_available
  from public.get_public_stock()
  where service_name = v_key;

  -- Sin fila en get_public_stock (servicio sin cuentas de proveedor
  -- asociadas, ej. "Cuenta Completa") no hay nada que reclamar — se deja
  -- pasar, mismo criterio "sin datos → se asume disponible" que ya usa el
  -- chequeo binario del frontend.
  if v_available is null then
    return true;
  end if;

  -- get_public_stock() ya resta las reservas activas de TODOS los
  -- usuarios (incluida la propia, si existe) al calcular v_available, así
  -- que alcanza con pedir que quede al menos 1 más disponible.
  if v_available < 1 then
    return false;
  end if;

  insert into public.stock_reservations (service_name_key, user_id, quantity, expires_at)
  values (v_key, auth.uid(), coalesce(v_current_qty, 0) + 1, now() + (p_ttl_minutes || ' minutes')::interval)
  on conflict (user_id, service_name_key)
  do update set expires_at = excluded.expires_at, quantity = excluded.quantity;

  return true;
end;
$function$;

grant execute on function public.claim_stock_unit(text, integer) to authenticated;

-- 3) Red de seguridad a nivel de rol: ninguna consulta/transacción de
-- `anon`/`authenticated` (los roles que usa PostgREST para las requests de
-- la app) debería poder colgarse ni quedar "idle in transaction" para
-- siempre. Esto es lo que hoy nos hubiera evitado que una sola sesión
-- trabada agotara el pool de conexiones y tumbara la base para todo el
-- mundo.
--   - statement_timeout: ninguna query individual corre más de 20s.
--   - idle_in_transaction_session_timeout: si algo abre una transacción y
--     se queda sin hacer nada (una conexión colgada, un cliente que se
--     desconectó a mitad de camino), se mata a los 15s en vez de quedarse
--     ocupando una conexión del pool indefinidamente.
-- Si en el futuro una consulta legítima (ej. el fetchAll() del panel
-- admin con muchas suscripciones) empieza a fallar con "canceling
-- statement due to statement timeout", es señal de que esa consulta
-- necesita optimizarse (paginar, no traer todo de una), no de que haya
-- que subir el timeout a ciegas.
alter role authenticated set statement_timeout = '20s';
alter role authenticated set idle_in_transaction_session_timeout = '15s';
alter role anon set statement_timeout = '20s';
alter role anon set idle_in_transaction_session_timeout = '15s';
