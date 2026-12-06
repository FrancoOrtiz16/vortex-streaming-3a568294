CREATE SCHEMA net;
CREATE TABLE public.test_manual_delivery_push (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO public.test_manual_delivery_push VALUES ($3) RETURNING 1::bigint
$$;

INSERT INTO public.app_settings (key, value) VALUES ('push_trigger_secret', 'fixture-secret');
UPDATE public.app_settings SET value = '0' WHERE key IN ('binance_pay_discount_percentage', 'discount_percentage');
INSERT INTO public.services (id, name, price, category, automatic_delivery, requires_email, requires_password) VALUES
  (uuid_n(130), 'Manual direct', 8, 'Streaming', false, false, false),
  (uuid_n(131), 'Manual combo', 12, 'Combos', false, false, false),
  (uuid_n(132), 'Manual account with login', 9, 'Streaming', false, true, true),
  (uuid_n(133), 'Automatic backorder', 10, 'Streaming', true, false, false);
INSERT INTO public.combo_items (combo_service_id, included_service_id, sort_order) VALUES
  (uuid_n(131), uuid_n(130), 1), (uuid_n(131), uuid_n(132), 2);

DO $$
DECLARE
  quote public.binance_payments;
  result jsonb;
  transfers jsonb;
  sub_id uuid;
BEGIN
  quote := public.reserve_read_only_binance_checkout(uuid_n(134),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(130), 'quantity', 1)), 8, '67891236', uuid_n(12));
  sub_id := quote.subscription_ids[1];
  IF quote.amount <> 8.01 OR quote.delivery_lines->0->>'manual_delivery' IS DISTINCT FROM 'true'
    OR EXISTS (SELECT 1 FROM public.subscriptions WHERE id = sub_id) THEN
    RAISE EXCEPTION 'Manual quote was priced incorrectly or created an unpaid subscription';
  END IF;

  transfers := jsonb_build_array(test_transfer('payment-134', '469074808214986790', '8.01', '67891236')
    || jsonb_build_object('transferred_at', quote.created_at + interval '1 second'));
  result := public.check_read_only_binance_payment(quote.id, transfers, quote.created_at + interval '2 seconds');
  IF result->>'delivery' <> 'awaiting_credentials' OR NOT EXISTS (
    SELECT 1 FROM public.subscriptions WHERE id = sub_id AND status = 'procesando_credenciales' AND provider_account_id IS NULL
  ) THEN RAISE EXCEPTION 'Paid manual service did not enter the credential queue'; END IF;

  result := public.check_read_only_binance_payment(quote.id, transfers, quote.created_at + interval '3 seconds');
  IF result->>'delivery' <> 'awaiting_credentials' OR (SELECT count(*) FROM public.payment_history
    WHERE merchant_payment_id = quote.id AND subscription_id = sub_id AND status = 'approved' AND amount = 8) <> 1
    OR (SELECT count(*) FROM public.test_manual_delivery_push
       WHERE body = jsonb_build_object('type', 'binance_manual_delivery', 'id', quote.id)) <> 1 THEN
    RAISE EXCEPTION 'Manual settlement must record and notify once';
  END IF;

  PERFORM set_config('test.uid', uuid_n(12)::text, true);
  IF NOT EXISTS (SELECT 1 FROM public.my_recent_binance_transfer_deliveries()
    WHERE payment_id = quote.id AND delivery_status = 'awaiting_credentials') THEN
    RAISE EXCEPTION 'Buyer cannot recover the confirmed checkout';
  END IF;
  BEGIN
    PERFORM public.admin_fulfill_binance_manual_subscription(sub_id);
    RAISE EXCEPTION 'Buyer could confirm their own delivery';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('test.uid', uuid_n(1)::text, true);
  UPDATE public.subscriptions SET next_renewal = now() + interval '25 days' WHERE id = sub_id;
  IF NOT public.admin_fulfill_binance_manual_subscription(sub_id) THEN RAISE EXCEPTION 'Admin could not fulfill'; END IF;
  IF NOT public.admin_fulfill_binance_manual_subscription(sub_id) OR NOT EXISTS (
    SELECT 1 FROM public.subscriptions WHERE id = sub_id AND status = 'active' AND next_renewal = now() + interval '30 days'
  ) OR NOT EXISTS (SELECT 1 FROM public.binance_payments WHERE id = quote.id AND delivery_status = 'delivered')
    OR (SELECT count(*) FROM public.payment_history WHERE merchant_payment_id = quote.id) <> 1 THEN
    RAISE EXCEPTION 'Admin fulfillment did not activate once and preserve the original payment';
  END IF;
END;
$$;

DO $$
DECLARE
  quote public.binance_payments;
  result jsonb;
  sub_id uuid;
  delivery text;
  fulfilled boolean;
BEGIN
  quote := public.reserve_read_only_binance_checkout(uuid_n(135), jsonb_build_array(
    jsonb_build_object('service_id', uuid_n(131), 'quantity', 1, 'requested_email', 'client@example.com', 'requested_password', 'fixture-password'),
    jsonb_build_object('service_id', uuid_n(133), 'quantity', 1)
  ), 22, '67891236', uuid_n(12));
  sub_id := quote.subscription_ids[1];
  IF quote.delivery_lines::text LIKE '%fixture-password%' THEN RAISE EXCEPTION 'Password persisted in plain text'; END IF;
  result := public.check_read_only_binance_payment(quote.id,
    jsonb_build_array(test_transfer('payment-135', '469074808214986791', '22.01', '67891236')
      || jsonb_build_object('transferred_at', quote.created_at + interval '1 second')), quote.created_at + interval '2 seconds');
  IF result->>'delivery' <> 'pending' OR (SELECT count(*) FROM public.combo_subscription_items
    WHERE subscription_id = sub_id AND status = 'procesando_credenciales') <> 2
    OR NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE id = sub_id AND requested_email = 'client@example.com'
      AND public._try_decrypt_legacy(requested_password, private.enc_key()) = 'fixture-password')
    OR EXISTS (SELECT 1 FROM public.subscriptions WHERE id = quote.subscription_ids[2]) THEN
    RAISE EXCEPTION 'Manual combo must be queued even when the automatic line is short on stock';
  END IF;

  INSERT INTO public.provider_accounts VALUES (uuid_n(136), 'Automatic backorder', true, current_date+180, 1, 'test email', 'test pass');
  INSERT INTO public.provider_profiles (provider_account_id, slot, name) VALUES (uuid_n(136), 1, 'Profile');
  PERFORM set_config('test.uid', uuid_n(1)::text, true);
  delivery := public.retry_binance_delivery(quote.id);
  IF delivery IS DISTINCT FROM 'awaiting_credentials'
    OR (SELECT count(*) FROM public.payment_history WHERE merchant_payment_id = quote.id) <> 2
    OR (SELECT count(*) FROM public.test_manual_delivery_push WHERE body->>'id' = quote.id::text) <> 1 THEN
    RAISE EXCEPTION 'Retry did not deliver the automatic line and preserve the manual handoff';
  END IF;
  fulfilled := public.admin_fulfill_binance_manual_subscription(sub_id);
  IF NOT fulfilled
    OR (SELECT count(*) FROM public.combo_subscription_items WHERE subscription_id = sub_id AND status = 'active') <> 2
    OR NOT EXISTS (SELECT 1 FROM public.binance_payments WHERE id = quote.id AND delivery_status = 'delivered') THEN
    RAISE EXCEPTION 'Fulfilling the combo did not complete the entire order';
  END IF;
END;
$$;
