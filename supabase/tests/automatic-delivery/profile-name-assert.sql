DO $$
DECLARE
  actual text;
BEGIN
  IF has_function_privilege('anon', 'public.update_my_subscription_profile_name(uuid, text, uuid)', 'EXECUTE')
    OR has_table_privilege('authenticated', 'public.provider_profiles', 'UPDATE') THEN
    RAISE EXCEPTION 'Profile names bypass ownership checks';
  END IF;

  PERFORM set_config('test.uid', uuid_n(6)::text, true);
  actual := public.update_my_subscription_profile_name(uuid_n(110), '  Mi perfil  ');
  IF actual <> 'Mi perfil' OR NOT EXISTS (
    SELECT 1 FROM public.provider_profiles WHERE subscription_id = uuid_n(110)
      AND name = 'Perfil base' AND assigned_name = 'Mi perfil'
  ) THEN RAISE EXCEPTION 'Customer rename did not reach assigned stock'; END IF;

  BEGIN
    PERFORM public.update_my_subscription_profile_name(uuid_n(111), 'Acceso de otra cuenta');
    RAISE EXCEPTION 'Renamed profile of another customer';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.update_my_subscription_profile_name(uuid_n(110), 'Otro servicio del combo', uuid_n(114));
    RAISE EXCEPTION 'Renamed a combo item using a different subscription';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('test.uid', uuid_n(9)::text, true);
  UPDATE public.subscriptions SET profile_name = 'Perfil del reseller' WHERE id = uuid_n(111);
  actual := public.update_my_subscription_profile_name(uuid_n(111), 'Perfil del combo', uuid_n(114));
  IF actual <> 'Perfil del combo' OR NOT EXISTS (
    SELECT 1 FROM public.provider_profiles WHERE combo_item_id = uuid_n(114)
      AND name = 'Perfil combo base' AND assigned_name = 'Perfil del combo'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.provider_profiles WHERE subscription_id = uuid_n(111) AND combo_item_id IS NULL
      AND assigned_name = 'Perfil del reseller'
  ) THEN RAISE EXCEPTION 'Reseller rename did not reach the matching stock slot'; END IF;

  PERFORM set_config('test.uid', uuid_n(1)::text, true);
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profiles(uuid_n(113)) WHERE slot = 1 AND name = 'Mi perfil')
    OR NOT EXISTS (SELECT 1 FROM public.admin_provider_profiles(uuid_n(113)) WHERE slot = 3 AND name = 'Perfil del combo')
  THEN RAISE EXCEPTION 'The stock panel does not show the assigned profile name'; END IF;

  UPDATE public.subscriptions SET status = 'cancelled' WHERE id = uuid_n(110);
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profiles(uuid_n(113)) WHERE slot = 1 AND name = 'Perfil base')
    OR NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE id = uuid_n(110) AND profile_name = 'Mi perfil')
    OR EXISTS (SELECT 1 FROM public.provider_profiles WHERE provider_account_id = uuid_n(113) AND slot = 1
      AND (subscription_id IS NOT NULL OR assigned_name IS NOT NULL))
  THEN RAISE EXCEPTION 'Cancelled subscription retained the assigned label in free stock'; END IF;
END;
$$;
