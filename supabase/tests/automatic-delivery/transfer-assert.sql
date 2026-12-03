CREATE FUNCTION test_transfer_order(payment integer, seconds_ago integer) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.binance_payments
    (id,user_id,merchant_trade_no,amount,currency,status,created_at,payment_channel,recipient_pay_id,transfer_expires_at,transfer_state)
  VALUES (uuid_n(payment),uuid_n(2), payment::text,10,'USDT','pending',now()-make_interval(secs=>seconds_ago),
    'transfer','12345678',now()-make_interval(secs=>seconds_ago)+interval '15 minutes','pending');
$$;

CREATE FUNCTION test_transfer(tx text, order_id text, amount text DEFAULT '10.0000', payee text DEFAULT '12345678')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('transaction_id',tx,'order_id',order_id,'amount',amount,'currency','USDT',
    'recipient',payee,'transferred_at',now()-interval '1 minute');
$$;

SELECT test_transfer_order(71, 180);
SELECT public.reconcile_binance_transfers('12345678', jsonb_build_array(
  test_transfer('old-transfer','100000000000000070'),
  test_transfer('wrong-price','100000000000000101','10.00000001'),
  test_transfer('wrong-payee','100000000000000102','10','87654321')
), now());

DO $$
BEGIN
  IF (SELECT status FROM public.binance_payments WHERE id=uuid_n(71)) <> 'pending'
    THEN RAISE EXCEPTION 'A historical, wrong amount or wrong recipient matched'; END IF;
END;
$$;

SELECT public.reconcile_binance_transfers('12345678',
  jsonb_build_array(test_transfer('sole-credit','100000000000000071')),now());

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.binance_payments WHERE id=uuid_n(71)
    AND status='paid' AND binance_transaction_id='sole-credit' AND binance_order_id='100000000000000071')
    THEN RAISE EXCEPTION 'The single free credit did not match'; END IF;
  BEGIN
    UPDATE public.binance_payments SET amount=999 WHERE id=uuid_n(71);
    RAISE EXCEPTION 'Historical amount was overwritten' USING ERRCODE = 'PZ090';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'El histórico del pago confirmado es inmutable' THEN RAISE; END IF;
  END;
END;
$$;

SELECT test_transfer_order(72, 180);
SELECT test_transfer_order(73, 160);
SELECT public.reconcile_binance_transfers('12345678', jsonb_build_array(
  test_transfer('credit-a','100000000000000072'),test_transfer('credit-b','100000000000000073')
),now());

DO $$
BEGIN
  IF (SELECT count(*) FROM public.binance_payments WHERE id IN (uuid_n(72),uuid_n(73))
    AND status='pending' AND transfer_state='ambiguous') <> 2
    THEN RAISE EXCEPTION 'Overlapping credits were allocated arbitrarily'; END IF;
END;
$$;

UPDATE public.binance_payments SET requested_binance_order_id='100000000000000070' WHERE id=uuid_n(72);
SELECT public.reconcile_binance_transfers('12345678', jsonb_build_array(
  test_transfer('credit-a','100000000000000072'),test_transfer('credit-b','100000000000000073')
),now());
DO $$
BEGIN
  IF (SELECT transfer_state FROM public.binance_payments WHERE id=uuid_n(72)) <> 'used'
    THEN RAISE EXCEPTION 'Consumed explicit ID was accepted'; END IF;
END;
$$;

UPDATE public.binance_payments SET requested_binance_order_id='100000000000000072' WHERE id=uuid_n(72);
SELECT public.reconcile_binance_transfers('12345678', jsonb_build_array(
  test_transfer('credit-a','100000000000000072'),test_transfer('credit-b','100000000000000073')
),now());

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.binance_payments WHERE id=uuid_n(72) AND status='paid' AND binance_transaction_id='credit-a')
    OR NOT EXISTS (SELECT 1 FROM public.binance_payments WHERE id=uuid_n(73) AND status='paid' AND binance_transaction_id='credit-b')
    THEN RAISE EXCEPTION 'An explicit ID did not resolve the overlap'; END IF;
  IF EXISTS (SELECT * FROM public.reconcile_binance_transfers('12345678',
    jsonb_build_array(test_transfer('credit-a','100000000000000072')),now()))
    THEN RAISE EXCEPTION 'A second pass consumed a completed transfer'; END IF;
END;
$$;

SELECT test_transfer_order(74,180);
SELECT public.reconcile_binance_transfers('12345678',
  jsonb_build_array(test_transfer('without-order-id-a',null),test_transfer('without-order-id-b',null)),now());
DO $$
BEGIN
  IF (SELECT transfer_state FROM public.binance_payments WHERE id=uuid_n(74)) <> 'review'
    THEN RAISE EXCEPTION 'An unsupported identifier was solicited'; END IF;
END;
$$;

SELECT test_transfer_order(75, 1800);
UPDATE public.binance_payments SET amount=11 WHERE id=uuid_n(75);
SELECT public.reconcile_binance_transfers('12345678',
  jsonb_build_array(test_transfer('late-credit','100000000000000075','11')),now());

DO $$
BEGIN
  IF (SELECT status FROM public.binance_payments WHERE id=uuid_n(75)) <> 'expired'
    THEN RAISE EXCEPTION 'A credit outside the grace window was accepted'; END IF;
  BEGIN
    INSERT INTO public.binance_payments(id,user_id,merchant_trade_no,amount,currency,status,raw)
    VALUES (uuid_n(76),uuid_n(2),'duplicate-merchant',10,'USDT','paid','{"transactionId":"credit-a"}');
    RAISE EXCEPTION 'Merchant settlement reused a transfer identifier' USING ERRCODE = 'PZ090';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
END;
$$;
