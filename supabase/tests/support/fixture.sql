CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA storage;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA public, auth, storage, private TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user', 'reseller');
CREATE TABLE user_roles (user_id uuid NOT NULL, role app_role NOT NULL, PRIMARY KEY (user_id, role));
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
-- Intentionally permissive baseline to exercise the restrictive policies.
CREATE POLICY existing_roles_read ON user_roles FOR SELECT TO authenticated USING (true);
CREATE POLICY existing_roles_write ON user_roles TO authenticated USING (true) WITH CHECK (true);
CREATE FUNCTION public.has_role(uuid, app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role = $2)
$$;
CREATE FUNCTION public.current_tenant_owner() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT '00000000-0000-0000-0000-000000000001'::uuid
$$;
CREATE TABLE profiles (user_id uuid PRIMARY KEY, owner_id uuid DEFAULT public.current_tenant_owner(),
  is_active boolean DEFAULT true, email text, display_name text, phone text, profile_phone text);
CREATE TABLE orders (id uuid PRIMARY KEY, user_id uuid, status text NOT NULL, total numeric, updated_at timestamptz);
CREATE TABLE services (id uuid PRIMARY KEY, plan_type text, duration_days integer);
CREATE FUNCTION public.plan_type_days(text, integer) RETURNS integer LANGUAGE sql AS $$ SELECT $2 $$;
CREATE TABLE subscriptions (id uuid PRIMARY KEY, user_id uuid, status text NOT NULL, service_id uuid,
  service_name text, credential_email text, credential_password text, profile_name text, profile_pin text,
  provider_account_id uuid, discount_percentage numeric, promo_code_id uuid, custom_price numeric, reseller_sale_price numeric,
  duration_days integer, next_renewal timestamptz, last_renewal timestamptz, reposicion_started_at timestamptz,
  subscription_code text, renewal_requested_at timestamptz, receipt_url text, updated_at timestamptz, client_phone text);
CREATE TABLE combo_subscription_items (id uuid PRIMARY KEY, subscription_id uuid, status text NOT NULL,
  service_name text, sort_order integer, credential_email text, credential_password text, profile_name text,
  profile_pin text, credentials_changed_at timestamptz);
CREATE TABLE gaming_topup_orders (id uuid PRIMARY KEY, user_id uuid, status text NOT NULL, category text, receipt_url text,
  delivered_by uuid, delivered_at timestamptz, gift_card_data text, admin_notes text, updated_at timestamptz);
CREATE TABLE payment_history (id uuid PRIMARY KEY, user_id uuid, status text NOT NULL,
  merchant_payment_id uuid, gaming_order_id uuid, subscription_id uuid, is_renewal boolean,
  renewal_days integer, renewal_service_id uuid, amount numeric, receipt_url text, updated_at timestamptz);
CREATE TABLE binance_payments (id uuid PRIMARY KEY, status text, delivery_status text, delivery_lines jsonb);
CREATE TABLE delivered_orders_log (kind text, ref_id uuid);
CREATE FUNCTION private.binance_manual_delivery_open(jsonb) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements($1) line
    JOIN public.subscriptions s ON s.id = (line->>'subscription_id')::uuid
    WHERE s.status NOT IN ('active', 'confirmed'))
$$;
CREATE FUNCTION private.enc_key() RETURNS text LANGUAGE sql AS $$ SELECT 'fixture only'::text $$;
CREATE FUNCTION public._try_decrypt_legacy(text, text) RETURNS text LANGUAGE plpgsql SET search_path = extensions AS $$
BEGIN
  RETURN pgp_sym_decrypt(decode($1, 'base64'), $2);
EXCEPTION WHEN OTHERS THEN RETURN $1;
END
$$;
CREATE FUNCTION public.archive_deleted_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN OLD; END $$;

DO $$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['provider_costs', 'app_settings', 'deleted_records', 'api_keys', 'reseller_catalog_prices',
    'automatic_delivery_costs', 'gaming_provider_costs'] LOOP
    EXECUTE format('CREATE TABLE %I (id text PRIMARY KEY, secret text)', item);
    EXECUTE format('INSERT INTO %I VALUES (''test'', ''protected'')', item);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('CREATE POLICY preexisting_access ON %I TO authenticated USING (true) WITH CHECK (true)', item);
  END LOOP;
END
$$;

CREATE FUNCTION public.get_subscription_cost_batch(p_ids uuid[]) RETURNS TABLE(id text, secret text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT * FROM public.provider_costs $$;
REVOKE ALL ON FUNCTION public.get_subscription_cost_batch(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_subscription_cost_batch(uuid[]) TO authenticated;

CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, storage TO authenticated;
