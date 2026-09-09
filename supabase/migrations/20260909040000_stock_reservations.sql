-- Reserva temporal del último cupo de stock de un servicio individual
-- (get_public_stock, no combos: los combos dependen del stock de sus
-- servicios individuales, no de un cupo propio). Se dispara desde el
-- frontend cuando un cliente ya tiene 1 unidad en el carrito y trata de
-- agregar una segunda que excedería el stock real (ver
-- useLastSlotReservation.ts) — reserva el cupo por 30 minutos a su nombre
-- para que get_public_stock() lo muestre sin stock a todos los demás
-- clientes, y se libera sola pasado ese tiempo si no completa la compra
-- (expiración perezosa: se filtra expires_at > now() en la propia consulta,
-- sin necesidad de pg_cron, que este proyecto no tiene).
--
-- IMPORTANTE: este archivo no se aplica solo contra producción — hay que
-- pegarlo a mano en el SQL Editor de Supabase, igual que el resto de las
-- funciones/triggers de este proyecto (ver MIGRATIONS_HISTORY.md).

create table if not exists public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  service_name_key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  quantity integer not null default 1,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, service_name_key)
);

alter table public.stock_reservations enable row level security;

drop policy if exists "users manage their own stock reservations" on public.stock_reservations;
create policy "users manage their own stock reservations"
  on public.stock_reservations
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop function if exists public.reserve_last_stock_slot(text, integer);
create or replace function public.reserve_last_stock_slot(p_service_name_key text, p_ttl_minutes integer default 30)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  -- Housekeeping oportunista: no hay cron en este proyecto, así que se
  -- limpian reservas vencidas de cualquier usuario en cada nueva reserva
  -- para que la tabla no acumule filas muertas indefinidamente.
  delete from public.stock_reservations where expires_at < now();

  insert into public.stock_reservations (service_name_key, user_id, quantity, expires_at)
  values (trim(lower(p_service_name_key)), auth.uid(), 1, now() + (p_ttl_minutes || ' minutes')::interval)
  on conflict (user_id, service_name_key)
  do update set expires_at = excluded.expires_at, quantity = 1;
end;
$function$;

grant execute on function public.reserve_last_stock_slot(text, integer) to authenticated;

drop function if exists public.release_stock_reservation(text);
create or replace function public.release_stock_reservation(p_service_name_key text)
 returns void
 language sql
 security definer
 set search_path to 'public'
as $function$
  delete from public.stock_reservations
  where user_id = auth.uid() and service_name_key = trim(lower(p_service_name_key));
$function$;

grant execute on function public.release_stock_reservation(text) to authenticated;

-- get_public_stock() queda idéntica a la versión vigente en
-- supabase/migrations/20260904030000_combo_item_status_in_stock_functions.sql,
-- solo se agrega la CTE active_reservations (mismo patrón que
-- pending_by_name) y se resta en el SELECT final.
create or replace function public.get_public_stock()
 returns table(service_name text, profiles_available bigint)
 language sql
 stable security definer
 set search_path to 'public', 'extensions'
as $function$
 with capacity as (
   select pa.id, trim(lower(pa.service_name)) as service_key, pa.total_profiles, pa.force_available
   from public.provider_accounts pa
   where pa.is_active = true
 ),
 individual_usage as (
   select c.id, count(s.id) as used
   from capacity c
   left join public.subscriptions s on s.provider_account_id = c.id and s.status not in ('cancelled', 'expired', 'rejected')
   group by c.id
 ),
 combo_usage as (
   select c.id, count(m.id) as used
   from capacity c
   left join (
     select ci.id, ci.provider_account_id
     from public.combo_subscription_items ci
     join public.subscriptions cs on cs.id = ci.subscription_id
     where ci.status not in ('cancelled', 'expired', 'rejected') and ci.provider_account_id is not null
   ) m on m.provider_account_id = c.id
   group by c.id
 ),
 by_name as (
   select c.service_key, sum(c.total_profiles) as total_profiles, sum(coalesce(iu.used, 0)) as individual_used, sum(coalesce(cu.used, 0)) as combo_used, bool_or(c.force_available) as force_available
   from capacity c
   left join individual_usage iu on iu.id = c.id
   left join combo_usage cu on cu.id = c.id
   group by c.service_key
 ),
 extra_bonus_by_target as (
   select trim(lower(pa.extra_profile_target_service)) as service_key, count(*) * 2 as bonus_capacity,
     sum(
       (case when nullif(btrim(pa.extra_profile_email_1), '') is not null then 1 else 0 end) +
       (case when nullif(btrim(pa.extra_profile_email_2), '') is not null then 1 else 0 end)
     ) as bonus_used
   from public.provider_accounts pa
   where pa.is_active = true and pa.extra_profile_target_service is not null and btrim(pa.extra_profile_target_service) <> ''
   group by trim(lower(pa.extra_profile_target_service))
 ),
 pending_individual as (
   select trim(lower(s.service_name)) as service_key, count(*) as pending_count
   from public.subscriptions s
   left join public.services sv on sv.id = s.service_id
   where s.status not in ('cancelled', 'expired', 'rejected')
     and s.credential_email is null
     and (
       sv.account_type is null or lower(sv.account_type) like '%perfil%' or lower(sv.account_type) like '%pantalla%'
     )
   group by trim(lower(s.service_name))
 ),
 pending_combo as (
   select trim(lower(ci.service_name)) as service_key, count(*) as pending_count
   from public.combo_subscription_items ci
   join public.subscriptions cs on cs.id = ci.subscription_id
   left join public.services sv on sv.id = ci.service_id
   where ci.status not in ('cancelled', 'expired', 'rejected')
     and ci.credential_email is null
     and (
       sv.account_type is null or lower(sv.account_type) like '%perfil%' or lower(sv.account_type) like '%pantalla%'
     )
   group by trim(lower(ci.service_name))
 ),
 pending_by_name as (
   select service_key, sum(pending_count) as pending_count
   from (
     select * from pending_individual
     union all
     select * from pending_combo
   ) p
   group by service_key
 ),
 active_reservations as (
   select service_name_key as service_key, sum(quantity) as reserved_count
   from public.stock_reservations
   where expires_at > now()
   group by service_name_key
 ),
 all_keys as (
   select service_key from by_name
   union
   select service_key from extra_bonus_by_target
   union
   select service_key from active_reservations
 )
 select ak.service_key as service_name,
   case
     when coalesce(bn.force_available, false) then greatest(
       coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0) - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0) - coalesce(pn.pending_count, 0) - coalesce(ar.reserved_count, 0),
       1
     )
     else coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0) - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0) - coalesce(pn.pending_count, 0) - coalesce(ar.reserved_count, 0)
   end as profiles_available
 from all_keys ak
 left join by_name bn on bn.service_key = ak.service_key
 left join extra_bonus_by_target eb on eb.service_key = ak.service_key
 left join pending_by_name pn on pn.service_key = ak.service_key
 left join active_reservations ar on ar.service_key = ak.service_key;
$function$;
