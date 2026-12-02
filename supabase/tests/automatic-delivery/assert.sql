DO $$
BEGIN
 IF (SELECT count(*) FROM binance_payments WHERE delivery_status='delivered') <> 1
   OR (SELECT count(*) FROM binance_payments WHERE delivery_status='pending') <> 1
   OR (SELECT count(*) FROM provider_profiles WHERE subscription_id IS NOT NULL) <> 1
 THEN RAISE EXCEPTION 'Last profile concurrency'; END IF;
END $$;
INSERT INTO provider_accounts VALUES (uuid_n(22),'A',true,current_date+180,2,'encrypted email','encrypted password');
INSERT INTO provider_profiles(provider_account_id, slot, name) VALUES (uuid_n(22),1,'A2'), (uuid_n(22),2,'A3');
SELECT retry_binance_delivery(id) FROM binance_payments WHERE delivery_status = 'pending';
DO $$
DECLARE sub_id uuid; prior_expiry timestamptz;
BEGIN
 IF (SELECT count(*) FROM binance_payments WHERE delivery_status='delivered') <> 2
   OR (SELECT count(*) FROM payment_history) <> 2
   OR NOT EXISTS (SELECT 1 FROM payment_history WHERE user_id = uuid_n(9) AND amount=7.50)
 THEN RAISE EXCEPTION 'Normal and reseller delivery'; END IF;
 SELECT subscription_ids[1] INTO sub_id FROM binance_payments WHERE id=uuid_n(30);
 SELECT next_renewal INTO prior_expiry FROM subscriptions WHERE id=sub_id;
 PERFORM test_prepare(2,32,10,11,sub_id);
 PERFORM set_config('test.uid','',true);
 IF NOT test_confirm(32) THEN RAISE EXCEPTION 'Renewal payment'; END IF;
 IF retry_binance_delivery(uuid_n(32)) <> 'delivered' THEN RAISE EXCEPTION 'Renewal fulfilment'; END IF;
 IF (SELECT next_renewal FROM subscriptions WHERE id=sub_id) <> prior_expiry + interval '30 days'
 THEN RAISE EXCEPTION 'Renewal delivery'; END IF;
 IF test_confirm(32) THEN RAISE EXCEPTION 'Duplicated confirmation'; END IF;
 IF retry_binance_delivery(uuid_n(32)) <> 'delivered' THEN RAISE EXCEPTION 'Duplicated fulfilment'; END IF;
 IF (SELECT next_renewal FROM subscriptions WHERE id=sub_id) <> prior_expiry + interval '30 days'
   OR (SELECT count(*) FROM provider_profiles WHERE subscription_id=sub_id) <> 1
   OR (SELECT count(*) FROM payment_history WHERE subscription_id=sub_id) <> 2
 THEN RAISE EXCEPTION 'Duplicate extended renewal or changed profile'; END IF;
END $$;
SELECT (test_prepare(3,33,12,10)).id;
SELECT test_confirm(33);
SELECT retry_binance_delivery(uuid_n(33));
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM combo_subscription_items c JOIN binance_payments p ON c.subscription_id=ANY(p.subscription_ids)
   WHERE p.id=uuid_n(33) AND c.provider_account_id IS NOT NULL)
   OR (SELECT delivery_status FROM binance_payments WHERE id=uuid_n(33)) <> 'pending'
 THEN RAISE EXCEPTION 'Incomplete combo delivered partially'; END IF;
END $$;
INSERT INTO provider_profiles(provider_account_id,slot,name) VALUES (uuid_n(21),1,'B1');
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM get_immediate_delivery_services() WHERE service_id=uuid_n(12))
 THEN RAISE EXCEPTION 'Complete combo missing from filter'; END IF;
 IF retry_binance_delivery(uuid_n(33)) <> 'delivered' THEN RAISE EXCEPTION 'Combo fulfilment'; END IF;
 IF (SELECT count(*) FROM combo_subscription_items c JOIN binance_payments p ON c.subscription_id=ANY(p.subscription_ids)
   WHERE p.id=uuid_n(33) AND c.provider_account_id IS NOT NULL AND c.status='active') <> 2
 THEN RAISE EXCEPTION 'Complete combo did not deliver together'; END IF;
END $$;
SET test.uid = '00000000-0000-0000-0000-000000000001';
SELECT admin_save_stock_cost(uuid_n(20), NULL, 100, 'VES', 0.05, 'Proveedor A');
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM admin_automatic_delivery_margins() WHERE cost_usd=2 AND margin_usd=8)
   OR NOT EXISTS (SELECT 1 FROM admin_automatic_delivery_margins() WHERE cost_usd IS NULL AND margin_usd IS NULL)
   OR NOT EXISTS (SELECT 1 FROM admin_stock_costs(uuid_n(20)) WHERE unit_usd=5)
 THEN RAISE EXCEPTION 'Cost snapshots or missing cost handling'; END IF;
END $$;
RESET test.uid;
DO $$
DECLARE sub_id uuid; old_profile uuid;
BEGIN
 SELECT subscription_ids[1] INTO sub_id FROM binance_payments WHERE id=uuid_n(30);
 SELECT id INTO old_profile FROM provider_profiles WHERE subscription_id=sub_id;
 UPDATE subscriptions SET next_renewal=now()-interval '1 day', status='expired' WHERE id=sub_id;
 IF EXISTS (SELECT 1 FROM provider_profiles WHERE id=old_profile AND subscription_id IS NOT NULL)
   OR EXISTS (SELECT 1 FROM subscriptions WHERE id=sub_id AND credential_password IS NOT NULL)
 THEN RAISE EXCEPTION 'Expired profile not released'; END IF;
 PERFORM test_prepare(2,34,10,11,sub_id);
 PERFORM set_config('test.uid','',true);
 PERFORM test_confirm(34);
 IF retry_binance_delivery(uuid_n(34)) <> 'delivered' THEN RAISE EXCEPTION 'Expired renewal did not revalidate stock'; END IF;
END $$;
