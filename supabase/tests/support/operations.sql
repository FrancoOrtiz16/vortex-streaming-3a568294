-- Run after fixture.sql and both support migrations, as a database owner.
CREATE TRIGGER prevent_sensitive BEFORE UPDATE ON public.subscriptions FOR EACH ROW
EXECUTE FUNCTION public.prevent_subscription_sensitive_self_update();
INSERT INTO profiles (user_id, display_name, phone) VALUES
 ('00000000-0000-0000-0000-000000000001', 'Administrador', '+584121111111'),
 ('00000000-0000-0000-0000-000000000002', 'Soporte', '+584122222222'),
 ('00000000-0000-0000-0000-000000000003', 'Cliente', '+584123333333');
INSERT INTO profiles (user_id, owner_id) VALUES ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000004');
INSERT INTO user_roles VALUES ('00000000-0000-0000-0000-000000000001', 'admin'),
 ('00000000-0000-0000-0000-000000000002', 'reseller');
INSERT INTO orders (id, user_id, status, total) VALUES
 ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'pending', 4),
 ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', 'pending', 4);
INSERT INTO services VALUES ('20000000-0000-0000-0000-000000000001', '1 Mes', 30);
INSERT INTO subscriptions (id, user_id, status, service_id, service_name, duration_days, next_renewal, renewal_requested_at) VALUES
 ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'pending_approval', '20000000-0000-0000-0000-000000000001', 'Servicio', 30, now(), NULL),
 ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'procesando_credenciales', '20000000-0000-0000-0000-000000000001', 'Binance manual', 30, now(), NULL),
 ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', 'pending_approval', '20000000-0000-0000-0000-000000000001', 'Renovación', 30, now() + interval '10 days', now()),
 ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', 'procesando_credenciales', '20000000-0000-0000-0000-000000000001', 'Combo', 30, now(), NULL);
INSERT INTO combo_subscription_items (id, subscription_id, status, service_name, sort_order) VALUES
 ('70000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'procesando_credenciales', 'Servicio 1', 1),
 ('70000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000004', 'procesando_credenciales', 'Servicio 2', 2);
INSERT INTO gaming_topup_orders (id, user_id, status, category) VALUES
 ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'pending_approval', 'gift_card');
INSERT INTO binance_payments VALUES ('50000000-0000-0000-0000-000000000001', 'paid', 'awaiting_credentials',
 '[{"subscription_id":"30000000-0000-0000-0000-000000000002","manual_delivery":true}]');
INSERT INTO payment_history (id, user_id, status, subscription_id, gaming_order_id, merchant_payment_id, is_renewal, renewal_days, amount, receipt_url) VALUES
 ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'pending_approval', '30000000-0000-0000-0000-000000000001', NULL, NULL, false, NULL, 4, 'test.png'),
 ('60000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'pending_approval', NULL, '40000000-0000-0000-0000-000000000001', NULL, false, NULL, 10, 'gaming.png'),
 ('60000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', 'approved', '30000000-0000-0000-0000-000000000002', NULL, '50000000-0000-0000-0000-000000000001', false, NULL, 4, NULL),
 ('60000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', 'pending_approval', '30000000-0000-0000-0000-000000000003', NULL, NULL, true, 30, 4, 'renew.png'),
 ('60000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', 'approved', '30000000-0000-0000-0000-000000000004', NULL, NULL, false, NULL, 4, 'combo.png');
INSERT INTO storage.objects (bucket_id, name) VALUES ('receipts', 'test.png'), ('private-files', 'private.png');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_set_support_role('00000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
DECLARE target text; visible bigint;
BEGIN
  IF NOT public.is_admin_or_support() THEN RAISE EXCEPTION 'Support role inactive'; END IF;
  IF (SELECT count(*) FROM orders) <> 1 THEN RAISE EXCEPTION 'Incorrect tenant scope'; END IF;
  IF (SELECT count(*) FROM public.support_customers()) <> 1 THEN RAISE EXCEPTION 'Staff or other tenant shown as customer'; END IF;
  IF (SELECT count(*) FROM storage.objects) <> 1 THEN RAISE EXCEPTION 'Incorrect storage scope'; END IF;
  FOREACH target IN ARRAY ARRAY['provider_costs', 'app_settings', 'deleted_records', 'api_keys',
    'automatic_delivery_costs', 'gaming_provider_costs', 'reseller_catalog_prices'] LOOP
    EXECUTE format('SELECT count(*) FROM %I', target) INTO visible;
    IF visible <> 0 THEN RAISE EXCEPTION '% leaks protected data', target; END IF;
    EXECUTE format('UPDATE %I SET secret = ''tampered''', target);
    GET DIAGNOSTICS visible = ROW_COUNT;
    IF visible <> 0 THEN RAISE EXCEPTION '% allows restricted writes', target; END IF;
  END LOOP;
  BEGIN
    PERFORM public.get_subscription_cost_batch(ARRAY[]::uuid[]);
    RAISE EXCEPTION 'Finance RPC allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE orders SET total = 0;
    RAISE EXCEPTION 'Support changed order price';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.admin_set_support_role('00000000-0000-0000-0000-000000000003', true);
    RAISE EXCEPTION 'Support escalated customer privileges';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE storage.objects SET bucket_id = 'private-files' WHERE name = 'test.png';
    RAISE EXCEPTION 'Support moved receipt to private storage';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SELECT public.support_operate('approve_receipt', '60000000-0000-0000-0000-000000000001');
SELECT public.support_operate('approve_receipt', '60000000-0000-0000-0000-000000000001');
SELECT public.support_operate('deliver_subscription', '30000000-0000-0000-0000-000000000001',
 '{"email":"client@example.test","password":"new-password","profile_name":"Perfil","pin":"1234"}');
SELECT public.support_operate('complete_order', '10000000-0000-0000-0000-000000000001');
SELECT public.support_operate('waiting_restock', '30000000-0000-0000-0000-000000000001');
SELECT public.support_operate('approve_receipt', '60000000-0000-0000-0000-000000000002');
SELECT public.support_operate('deliver_gaming', '40000000-0000-0000-0000-000000000001', '{"gift_card_data":"test-card"}');
SELECT public.support_operate('waiting_restock', '30000000-0000-0000-0000-000000000002');
SELECT public.support_operate('deliver_subscription', '30000000-0000-0000-0000-000000000002', '{"email":"binance@example.test","password":"test"}');
SELECT public.support_operate('approve_receipt', '60000000-0000-0000-0000-000000000004');
SELECT public.support_operate('approve_receipt', '60000000-0000-0000-0000-000000000004');
SELECT public.support_update_customer_contact('00000000-0000-0000-0000-000000000003', 'Cliente actualizado', '+584124444444');
SELECT public.support_operate('deliver_subscription', '30000000-0000-0000-0000-000000000004',
 '{"item_id":"70000000-0000-0000-0000-000000000001","email":"combo-1@example.test"}');
DO $$
BEGIN
  IF (SELECT status FROM subscriptions WHERE id = '30000000-0000-0000-0000-000000000004') <> 'procesando_credenciales' THEN
    RAISE EXCEPTION 'Combo marked active before all accesses were delivered';
  END IF;
END $$;
SELECT public.support_operate('deliver_subscription', '30000000-0000-0000-0000-000000000004',
 '{"item_id":"70000000-0000-0000-0000-000000000002","email":"combo-2@example.test"}');
SELECT public.support_operate('deliver_subscription', '30000000-0000-0000-0000-000000000004',
 '{"item_id":"70000000-0000-0000-0000-000000000002","email":"combo-2@example.test","password":"changed"}');


DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM support_operation_audit) THEN RAISE EXCEPTION 'Support can read audit'; END IF;
  IF (SELECT status FROM subscriptions WHERE id = '30000000-0000-0000-0000-000000000001') <> 'esperando_reposicion' THEN RAISE EXCEPTION 'Restock failed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM support_subscription_access('30000000-0000-0000-0000-000000000001')
    WHERE has_password AND has_pin AND access_email = 'client@example.test') THEN RAISE EXCEPTION 'Credential update failed'; END IF;
  IF (SELECT status FROM subscriptions WHERE id = '30000000-0000-0000-0000-000000000004') <> 'active' THEN RAISE EXCEPTION 'Combo still pending'; END IF;
  IF (SELECT status FROM gaming_topup_orders) <> 'delivered' THEN RAISE EXCEPTION 'Gaming order still pending'; END IF;
  IF (SELECT next_renewal::date FROM subscriptions WHERE id = '30000000-0000-0000-0000-000000000003') <> current_date + 40 THEN
    RAISE EXCEPTION 'Renewal expiry incorrect';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT delivery_status FROM binance_payments) <> 'delivered' THEN RAISE EXCEPTION 'Binance delivery was not closed'; END IF;
END $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
DO $$
BEGIN
  IF (SELECT count(*) FROM get_subscription_cost_batch(ARRAY[]::uuid[])) <> 1 THEN RAISE EXCEPTION 'Admin lost finance RPC'; END IF;
  IF (SELECT count(*) FROM support_operation_audit WHERE table_name = 'payment_history') <> 3 THEN RAISE EXCEPTION 'Invalid payment audit or double approval'; END IF;
  IF EXISTS (SELECT 1 FROM support_operation_audit WHERE operator_id <> '00000000-0000-0000-0000-000000000002') THEN RAISE EXCEPTION 'Wrong audit actor'; END IF;
  IF (SELECT count(*) FROM support_operation_audit WHERE action = 'credentials_updated') <> 1 THEN RAISE EXCEPTION 'Missing credential audit'; END IF;
  IF (SELECT count(*) FROM support_operation_audit WHERE table_name = 'orders' AND new_status = 'completed') <> 1 THEN RAISE EXCEPTION 'Missing order audit'; END IF;
END $$;
SELECT public.admin_set_support_role('00000000-0000-0000-0000-000000000002', false);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  IF public.is_admin_or_support() THEN RAISE EXCEPTION 'Revoked account still authorized'; END IF;
  BEGIN
    PERFORM public.support_operate('complete_order', '10000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'Revoked support can still operate';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
