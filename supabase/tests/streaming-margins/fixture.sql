ALTER TABLE public.subscriptions ADD COLUMN user_id uuid, ADD COLUMN status text, ADD COLUMN provider_account_id uuid, ADD COLUMN credential_email text;
ALTER TABLE public.subscriptions ADD COLUMN reseller_sale_price numeric, ADD COLUMN custom_price numeric;
ALTER TABLE public.subscriptions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.combo_items ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.combo_subscription_items ADD COLUMN status text DEFAULT 'active';
ALTER TABLE public.provider_profiles ADD COLUMN subscription_id uuid;
ALTER TABLE public.provider_costs ADD COLUMN provider_id uuid, ADD COLUMN created_at timestamptz DEFAULT now(),
  ADD COLUMN purchase_amount numeric, ADD COLUMN purchase_currency text, ADD COLUMN purchase_usd_rate numeric, ADD COLUMN purchase_provider text;
ALTER TABLE public.provider_costs ADD COLUMN sale_price_per_profile numeric, ADD COLUMN notes text,
  ADD FOREIGN KEY (linked_subscription_id) REFERENCES public.subscriptions(id) ON DELETE SET NULL;
ALTER TABLE public.payment_history ADD COLUMN user_id uuid, ADD COLUMN gaming_order_id uuid, ADD COLUMN amount numeric,
  ADD COLUMN notes text, ADD COLUMN is_renewal boolean DEFAULT false, ADD COLUMN updated_at timestamptz DEFAULT now();
CREATE TABLE public.provider_accounts (id uuid PRIMARY KEY, service_name text, is_active boolean DEFAULT true);
CREATE TABLE public.providers (
  id uuid PRIMARY KEY, service_id uuid, is_active boolean, cost_per_account numeric, profiles_per_account integer,
  created_at timestamptz DEFAULT now()
);
CREATE FUNCTION private.stock_accounts_by_access(text, text) RETURNS uuid[] LANGUAGE sql AS $$ SELECT ARRAY[]::uuid[] $$;
CREATE FUNCTION public.archive_deleted_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN OLD; END $$;

INSERT INTO public.services VALUES
 ('10000000-0000-0000-0000-000000000001', 'Combo comprado', 'Combos'),
 ('10000000-0000-0000-0000-000000000002', 'Netflix Perfil', NULL),
 ('10000000-0000-0000-0000-000000000003', 'Disney+ Perfil', NULL);
INSERT INTO public.subscriptions (id, service_id, service_name, user_id, status, provider_account_id) VALUES
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Combo comprado', '00000000-0000-0000-0000-000000000003', 'active', NULL),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Netflix Perfil', '00000000-0000-0000-0000-000000000003', 'active', '30000000-0000-0000-0000-000000000001');
INSERT INTO public.combo_subscription_items VALUES
 ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'Netflix Perfil',
  '30000000-0000-0000-0000-000000000001', NULL, 'active'),
 ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'Disney+ Perfil',
  '30000000-0000-0000-0000-000000000002', NULL, 'procesando_credenciales');
INSERT INTO public.provider_accounts VALUES
 ('30000000-0000-0000-0000-000000000001', 'Netflix Perfil', true),
 ('30000000-0000-0000-0000-000000000002', 'Disney+ Perfil', true),
 ('30000000-0000-0000-0000-000000000003', 'Max', true);
INSERT INTO public.payment_history (id, subscription_id, user_id, status, amount) VALUES
 ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003', 'approved', 8);
