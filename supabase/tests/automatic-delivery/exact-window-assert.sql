SELECT test_transfer_order(99, 120);
UPDATE public.binance_payments SET amount = 99, transfer_expires_at = created_at + interval '5 minutes'
WHERE id = uuid_n(99);

DO $$
DECLARE
  deadline timestamptz;
  movement jsonb := test_transfer('payment-99', '469074808214986769', '99');
  result jsonb;
BEGIN
  SELECT transfer_expires_at INTO STRICT deadline FROM public.binance_payments WHERE id = uuid_n(99);
  result := public.check_read_only_binance_payment(uuid_n(99),
    jsonb_build_array(movement || jsonb_build_object('transferred_at', deadline + interval '1 millisecond')),
    deadline + interval '1 second');
  IF result->>'status' IS DISTINCT FROM 'pending'
  THEN RAISE EXCEPTION 'A transfer after the exact reservation window was accepted'; END IF;

  result := public.check_read_only_binance_payment(uuid_n(99),
    jsonb_build_array(movement || jsonb_build_object('transferred_at', deadline)), deadline + interval '1 second');
  IF result->>'status' IS DISTINCT FROM 'paid'
  THEN RAISE EXCEPTION 'A transfer at the end of the reservation window was rejected'; END IF;
END;
$$;

SELECT test_transfer_order(98, -360);
UPDATE public.binance_payments SET recipient_pay_id = '67891234' WHERE id = uuid_n(98);

DO $$
DECLARE
  payment public.binance_payments;
BEGIN
  payment := public.reserve_read_only_binance_checkout(uuid_n(97),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(11), 'quantity', 1)),
    10, '67891234', uuid_n(4));
  IF payment.read_only_reference_required
  THEN RAISE EXCEPTION 'A nonoverlapping payment incorrectly required a reference'; END IF;
END;
$$;
