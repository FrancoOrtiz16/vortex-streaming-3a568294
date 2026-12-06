INSERT INTO services VALUES
 ('10000000-0000-0000-0000-000000000001', 'Combo comprado', 'Combos'),
 ('10000000-0000-0000-0000-000000000002', 'Netflix Perfil', NULL),
 ('10000000-0000-0000-0000-000000000003', 'Disney+ Perfil', NULL),
 ('10000000-0000-0000-0000-000000000004', 'Producto añadido después', NULL);
INSERT INTO subscriptions VALUES
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Combo comprado'),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Combo comprado'),
 ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Combo comprado'),
 ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Netflix Perfil');
-- The live catalog composition changed after the first two sales.
INSERT INTO combo_items VALUES ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004');
INSERT INTO combo_subscription_items VALUES
 ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'Netflix Perfil',
  '40000000-0000-0000-0000-000000000001', 'account@example.test'),
 ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'Disney+ Perfil',
  NULL, '  LEGACY@example.test  '),
 ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Netflix Perfil',
  '40000000-0000-0000-0000-000000000001', NULL),
 ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000004', 'Producto añadido después',
  NULL, NULL);
INSERT INTO provider_profiles VALUES ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
 '40000000-0000-0000-0000-000000000001');
INSERT INTO provider_costs (service_id, service_name, inventory_profile_id, provider_account_id, linked_subscription_id, account_email,
  tipo, cost_per_account, cost_per_profile, profiles_per_account) VALUES
 ('10000000-0000-0000-0000-000000000002', 'Netflix Perfil', '50000000-0000-0000-0000-000000000001',
  NULL, NULL, NULL, 'profile', 1.10, 1.10, 1),
 ('10000000-0000-0000-0000-000000000002', 'Netflix Perfil', NULL,
  '40000000-0000-0000-0000-000000000001', NULL, NULL, 'account', 12, NULL, 6),
 ('10000000-0000-0000-0000-000000000003', 'Disney+ Perfil', NULL,
  NULL, NULL, 'legacy@example.test', 'account', 3, NULL, 6),
 ('10000000-0000-0000-0000-000000000004', 'Producto añadido después', NULL,
  NULL, '20000000-0000-0000-0000-000000000004', NULL, 'profile', 9, 9, 1);
INSERT INTO payment_history (subscription_id, merchant_payment_id, status) VALUES
 ('20000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'approved'),
 ('20000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', 'approved');
INSERT INTO automatic_delivery_costs VALUES
 ('20000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Combo comprado', 1.50, '[{}, {}]'),
 ('20000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', 'Combo comprado', 2, '[{}]');

SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000001', false);
SET ROLE authenticated;
DO $$
DECLARE result record;
BEGIN
  SELECT * INTO STRICT result FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000001'::uuid]);
  IF result.cost_usd IS DISTINCT FROM 1.60 OR result.recorded_cost_usd IS DISTINCT FROM 1.50 OR result.component_count <> 2 THEN
    RAISE EXCEPTION 'Wrong actual or recorded combo costs: %', result;
  END IF;
  SELECT * INTO STRICT result FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000002'::uuid]);
  IF result.cost_usd IS NOT NULL OR result.recorded_cost_usd IS NOT NULL THEN
    RAISE EXCEPTION 'Partial snapshot or cost from another sale was accepted: %', result;
  END IF;
  SELECT * INTO STRICT result FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000003'::uuid]);
  IF result.component_count <> 1 OR result.cost_usd IS NOT NULL THEN
    RAISE EXCEPTION 'Expected pending cost on a legacy combo';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000004'::uuid])) THEN
    RAISE EXCEPTION 'Non-combo went through combo costs';
  END IF;
END; $$;

SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000002', false);
DO $$
BEGIN
  BEGIN
    PERFORM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000001'::uuid]);
    RAISE EXCEPTION 'Support account could read combo costs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

INSERT INTO provider_costs (service_id, service_name, linked_subscription_id, tipo, cost_per_profile)
VALUES ('10000000-0000-0000-0000-000000000003', 'Disney+ Perfil',
  '20000000-0000-0000-0000-000000000001', 'profile', 0.65);

SELECT set_config('fixture.role', 'service_role', false);
SET ROLE service_role;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_combo_subscription_costs(ARRAY['20000000-0000-0000-0000-000000000001'::uuid])
    WHERE cost_usd = 1.75 AND recorded_cost_usd = 1.50) THEN
    RAISE EXCEPTION 'A directly linked component must affect the current cost while preserving the original recorded cost';
  END IF;
END $$;
RESET ROLE;
