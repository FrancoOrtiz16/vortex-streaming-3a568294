-- ============================================================================
-- Corrige admin_set_promo_uses(): al editar a mano "Usos ya utilizados" de un
-- código promocional (PromoCodesSection.tsx), la función SOLO actualizaba
-- promo_codes.uses_count (y borraba canjes al bajar el número) pero NUNCA
-- tocaba profiles.pending_discount_percentage — el crédito que gana el
-- DUEÑO del código por cada uso. Un admin marcando "2 usos" a mano para
-- reflejar canjes reales nunca le sumaba nada de crédito al dueño, aunque
-- el contador mostrado en el panel dijera 2/10. Caso real detectado
-- (2026-09-17): usuario 3eff6414-df37-4553-b981-0efbf07f648a con 2 usos
-- registrados y pending_discount_percentage en 0.00.
--
-- Este .sql no se aplica solo — pegar y correr manualmente en el SQL Editor
-- de Supabase (ver supabase/migrations/MIGRATIONS_HISTORY.md).
-- ============================================================================

create or replace function public.admin_set_promo_uses(
  p_promo_code_id uuid,
  p_uses_count integer,
  p_sync_redemptions boolean default true
)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_current integer;
  v_code record;
  v_delta integer;
  v_cap numeric;
begin
  if not public.has_role(_user_id => auth.uid(), _role => 'admin') then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;
  if p_uses_count is null or p_uses_count < 0 then
    raise exception 'INVALID_USES_COUNT' using errcode = 'P0001';
  end if;

  select * into v_code from public.promo_codes where id = p_promo_code_id for update;
  if not found then
    raise exception 'PROMO_CODE_NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_sync_redemptions then
    -- Borra los canjes más recientes hasta que la cantidad registrada
    -- coincida con el contador fijado por el admin: así bajar el número
    -- libera de verdad a esos clientes para volver a usar el código.
    select count(*) into v_current
      from public.promo_code_redemptions where promo_code_id = p_promo_code_id;

    if v_current > p_uses_count then
      delete from public.promo_code_redemptions pcr
      where pcr.id in (
        select id from public.promo_code_redemptions
        where promo_code_id = p_promo_code_id
        order by created_at desc
        limit (v_current - p_uses_count)
      );
    end if;
  end if;

  -- Ajusta el crédito acumulado del dueño según la diferencia entre el
  -- contador viejo y el nuevo: subirlo a mano otorga el mismo crédito que
  -- un canje real (redeem_promo_code), bajarlo lo devuelve. Topado igual
  -- que redeem_promo_code (promo_max_accumulated_percentage) y nunca queda
  -- negativo aunque se baje más de lo que el saldo tenía acumulado.
  v_delta := p_uses_count - v_code.uses_count;
  if v_delta <> 0 and v_code.reward_percentage > 0 then
    select coalesce(value::numeric, 50) into v_cap
      from public.app_settings where key = 'promo_max_accumulated_percentage';

    update public.profiles
      set pending_discount_percentage = greatest(
            least(pending_discount_percentage + (v_delta * v_code.reward_percentage), coalesce(v_cap, 50)),
            0
          ),
          pending_discount_updated_at = now()
      where user_id = v_code.owner_user_id;
  end if;

  update public.promo_codes
    set uses_count = p_uses_count, updated_at = now()
    where id = p_promo_code_id;

  return p_uses_count;
end;
$$;

revoke all on function public.admin_set_promo_uses(uuid, integer, boolean) from public, anon;
grant execute on function public.admin_set_promo_uses(uuid, integer, boolean) to authenticated, service_role;
