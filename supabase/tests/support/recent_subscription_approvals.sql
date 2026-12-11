RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO public.subscriptions(id, user_id, service_id, service_name, status, duration_days)
SELECT format('ca000000-0000-0000-0000-00000000000%s', f.i)::uuid,
  CASE WHEN f.i = 6 THEN '00000000-0000-0000-0000-000000000004'::uuid ELSE '00000000-0000-0000-0000-000000000003'::uuid END,
  '20000000-0000-0000-0000-000000000001', f.name, f.status, 30
FROM (VALUES (1, 'Renovación VES', 'active'), (2, 'Compra soporte', 'pending_approval'), (3, 'Binance', 'active'),
  (4, 'Vencida la marca', 'active'), (5, 'Pago rechazado', 'rejected'), (6, 'Otro tenant', 'active'), (7, 'Prueba', 'active')) f(i, name, status);

INSERT INTO public.payment_history(id, user_id, subscription_id, status, amount, is_renewal, created_at, updated_at, receipt_url)
SELECT format('cb000000-0000-0000-0000-00000000000%s', f.i)::uuid, s.user_id, s.id, f.status, f.amount, f.renewal,
  now() - make_interval(hours => f.age), now(), 'proof.png'
FROM (VALUES
  (1, 1, 'approved', 8, true, 96), (2, 2, 'pending_approval', 8, false, 72), (3, 3, 'approved', 5, false, 4),
  (4, 4, 'approved', 4, false, 28), (5, 5, 'rejected', 4, false, 1), (6, 6, 'approved', 4, false, 1),
  (7, 7, 'approved', 0, false, 1), (8, 1, 'approved', 6, false, 2)
) f(i, s, status, amount, renewal, age)
JOIN public.subscriptions s ON s.id = format('ca000000-0000-0000-0000-00000000000%s', f.s)::uuid;

UPDATE public.payment_history SET merchant_payment_id = '50000000-0000-0000-0000-000000000001'
WHERE id = 'cb000000-0000-0000-0000-000000000003';

INSERT INTO public.streaming_sale_margins(payment_id, user_id, service_name, sold_at, revenue_usd, cost_usd)
SELECT ph.id, ph.user_id, 'Registrada', now() - make_interval(mins => f.minutes), ph.amount, 2
FROM (VALUES (1, 20), (3, 25), (4, 1560), (5, 20), (8, 120)) f(i, minutes)
JOIN public.payment_history ph ON ph.id = format('cb000000-0000-0000-0000-00000000000%s', f.i)::uuid;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['subscriptions','receipts'], NULL);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
SELECT public.support_operate('approve_receipt', 'cb000000-0000-0000-0000-000000000002');
DO $$
DECLARE
  renewal uuid := 'ca000000-0000-0000-0000-000000000001';
  support_sale uuid := 'ca000000-0000-0000-0000-000000000002';
  auto_sale uuid := 'ca000000-0000-0000-0000-000000000003';
  invalid uuid[] := ARRAY['ca000000-0000-0000-0000-000000000004','ca000000-0000-0000-0000-000000000005',
    'ca000000-0000-0000-0000-000000000006','ca000000-0000-0000-0000-000000000007']::uuid[];
  marks jsonb := public.subscription_recent_approvals(ARRAY[renewal, support_sale, auto_sale] || invalid);
BEGIN
  IF marks->renewal::text->>'kind' IS DISTINCT FROM 'renewed'
    OR (marks->renewal::text->>'at')::timestamptz < now() - interval '30 minutes' THEN
    RAISE EXCEPTION 'An old receipt or an older purchase hid the recent VES renewal'; END IF;
  IF marks->support_sale::text->>'kind' IS DISTINCT FROM 'approved'
    OR (marks->support_sale::text->>'at')::timestamptz < now() - interval '2 minutes' THEN
    RAISE EXCEPTION 'Support approval did not use the audited decision time'; END IF;
  IF marks->auto_sale::text->>'kind' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Automatic approval was missing'; END IF;
  IF marks ?| invalid::text[] THEN RAISE EXCEPTION 'Old, rejected, unrelated or zero cost payment appeared'; END IF;
  IF public.subscription_recent_approvals(ARRAY[]::uuid[]) <> '{}'::jsonb THEN RAISE EXCEPTION 'Empty page returned approvals'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(marks) e WHERE e.value ?| ARRAY['amount','notes','cost_usd']) THEN RAISE EXCEPTION 'Badge exposed finance'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
DO $$
BEGIN
  IF public.subscription_recent_approvals()->'ca000000-0000-0000-0000-000000000001'->>'kind' IS DISTINCT FROM 'renewed' THEN
    RAISE EXCEPTION 'Administration did not receive the same renewal stamp'; END IF;
END $$;
SELECT public.admin_save_support_access('00000000-0000-0000-0000-000000000002', ARRAY['receipts'], NULL);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.subscription_recent_approvals();
    RAISE EXCEPTION 'Revoked subscription scope could still read approvals';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
