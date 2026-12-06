UPDATE orders SET status = 'pending', product_name = 'Pedido visible', created_at = now() - interval '5 days'
WHERE id = '10000000-0000-0000-0000-000000000001';
-- The existing other-tenant order stays pending but is never projected to support.
UPDATE orders SET product_name = 'Otro comercio', created_at = now() - interval '9 days'
WHERE id = '10000000-0000-0000-0000-000000000002';
UPDATE subscriptions SET subscription_code = 'VORTEX-TEST-01', reposicion_started_at = now() - interval '4 days'
WHERE id = '30000000-0000-0000-0000-000000000001';
UPDATE combo_subscription_items SET status = 'esperando_reposicion'
WHERE id = '70000000-0000-0000-0000-000000000002';
UPDATE gaming_topup_orders SET status = 'processing', updated_at = now() - interval '3 days';
INSERT INTO payment_history (id, user_id, status, subscription_id, amount, receipt_url, created_at) VALUES
 ('60000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000003', 'pending_approval',
 '30000000-0000-0000-0000-000000000001', 8, 'workspace.png', now() - interval '6 days');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_set_support_role('00000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
SELECT set_config('fixture.realtime_topic', 'support-operations', false);

DO $$
DECLARE workspace jsonb := public.support_workspace(); page jsonb;
BEGIN
  IF workspace->>'receipts' <> '1' OR workspace->>'orders' <> '1' OR workspace->>'restock' <> '2' OR workspace->>'gaming' <> '1' THEN
    RAISE EXCEPTION 'Unexpected support counters %', workspace;
  END IF;
  IF workspace #>> '{priority,0,kind}' <> 'receipts' OR workspace #>> '{priority,1,title}' <> 'Pedido visible'
    OR jsonb_array_length(workspace->'priority') <> 5 THEN
    RAISE EXCEPTION 'Priority does not reflect the visible queues ordered by age';
  END IF;
  page := public.support_subscription_queue('CLIENTE', 'esperando_reposicion');
  IF jsonb_array_length(page->'rows') <> 2 OR page #>> '{counts,esperando_reposicion}' <> '2' THEN
    RAISE EXCEPTION 'Subscription search missed a customer or a combo in restock';
  END IF;
  page := public.support_subscription_queue('vortex-test');
  IF page #>> '{counts,all}' <> '1' OR page #>> '{rows,0,subscription_code}' <> 'VORTEX-TEST-01' THEN
    RAISE EXCEPTION 'Subscription code was not searchable';
  END IF;
  page := public.support_subscription_queue('combo');
  IF page #>> '{rows,0,service_name}' <> 'Combo' OR page #>> '{rows,0,status}' <> 'esperando_reposicion' THEN
    RAISE EXCEPTION 'Service search returned the wrong queue state';
  END IF;
  IF (page #> '{rows,0}') ?| ARRAY['credential_password', 'profile_pin', 'custom_price', 'provider_account_id'] THEN
    RAISE EXCEPTION 'Support subscription projection includes sensitive columns';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM realtime.messages WHERE payload = '{}' AND topic = 'support-operations' AND private) THEN
    RAISE EXCEPTION 'No private queue signal was written';
  END IF;
  IF EXISTS (SELECT 1 FROM realtime.messages WHERE payload <> '{}' OR NOT private) THEN
    RAISE EXCEPTION 'Queue signal contains record data or is public';
  END IF;
END $$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.support_workspace();
    RAISE EXCEPTION 'Customer read operational counters';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.support_subscription_queue();
    RAISE EXCEPTION 'Customer read operational subscription queue';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT 1 FROM realtime.messages) THEN RAISE EXCEPTION 'Customer received private signal'; END IF;
END $$;
RESET ROLE;
