-- 1) Rotar clave de cifrado y re-cifrar credenciales existentes
DO $$
DECLARE
  _old text := private.enc_key();
  _new text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  UPDATE public.subscriptions
  SET credential_email = encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(credential_email, _old), _new), 'base64')
  WHERE credential_email IS NOT NULL AND credential_email <> '';

  UPDATE public.subscriptions
  SET credential_password = encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(credential_password, _old), _new), 'base64')
  WHERE credential_password IS NOT NULL AND credential_password <> '';

  UPDATE public.combo_subscription_items
  SET credential_email = encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(credential_email, _old), _new), 'base64')
  WHERE credential_email IS NOT NULL AND credential_email <> '';

  UPDATE public.combo_subscription_items
  SET credential_password = encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(credential_password, _old), _new), 'base64')
  WHERE credential_password IS NOT NULL AND credential_password <> '';

  UPDATE public.credential_changes
  SET old_email = CASE WHEN old_email IS NOT NULL AND old_email <> '' THEN encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(old_email, _old), _new), 'base64') ELSE old_email END,
      new_email = CASE WHEN new_email IS NOT NULL AND new_email <> '' THEN encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(new_email, _old), _new), 'base64') ELSE new_email END,
      new_password = CASE WHEN new_password IS NOT NULL AND new_password <> '' THEN encode(extensions.pgp_sym_encrypt(public._try_decrypt_legacy(new_password, _old), _new), 'base64') ELSE new_password END
  WHERE old_email IS NOT NULL OR new_email IS NOT NULL OR new_password IS NOT NULL;

  UPDATE private.app_secrets SET value = _new WHERE key = 'enc_key';
END $$;

-- 2) Validación server-side del total de los pedidos
CREATE OR REPLACE FUNCTION public.validate_order_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _segment text;
  _base text;
  _qty int;
  _unit numeric;
  _expected numeric := 0;
  _items int := 0;
  _matched int := 0;
  _svc record;
  _rp record;
BEGIN
  IF NEW.total IS NULL OR NEW.total < 0 THEN
    RAISE EXCEPTION 'Total de pedido inválido';
  END IF;

  FOREACH _segment IN ARRAY string_to_array(COALESCE(NEW.product_name, ''), ', ')
  LOOP
    IF btrim(_segment) = '' THEN CONTINUE; END IF;
    _qty := COALESCE(NULLIF((regexp_match(_segment, 'x([0-9]+)\s*$'))[1], '')::int, 1);
    _base := btrim(regexp_replace(regexp_replace(_segment, '\s*x[0-9]+\s*$', ''), '\s*\([^)]*\)\s*$', ''));
    _items := _items + _qty;

    SELECT id, price INTO _svc FROM public.services WHERE lower(name) = lower(_base) LIMIT 1;
    IF NOT FOUND THEN CONTINUE; END IF;

    _unit := _svc.price;

    SELECT custom_price, discount_percent INTO _rp
    FROM public.reseller_prices
    WHERE reseller_id = NEW.user_id AND service_id = _svc.id
    LIMIT 1;

    IF FOUND THEN
      IF _rp.custom_price IS NOT NULL THEN
        _unit := _rp.custom_price;
      ELSIF _rp.discount_percent IS NOT NULL THEN
        _unit := _svc.price * (1 - _rp.discount_percent / 100.0);
      END IF;
    END IF;

    _matched := _matched + 1;
    _expected := _expected + (_unit * _qty);
  END LOOP;

  -- Sin coincidencias en el catálogo: no se puede validar, se acepta
  IF _matched = 0 THEN
    RETURN NEW;
  END IF;

  -- Descuento por combo (10% a partir de 2 unidades)
  IF _items >= 2 THEN
    _expected := _expected * 0.9;
  END IF;

  -- Tolerancia del 5% por redondeos/conversión
  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_order_total() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS validate_order_total_trg ON public.orders;
CREATE TRIGGER validate_order_total_trg
BEFORE INSERT OR UPDATE OF total ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.validate_order_total();

-- 3) Endurecer funciones públicas ejecutables por anónimos
CREATE OR REPLACE FUNCTION public.get_public_reviews()
RETURNS TABLE(id uuid, display_name text, rating integer, comment text, created_at timestamp with time zone, service_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    sr.id,
    COALESCE(NULLIF(split_part(btrim(p.display_name), ' ', 1), ''), 'Cliente Vortex') AS display_name,
    sr.rating,
    sr.comment,
    sr.created_at,
    s.name AS service_name
  FROM service_reviews sr
  LEFT JOIN profiles p ON p.user_id = sr.user_id
  LEFT JOIN services s ON s.id = sr.service_id
  WHERE sr.is_approved = true
  ORDER BY sr.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_reviews() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_stock() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_top_selling_services(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_reviews() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_stock() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_top_selling_services(integer, integer) TO anon, authenticated;