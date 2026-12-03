ALTER TABLE public.subscriptions
  ADD COLUMN discount_percentage numeric,
  ADD COLUMN promo_code_id uuid,
  ADD COLUMN reposicion_started_at timestamptz,
  ADD COLUMN reseller_sale_price numeric;

CREATE TRIGGER prevent_subscription_sensitive_self_update
BEFORE UPDATE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.prevent_subscription_sensitive_self_update();

INSERT INTO public.subscriptions(id, user_id, service_id, service_name, status, next_renewal, profile_name)
VALUES
  (uuid_n(110), uuid_n(6), uuid_n(10), 'A', 'active', now() + interval '10 days', 'Perfil anterior'),
  (uuid_n(111), uuid_n(9), uuid_n(12), 'A + B', 'active', now() + interval '10 days', 'Reseller anterior');

INSERT INTO public.combo_subscription_items(id, subscription_id, service_name, status, profile_name)
VALUES (uuid_n(114), uuid_n(111), 'A', 'active', 'Combo anterior');

INSERT INTO public.provider_accounts VALUES (uuid_n(113), 'A', true, current_date+180, 3, 'stored email', 'stored password');
INSERT INTO public.provider_profiles(provider_account_id, slot, name, subscription_id, combo_item_id)
VALUES
  (uuid_n(113), 1, 'Perfil base', uuid_n(110), NULL),
  (uuid_n(113), 2, 'Perfil reseller base', uuid_n(111), NULL),
  (uuid_n(113), 3, 'Perfil combo base', uuid_n(111), uuid_n(114));
