BEGIN;

ALTER TABLE public.provider_accounts ADD COLUMN IF NOT EXISTS stock_creation_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS provider_accounts_stock_creation_request_idx
  ON public.provider_accounts (stock_creation_request_id) WHERE stock_creation_request_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.admin_stock_costs(uuid);
CREATE FUNCTION public.admin_stock_costs(p_account uuid)
RETURNS TABLE(profile_id uuid, amount numeric, currency text, usd_rate numeric, provider text,
  unit_usd numeric, supplier_id uuid, service_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT ON (pc.inventory_profile_id) pc.inventory_profile_id,
    coalesce(pc.purchase_amount, pc.cost_per_account), coalesce(pc.purchase_currency, 'USD'),
    coalesce(pc.purchase_usd_rate, 1), coalesce(pc.purchase_provider, supplier.name),
    pc.cost_per_account / greatest(pc.profiles_per_account, 1), pc.provider_id, pc.service_id
  FROM public.provider_costs pc LEFT JOIN public.providers supplier ON supplier.id = pc.provider_id
  WHERE public.has_role(auth.uid(), 'admin') AND pc.is_active
    AND ((pc.provider_account_id = p_account AND pc.tipo = 'account') OR EXISTS (
      SELECT 1 FROM public.provider_profiles profile
      WHERE profile.id = pc.inventory_profile_id AND profile.provider_account_id = p_account))
  ORDER BY pc.inventory_profile_id, pc.updated_at DESC NULLS LAST, pc.id;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_stock_purchase(
  p_account uuid, p_profile_slot integer, p_amount numeric, p_currency text,
  p_usd_rate numeric, p_provider text, p_supplier uuid, p_service uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  account public.provider_accounts%ROWTYPE;
  supplier public.providers%ROWTYPE;
  profile_id uuid;
  cost_id uuid;
  linked_service uuid := p_service;
  service_ids uuid[];
  sale_price numeric;
  access_email text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT account FROM public.provider_accounts pa WHERE pa.id = p_account FOR UPDATE;
  access_email := public._try_decrypt_legacy(account.credential_email, private.enc_key());

  IF p_profile_slot IS NOT NULL THEN
    SELECT pp.id INTO profile_id FROM public.provider_profiles pp
    WHERE pp.provider_account_id = p_account AND pp.slot = p_profile_slot;
    IF NOT FOUND THEN RAISE EXCEPTION 'El perfil no pertenece a la cuenta'; END IF;
  END IF;

  IF p_supplier IS NOT NULL THEN
    SELECT * INTO STRICT supplier FROM public.providers p WHERE p.id = p_supplier;
    p_provider := supplier.name;
  END IF;

  SELECT pc.id, coalesce(linked_service, pc.service_id) INTO cost_id, linked_service
  FROM public.provider_costs pc
  WHERE (profile_id IS NULL AND pc.tipo = 'account' AND pc.provider_account_id = p_account)
    OR (profile_id IS NOT NULL AND pc.inventory_profile_id = profile_id)
  ORDER BY pc.is_active DESC NULLS LAST, pc.updated_at DESC NULLS LAST, pc.id
  LIMIT 1 FOR UPDATE;
  linked_service := coalesce(p_service, linked_service, supplier.service_id);

  IF cost_id IS NULL AND profile_id IS NULL
    AND private.stock_accounts_by_access(account.service_name, access_email) = ARRAY[p_account] THEN
    -- Un costo anterior ingresado a mano se puede vincular sin duplicarlo.
    SELECT pc.id INTO cost_id FROM public.provider_costs pc
    WHERE pc.tipo = 'account' AND pc.provider_account_id IS NULL
      AND lower(btrim(pc.service_name)) = lower(btrim(account.service_name))
      AND lower(btrim(pc.account_email)) = lower(btrim(access_email))
    ORDER BY pc.is_active DESC NULLS LAST, pc.updated_at DESC NULLS LAST, pc.id
    LIMIT 1 FOR UPDATE;
    IF FOUND THEN
      UPDATE public.provider_costs pc SET provider_account_id = p_account WHERE pc.id = cost_id;
      IF linked_service IS NULL THEN
        SELECT pc.service_id INTO linked_service FROM public.provider_costs pc WHERE pc.id = cost_id;
      END IF;
    END IF;
  END IF;

  IF linked_service IS NULL THEN
    SELECT array_agg(s.id) INTO service_ids FROM public.services s
    WHERE lower(btrim(s.name)) = lower(btrim(account.service_name));
    IF cardinality(service_ids) = 1 THEN linked_service := service_ids[1]; END IF;
  END IF;
  IF linked_service IS NOT NULL THEN
    SELECT s.price INTO sale_price FROM public.services s WHERE s.id = linked_service;
    IF NOT FOUND THEN RAISE EXCEPTION 'El servicio vinculado ya no existe'; END IF;
  END IF;

  PERFORM public.admin_save_stock_cost(p_account, profile_id, p_amount, p_currency, p_usd_rate, p_provider);

  IF cost_id IS NULL THEN
    SELECT pc.id INTO STRICT cost_id FROM public.provider_costs pc
    WHERE (profile_id IS NULL AND pc.tipo = 'account' AND pc.provider_account_id = p_account)
      OR (profile_id IS NOT NULL AND pc.inventory_profile_id = profile_id)
    ORDER BY pc.is_active DESC NULLS LAST, pc.updated_at DESC NULLS LAST, pc.id LIMIT 1;
  END IF;

  UPDATE public.provider_costs pc SET service_name = account.service_name, service_id = linked_service,
    account_email = CASE WHEN profile_id IS NULL THEN access_email END,
    provider_id = p_supplier,
    sale_price_per_profile = CASE WHEN pc.service_id IS DISTINCT FROM linked_service OR pc.sale_price_per_profile IS NULL
      THEN sale_price ELSE pc.sale_price_per_profile END
  WHERE pc.id = cost_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_stock_account(
  p_request_id uuid, p_account jsonb, p_profiles jsonb, p_purchase jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  account_id uuid;
  service_name text := nullif(btrim(p_account->>'service_name'), '');
  access_email text := nullif(btrim(p_account->>'credential_email'), '');
  extra_service text := nullif(btrim(p_account->>'extra_profile_target_service'), '');
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR service_name IS NULL OR access_email IS NULL
    OR jsonb_typeof(p_profiles) IS DISTINCT FROM 'array' OR jsonb_array_length(p_profiles) = 0 THEN
    RAISE EXCEPTION 'Completa el servicio, el correo y los perfiles';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('stock:create:' || p_request_id::text, 0));
  SELECT pa.id INTO account_id FROM public.provider_accounts pa WHERE pa.stock_creation_request_id = p_request_id;
  IF FOUND THEN RETURN account_id; END IF;

  account_id := public.upsert_provider_account(NULL, service_name, access_email,
    nullif(p_account->>'credential_password', ''), nullif(p_account->>'provider_id', ''),
    nullif(p_account->>'expiry_date', '')::date, nullif(p_account->>'notes', ''), jsonb_array_length(p_profiles),
    coalesce((p_account->>'force_available')::boolean, false));

  UPDATE public.provider_accounts SET stock_creation_request_id = p_request_id,
    is_active = coalesce((p_account->>'is_active')::boolean, true), extra_profile_target_service = extra_service,
    extra_profile_email_1 = CASE WHEN extra_service IS NOT NULL THEN nullif(btrim(p_account->>'extra_profile_email_1'), '') END,
    extra_profile_email_2 = CASE WHEN extra_service IS NOT NULL THEN nullif(btrim(p_account->>'extra_profile_email_2'), '') END
  WHERE id = account_id;

  PERFORM public.admin_save_provider_profiles(account_id, p_profiles);
  IF p_purchase IS NOT NULL AND p_purchase <> 'null'::jsonb THEN
    PERFORM public.admin_save_stock_purchase(account_id, (p_purchase->>'profile_slot')::integer,
      (p_purchase->>'amount')::numeric, p_purchase->>'currency', (p_purchase->>'usd_rate')::numeric,
      p_purchase->>'provider', (p_purchase->>'supplier_id')::uuid, (p_purchase->>'service_id')::uuid);
  END IF;
  RETURN account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_stock_costs(uuid),
  public.admin_save_stock_purchase(uuid, integer, numeric, text, numeric, text, uuid, uuid),
  public.admin_create_stock_account(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stock_costs(uuid),
  public.admin_save_stock_purchase(uuid, integer, numeric, text, numeric, text, uuid, uuid),
  public.admin_create_stock_account(uuid, jsonb, jsonb, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
