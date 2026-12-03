INSERT INTO public.services (id, name, manual_out_of_stock, requires_email, requires_password, is_available)
VALUES (uuid_n(91), 'Manual service', true, true, true, false);

INSERT INTO public.subscriptions (id, user_id, service_id, service_name, status, next_renewal,
  credential_email, credential_password)
VALUES (uuid_n(92), uuid_n(6), NULL, 'Manual service', 'active', now() + interval '10 days',
  'manual email', 'manual password');

DO $$
DECLARE
  payment public.binance_payments;
  prior_expiry timestamptz;
  lines jsonb := jsonb_build_array(jsonb_build_object('service_id', uuid_n(91), 'quantity', 1, 'subscription_id', uuid_n(92)));
  history jsonb;
  result jsonb;
BEGIN
  BEGIN
    PERFORM public.reserve_read_only_binance_checkout(uuid_n(93), lines, 10, '34567890', uuid_n(7));
    RAISE EXCEPTION 'Renewed a subscription owned by another user';
  EXCEPTION WHEN no_data_found THEN
    NULL;
  END;
  BEGIN
    PERFORM public.reserve_read_only_binance_checkout(uuid_n(93),
      jsonb_build_array(jsonb_build_object('service_id', uuid_n(91), 'quantity', 1)), 10, '34567890', uuid_n(6));
    RAISE EXCEPTION 'New manual purchase was accepted' USING ERRCODE = 'PZ090';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Este plan requiere verificación manual' THEN RAISE; END IF;
  END;

  SELECT next_renewal INTO STRICT prior_expiry FROM public.subscriptions WHERE id = uuid_n(92);
  payment := public.reserve_read_only_binance_checkout(uuid_n(94), lines, 10, '34567890', uuid_n(6));
  history := jsonb_build_array(test_transfer('payment-94', '469074808214986760', '10', '34567890')
    || jsonb_build_object('transferred_at', payment.created_at + interval '1 second'));
  result := public.check_read_only_binance_payment(payment.id, history, payment.created_at + interval '2 seconds');
  IF result->>'delivery' IS DISTINCT FROM 'delivered'
  THEN RAISE EXCEPTION 'Paid renewal for the manual plan did not complete'; END IF;

  PERFORM public.check_read_only_binance_payment(payment.id, history, payment.created_at + interval '3 seconds');
  IF NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE id = uuid_n(92) AND status = 'active'
    AND next_renewal = prior_expiry + interval '30 days'
    AND credential_email = 'manual email' AND credential_password = 'manual password' AND provider_account_id IS NULL)
    OR (SELECT count(*) FROM public.payment_history WHERE merchant_payment_id = payment.id AND is_renewal) <> 1
  THEN RAISE EXCEPTION 'Renewal modified manual access or extended the expiration more than once'; END IF;
END;
$$;

UPDATE public.services SET automatic_delivery = false, manual_out_of_stock = true WHERE id = uuid_n(10);

DO $$
DECLARE
  sub_id uuid;
  slot_id uuid;
  payment public.binance_payments;
  history jsonb;
  result jsonb;
  prior_expiry timestamptz;
BEGIN
  SELECT subscription_ids[1] INTO STRICT sub_id FROM public.binance_payments WHERE id = uuid_n(31);
  SELECT id INTO STRICT slot_id FROM public.provider_profiles WHERE subscription_id = sub_id;
  SELECT next_renewal INTO STRICT prior_expiry FROM public.subscriptions WHERE id = sub_id;

  payment := public.reserve_read_only_binance_checkout(uuid_n(95),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(10), 'quantity', 1, 'subscription_id', sub_id)),
    7.50, '45678901', uuid_n(9));
  history := jsonb_build_array(test_transfer('payment-95', '469074808214986761', '7.50', '45678901')
    || jsonb_build_object('transferred_at', payment.created_at + interval '1 second'));
  result := public.check_read_only_binance_payment(payment.id, history, payment.created_at + interval '2 seconds');
  IF result->>'delivery' IS DISTINCT FROM 'delivered'
    OR NOT EXISTS (SELECT 1 FROM public.provider_profiles WHERE id = slot_id AND subscription_id = sub_id)
    OR (SELECT next_renewal FROM public.subscriptions WHERE id = sub_id) <> prior_expiry + interval '30 days'
  THEN RAISE EXCEPTION 'Reseller renewal did not retain the active profile and extend its expiry'; END IF;

  UPDATE public.subscriptions SET status = 'expired', next_renewal = now() - interval '1 day' WHERE id = sub_id;
  UPDATE public.provider_profiles SET blocked = true WHERE subscription_id IS NULL;
  payment := public.reserve_read_only_binance_checkout(uuid_n(96),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(10), 'quantity', 1, 'subscription_id', sub_id)),
    7.50, '45678901', uuid_n(9));
  history := jsonb_build_array(test_transfer('payment-96', '469074808214986762', '7.50', '45678901')
    || jsonb_build_object('transferred_at', payment.created_at + interval '1 second'));
  result := public.check_read_only_binance_payment(payment.id, history, payment.created_at + interval '2 seconds');
  IF result->>'delivery' IS DISTINCT FROM 'pending'
    OR (SELECT status FROM public.subscriptions WHERE id = sub_id) <> 'expired'
  THEN RAISE EXCEPTION 'Released inventory-backed renewal extended without an available profile'; END IF;

  UPDATE public.provider_profiles SET blocked = false WHERE id = slot_id;
  IF public.retry_binance_delivery(payment.id) IS DISTINCT FROM 'delivered'
  THEN RAISE EXCEPTION 'Paid renewal stayed pending after replenishment'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.provider_profiles WHERE id = slot_id AND subscription_id = sub_id)
  THEN RAISE EXCEPTION 'Paid renewal did not reassign the available profile'; END IF;
END;
$$;
