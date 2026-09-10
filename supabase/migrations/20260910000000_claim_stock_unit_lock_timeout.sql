-- Incidente 2026-09-10: varias compras seguidas del mismo servicio dejaron
-- la web entera colgada ("no agarra nada"). Causa: claim_stock_unit()
-- (agregada el día anterior, 20260909040000_stock_reservations.sql) hace
-- `select ... for update` sobre las filas de provider_accounts de ese
-- servicio, y esa espera no tenía ningún límite de tiempo. Si algo retenía
-- ese lock más de la cuenta (otra transacción abierta, una sesión colgada
-- en el SQL Editor, el propio pico de tráfico saturando el pool), cada
-- claim nuevo se quedaba esperando indefinidamente — y como el resto de la
-- app tampoco tenía timeout (ver fix en public/sw.js), el navegador de
-- todo el mundo se sentía trabado, no solo el de quien estaba comprando.
--
-- Fix: agregar `set lock_timeout to '5s'` a la función. Si no consigue el
-- lock en 5 segundos, PostgREST devuelve un error en vez de colgar la
-- conexión — y stockReservations.ts (claimStockUnit) ya trata cualquier
-- error del RPC como "no bloquear la compra por un problema ajeno al
-- stock real" (deja pasar, mismo criterio que ya usaba para errores de
-- red), así que este cambio no puede tumbar un checkout legítimo.
--
-- No cambia ninguna lógica de negocio, solo agrega el límite de tiempo —
-- se pega la función completa porque `create or replace function` no
-- permite agregar un `set` suelto sin reescribir el cuerpo entero.
--
-- IMPORTANTE: este archivo no se aplica solo contra producción — hay que
-- pegarlo a mano en el SQL Editor de Supabase, igual que el resto de las
-- funciones/triggers de este proyecto (ver MIGRATIONS_HISTORY.md).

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

  -- Serializa los reclamos concurrentes de este servicio: bloquea tanto las
  -- cuentas cuyo service_name coincide como las que le aportan cupo extra
  -- (extra_profile_target_service, ver get_public_stock) hasta el final de
  -- esta transacción — dos llamadas a la vez para el mismo servicio quedan
  -- en fila, la segunda ve el cupo ya descontado por la primera. Con
  -- lock_timeout en 5s, si la fila queda demasiado tiempo, se corta con
  -- error en vez de colgar la conexión indefinidamente.
  perform 1 from public.provider_accounts
    where is_active = true
      and (trim(lower(service_name)) = v_key or trim(lower(extra_profile_target_service)) = v_key)
    for update;

  -- Housekeeping oportunista: no hay cron en este proyecto, así que se
  -- limpian reservas vencidas de cualquier usuario en cada claim para que
  -- la tabla no acumule filas muertas indefinidamente.
  delete from public.stock_reservations where expires_at < now();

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
