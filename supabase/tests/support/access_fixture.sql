RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
ALTER TABLE public.payment_history ADD COLUMN notes text;
ALTER TABLE public.app_settings ADD COLUMN key text, ADD COLUMN value text;
ALTER TABLE public.gaming_provider_costs ADD COLUMN linked_order_id uuid, ADD COLUMN cost_per_unit numeric;
CREATE TABLE public.streaming_sale_margins (payment_id uuid PRIMARY KEY, user_id uuid, service_name text, sold_at timestamptz, revenue_usd numeric, cost_usd numeric);
CREATE FUNCTION private.streaming_payment_usd(numeric, text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$ SELECT $1 $$;
