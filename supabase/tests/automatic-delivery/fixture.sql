CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('test.uid', true), ''))::uuid $$;
CREATE FUNCTION public.has_role(uuid, text) RETURNS boolean LANGUAGE sql AS $$
 SELECT ($1 = '00000000-0000-0000-0000-000000000001'::uuid AND $2 = 'admin')
 OR ($1 = '00000000-0000-0000-0000-000000000009'::uuid AND $2 = 'reseller')
$$;
CREATE FUNCTION private.enc_key() RETURNS text LANGUAGE sql AS $$ SELECT 'fixture secret' $$;
CREATE FUNCTION public._try_decrypt_legacy(text,text) RETURNS text LANGUAGE sql AS $$ SELECT extensions.pgp_sym_decrypt(decode($1,'base64'),$2) $$;
CREATE FUNCTION public.archive_deleted_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN OLD; END; $$;
CREATE FUNCTION public.plan_type_days(text,int) RETURNS int LANGUAGE sql AS $$ SELECT $2 $$;
CREATE FUNCTION public.renewal_plan_variant(uuid,int) RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
CREATE TABLE public.services(id uuid PRIMARY KEY, owner_id uuid, name text, category text DEFAULT 'Streaming', price numeric DEFAULT 10,
  promo_regular_price numeric, plan_type text DEFAULT '1 mes', duration_days int DEFAULT 30, is_available boolean DEFAULT true,
  is_upcoming boolean DEFAULT false, manual_out_of_stock boolean DEFAULT false, requires_email boolean DEFAULT false,
  requires_password boolean DEFAULT false, is_renewable boolean DEFAULT true);
CREATE TABLE public.provider_accounts(id uuid PRIMARY KEY, service_name text, is_active boolean, expiry_date date,
  total_profiles integer, credential_email text, credential_password text);
CREATE TABLE public.subscriptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subscription_code text, user_id uuid, owner_id uuid,
  status text, service_id uuid, service_name text, provider_account_id uuid, next_renewal timestamptz, last_renewal timestamptz,
  renewal_requested_at timestamptz, profile_pin text, profile_name text, credential_email text, credential_password text,
  duration_days int, purchase_days int, custom_price numeric);
CREATE TABLE public.combo_subscription_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_id uuid,
  subscription_id uuid, status text, provider_account_id uuid, service_name text, sort_order integer,
  profile_pin text, profile_name text, credential_email text, credential_password text);
CREATE TABLE public.combo_items(id uuid DEFAULT gen_random_uuid(), combo_service_id uuid, included_service_id uuid, sort_order int);
CREATE TABLE public.binance_payments(id uuid PRIMARY KEY, merchant_trade_no text, amount numeric,
  currency text, status text, paid_at timestamptz, raw jsonb, created_at timestamptz NOT NULL DEFAULT now(), user_id uuid, subscription_ids uuid[]);
CREATE TABLE public.payment_history(user_id uuid, subscription_id uuid, amount numeric, status text, method text,
  is_renewal boolean, notes text, renewal_days int, renewal_service_id uuid);
CREATE TABLE public.bundle_promotions(is_active boolean, reward_service_id uuid);
CREATE TABLE public.reseller_prices(reseller_id uuid, service_id uuid, custom_price numeric, discount_percent numeric);
CREATE TABLE public.reseller_price_defaults(service_id uuid, custom_price numeric, discount_percent numeric);
CREATE TABLE public.providers(id uuid PRIMARY KEY,name text);
CREATE TABLE public.provider_costs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_account_id uuid,
  provider_id uuid, tipo text, is_active boolean, cost_per_account numeric, profiles_per_account int,
  updated_at timestamptz, service_name text);
CREATE FUNCTION public.current_tenant_owner() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
