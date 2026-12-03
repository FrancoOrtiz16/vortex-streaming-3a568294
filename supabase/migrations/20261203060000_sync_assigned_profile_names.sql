ALTER TABLE public.provider_profiles ADD COLUMN assigned_name text;

CREATE OR REPLACE FUNCTION public.prevent_subscription_sensitive_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  NEW.service_id := OLD.service_id;
  NEW.service_name := OLD.service_name;
  NEW.user_id := OLD.user_id;
  NEW.credential_email := OLD.credential_email;
  NEW.credential_password := OLD.credential_password;
  NEW.provider_account_id := OLD.provider_account_id;
  NEW.custom_price := OLD.custom_price;
  NEW.discount_percentage := OLD.discount_percentage;
  NEW.promo_code_id := OLD.promo_code_id;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;
  NEW.reposicion_started_at := OLD.reposicion_started_at;
  NEW.subscription_code := OLD.subscription_code;

  -- A client can name their own live profile. The PIN and resale price
  -- remain editable only by the reseller under their existing permissions.
  IF NOT public.has_role(auth.uid(), 'reseller') THEN
    IF OLD.user_id IS DISTINCT FROM auth.uid() OR OLD.status NOT IN ('active', 'confirmed', 'renewal_requested')
      OR OLD.next_renewal IS NULL OR OLD.next_renewal <= now()
      OR nullif(btrim(NEW.profile_name), '') IS NULL OR length(btrim(NEW.profile_name)) > 120 THEN
      NEW.profile_name := OLD.profile_name;
    END IF;
    NEW.profile_pin := OLD.profile_pin;
    NEW.reseller_sale_price := OLD.reseller_sale_price;
  END IF;

  -- A customer can only put their own subscription into a "requested" state;
  -- only an admin can activate/confirm it.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status NOT IN ('pending_approval', 'cancelled', 'renewal_requested') THEN
    NEW.status := OLD.status;
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION private.clear_provider_profile_assigned_name()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.assigned_name := NULL;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.clear_provider_profile_assigned_name() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER clear_provider_profile_assigned_name
BEFORE UPDATE OF subscription_id, combo_item_id ON public.provider_profiles
FOR EACH ROW WHEN (OLD.subscription_id IS DISTINCT FROM NEW.subscription_id OR OLD.combo_item_id IS DISTINCT FROM NEW.combo_item_id)
EXECUTE FUNCTION private.clear_provider_profile_assigned_name();

CREATE FUNCTION private.sync_assigned_provider_profile_name()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  profile_name text := nullif(btrim(NEW.profile_name), '');
BEGIN
  IF TG_TABLE_NAME = 'subscriptions' THEN
    IF NEW.status IN ('active', 'confirmed', 'renewal_requested') THEN
      UPDATE public.provider_profiles AS profile
      SET assigned_name = profile_name
      WHERE profile.subscription_id = NEW.id AND profile.combo_item_id IS NULL
        AND profile.assigned_name IS DISTINCT FROM profile_name;
    END IF;
  ELSE
    IF NEW.status IN ('active', 'confirmed') AND EXISTS (
      SELECT 1 FROM public.subscriptions AS subscription
      WHERE subscription.id = NEW.subscription_id AND subscription.status IN ('active', 'confirmed', 'renewal_requested')
    ) THEN
      UPDATE public.provider_profiles AS profile
      SET assigned_name = profile_name
      WHERE profile.subscription_id = NEW.subscription_id AND profile.combo_item_id = NEW.id
        AND profile.assigned_name IS DISTINCT FROM profile_name;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.sync_assigned_provider_profile_name() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sync_subscription_profile_name
AFTER UPDATE OF profile_name ON public.subscriptions
FOR EACH ROW WHEN (OLD.profile_name IS DISTINCT FROM NEW.profile_name)
EXECUTE FUNCTION private.sync_assigned_provider_profile_name();

CREATE TRIGGER sync_combo_profile_name
AFTER UPDATE OF profile_name ON public.combo_subscription_items
FOR EACH ROW WHEN (OLD.profile_name IS DISTINCT FROM NEW.profile_name)
EXECUTE FUNCTION private.sync_assigned_provider_profile_name();

CREATE FUNCTION public.update_my_subscription_profile_name(
  p_subscription_id uuid, p_name text, p_combo_item_id uuid DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  requested_name text := nullif(btrim(p_name), '');
  saved_name text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF requested_name IS NULL OR length(requested_name) > 120 THEN
    RAISE EXCEPTION 'Escribe un nombre de perfil de hasta 120 caracteres' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.subscriptions
  WHERE id = p_subscription_id AND user_id = auth.uid()
    AND status IN ('active', 'confirmed', 'renewal_requested') AND next_renewal > now()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El perfil no está disponible o no pertenece a tu cuenta' USING ERRCODE = '42501'; END IF;

  IF p_combo_item_id IS NULL THEN
    UPDATE public.subscriptions SET profile_name = requested_name
    WHERE id = p_subscription_id RETURNING profile_name INTO saved_name;
  ELSE
    UPDATE public.combo_subscription_items SET profile_name = requested_name
    WHERE id = p_combo_item_id AND subscription_id = p_subscription_id AND status IN ('active', 'confirmed')
    RETURNING profile_name INTO saved_name;
  END IF;
  IF saved_name IS DISTINCT FROM requested_name THEN
    RAISE EXCEPTION 'No se pudo guardar el nombre del perfil' USING ERRCODE = '42501';
  END IF;
  RETURN saved_name;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_my_subscription_profile_name(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_subscription_profile_name(uuid, text, uuid) TO authenticated;

-- Populate stock with names previously saved by resellers or the administrator.
UPDATE public.provider_profiles AS profile
SET assigned_name = btrim(subscription.profile_name)
FROM public.subscriptions AS subscription
WHERE profile.subscription_id = subscription.id AND profile.combo_item_id IS NULL
  AND subscription.status IN ('active', 'confirmed', 'renewal_requested')
  AND nullif(btrim(subscription.profile_name), '') IS NOT NULL
  AND profile.assigned_name IS DISTINCT FROM btrim(subscription.profile_name);

UPDATE public.provider_profiles AS profile
SET assigned_name = btrim(item.profile_name)
FROM public.combo_subscription_items AS item
JOIN public.subscriptions AS subscription ON subscription.id = item.subscription_id
WHERE profile.subscription_id = subscription.id AND profile.combo_item_id = item.id
  AND subscription.status IN ('active', 'confirmed', 'renewal_requested') AND item.status IN ('active', 'confirmed')
  AND nullif(btrim(item.profile_name), '') IS NOT NULL AND profile.assigned_name IS DISTINCT FROM btrim(item.profile_name);

CREATE OR REPLACE FUNCTION public.admin_provider_profiles(p_account uuid)
RETURNS TABLE(id uuid, slot integer, name text, has_pin boolean, status text, subscription_code text, available boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT pp.id, pp.slot, coalesce(pp.assigned_name, pp.name), pp.encrypted_pin IS NOT NULL,
    CASE WHEN pp.blocked THEN 'blocked' WHEN pp.subscription_id IS NOT NULL THEN 'assigned' ELSE 'available' END,
    coalesce(s.subscription_code, s.id::text), stock.profile_id IS NOT NULL
  FROM public.provider_profiles pp
  LEFT JOIN public.subscriptions s ON s.id = pp.subscription_id
  LEFT JOIN private.automatic_profile_stock() stock ON stock.profile_id = pp.id
  WHERE pp.provider_account_id = p_account AND public.has_role(auth.uid(), 'admin')
  ORDER BY pp.slot;
$$;

NOTIFY pgrst, 'reload schema';
