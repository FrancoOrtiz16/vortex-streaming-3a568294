INSERT INTO public.subscriptions (id, user_id, service_name, status, next_renewal, duration_days, subscription_code)
VALUES ('aa000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'Combo autorizado', 'active', now() + interval '2 days', 30, 'VTX-300'),
 ('aa000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', 'Combo ajeno', 'active', now() + interval '2 days', 30, 'VTX-400');
INSERT INTO public.combo_subscription_items (id, subscription_id, service_name, status, sort_order, credential_email, credential_password, profile_name, profile_pin)
VALUES ('ab000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000001', 'Netflix', 'active', 1, 'a@example.test', 'passnet', 'Zuly', '1111'),
 ('ab000000-0000-0000-0000-000000000002', 'aa000000-0000-0000-0000-000000000001', 'Disney+', 'active', 2, 'b@example.test', 'passdis', 'Zuly', '2222'),
 ('ab000000-0000-0000-0000-000000000003', 'aa000000-0000-0000-0000-000000000001', 'Max', 'active', 3, 'c@example.test', 'passmax', 'Zuly', '3333'),
 ('ab000000-0000-0000-0000-000000000004', 'aa000000-0000-0000-0000-000000000002', 'Max ajeno', 'active', 1, 'otro@example.test', 'private', 'Otro', '4444');
INSERT INTO public.app_settings (id, key, value) VALUES ('reminder-template', 'admin_message_renewal_reminder', 'Hola {{cliente}} {{cuentas}}');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['subscriptions'], NULL);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
DECLARE
  sid constant uuid := 'aa000000-0000-0000-0000-000000000001';
  foreign_id constant uuid := 'aa000000-0000-0000-0000-000000000002';
  result jsonb := public.support_subscription_dashboard(p_search => 'c@example.test', p_filter => 'dueSoon');
  reminder jsonb := public.support_subscription_reminder(sid);
BEGIN
  IF EXISTS (SELECT 1 FROM public.subscriptions) OR EXISTS (SELECT 1 FROM public.combo_subscription_items) THEN
    RAISE EXCEPTION 'Support could read raw credentials or pricing outside the RPCs'; END IF;
  IF jsonb_array_length(result->'rows') <> 1 OR (result->'rows'->0->>'combo_access_count')::int <> 3
    OR result->'rows'->0->>'subscription_code' <> 'VTX-300' THEN RAISE EXCEPTION 'Missing scoped combo details'; END IF;
  IF (result->'rows'->0) ? 'credential_password' OR reminder::text LIKE '%passmax%' OR reminder::text LIKE '%fixture-secret%' THEN
    RAISE EXCEPTION 'Operational projection included private data'; END IF;
  IF jsonb_array_length(reminder->'access') <> 3 OR reminder->'templates'->>'renewal_reminder' <> 'Hola {{cliente}} {{cuentas}}'
    OR reminder->>'profile_name' <> 'Zuly' THEN RAISE EXCEPTION 'Incomplete combo reminder'; END IF;
  IF jsonb_array_length(public.support_subscription_dashboard(p_id => foreign_id)->'rows') <> 0 THEN
    RAISE EXCEPTION 'Dashboard crossed tenant scope'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.support_reveal_subscription_access(sid, 'ab000000-0000-0000-0000-000000000003')
    WHERE access_password = 'passmax' AND access_pin = '3333') THEN RAISE EXCEPTION 'Authorized component reveal failed'; END IF;
  BEGIN
    PERFORM public.support_reveal_subscription_access(sid, 'ab000000-0000-0000-0000-000000000004');
    RAISE EXCEPTION 'Cross-subscription credential access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.support_subscription_reminder(foreign_id);
    RAISE EXCEPTION 'Cross-tenant contact access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.support_operation_audit WHERE action = 'credentials_viewed'
    AND operator_id = '00000000-0000-0000-0000-000000000002' AND record_id = 'ab000000-0000-0000-0000-000000000003') THEN
    RAISE EXCEPTION 'Credential view was not audited'; END IF;
END $$;
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['receipts'], NULL);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.support_subscription_dashboard();
    RAISE EXCEPTION 'A revoked operator could list subscriptions';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.support_reveal_subscription_access('aa000000-0000-0000-0000-000000000001', 'ab000000-0000-0000-0000-000000000003');
    RAISE EXCEPTION 'A revoked operator could reveal credentials';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
