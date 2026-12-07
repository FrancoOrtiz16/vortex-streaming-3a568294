SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000001', false);

DO $$
DECLARE
  buyer constant uuid := '00000000-0000-0000-0000-000000000003';
  combo_size integer;
  combo_id uuid;
  subscription_id uuid;
  payment uuid;
  renewal uuid;
  legacy_payment uuid;
  legacy_checkout uuid;
  component_ids uuid[];
  account_ids uuid[];
  component_id uuid;
  account_id uuid;
  position integer;
  unit_cost numeric;
  expected_total numeric;
BEGIN
  FOREACH combo_size IN ARRAY ARRAY[2, 3, 5] LOOP
    combo_id := gen_random_uuid();
    subscription_id := gen_random_uuid();
    payment := gen_random_uuid();
    renewal := gen_random_uuid();
    legacy_payment := gen_random_uuid();
    legacy_checkout := gen_random_uuid();
    component_ids := '{}';
    account_ids := '{}';
    expected_total := 0;

    INSERT INTO public.services VALUES (combo_id, 'Combo ' || combo_size, 'Combos');
    FOR position IN 1..combo_size LOOP
      component_id := gen_random_uuid();
      account_id := gen_random_uuid();
      unit_cost := 0.35 + position * 0.25;
      expected_total := expected_total + unit_cost;
      component_ids := array_append(component_ids, component_id);
      account_ids := array_append(account_ids, account_id);
      INSERT INTO public.services VALUES (component_id, 'Servicio ' || position, 'Streaming');
      INSERT INTO public.combo_items VALUES (combo_id, component_id, now() - interval '1 day');
      INSERT INTO public.provider_accounts VALUES (account_id, 'Servicio ' || position, true);
      INSERT INTO public.provider_costs
        (service_id, service_name, provider_account_id, tipo, cost_per_profile, profiles_per_account, purchase_amount, purchase_currency)
      VALUES (component_id, 'Servicio ' || position, account_id, 'account', unit_cost, 4, unit_cost * 4, 'USD');
    END LOOP;

    INSERT INTO public.subscriptions (id, service_id, service_name, user_id, status)
    VALUES (subscription_id, combo_id, 'Combo ' || combo_size, buyer, 'active');
    FOR position IN 1..(combo_size - 1) LOOP
      INSERT INTO public.combo_subscription_items
      VALUES (gen_random_uuid(), subscription_id, component_ids[position], 'Servicio ' || position, account_ids[position], NULL, 'active');
    END LOOP;

    -- A new addition to the current catalog doesn't belong to the previous purchase.
    INSERT INTO public.combo_items VALUES (combo_id, component_ids[1], now() + interval '1 day');
    INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount)
    VALUES (payment, subscription_id, buyer, 'approved', 8.25);

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_review_combo_margin(subscription_id) review
      WHERE review.payment_id = payment AND review.suggested_usd IS NULL AND review.recorded_cost_usd IS NULL
        AND jsonb_array_length(review.components) = combo_size
        AND review.components @> jsonb_build_array(jsonb_build_object('service_name', 'Servicio ' || combo_size, 'unit_usd', NULL))
    ) THEN RAISE EXCEPTION 'Missing access was overlooked for combo of %', combo_size; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_combo_subscription_costs(ARRAY[subscription_id]) estimate
      WHERE estimate.component_count = combo_size AND estimate.cost_usd IS NULL
    ) THEN RAISE EXCEPTION 'Partial cost was accepted for combo of %', combo_size; END IF;

    INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount, merchant_payment_id, created_at, updated_at)
    VALUES (legacy_payment, subscription_id, buyer, 'approved', 8.25, legacy_checkout, now() - interval '1 hour', now() - interval '1 hour');
    DELETE FROM public.streaming_sale_margins margin WHERE margin.payment_id = legacy_payment;
    INSERT INTO public.automatic_delivery_costs (subscription_id, payment_id, service_name, cost_usd, components)
    SELECT subscription_id, legacy_checkout, 'Combo ' || combo_size,
      expected_total - (0.35 + combo_size * 0.25), jsonb_agg(jsonb_build_object('service_name', 'Servicio ' || component.number))
    FROM generate_series(1, combo_size - 1) AS component(number);
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_streaming_sale_margins(now() - interval '2 hours', now() + interval '1 minute') report
      WHERE report.payment_id = legacy_payment AND report.cost_usd IS NULL
    ) THEN RAISE EXCEPTION 'The sales report used a partial snapshot for combo of %', combo_size; END IF;

    INSERT INTO public.combo_subscription_items VALUES
      (gen_random_uuid(), subscription_id, component_ids[combo_size], 'Servicio ' || combo_size, account_ids[combo_size], NULL, 'active');
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_review_combo_margin(subscription_id) review
      WHERE review.payment_id = payment AND review.recorded_cost_usd = expected_total
        AND jsonb_array_length(review.components) = combo_size
    ) THEN RAISE EXCEPTION 'Completed combo of % recorded the wrong cost', combo_size; END IF;

    INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount, is_renewal)
    VALUES (renewal, subscription_id, buyer, 'approved', 7.50, true);
    IF NOT EXISTS (
      SELECT 1 FROM public.streaming_sale_margins margin
      WHERE margin.payment_id = renewal AND margin.revenue_usd - margin.cost_usd = 7.50 - expected_total
        AND jsonb_array_length(margin.components) = combo_size
    ) THEN RAISE EXCEPTION 'Renewal of combo of % recorded the wrong margin', combo_size; END IF;
  END LOOP;
END $$;
