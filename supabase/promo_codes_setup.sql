-- ============================================================================
-- Códigos promocionales / referidos — SQL para correr MANUALMENTE en el
-- editor SQL de Supabase. Este repo no tiene migraciones que se apliquen
-- solas (ver supabase/migrations/MIGRATIONS_HISTORY.md) — copia y pega este
-- bloque completo una sola vez antes de que el código nuevo de la app pueda
-- funcionar contra la base real.
--
-- Usa has_role(user_id, role) — la función SECURITY DEFINER que ya existe en
-- este proyecto desde la migración fundacional para chequear roles sin
-- causar recursión en RLS (ver MIGRATIONS_HISTORY.md) — en vez de reinventar
-- el chequeo con un exists() inline sobre user_roles.
--
-- Idempotente: se puede volver a correr completo sin error aunque una
-- corrida anterior haya quedado a medias (create table/add column/policy
-- llevan sus respectivos guards).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. promo_codes — un código, un dueño (referente)
-- ----------------------------------------------------------------------------
create table if not exists public.promo_codes (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  owner_user_id         uuid not null references auth.users(id),
  reward_percentage     numeric(5,2) not null default 0 check (reward_percentage >= 0 and reward_percentage <= 100),
  max_uses              integer not null check (max_uses > 0),
  uses_count            integer not null default 0,
  is_active             boolean not null default true,
  created_by            uuid references auth.users(id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create unique index if not exists promo_codes_code_upper_idx on public.promo_codes (upper(code));
create index if not exists promo_codes_owner_idx on public.promo_codes (owner_user_id);

create or replace trigger set_updated_at
  before update on public.promo_codes
  for each row execute function public.update_updated_at_column();

-- ----------------------------------------------------------------------------
-- 2. promo_code_redemptions — un canje por (código, cliente); también es el
--    historial de auditoría de qué orden usó qué código.
-- ----------------------------------------------------------------------------
create table if not exists public.promo_code_redemptions (
  id                                uuid primary key default gen_random_uuid(),
  promo_code_id                     uuid not null references public.promo_codes(id),
  customer_user_id                  uuid not null references auth.users(id),
  order_id                          uuid references public.orders(id),
  discount_percentage_applied      numeric(5,2) not null,
  owner_reward_percentage_credited numeric(5,2) not null,
  created_at                        timestamptz not null default now(),
  unique (promo_code_id, customer_user_id)
);

create index if not exists promo_code_redemptions_customer_idx on public.promo_code_redemptions (customer_user_id);

-- ----------------------------------------------------------------------------
-- 3. profiles — saldo acumulado del dueño del código
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists pending_discount_percentage numeric(5,2) not null default 0,
  add column if not exists pending_discount_updated_at timestamptz;

-- Nadie debería escribir este saldo directo desde el cliente: solo lo tocan
-- las funciones SECURITY DEFINER de más abajo (que igual ignoran RLS/grants
-- por ser SECURITY DEFINER, pero este revoke es defensa adicional).
revoke update (pending_discount_percentage, pending_discount_updated_at)
  on public.profiles from authenticated;

-- ----------------------------------------------------------------------------
-- 4. Columnas de auditoría — quién usó qué código y qué descuento se aplicó,
--    en cada tabla de pedido/pago (no se reutiliza el campo `notes` libre).
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists promo_code_id                    uuid references public.promo_codes(id),
  add column if not exists promo_discount_percentage        numeric(5,2),
  add column if not exists owner_credit_consumed_percentage numeric(5,2);

alter table public.payment_history
  add column if not exists promo_code_id                    uuid references public.promo_codes(id),
  add column if not exists promo_discount_percentage        numeric(5,2),
  add column if not exists owner_credit_consumed_percentage numeric(5,2);

alter table public.gaming_topup_orders
  add column if not exists discount_percentage numeric(5,2),
  add column if not exists promo_code_id       uuid references public.promo_codes(id);

alter table public.subscriptions
  add column if not exists discount_percentage numeric(5,2),
  add column if not exists promo_code_id       uuid references public.promo_codes(id);

-- ----------------------------------------------------------------------------
-- 5. Tope global de acumulación (app_settings, reutiliza la tabla existente)
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('promo_max_accumulated_percentage', '50')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 6. RLS — tablas nuevas bloqueadas para clientes normales; todo pasa por las
--    RPC de la sección 7 (SECURITY DEFINER).
-- ----------------------------------------------------------------------------
alter table public.promo_codes enable row level security;
alter table public.promo_code_redemptions enable row level security;

drop policy if exists "admin_full_access_promo_codes" on public.promo_codes;
create policy "admin_full_access_promo_codes" on public.promo_codes
  for all using (public.has_role(_user_id => auth.uid(), _role => 'admin'));

drop policy if exists "admin_full_access_promo_redemptions" on public.promo_code_redemptions;
create policy "admin_full_access_promo_redemptions" on public.promo_code_redemptions
  for all using (public.has_role(_user_id => auth.uid(), _role => 'admin'));

-- ----------------------------------------------------------------------------
-- 7a. preview_promo_code — solo lectura, no gasta usos. Se llama al escribir
--     el código en el checkout, antes de confirmar la compra.
-- ----------------------------------------------------------------------------
create or replace function public.preview_promo_code(
  p_code text,
  p_customer_user_id uuid,
  p_cart_item_count integer
) returns table (
  valid boolean,
  reason text,
  promo_code_id uuid,
  discount_percentage numeric
)
language plpgsql security definer set search_path = public as $$
declare
  v_code record;
  v_is_reseller boolean;
  v_already_used boolean;
begin
  -- Solo el propio usuario autenticado puede consultar su elegibilidad — sin
  -- esto, cualquiera podría pasar el id de otra persona y sondear si ya usó
  -- un código dado (información que no le corresponde).
  if p_customer_user_id <> auth.uid() then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;

  select * into v_code from promo_codes where upper(code) = upper(trim(p_code));

  if v_code is null then
    return query select false, 'not_found', null::uuid, null::numeric; return;
  end if;
  if not v_code.is_active then
    return query select false, 'inactive', v_code.id, null::numeric; return;
  end if;
  if v_code.uses_count >= v_code.max_uses then
    return query select false, 'max_uses_reached', v_code.id, null::numeric; return;
  end if;
  if v_code.owner_user_id = p_customer_user_id then
    return query select false, 'self_referral', v_code.id, null::numeric; return;
  end if;

  v_is_reseller := public.has_role(_user_id => p_customer_user_id, _role => 'reseller');
  if v_is_reseller then
    return query select false, 'reseller_ineligible', v_code.id, null::numeric; return;
  end if;

  select exists(
    select 1 from promo_code_redemptions pcr
    where pcr.promo_code_id = v_code.id and pcr.customer_user_id = p_customer_user_id
  ) into v_already_used;
  if v_already_used then
    return query select false, 'already_used', v_code.id, null::numeric; return;
  end if;

  return query select true, null::text, v_code.id,
    (case when p_cart_item_count <= 1 then 30 else 20 end)::numeric;
end;
$$;

grant execute on function public.preview_promo_code(text, uuid, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 7b. redeem_promo_code — mutación atómica, se llama SOLO después de que la
--     orden y las suscripciones/pedidos de esta compra ya se crearon con
--     éxito (nunca antes, para no gastar un uso en una compra abandonada).
-- ----------------------------------------------------------------------------
create or replace function public.redeem_promo_code(
  p_code text,
  p_customer_user_id uuid,
  p_order_id uuid,
  p_cart_item_count integer
) returns table (
  discount_percentage numeric,
  promo_code_id uuid
)
language plpgsql security definer set search_path = public as $$
declare
  v_code record;
  v_discount numeric;
  v_cap numeric;
begin
  -- Sin este chequeo, cualquier usuario autenticado podría llamar esta
  -- función directamente (es security definer, con execute otorgado a
  -- "authenticated") pasando el id de OTRA persona como "cliente", canjeando
  -- un código a su nombre sin su conocimiento y sin que haya pasado por el
  -- checkout.
  if p_customer_user_id <> auth.uid() then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;

  -- Igual de importante: la orden debe ser una compra real de este mismo
  -- usuario — si no, cualquiera podría reusar una orden vieja (o cualquier
  -- id de orden existente) para canjear un código sin haber pagado el
  -- descuento correspondiente.
  if not exists (select 1 from orders where id = p_order_id and user_id = auth.uid()) then
    raise exception 'ORDER_NOT_FOUND_FOR_USER' using errcode = 'P0001';
  end if;

  select * into v_code from promo_codes where upper(code) = upper(trim(p_code)) for update;

  if v_code is null or not v_code.is_active or v_code.uses_count >= v_code.max_uses
     or v_code.owner_user_id = p_customer_user_id then
    raise exception 'PROMO_CODE_INVALID' using errcode = 'P0001';
  end if;

  if public.has_role(_user_id => p_customer_user_id, _role => 'reseller') then
    raise exception 'PROMO_CODE_RESELLER_INELIGIBLE' using errcode = 'P0001';
  end if;

  v_discount := case when p_cart_item_count <= 1 then 30 else 20 end;

  -- El unique(promo_code_id, customer_user_id) es la garantía real de
  -- "una vez por cliente"; si ya existe, este insert falla y la excepción
  -- interrumpe la transacción completa (no queda uses_count incrementado).
  insert into promo_code_redemptions
    (promo_code_id, customer_user_id, order_id, discount_percentage_applied, owner_reward_percentage_credited)
  values (v_code.id, p_customer_user_id, p_order_id, v_discount, v_code.reward_percentage);

  update promo_codes set uses_count = uses_count + 1, updated_at = now() where id = v_code.id;

  select coalesce(value::numeric, 50) into v_cap
    from app_settings where key = 'promo_max_accumulated_percentage';

  update profiles
    set pending_discount_percentage = least(pending_discount_percentage + v_code.reward_percentage, coalesce(v_cap, 50)),
        pending_discount_updated_at = now()
    where user_id = v_code.owner_user_id;

  return query select v_discount, v_code.id;
end;
$$;

grant execute on function public.redeem_promo_code(text, uuid, uuid, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 7c. consume_pending_discount — lee y resetea a 0 el saldo del dueño de
--     forma atómica. Se llama solo tras una compra exitosa del propio dueño.
-- ----------------------------------------------------------------------------
create or replace function public.consume_pending_discount(p_user_id uuid)
returns numeric
language plpgsql security definer set search_path = public as $$
declare v_pct numeric;
begin
  -- Solo el propio dueño del saldo puede consumirlo — sin esto, cualquier
  -- usuario autenticado podría resetear a 0 el crédito acumulado de
  -- cualquier otra persona con solo conocer su user_id.
  if p_user_id <> auth.uid() then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;

  select pending_discount_percentage into v_pct from profiles where user_id = p_user_id for update;
  if v_pct is null or v_pct <= 0 then return 0; end if;
  update profiles set pending_discount_percentage = 0, pending_discount_updated_at = now()
    where user_id = p_user_id;
  return v_pct;
end;
$$;

grant execute on function public.consume_pending_discount(uuid) to authenticated;
