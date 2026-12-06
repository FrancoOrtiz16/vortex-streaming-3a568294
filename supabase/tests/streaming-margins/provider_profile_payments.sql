SELECT set_config('fixture.uid', '00000000-0000-0000-0000-000000000001', false);

INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount, notes, is_renewal, created_at) VALUES
  ('50000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000003', 'pending_approval', 575,
   '{"payment_currency":"VES","exchange_rate":230}', true, now() - interval '1 day');

DO $$
DECLARE profile uuid := (SELECT id FROM public.provider_costs
  WHERE linked_subscription_id = '20000000-0000-0000-0000-000000000004');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profile_payments(ARRAY[profile])
    WHERE payment_id = '50000000-0000-0000-0000-000000000007' AND revenue_usd = 5 AND NOT is_renewal)
    THEN RAISE EXCEPTION 'A pending renewal changed the current paid margin'; END IF;
END $$;

UPDATE public.payment_history SET status = 'approved' WHERE id = '50000000-0000-0000-0000-000000000008';

DO $$
DECLARE profile uuid := (SELECT id FROM public.provider_costs
  WHERE linked_subscription_id = '20000000-0000-0000-0000-000000000004');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profile_payments(ARRAY[profile])
    WHERE payment_id = '50000000-0000-0000-0000-000000000008' AND revenue_usd = 2.50 AND is_renewal)
    THEN RAISE EXCEPTION 'The latest approval, amount, or payment currency was incorrect'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000007'
    AND revenue_usd = 5) THEN RAISE EXCEPTION 'The previous approval was modified'; END IF;
END $$;

-- A newer approved receipt from before the sale ledger was installed.
INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount, notes, is_renewal) VALUES
  ('50000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000003', 'approved', 400,
   '{"payment_currency":"VES","exchange_rate":200}', true);
DELETE FROM public.streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000009';

INSERT INTO public.provider_costs (id, service_name, tipo, service_id, linked_subscription_id, cost_per_account, profiles_per_account)
VALUES ('60000000-0000-0000-0000-000000000014', 'Netflix Perfil', 'profile', '10000000-0000-0000-0000-000000000002',
 '20000000-0000-0000-0000-000000000001', 2, 1);

DO $$
DECLARE profile uuid := (SELECT id FROM public.provider_costs
  WHERE linked_subscription_id = '20000000-0000-0000-0000-000000000004');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profile_payments(ARRAY[profile])
    WHERE payment_id = '50000000-0000-0000-0000-000000000009' AND revenue_usd = 2)
    THEN RAISE EXCEPTION 'A legacy approved payment was missed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_provider_profile_payments(ARRAY['60000000-0000-0000-0000-000000000014'::uuid])
    WHERE is_combo_component) THEN RAISE EXCEPTION 'A combo component could be credited with the full payment'; END IF;
  PERFORM set_config('fixture.uid', '00000000-0000-0000-0000-000000000002', false);
  IF EXISTS (SELECT 1 FROM public.admin_provider_profile_payments(ARRAY[profile]))
    THEN RAISE EXCEPTION 'Support could read provider payments'; END IF;
END $$;
