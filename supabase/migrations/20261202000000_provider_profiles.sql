ALTER TABLE public.services ADD COLUMN automatic_delivery boolean NOT NULL DEFAULT false;

CREATE TABLE public.provider_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_account_id uuid NOT NULL REFERENCES public.provider_accounts(id) ON DELETE CASCADE,
  slot integer NOT NULL CHECK (slot > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  encrypted_pin text,
  blocked boolean NOT NULL DEFAULT false,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  combo_item_id uuid REFERENCES public.combo_subscription_items(id) ON DELETE SET NULL,
  UNIQUE (provider_account_id, slot),
  UNIQUE (combo_item_id)
);
CREATE UNIQUE INDEX provider_profiles_individual_subscription
  ON public.provider_profiles(subscription_id) WHERE combo_item_id IS NULL;
ALTER TABLE public.provider_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_profiles FROM PUBLIC, anon, authenticated;

CREATE TRIGGER archive_deleted_provider_profiles AFTER DELETE ON public.provider_profiles
  FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE FUNCTION public.admin_provider_profiles(p_account uuid)
RETURNS TABLE(id uuid, slot integer, name text, has_pin boolean, status text, subscription_code text, available boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT pp.id, pp.slot, pp.name, pp.encrypted_pin IS NOT NULL,
    CASE WHEN pp.blocked THEN 'blocked' WHEN pp.subscription_id IS NOT NULL THEN 'assigned' ELSE 'available' END,
    coalesce(s.subscription_code, s.id::text),
    NOT pp.blocked AND pp.subscription_id IS NULL AND pa.is_active IS TRUE
      AND (pa.expiry_date IS NULL OR pa.expiry_date >= current_date)
      AND pp.slot <= pa.total_profiles
  FROM public.provider_profiles pp
  JOIN public.provider_accounts pa ON pa.id = pp.provider_account_id
  LEFT JOIN public.subscriptions s ON s.id = pp.subscription_id
  WHERE pa.id = p_account AND public.has_role(auth.uid(), 'admin')
  ORDER BY pp.slot;
$$;

CREATE FUNCTION public.admin_save_provider_profiles(p_account uuid, p_profiles jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  account_capacity integer;
  profile record;
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT total_profiles INTO STRICT account_capacity
  FROM public.provider_accounts WHERE id = p_account FOR UPDATE;
  IF jsonb_array_length(p_profiles) <> account_capacity THEN
    RAISE EXCEPTION 'La cantidad de perfiles no coincide con la cuenta';
  END IF;
  IF EXISTS (SELECT 1 FROM public.provider_profiles
    WHERE provider_account_id = p_account AND slot > account_capacity AND subscription_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Hay perfiles asignados fuera del nuevo cupo';
  END IF;

  FOR profile IN
    SELECT ordinality::int AS slot, value->>'name' AS name, value->>'pin' AS pin,
      coalesce((value->>'blocked')::boolean, false) AS blocked
    FROM jsonb_array_elements(p_profiles) WITH ORDINALITY
  LOOP
    INSERT INTO public.provider_profiles AS existing (provider_account_id, slot, name, encrypted_pin, blocked)
    VALUES (p_account, profile.slot, btrim(profile.name),
      CASE WHEN nullif(profile.pin, '') IS NOT NULL
        THEN encode(pgp_sym_encrypt(profile.pin, private.enc_key()), 'base64') END, profile.blocked)
    ON CONFLICT (provider_account_id, slot) DO UPDATE
    SET name = excluded.name, blocked = excluded.blocked,
        encrypted_pin = CASE WHEN profile.pin IS NULL THEN existing.encrypted_pin ELSE excluded.encrypted_pin END
    WHERE existing.subscription_id IS NULL;
  END LOOP;
  DELETE FROM public.provider_profiles WHERE provider_account_id = p_account AND slot > account_capacity;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_provider_profiles(uuid), public.admin_save_provider_profiles(uuid,jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_provider_profiles(uuid), public.admin_save_provider_profiles(uuid,jsonb)
  TO authenticated;
