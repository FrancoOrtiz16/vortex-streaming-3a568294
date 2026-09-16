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
begin
  if not public.has_role(_user_id => auth.uid(), _role => 'admin') then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;
  if p_uses_count is null or p_uses_count < 0 then
    raise exception 'INVALID_USES_COUNT' using errcode = 'P0001';
  end if;

  perform 1 from public.promo_codes where id = p_promo_code_id for update;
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

  update public.promo_codes
    set uses_count = p_uses_count, updated_at = now()
    where id = p_promo_code_id;

  return p_uses_count;
end;
$$;

revoke all on function public.admin_set_promo_uses(uuid, integer, boolean) from public, anon;
grant execute on function public.admin_set_promo_uses(uuid, integer, boolean) to authenticated, service_role;