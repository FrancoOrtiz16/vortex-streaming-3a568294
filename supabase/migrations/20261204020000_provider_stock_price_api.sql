BEGIN;

ALTER TABLE public.provider_portals
  ADD COLUMN IF NOT EXISTS api_key_hash bytea,
  ADD COLUMN IF NOT EXISTS api_key_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS api_last_synced_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS provider_portals_api_key_hash_idx
  ON public.provider_portals (api_key_hash) WHERE api_key_hash IS NOT NULL;

ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS external_sku text
    CHECK (external_sku = btrim(external_sku) AND char_length(external_sku) BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS api_source_updated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS providers_active_external_sku_idx
  ON public.providers (lower(btrim(name)), external_sku)
  WHERE is_active AND external_sku IS NOT NULL;

CREATE OR REPLACE FUNCTION public.reset_provider_api_source_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.external_sku IS DISTINCT FROM OLD.external_sku
    OR lower(btrim(NEW.name)) IS DISTINCT FROM lower(btrim(OLD.name))
  THEN
    NEW.api_source_updated_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reset_provider_api_source_timestamp ON public.providers;
CREATE TRIGGER reset_provider_api_source_timestamp
  BEFORE UPDATE OF name, external_sku ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.reset_provider_api_source_timestamp();

REVOKE EXECUTE ON FUNCTION public.reset_provider_api_source_timestamp() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_provider_api_key(p_portal_id uuid, p_revoke boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'Solo un administrador puede gestionar la conexión API' USING ERRCODE = '42501';
  END IF;

  IF NOT p_revoke THEN
    v_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  END IF;

  UPDATE public.provider_portals
  SET api_key_hash = sha256(convert_to(v_key, 'UTF8')),
      api_key_created_at = CASE WHEN v_key IS NOT NULL THEN now() END
  WHERE id = p_portal_id AND (is_active OR p_revoke);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Activa el enlace del proveedor para generar su clave' USING ERRCODE = '22023';
  END IF;

  RETURN v_key;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_provider_api_key(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_provider_api_key(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.ingest_provider_stock_prices(
  p_key_hash text,
  p_observed_at timestamptz,
  p_products jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_portal public.provider_portals%ROWTYPE;
  v_result jsonb;
  v_applied integer;
BEGIN
  IF p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Clave inválida o inactiva' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_portal
  FROM public.provider_portals
  WHERE is_active AND api_key_hash = decode(p_key_hash, 'hex')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clave inválida o inactiva' USING ERRCODE = '42501';
  END IF;

  IF p_observed_at IS NULL OR NOT isfinite(p_observed_at)
    OR p_observed_at > now() + interval '5 minutes'
    OR jsonb_typeof(p_products) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'Actualización de proveedor inválida' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_products) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Envía de 1 a 200 productos' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_products) AS item
    WHERE jsonb_typeof(item->'sku') IS DISTINCT FROM 'string'
      OR length(item->>'sku') NOT BETWEEN 1 AND 100
      OR btrim(item->>'sku') <> item->>'sku'
      OR coalesce(item->>'stock', '') !~ '^(0|[1-9][0-9]{0,8})$'
      OR coalesce(item->>'price', '') !~ '^(0|[1-9][0-9]{0,7})([.][0-9]{1,2})?$'
      OR item->>'currency' IS DISTINCT FROM 'USD'
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_products) AS item
    GROUP BY item->>'sku' HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay productos inválidos o SKU repetidos' USING ERRCODE = '22023';
  END IF;

  WITH incoming AS (
    SELECT * FROM jsonb_to_recordset(p_products) AS item(sku text, stock integer, price numeric)
  ), updated AS (
    UPDATE public.providers AS p
    SET available_qty = incoming.stock,
        cost_per_account = incoming.price,
        stock_updated_at = now(),
        api_source_updated_at = p_observed_at
    FROM incoming
    WHERE p.is_active AND lower(btrim(p.name)) = lower(btrim(v_portal.provider_name))
      AND p.external_sku = incoming.sku
      AND (p.api_source_updated_at IS NULL OR p.api_source_updated_at < p_observed_at)
    RETURNING incoming.sku
  ), unmatched AS (
    SELECT incoming.sku FROM incoming
    WHERE NOT EXISTS (
      SELECT 1 FROM public.providers AS p
      WHERE p.is_active AND lower(btrim(p.name)) = lower(btrim(v_portal.provider_name))
        AND p.external_sku = incoming.sku
    )
  )
  SELECT jsonb_build_object(
    'applied', (SELECT count(*) FROM updated),
    'staleOrDuplicate', (SELECT count(*) FROM incoming) - (SELECT count(*) FROM updated) - (SELECT count(*) FROM unmatched),
    'unmatchedSkus', coalesce((SELECT jsonb_agg(sku ORDER BY sku) FROM unmatched), '[]'::jsonb)
  ) INTO v_result;

  v_applied := (v_result->>'applied')::integer;
  IF v_applied > 0 THEN
    UPDATE public.provider_portals SET api_last_synced_at = now() WHERE id = v_portal.id;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_provider_stock_prices(text, timestamptz, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_provider_stock_prices(text, timestamptz, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
