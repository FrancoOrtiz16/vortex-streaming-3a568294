CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TYPE public.app_role AS ENUM ('admin', 'reseller', 'support');
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('fixture.uid', true), '')::uuid
$$;
CREATE FUNCTION public.has_role(uuid, public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT $1 = '00000000-0000-0000-0000-000000000001'::uuid AND $2 = 'admin'
$$;
CREATE FUNCTION public.archive_deleted_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN OLD; END $$;
CREATE TABLE public.app_settings (key text PRIMARY KEY, value text, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.orders (id uuid PRIMARY KEY, user_id uuid, product_name text);
CREATE TABLE public.payment_methods (id uuid PRIMARY KEY, method_type text, method_name text, is_active boolean);
CREATE TABLE public.subscriptions (id uuid PRIMARY KEY, service_id uuid, user_id uuid, custom_price numeric, purchase_days integer, renewal_requested_at timestamptz);
CREATE TABLE public.services (id uuid PRIMARY KEY, price numeric);
CREATE TABLE public.reseller_prices (reseller_id uuid, service_id uuid, custom_price numeric, discount_percent numeric);
CREATE TABLE public.payment_history (
  id uuid PRIMARY KEY, user_id uuid, subscription_id uuid, gaming_order_id uuid, merchant_payment_id uuid,
  receipt_url text, method text, notes text, amount numeric, status text, is_renewal boolean, created_at timestamptz DEFAULT now(),
  renewal_days integer, renewal_service_id uuid
);
CREATE TABLE public.gaming_products (id uuid PRIMARY KEY, price numeric, is_available boolean);
CREATE TABLE public.gaming_topup_orders (
  id uuid PRIMARY KEY, user_id uuid, gaming_product_id uuid, quantity integer, discount_percentage numeric
);

INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000003');
INSERT INTO public.app_settings (key, value) VALUES ('usd_ves_rate', '1000'), ('discount_active', 'false');
INSERT INTO public.payment_methods VALUES ('30000000-0000-0000-0000-000000000001', 'pago_movil', 'Banco principal', true);
INSERT INTO public.services VALUES ('10000000-0000-0000-0000-000000000001', 10);
INSERT INTO public.subscriptions VALUES
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 10, NULL, NULL),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 10, NULL, now());
INSERT INTO public.gaming_products VALUES ('10000000-0000-0000-0000-000000000011', 10, true);
INSERT INTO public.gaming_topup_orders VALUES
 ('20000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000011', 1, 0);
