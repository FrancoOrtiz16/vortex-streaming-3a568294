CREATE FUNCTION uuid_n(int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT lpad($1::text,32,'0')::uuid $$;
CREATE FUNCTION test_prepare(buyer int, payment int, service int, total numeric, renewal uuid DEFAULT NULL)
RETURNS public.binance_payments LANGUAGE plpgsql AS $$
DECLARE result public.binance_payments;
BEGIN
  PERFORM set_config('test.uid', uuid_n(buyer)::text, true);
  SELECT * INTO result FROM public.prepare_binance_checkout(uuid_n(payment),
    jsonb_build_array(jsonb_build_object('service_id', uuid_n(service), 'quantity', 1, 'subscription_id', renewal)), total);
  RETURN result;
END; $$;
CREATE FUNCTION test_confirm(payment int) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE result boolean;
BEGIN
  SELECT public.confirm_binance_payment(p.id, jsonb_build_object(
    'status','PAID','merchantTradeNo',p.merchant_trade_no,'currency',p.currency,'orderAmount',p.amount,'transactionId','test-' || payment
  )) INTO result FROM public.binance_payments p WHERE p.id = uuid_n(payment);
  RETURN result;
END; $$;
INSERT INTO services (id,name,category,automatic_delivery) VALUES
  (uuid_n(10),'A','Streaming',true), (uuid_n(11),'B','Streaming',true), (uuid_n(12),'A + B','Combos',true);
INSERT INTO combo_items(combo_service_id,included_service_id,sort_order) VALUES (uuid_n(12),uuid_n(10),1), (uuid_n(12),uuid_n(11),2);
INSERT INTO provider_accounts VALUES
  (uuid_n(20),'A',true,current_date+180,1,'encrypted email','encrypted password'),
  (uuid_n(21),'B',true,current_date+180,1,'encrypted email','encrypted password');
INSERT INTO provider_profiles(provider_account_id, slot, name) VALUES (uuid_n(20),1,'A1');
INSERT INTO reseller_prices VALUES (uuid_n(9),uuid_n(10),7.50,NULL);
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM get_immediate_delivery_services() WHERE service_id=uuid_n(10))
   OR EXISTS (SELECT 1 FROM get_immediate_delivery_services() WHERE service_id=uuid_n(12))
 THEN RAISE EXCEPTION 'Initial stock/filter'; END IF;
END $$;
SELECT (test_prepare(2,30,10,10)).id;
SELECT (test_prepare(9,31,10,7.50)).id;
SELECT test_confirm(30), test_confirm(31);
SET test.uid = '00000000-0000-0000-0000-000000000001';
SELECT admin_save_stock_cost(uuid_n(20), NULL, 100, 'VES', 0.02, 'Proveedor A');
RESET test.uid;

-- The receipt validation trigger must use the paid quote after a price change.
UPDATE public.services SET price=11 WHERE id=uuid_n(10);
