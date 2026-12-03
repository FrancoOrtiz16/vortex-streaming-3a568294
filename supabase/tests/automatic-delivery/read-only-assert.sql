SELECT test_transfer_order(80, 120);
UPDATE public.binance_payments SET amount = 80, transfer_expires_at = created_at + interval '5 minutes'
  WHERE id = uuid_n(80);

DO $$
DECLARE result jsonb;
BEGIN
  result := public.check_read_only_binance_payment(uuid_n(80),
    jsonb_build_array(test_transfer('payment-80','469074808214986752','80')), now(), NULL, true);
  IF result->>'verificationIssue' IS DISTINCT FROM 'payment_detected' THEN RAISE EXCEPTION 'Paid order cancellation allowed'; END IF;
  result := public.check_read_only_binance_payment(uuid_n(80),
    jsonb_build_array(test_transfer('payment-80','469074808214986752','80')), now());
  IF result->>'status' IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'Unique transfer was not settled'; END IF;
END;
$$;

SELECT test_transfer_order(81, 480);
UPDATE public.binance_payments SET amount = 81, transfer_expires_at = created_at + interval '5 minutes'
  WHERE id = uuid_n(81);
DO $$
BEGIN
  IF public.check_read_only_binance_payment(uuid_n(81), '[]', now(), NULL, true)->>'status'
    IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Unpaid order could not be cancelled'; END IF;
END;
$$;

DO $$
DECLARE
  first_order public.binance_payments;
  second_order public.binance_payments;
  third_order public.binance_payments;
  lines jsonb := jsonb_build_array(jsonb_build_object('service_id', uuid_n(10), 'quantity', 1));
  tx jsonb;
  result jsonb;
BEGIN
  first_order := public.reserve_read_only_binance_checkout(uuid_n(82), lines, 11, '56789012', uuid_n(2));
  second_order := public.reserve_read_only_binance_checkout(uuid_n(83), lines, 11, '56789012', uuid_n(3));
  IF first_order.read_only_reference_required OR NOT second_order.read_only_reference_required
    OR first_order.transfer_expires_at - first_order.created_at <> interval '5 minutes'
  THEN RAISE EXCEPTION 'Reservation window or overlap invalid'; END IF;

  tx := jsonb_build_array(test_transfer('payment-82','469074808214986753','11','56789012')
    || jsonb_build_object('transferred_at', second_order.created_at + interval '1 second'));
  result := public.check_read_only_binance_payment(first_order.id, tx, now());
  IF result->>'verificationIssue' IS DISTINCT FROM 'reference_required'
  THEN RAISE EXCEPTION 'Single transfer contested by two orders resolved automatically'; END IF;
  PERFORM public.check_read_only_binance_payment(second_order.id, tx, now());

  result := public.check_read_only_binance_payment(first_order.id, tx, now(), '469074808214986753');
  IF result->>'status' IS DISTINCT FROM 'paid'
  THEN RAISE EXCEPTION '18-digit order ID was not accepted'; END IF;
  result := public.check_read_only_binance_payment(second_order.id, tx, now(), 'payment-82');
  IF result->>'verificationIssue' IS DISTINCT FROM 'reference_used'
  THEN RAISE EXCEPTION 'Consumed transfer was not rejected'; END IF;
  result := public.check_read_only_binance_payment(first_order.id, tx, now());
  IF result->>'status' IS DISTINCT FROM 'paid'
  THEN RAISE EXCEPTION 'Repeat confirmation lost its result'; END IF;

  UPDATE public.binance_payments SET status = 'expired' WHERE id = second_order.id;
  third_order := public.reserve_read_only_binance_checkout(uuid_n(84), lines, 11, '56789012', uuid_n(3));
  IF third_order.read_only_reference_required
  THEN RAISE EXCEPTION 'Historical paid order caused a conflict'; END IF;
END;
$$;
