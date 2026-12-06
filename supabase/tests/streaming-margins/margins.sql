INSERT INTO provider_costs (id, service_name, provider_account_id, purchase_amount, purchase_currency, purchase_usd_rate,
  cost_per_account, cost_per_profile, profiles_per_account, tipo) VALUES
 ('60000000-0000-0000-0000-000000000001', 'Netflix Perfil', '30000000-0000-0000-0000-000000000001', 5.50, 'USD', 1, 5.50, 1.10, 5, 'account'),
 ('60000000-0000-0000-0000-000000000002', 'Disney+ Perfil', '30000000-0000-0000-0000-000000000002', 5.25, 'USD', 1, 5.25, 0.75, 7, 'account');

INSERT INTO payment_history (id, subscription_id, user_id, status, amount, notes) VALUES
 ('50000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003',
 'approved', 1150, '{"payment_currency":"VES","exchange_rate":230}'),
 ('50000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003',
 'approved', 5, null);

DO $$
BEGIN
  IF (SELECT cost_usd FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000002') IS NOT NULL THEN
    RAISE EXCEPTION 'Incomplete combo incorrectly recorded';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000003'
    AND revenue_usd = 5 AND cost_usd = 1.10) THEN RAISE EXCEPTION 'Single margin incorrect'; END IF;
END $$;

UPDATE combo_subscription_items SET status = 'active' WHERE id = '40000000-0000-0000-0000-000000000002';
UPDATE provider_costs SET cost_per_account = 50, profiles_per_account = 9 WHERE id = '60000000-0000-0000-0000-000000000001';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM provider_costs WHERE id = '60000000-0000-0000-0000-000000000001'
    AND cost_per_account = 5.50 AND profiles_per_account = 5) THEN RAISE EXCEPTION 'Supplier repriced a paid purchase'; END IF;
END $$;
UPDATE provider_costs SET purchase_amount = 10, cost_per_account = 10 WHERE id = '60000000-0000-0000-0000-000000000001';
INSERT INTO payment_history (id, subscription_id, user_id, status, amount, is_renewal) VALUES
 ('50000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003',
 'pending_approval', 8, true);
UPDATE payment_history SET status = 'approved' WHERE id = '50000000-0000-0000-0000-000000000004';
UPDATE payment_history SET status = 'approved', amount = 99 WHERE id = '50000000-0000-0000-0000-000000000004';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000002'
    AND revenue_usd = 5 AND cost_usd = 1.85) THEN RAISE EXCEPTION 'Combo margin or VES conversion incorrect'; END IF;
  IF NOT EXISTS (SELECT 1 FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000003'
    AND cost_usd = 1.10) THEN RAISE EXCEPTION 'First sale cost changed after renewal'; END IF;
  IF NOT EXISTS (SELECT 1 FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000004'
    AND revenue_usd = 8 AND cost_usd = 2 AND is_renewal) THEN RAISE EXCEPTION 'Renewal price was replayed or not captured'; END IF;
  IF (SELECT count(*) FROM stock_purchase_cost_history WHERE cost_id = '60000000-0000-0000-0000-000000000001') <> 2
    THEN RAISE EXCEPTION 'Purchase history incorrect'; END IF;
END $$;

INSERT INTO provider_costs (id, service_name, provider_account_id, purchase_amount, purchase_currency, purchase_usd_rate,
  cost_per_account, cost_per_profile, profiles_per_account, tipo) VALUES
  ('60000000-0000-0000-0000-000000000003', 'Netflix Perfil', '30000000-0000-0000-0000-000000000001',
  20, 'USD', 1, 20, 4, 5, 'account');
INSERT INTO payment_history (id, subscription_id, user_id, status, amount) VALUES
  ('50000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003', 'approved', 8);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000005'
    AND cost_usd IS NULL) THEN RAISE EXCEPTION 'Ambiguous account cost was silently selected'; END IF;
END $$;
DELETE FROM provider_costs WHERE id = '60000000-0000-0000-0000-000000000003';

SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000001', false);
SET ROLE authenticated;
DO $$
DECLARE payment uuid := '50000000-0000-0000-0000-000000000001';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_stock_cost_reconciliation() WHERE issue = 'stock_without_purchase')
    THEN RAISE EXCEPTION 'Reconciliation missed stock without purchase'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_streaming_sale_margins(now() - interval '1 day', now() + interval '1 day')
    WHERE payment_id = payment AND cost_usd IS NULL) THEN RAISE EXCEPTION 'Legacy cost was assumed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_reconcile_streaming_sale(payment) WHERE suggested_usd = 2 AND NOT saved)
    THEN RAISE EXCEPTION 'Reconciliation preview incorrect'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_reconcile_streaming_sale(payment, 2) WHERE saved)
    THEN RAISE EXCEPTION 'Reconciliation did not save'; END IF;
  IF EXISTS (SELECT 1 FROM public.admin_reconcile_streaming_sale(payment, 2) WHERE saved)
    THEN RAISE EXCEPTION 'Reconciliation overwrote a frozen cost'; END IF;
END $$;
SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.admin_streaming_sale_margins(now() - interval '1 day', now() + interval '1 day');
    RAISE EXCEPTION 'Support could read margins';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
