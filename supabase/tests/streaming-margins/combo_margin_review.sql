SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000001', false);

INSERT INTO public.services VALUES
  ('10000000-0000-0000-0000-000000000010', 'Netflix & Disney+ & Max', 'Combos'),
  ('10000000-0000-0000-0000-000000000011', 'Netflix Perfil', NULL),
  ('10000000-0000-0000-0000-000000000012', 'Disney+ Perfil', NULL),
  ('10000000-0000-0000-0000-000000000013', 'Max Perfil', NULL);

INSERT INTO public.combo_items VALUES
  ('10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000011'),
  ('10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000012'),
  ('10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000013');

INSERT INTO public.subscriptions (id, service_id, service_name, user_id, status) VALUES
  ('20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000010',
   'Netflix & Disney+ & Max', '00000000-0000-0000-0000-000000000003', 'active'),
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000010',
   'Netflix & Disney+ & Max', '00000000-0000-0000-0000-000000000003', 'pending_approval');

INSERT INTO public.provider_accounts VALUES
  ('30000000-0000-0000-0000-000000000011', 'Netflix Perfil', true),
  ('30000000-0000-0000-0000-000000000012', 'Disney+ Perfil', true),
  ('30000000-0000-0000-0000-000000000013', 'Max Perfil', true);

INSERT INTO public.combo_subscription_items VALUES
  ('40000000-0000-0000-0000-000000000011', '20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000011',
   'Netflix Perfil', '30000000-0000-0000-0000-000000000011', NULL, 'active'),
  ('40000000-0000-0000-0000-000000000012', '20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000012',
   'Disney+ Perfil', '30000000-0000-0000-0000-000000000012', NULL, 'active'),
  ('40000000-0000-0000-0000-000000000013', '20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000013',
   'Max Perfil', '30000000-0000-0000-0000-000000000013', NULL, 'procesando_credenciales');

INSERT INTO public.provider_costs
  (service_id, service_name, provider_account_id, tipo, cost_per_profile, profiles_per_account, purchase_amount, purchase_currency)
VALUES
  ('10000000-0000-0000-0000-000000000011', 'Netflix Perfil', '30000000-0000-0000-0000-000000000011', 'account', 1.10, 5, 5.50, 'USD'),
  ('10000000-0000-0000-0000-000000000012', 'Disney+ Perfil', '30000000-0000-0000-0000-000000000012', 'account', 0.75, 4, 3.00, 'USD');

INSERT INTO public.providers (id, service_id, is_active, cost_per_account, profiles_per_account) VALUES
  ('70000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000013', true, 5, 4);

INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount) VALUES
  ('50000000-0000-0000-0000-000000000010', '20000000-0000-0000-0000-000000000010',
   '00000000-0000-0000-0000-000000000003', 'approved', 4.75);

DO $$
DECLARE
  combo uuid := '20000000-0000-0000-0000-000000000010';
  unfulfilled uuid := '20000000-0000-0000-0000-000000000011';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_review_combo_margin(combo)
    WHERE revenue_usd = 4.75 AND recorded_cost_usd IS NULL AND suggested_usd IS NULL
      AND jsonb_array_length(components) = 3
      AND components @> '[{"service_name":"Max Perfil","unit_usd":null},{"service_name":"Netflix Perfil","unit_usd":1.10}]')
    THEN RAISE EXCEPTION 'Missing component was not identified'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_combo_subscription_costs(ARRAY[combo])
    WHERE cost_usd = 3.10 AND component_count = 3)
    THEN RAISE EXCEPTION 'The three costs and configured quote were not combined'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_review_combo_margin(unfulfilled)
    WHERE payment_id IS NULL AND suggested_usd IS NULL AND jsonb_array_length(components) = 3)
    THEN RAISE EXCEPTION 'Catalog components were missing from an unpaid combo'; END IF;
END $$;

INSERT INTO public.providers (id, service_id, is_active, cost_per_account, profiles_per_account) VALUES
  ('70000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000013', true, 8, 4);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000010'::uuid])
    WHERE cost_usd IS NULL)
    THEN RAISE EXCEPTION 'Conflicting supplier quotes were used to estimate a margin'; END IF;
END $$;

UPDATE public.combo_subscription_items SET status = 'active' WHERE id = '40000000-0000-0000-0000-000000000013';
INSERT INTO public.provider_costs
  (service_id, service_name, provider_account_id, tipo, cost_per_profile, profiles_per_account, purchase_amount, purchase_currency)
VALUES
  ('10000000-0000-0000-0000-000000000013', 'Max Perfil', '30000000-0000-0000-0000-000000000013', 'account', 1.25, 4, 5.00, 'USD');

DO $$
DECLARE
  combo uuid := '20000000-0000-0000-0000-000000000010';
  paid uuid := '50000000-0000-0000-0000-000000000010';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_review_combo_margin(combo)
    WHERE recorded_cost_usd IS NULL AND suggested_usd = 3.10)
    THEN RAISE EXCEPTION 'The confirmed stock costs were not summed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_reconcile_streaming_sale(paid, 3.10) WHERE saved)
    THEN RAISE EXCEPTION 'The triple combo margin could not be saved'; END IF;
  UPDATE public.providers SET cost_per_account = 50 WHERE service_id = '10000000-0000-0000-0000-000000000013';
  IF NOT EXISTS (SELECT 1 FROM public.admin_review_combo_margin(combo)
    WHERE revenue_usd - recorded_cost_usd = 1.65 AND jsonb_array_length(components) = 3)
    THEN RAISE EXCEPTION 'The recorded triple combo margin changed'; END IF;

  PERFORM set_config('fixture.uid', '00000000-0000-0000-0000-000000000002', false);
  BEGIN
    PERFORM public.admin_review_combo_margin(combo);
    RAISE EXCEPTION 'Support could read margins';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
