INSERT INTO public.app_settings(id, key, value) VALUES ('public-rate', 'usd_ves_rate', '500'), ('secret-key', 'binance_api_secret', 'fixture-secret');
INSERT INTO public.subscriptions(id, user_id, service_name, status, duration_days, next_renewal, renewal_requested_at) VALUES
 ('e0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'Streaming fixture', 'pending_approval', 30, now() + interval '10 days', NULL),
 ('e0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'Renovación fixture', 'pending_approval', 30, now() + interval '10 days', now());
INSERT INTO public.payment_history(id, user_id, subscription_id, status, amount, is_renewal, receipt_url) VALUES
 ('e1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000001', 'pending_approval', 8, false, 'proof.png'),
 ('e1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000002', 'pending_approval', 8, true, 'renew.png');
INSERT INTO public.gaming_topup_orders(id, user_id, status, category, receipt_url) VALUES
 ('e2000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'pending_approval', 'topup', 'gaming-proof.png');
INSERT INTO public.payment_history(id, user_id, gaming_order_id, status, amount, is_renewal, receipt_url) VALUES
 ('e3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'e2000000-0000-0000-0000-000000000001', 'pending_approval', 10, false, 'gaming-proof.png');
INSERT INTO public.gaming_provider_costs(id, linked_order_id, cost_per_unit) VALUES
 ('gaming-fixture', 'e2000000-0000-0000-0000-000000000001', 0);
INSERT INTO storage.objects(bucket_id, name) VALUES
 ('receipts', '00000000-0000-0000-0000-000000000003/proof.png'),
 ('receipts', '00000000-0000-0000-0000-000000000004/proof.png');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_set_support_role('00000000-0000-0000-0000-000000000002', true);
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['overview','receipts','settings'], 20);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  IF NOT public.support_has_section('receipts') OR public.support_has_section('subscriptions') THEN RAISE EXCEPTION 'Wrong effective permission'; END IF;
  IF EXISTS (SELECT 1 FROM public.subscriptions) OR EXISTS (SELECT 1 FROM public.orders) THEN RAISE EXCEPTION 'Revoked tables still visible'; END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'receipts') <> 1 THEN RAISE EXCEPTION 'Receipt scope incorrect'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.support_receipt_details(ARRAY['e1000000-0000-0000-0000-000000000001'::uuid]) WHERE title = 'Streaming fixture') THEN
    RAISE EXCEPTION 'Receipt grant does not provide needed details'; END IF;
  IF public.support_section_rows('settings') <> '[{"key":"usd_ves_rate","value":"500"}]'::jsonb THEN RAISE EXCEPTION 'Settings projection failed'; END IF;
  IF EXISTS (SELECT 1 FROM public.app_settings) THEN RAISE EXCEPTION 'Unrestricted settings read'; END IF;
  IF (public.support_workspace()->>'orders')::int <> 0 THEN RAISE EXCEPTION 'Hidden queue exposed in overview'; END IF;
  BEGIN
    PERFORM public.support_section_rows('providers');
    RAISE EXCEPTION 'Unassigned projection available';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.support_subscription_access('e0000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'Unassigned subscription endpoint available';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.support_operate('complete_order', '10000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'Unassigned operation succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['sales'], 100);
    RAISE EXCEPTION 'Support could edit own permissions';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.admin_support_activity(current_date - 1, current_date + 1);
    RAISE EXCEPTION 'Support read its supervisor report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT public.support_operate('approve_receipt', 'e1000000-0000-0000-0000-000000000001');
SELECT public.support_operate('approve_receipt', 'e1000000-0000-0000-0000-000000000001');
SELECT public.support_operate('reject_receipt', 'e1000000-0000-0000-0000-000000000002');
SELECT public.support_operate('reject_receipt', 'e1000000-0000-0000-0000-000000000002');
SELECT public.support_operate('approve_receipt', 'e3000000-0000-0000-0000-000000000001');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM support_operation_audit WHERE record_id = 'e3000000-0000-0000-0000-000000000001' AND gaming_margin_usd IS NULL) THEN
    RAISE EXCEPTION 'A zero placeholder was used as the real cost of gaming'; END IF;
  IF NOT EXISTS (SELECT 1 FROM subscriptions WHERE id = 'e0000000-0000-0000-0000-000000000002'
    AND status = 'active' AND renewal_requested_at IS NULL AND next_renewal::date = current_date + 10) THEN
    RAISE EXCEPTION 'Rejected renewal did not preserve the current subscription'; END IF;
END $$;
UPDATE public.gaming_provider_costs SET cost_per_unit = 7.50 WHERE id = 'gaming-fixture';
UPDATE public.gaming_provider_costs SET cost_per_unit = 9 WHERE id = 'gaming-fixture';
INSERT INTO public.streaming_sale_margins VALUES ('e1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'Streaming fixture', now(), 8, 3);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY[]::text[], 50);
DO $$
DECLARE report jsonb := public.admin_support_activity(current_date - 1,current_date + 1);
BEGIN
  IF (report->'summary'->>'commission_usd')::numeric IS DISTINCT FROM 1.50 THEN RAISE EXCEPTION 'Commission was not frozen at 20 percent'; END IF;
  IF NOT jsonb_path_exists(report, '$.rows[*] ? (@.record_id == "e1000000-0000-0000-0000-000000000001" && @.margin_usd == 5 && @.commission_usd == 1)') THEN
    RAISE EXCEPTION 'Missing approved payment and its margin'; END IF;
  IF NOT jsonb_path_exists(report, '$.rows[*] ? (@.record_id == "e1000000-0000-0000-0000-000000000002" && @.outcome == "rejected" && @.commission_usd == null)') THEN
    RAISE EXCEPTION 'Missing rejected payment or rejected payment earned commission'; END IF;
  IF NOT jsonb_path_exists(report, '$.rows[*] ? (@.record_id == "e3000000-0000-0000-0000-000000000001" && @.margin_usd == 2.5 && @.commission_usd == 0.5)') THEN
    RAISE EXCEPTION 'Gaming margin was not frozen when its real cost was entered'; END IF;
  IF (SELECT count(*) FROM support_operation_audit WHERE table_name = 'payment_history' AND record_id IN
    ('e1000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000002')) <> 2 THEN RAISE EXCEPTION 'Retries added audit rows'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  IF cardinality(public.support_my_sections()) <> 0 THEN RAISE EXCEPTION 'Empty grants restored defaults'; END IF;
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'receipts') THEN RAISE EXCEPTION 'Receipt revoke did not reach storage'; END IF;
END $$;
RESET ROLE;
