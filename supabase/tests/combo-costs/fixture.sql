CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TYPE public.app_role AS ENUM ('admin', 'support');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('fixture.uid', true), '')::uuid
$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT current_setting('fixture.role', true)
$$;
CREATE FUNCTION public.has_role(uuid, public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT $1 = '00000000-0000-0000-0000-000000000001'::uuid AND $2 = 'admin'
$$;
CREATE FUNCTION private.enc_key() RETURNS text LANGUAGE sql AS $$ SELECT 'fixture'::text $$;
CREATE FUNCTION public._try_decrypt_legacy(text, text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
CREATE TABLE public.services (id uuid PRIMARY KEY, name text, category text);
CREATE TABLE public.subscriptions (id uuid PRIMARY KEY, service_id uuid, service_name text);
CREATE TABLE public.combo_items (combo_service_id uuid, included_service_id uuid);
CREATE TABLE public.combo_subscription_items (
  id uuid PRIMARY KEY, subscription_id uuid, service_id uuid, service_name text, provider_account_id uuid, credential_email text
);
CREATE TABLE public.provider_profiles (id uuid PRIMARY KEY, combo_item_id uuid, provider_account_id uuid);
CREATE TABLE public.provider_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_id uuid, service_name text, inventory_profile_id uuid,
  provider_account_id uuid, linked_subscription_id uuid, account_email text, tipo text, is_active boolean DEFAULT true,
  cost_per_account numeric, cost_per_profile numeric, profiles_per_account integer, updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.payment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subscription_id uuid, merchant_payment_id uuid, status text,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.automatic_delivery_costs (
  subscription_id uuid, payment_id uuid, service_name text, cost_usd numeric, components jsonb
);
