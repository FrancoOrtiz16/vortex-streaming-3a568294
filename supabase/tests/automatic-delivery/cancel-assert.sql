SELECT test_transfer_order(85, 100);
SELECT test_transfer_order(86, 90);
SELECT test_transfer_order(87, 100);
UPDATE public.binance_payments
SET amount = CASE WHEN id = uuid_n(87) THEN 87 ELSE 85 END,
    transfer_expires_at = created_at + interval '5 minutes'
WHERE id IN (uuid_n(85), uuid_n(86), uuid_n(87));

DO $$
DECLARE
  result jsonb;
  cancelled_at timestamptz;
  late_transfer jsonb := jsonb_build_array(test_transfer('payment-85', '469074808214986754', '85'));
  detected_transfer jsonb := jsonb_build_array(test_transfer('payment-87', '469074808214986755', '87'));
BEGIN
  result := public.check_read_only_binance_payment(uuid_n(85), '[]', now(), NULL, true);
  IF result->>'status' IS DISTINCT FROM 'cancelled' OR NOT EXISTS (
    SELECT 1 FROM public.binance_payments
    WHERE id = uuid_n(85) AND status = 'expired' AND transfer_cancelled_at < transfer_expires_at
  ) THEN RAISE EXCEPTION 'Cancellation did not close the active order before expiration'; END IF;

  result := public.check_read_only_binance_payment(uuid_n(85), late_transfer, now());
  IF result->>'status' IS DISTINCT FROM 'cancelled' THEN RAISE EXCEPTION 'Cancelled order was reopened'; END IF;

  result := public.check_read_only_binance_payment(uuid_n(86), late_transfer, now());
  IF result->>'verificationIssue' IS DISTINCT FROM 'reference_required'
  THEN RAISE EXCEPTION 'A late transfer for an overlapping cancelled order was assigned automatically'; END IF;

  SELECT transfer_cancelled_at INTO STRICT cancelled_at FROM public.binance_payments WHERE id = uuid_n(85);
  result := public.check_read_only_binance_payment(uuid_n(86),
    jsonb_build_array(test_transfer('payment-86', '469074808214986756', '85')
      || jsonb_build_object('transferred_at', cancelled_at + interval '1 second')),
    cancelled_at + interval '2 seconds');
  IF result->>'status' IS DISTINCT FROM 'paid'
  THEN RAISE EXCEPTION 'A transfer after cancellation still conflicted with the cancelled order'; END IF;

  result := public.check_read_only_binance_payment(uuid_n(87), detected_transfer, now(), NULL, true);
  IF result->>'verificationIssue' IS DISTINCT FROM 'payment_detected' OR NOT EXISTS (
    SELECT 1 FROM public.binance_payments WHERE id = uuid_n(87) AND status = 'pending' AND transfer_cancelled_at IS NULL
  ) THEN RAISE EXCEPTION 'Cancellation ignored a matching transfer'; END IF;
END;
$$;
