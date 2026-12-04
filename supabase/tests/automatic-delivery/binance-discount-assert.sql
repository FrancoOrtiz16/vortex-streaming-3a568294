INSERT INTO public.provider_accounts VALUES (uuid_n(121), 'B', true, current_date+180, 2, 'stock email', 'stock password');
INSERT INTO public.provider_profiles(provider_account_id, slot, name)
VALUES (uuid_n(121), 1, 'B test 1'), (uuid_n(121), 2, 'B test 2');

UPDATE public.app_settings SET value = '12.50' WHERE key = 'binance_pay_discount_percentage';

DO $$
DECLARE
  quote public.binance_payments;
  retried public.binance_payments;
  lines jsonb := jsonb_build_array(jsonb_build_object('service_id', uuid_n(11), 'quantity', 2));
  result jsonb;
BEGIN
  quote := public.reserve_read_only_binance_checkout(uuid_n(122), lines, 20, '67891235', uuid_n(12));
  IF quote.amount <> 17.51 OR quote.transfer_discount_amount <> 2.50
    OR quote.transfer_discount_percentage <> 12.50 OR quote.delivery_lines->0->>'amount' <> '10.00'
    OR (quote.delivery_lines->0->>'charged_amount')::numeric <> 8.75
  THEN RAISE EXCEPTION 'Discount did not match the catalog total, line prices and verification fee'; END IF;

  UPDATE public.app_settings SET value = '25' WHERE key = 'binance_pay_discount_percentage';
  retried := public.reserve_read_only_binance_checkout(quote.id, lines, 20, '67891235', uuid_n(12));
  IF retried.amount <> quote.amount OR retried.transfer_discount_percentage <> 12.50
  THEN RAISE EXCEPTION 'Changing the discount rewrote a reserved amount'; END IF;

  result := public.check_read_only_binance_payment(quote.id,
    jsonb_build_array(test_transfer('payment-122-incorrect', '469074808214986777', '20.01', '67891235')
      || jsonb_build_object('transferred_at', quote.created_at + interval '1 second')),
    quote.created_at + interval '2 seconds');
  IF result->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'An undiscounted amount matched the order'; END IF;

  result := public.check_read_only_binance_payment(quote.id,
    jsonb_build_array(test_transfer('payment-122', '469074808214986778', '17.51', '67891235')
      || jsonb_build_object('transferred_at', quote.created_at + interval '1 second')),
    quote.created_at + interval '2 seconds');
  IF result->>'delivery' IS DISTINCT FROM 'delivered'
    OR (SELECT sum(amount) FROM public.payment_history WHERE merchant_payment_id = quote.id) IS DISTINCT FROM 17.50
    OR (SELECT sum(revenue_usd) FROM public.automatic_delivery_costs WHERE payment_id = quote.id) IS DISTINCT FROM 17.50
  THEN RAISE EXCEPTION 'Settlement did not record the paid product revenue'; END IF;
END;
$$;

INSERT INTO public.services (id, name, price, automatic_delivery) VALUES (uuid_n(123), 'Small price', 0.03, true);
UPDATE public.app_settings SET value = '50' WHERE key = 'binance_pay_discount_percentage';
DO $$
DECLARE
  quote public.binance_payments;
BEGIN
  quote := public.reserve_read_only_binance_checkout(uuid_n(124),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(123), 'quantity', 2)), 0.06, '67891235', uuid_n(12));
  IF quote.amount <> 0.04 OR (quote.delivery_lines->0->>'charged_amount')::numeric <> 0.01
    OR (quote.delivery_lines->1->>'charged_amount')::numeric <> 0.02
  THEN RAISE EXCEPTION 'Rounding lost a cent when splitting the discount'; END IF;
END;
$$;

INSERT INTO public.app_settings (key, value)
VALUES ('discount_percentage', '20'), ('discount_enabled', 'false');
UPDATE public.app_settings SET value = '5' WHERE key = 'binance_pay_discount_percentage';
DO $$
DECLARE
  quote public.binance_payments;
  lines jsonb := jsonb_build_array(jsonb_build_object('service_id', uuid_n(11), 'quantity', 2));
BEGIN
  quote := public.reserve_read_only_binance_checkout(uuid_n(125), lines, 20, '67891236', uuid_n(12));
  IF quote.amount <> 16.01 OR quote.transfer_discount_percentage <> 20 OR quote.transfer_discount_source <> 'quantity'
  THEN RAISE EXCEPTION 'A lower payment discount displaced the quantity discount'; END IF;

  quote := public.reserve_read_only_binance_checkout(uuid_n(126), lines, 20, '67891236', uuid_n(9));
  IF quote.amount <> 19.01 OR quote.transfer_discount_percentage <> 5 OR quote.transfer_discount_source <> 'binance'
  THEN RAISE EXCEPTION 'Reseller received a disabled quantity discount'; END IF;
END;
$$;
