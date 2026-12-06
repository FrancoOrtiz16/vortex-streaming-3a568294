CREATE TABLE public.deleted_provider_costs_fixture (cost_id uuid, subscription_id uuid);
CREATE OR REPLACE FUNCTION public.archive_deleted_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'provider_costs' THEN
    INSERT INTO public.deleted_provider_costs_fixture VALUES (OLD.id, OLD.linked_subscription_id);
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER archive_deleted_provider_costs AFTER DELETE ON public.provider_costs
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

INSERT INTO public.services VALUES ('10000000-0000-0000-0000-000000000004', 'Canva', 'Diseño / Productividad');
INSERT INTO public.providers (id, service_id, is_active, cost_per_account, profiles_per_account) VALUES
  ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', true, 4, 2);
INSERT INTO public.subscriptions (id, service_id, service_name, user_id, status) VALUES
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000004', 'Canva',
   '00000000-0000-0000-0000-000000000003', 'active'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000004', 'Canva',
   '00000000-0000-0000-0000-000000000003', 'active');
INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount) VALUES
  ('50000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000003', 'approved', 5),
  ('50000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000003', 'approved', 5);

UPDATE public.subscriptions SET status = 'cancelled' WHERE id = '20000000-0000-0000-0000-000000000003';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.provider_costs WHERE service_name = 'Canva' AND tipo = 'profile'
      AND cost_per_account = 2 AND linked_subscription_id IS NOT NULL) <> 2 THEN
    RAISE EXCEPTION 'The direct cost must be created on approval and survive a status change';
  END IF;
END $$;

INSERT INTO public.provider_costs (id, service_name, tipo, linked_subscription_id, inventory_profile_id,
  provider_account_id, cost_per_account, profiles_per_account) VALUES
  ('60000000-0000-0000-0000-000000000010', 'Canva', 'account', '20000000-0000-0000-0000-000000000003', NULL, NULL, 4, 2),
  ('60000000-0000-0000-0000-000000000011', 'Canva', 'profile', '20000000-0000-0000-0000-000000000003',
   '80000000-0000-0000-0000-000000000001', NULL, 2, 1),
  ('60000000-0000-0000-0000-000000000012', 'Canva', 'profile', '20000000-0000-0000-0000-000000000003',
   NULL, '30000000-0000-0000-0000-000000000003', 2, 1),
  ('60000000-0000-0000-0000-000000000013', 'Canva', 'profile', NULL, NULL, NULL, 2, 1);

GRANT SELECT, DELETE ON public.subscriptions TO authenticated;
SET ROLE authenticated;
DELETE FROM public.subscriptions WHERE id = '20000000-0000-0000-0000-000000000003';
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.provider_costs WHERE service_name = 'Canva') <> 5 THEN
    RAISE EXCEPTION 'The deletion must remove only the corresponding direct cost';
  END IF;
  IF (SELECT count(*) FROM public.provider_costs WHERE id IN (
    '60000000-0000-0000-0000-000000000010', '60000000-0000-0000-0000-000000000011',
    '60000000-0000-0000-0000-000000000012', '60000000-0000-0000-0000-000000000013'
  )) <> 4 THEN RAISE EXCEPTION 'An account, stock profile, or unlinked cost was removed'; END IF;
  IF (SELECT count(*) FROM public.provider_costs WHERE service_name = 'Canva' AND linked_subscription_id IS NOT NULL) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.provider_costs WHERE linked_subscription_id = '20000000-0000-0000-0000-000000000004')
    THEN RAISE EXCEPTION 'A cost belonging to a different subscription was changed'; END IF;
  IF (SELECT count(*) FROM public.deleted_provider_costs_fixture) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.deleted_provider_costs_fixture WHERE subscription_id = '20000000-0000-0000-0000-000000000003')
    THEN RAISE EXCEPTION 'The archive missed the original cost link'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.streaming_sale_margins WHERE payment_id = '50000000-0000-0000-0000-000000000006'
    AND revenue_usd = 5) THEN RAISE EXCEPTION 'The original sale was lost'; END IF;
END $$;
