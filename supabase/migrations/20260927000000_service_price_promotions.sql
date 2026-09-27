-- Promociones de precio por tiempo limitado (streaming).
--
-- Desde Admin → Promociones el admin programa "el servicio X cuesta $Y desde
-- A hasta B". Mientras la promo está activa, sync_service_promotions()
-- reemplaza `services.price` por el precio promo y guarda el regular en
-- `services.promo_regular_price`; al vencer, lo restaura. Se eligió cambiar
-- el precio real (y no calcular un "precio efectivo" en cada lugar) porque
-- `services.price` se lee en más de 20 lugares del frontend y en todos los
-- triggers de validación: así el catálogo, el carrito, las renovaciones, los
-- códigos promocionales y validate_order_total /
-- enforce_subscription_price_on_insert (para el cliente final) quedan
-- correctos sin tocarlos.
--
-- Reseller: durante la promo paga el precio promo, igual que el cliente
-- particular — salvo que su precio de reseller normal (calculado sobre el
-- precio REGULAR) sea todavía más bajo, en cuyo caso conserva ese. Nunca
-- paga más que un cliente. Esta regla sí requiere tocar los triggers de
-- precio (secciones 7 y 8) y get_reseller_demo_prices (sección 9): sin
-- esto, un reseller con `discount_percent` pagaría su % sobre el precio
-- promo, y uno con `custom_price` fijo pagaría más caro que el público.
-- Misma regla en el frontend: resolveResellerUnitPrice() en
-- src/lib/resellerPricing.ts.
--
-- Vencimiento: pg_cron cada minuto (sección 10) + el frontend llama a
-- sync_service_promotions() al cargar el catálogo y antes de pagar, como
-- respaldo si pg_cron no está disponible.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- ---------------------------------------------------------------------------
-- 1. Columnas en services (las mantiene SOLO sync_service_promotions)
-- ---------------------------------------------------------------------------
ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS promo_regular_price numeric,
  ADD COLUMN IF NOT EXISTS promo_ends_at timestamptz;

COMMENT ON COLUMN public.services.promo_regular_price IS
  'Precio regular mientras hay una promoción de precio activa (services.price es el precio promo). NULL = sin promoción. Lo mantiene sync_service_promotions().';
COMMENT ON COLUMN public.services.promo_ends_at IS
  'Fin de la promoción de precio activa, para mostrar en la tienda. NULL = sin promoción.';

-- ---------------------------------------------------------------------------
-- 2. Tabla de promociones
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_price_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  promo_price numeric NOT NULL CHECK (promo_price > 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'active', 'ended', 'cancelled')),
  regular_price numeric,
  label text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT service_price_promotions_dates CHECK (ends_at > starts_at)
);

-- Una sola promo programada/activa por servicio a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS service_price_promotions_one_open_per_service
  ON public.service_price_promotions (service_id)
  WHERE status IN ('scheduled', 'active');

CREATE INDEX IF NOT EXISTS service_price_promotions_status_idx
  ON public.service_price_promotions (status, starts_at, ends_at);

ALTER TABLE public.service_price_promotions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage service price promotions" ON public.service_price_promotions;
CREATE POLICY "Admins manage service price promotions"
  ON public.service_price_promotions
  FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_price_promotions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_price_promotions;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Guard en services: nadie toca promo_* salvo la sincronización, y no se
--    puede cambiar el precio de un servicio con promo activa (si no, al
--    vencer se restauraría un precio regular viejo).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_services_price_promotion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('app.promo_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.promo_regular_price := NULL;
    NEW.promo_ends_at := NULL;
    RETURN NEW;
  END IF;

  NEW.promo_regular_price := OLD.promo_regular_price;
  NEW.promo_ends_at := OLD.promo_ends_at;

  IF OLD.promo_regular_price IS NOT NULL AND NEW.price IS DISTINCT FROM OLD.price THEN
    RAISE EXCEPTION 'Este servicio tiene una promoción de precio activa (precio regular $%). Cancelala en Admin → Promociones antes de cambiar el precio.',
      OLD.promo_regular_price;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_services_price_promotion ON public.services;
CREATE TRIGGER guard_services_price_promotion
  BEFORE INSERT OR UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.guard_services_price_promotion();

-- ---------------------------------------------------------------------------
-- 4. Guard en service_price_promotions: qué puede editar el admin según el
--    estado de la promo.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_service_price_promotions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _current_price numeric;
BEGIN
  IF current_setting('app.promo_sync', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'active' THEN
      RAISE EXCEPTION 'La promoción está activa: cancelala antes de eliminarla.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'scheduled';
    NEW.regular_price := NULL;
    NEW.activated_at := NULL;
    NEW.finished_at := NULL;
  ELSE
    IF NEW.service_id IS DISTINCT FROM OLD.service_id THEN
      RAISE EXCEPTION 'No se puede cambiar el servicio de una promoción.';
    END IF;
    IF OLD.status IN ('ended', 'cancelled') THEN
      RAISE EXCEPTION 'La promoción ya terminó y no se puede editar.';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.regular_price IS DISTINCT FROM OLD.regular_price
       OR NEW.activated_at IS DISTINCT FROM OLD.activated_at
       OR NEW.finished_at IS DISTINCT FROM OLD.finished_at THEN
      RAISE EXCEPTION 'El estado de la promoción solo se cambia con cancel_service_price_promotion().';
    END IF;

    IF OLD.status = 'active' THEN
      -- Activa: solo se puede mover la fecha de fin o el nombre.
      IF NEW.promo_price IS DISTINCT FROM OLD.promo_price OR NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
        RAISE EXCEPTION 'La promoción ya está activa: solo se puede cambiar la fecha de fin. Para otro precio, cancelala y creá una nueva.';
      END IF;
      IF NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN
        PERFORM set_config('app.promo_sync', 'on', true);
        UPDATE public.services SET promo_ends_at = NEW.ends_at WHERE id = NEW.service_id;
        PERFORM set_config('app.promo_sync', 'off', true);
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- Programada (alta o edición).
  IF NEW.ends_at <= now() THEN
    RAISE EXCEPTION 'La fecha de fin tiene que ser en el futuro.';
  END IF;

  SELECT price INTO _current_price FROM public.services WHERE id = NEW.service_id;
  IF _current_price IS NOT NULL AND NEW.promo_price >= _current_price THEN
    RAISE EXCEPTION 'El precio promocional ($%) tiene que ser menor al precio actual del servicio ($%).',
      NEW.promo_price, _current_price;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_service_price_promotions ON public.service_price_promotions;
CREATE TRIGGER guard_service_price_promotions
  BEFORE INSERT OR UPDATE OR DELETE ON public.service_price_promotions
  FOR EACH ROW EXECUTE FUNCTION public.guard_service_price_promotions();

-- ---------------------------------------------------------------------------
-- 5. Terminar una promo activa (interno): restaura el precio regular.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._end_service_price_promotion(_promo_id uuid, _final_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _p public.service_price_promotions%ROWTYPE;
BEGIN
  SELECT * INTO _p FROM public.service_price_promotions WHERE id = _promo_id FOR UPDATE;
  IF NOT FOUND OR _p.status <> 'active' THEN
    RETURN;
  END IF;

  PERFORM set_config('app.promo_sync', 'on', true);

  -- El guard de services impide cambiar el precio durante la promo, así que
  -- price = promo_price; el CASE es solo defensivo.
  UPDATE public.services
  SET price = CASE WHEN price = _p.promo_price THEN COALESCE(_p.regular_price, price) ELSE price END,
      promo_regular_price = NULL,
      promo_ends_at = NULL
  WHERE id = _p.service_id;

  UPDATE public.service_price_promotions
  SET status = _final_status, finished_at = now()
  WHERE id = _p.id;

  PERFORM set_config('app.promo_sync', 'off', true);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. Sincronización: activa las que empiezan, termina las que vencen.
--    Idempotente y sin parámetros: la puede llamar cualquiera (pg_cron, la
--    tienda como respaldo) sin riesgo. FOR UPDATE SKIP LOCKED evita que dos
--    llamadas simultáneas activen la misma promo dos veces (la segunda
--    guardaría el precio promo como "regular").
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_service_promotions()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _p public.service_price_promotions%ROWTYPE;
  _current numeric;
BEGIN
  -- 1) Terminar las activas vencidas.
  FOR _p IN
    SELECT * FROM public.service_price_promotions
    WHERE status = 'active' AND ends_at <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public._end_service_price_promotion(_p.id, 'ended');
  END LOOP;

  PERFORM set_config('app.promo_sync', 'on', true);

  -- 2) Programadas cuyo período ya pasó entero sin activarse.
  UPDATE public.service_price_promotions
  SET status = 'ended', finished_at = now()
  WHERE id IN (
    SELECT id FROM public.service_price_promotions
    WHERE status = 'scheduled' AND ends_at <= now()
    FOR UPDATE SKIP LOCKED
  );

  -- 3) Activar las que ya empezaron.
  FOR _p IN
    SELECT * FROM public.service_price_promotions
    WHERE status = 'scheduled' AND starts_at <= now() AND ends_at > now()
    ORDER BY starts_at
    FOR UPDATE SKIP LOCKED
  LOOP
    SELECT price INTO _current
    FROM public.services
    WHERE id = _p.service_id AND promo_regular_price IS NULL
    FOR UPDATE;

    -- Si mientras estaba programada el admin bajó el precio regular por
    -- debajo del promo, activarla SUBIRÍA el precio: se descarta.
    IF _current IS NULL OR _p.promo_price >= _current THEN
      UPDATE public.service_price_promotions
      SET status = 'cancelled', finished_at = now()
      WHERE id = _p.id;
      CONTINUE;
    END IF;

    UPDATE public.services
    SET price = _p.promo_price,
        promo_regular_price = _current,
        promo_ends_at = _p.ends_at
    WHERE id = _p.service_id;

    UPDATE public.service_price_promotions
    SET status = 'active', regular_price = _current, activated_at = now()
    WHERE id = _p.id;
  END LOOP;

  PERFORM set_config('app.promo_sync', 'off', true);
END;
$function$;

-- Cancelar (admin): una activa restaura el precio ya; una programada no llega a empezar.
CREATE OR REPLACE FUNCTION public.cancel_service_price_promotion(_promo_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _status text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Solo un administrador puede cancelar promociones.';
  END IF;

  SELECT status INTO _status FROM public.service_price_promotions WHERE id = _promo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La promoción no existe.';
  END IF;

  IF _status = 'active' THEN
    PERFORM public._end_service_price_promotion(_promo_id, 'cancelled');
  ELSIF _status = 'scheduled' THEN
    PERFORM set_config('app.promo_sync', 'on', true);
    UPDATE public.service_price_promotions
    SET status = 'cancelled', finished_at = now()
    WHERE id = _promo_id;
    PERFORM set_config('app.promo_sync', 'off', true);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_services_price_promotion() FROM anon, authenticated, PUBLIC;
REVOKE ALL ON FUNCTION public.guard_service_price_promotions() FROM anon, authenticated, PUBLIC;
REVOKE ALL ON FUNCTION public._end_service_price_promotion(uuid, text) FROM anon, authenticated, PUBLIC;
REVOKE ALL ON FUNCTION public.sync_service_promotions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_service_promotions() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_service_price_promotion(uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_service_price_promotion(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. validate_order_total(): versión de
--    20260922120000_fix_validate_order_total_bundle_promo_stacking.sql con
--    un único cambio en la rama de servicios de streaming para resellers:
--    su precio se calcula sobre el precio REGULAR y, si hay promo activa,
--    se toma el menor entre ese y el precio promo. El resto (gaming,
--    códigos, cantidad, bundle) sin cambios.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_order_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _segment text;
  _base text;
  _duration_label text;
  _duration_days int;
  _qty int;
  _unit numeric;
  _reseller_base numeric;
  _expected numeric := 0;
  _expected_renewal numeric := 0;
  _is_renewal boolean;
  _items int := 0;
  _matched int := 0;
  _svc record;
  _rp record;
  _gaming_product record;
  _promo_cap numeric;
  _discount_active boolean;
  _discount_applies_resellers boolean;
  _discount_min_items int;
  _discount_percentage numeric;
  _is_reseller boolean;
  _svc_ids uuid[] := ARRAY[]::uuid[];
  _svc_units numeric[] := ARRAY[]::numeric[];
  _bundle_allowance numeric := 0;
  _expected_discounted numeric;
  _expected_bundle numeric;
BEGIN
  IF NEW.total IS NULL OR NEW.total < 0 THEN
    RAISE EXCEPTION 'Total de pedido inválido';
  END IF;

  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  FOREACH _segment IN ARRAY string_to_array(COALESCE(NEW.product_name, ''), ', ')
  LOOP
    IF btrim(_segment) = '' THEN CONTINUE; END IF;

    _qty := COALESCE(NULLIF((regexp_match(_segment, 'x([0-9]+)\s*$'))[1], '')::int, 1);
    _base := btrim(regexp_replace(_segment, '\s*x[0-9]+\s*$', ''));
    _duration_label := (regexp_match(_base, '\(([^)]*)\)\s*$'))[1];
    _base := btrim(regexp_replace(_base, '\s*\([^)]*\)\s*$', ''));
    _items := _items + _qty;

    _duration_days := NULL;
    _is_renewal := _duration_label IS NOT NULL AND _duration_label ILIKE 'Renovación:%';
    IF _duration_label IS NOT NULL AND NOT _is_renewal THEN
      _duration_days := CASE lower(btrim(_duration_label))
        WHEN '15 días' THEN 15
        WHEN '1 mes' THEN 30
        WHEN '3 meses' THEN 90
        WHEN '6 meses' THEN 180
        WHEN '1 año' THEN 365
        WHEN '18 meses' THEN 540
        ELSE NULL
      END;
    END IF;

    SELECT id, price, promo_regular_price INTO _svc
    FROM public.services
    WHERE lower(name) = lower(_base) AND (_duration_days IS NULL OR duration_days = _duration_days)
    ORDER BY price ASC LIMIT 1;

    IF NOT FOUND THEN
      SELECT gp.id, gp.price INTO _gaming_product
      FROM public.gaming_products gp
      WHERE lower(gp.game_name || ' - ' || gp.package_name) = lower(_base)
      LIMIT 1;

      IF NOT FOUND THEN CONTINUE; END IF;

      _unit := _gaming_product.price;
      IF _is_reseller THEN
        SELECT custom_price, discount_percent INTO _rp
        FROM public.gaming_reseller_prices
        WHERE reseller_id = NEW.user_id AND gaming_product_id = _gaming_product.id
        LIMIT 1;
        IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
          IF _rp.custom_price IS NOT NULL THEN
            _unit := _rp.custom_price;
          ELSE
            _unit := _gaming_product.price * (1 - _rp.discount_percent / 100.0);
          END IF;
        ELSE
          SELECT custom_price, discount_percent INTO _rp
          FROM public.gaming_reseller_price_defaults
          WHERE gaming_product_id = _gaming_product.id
          LIMIT 1;
          IF FOUND THEN
            IF _rp.custom_price IS NOT NULL THEN
              _unit := _rp.custom_price;
            ELSIF _rp.discount_percent IS NOT NULL THEN
              _unit := _gaming_product.price * (1 - _rp.discount_percent / 100.0);
            END IF;
          END IF;
        END IF;
      END IF;

      _matched := _matched + 1;
      _expected := _expected + (_unit * _qty);
      CONTINUE;
    END IF;

    _unit := _svc.price;
    IF _is_reseller THEN
      -- Precio de reseller sobre el precio REGULAR (durante una promo,
      -- services.price es el precio promo).
      _reseller_base := COALESCE(_svc.promo_regular_price, _svc.price);
      _unit := _reseller_base;
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_prices
      WHERE reseller_id = NEW.user_id AND service_id = _svc.id
      LIMIT 1;
      IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
        IF _rp.custom_price IS NOT NULL THEN
          _unit := _rp.custom_price;
        ELSE
          _unit := _reseller_base * (1 - _rp.discount_percent / 100.0);
        END IF;
      ELSE
        SELECT custom_price, discount_percent INTO _rp
        FROM public.reseller_price_defaults
        WHERE service_id = _svc.id
        LIMIT 1;
        IF FOUND THEN
          IF _rp.custom_price IS NOT NULL THEN
            _unit := _rp.custom_price;
          ELSIF _rp.discount_percent IS NOT NULL THEN
            _unit := _reseller_base * (1 - _rp.discount_percent / 100.0);
          END IF;
        END IF;
      END IF;
      -- Promo activa: el reseller paga como el cliente, salvo que su precio
      -- normal sea todavía menor.
      IF _svc.promo_regular_price IS NOT NULL THEN
        _unit := LEAST(_unit, _svc.price);
      END IF;
    END IF;

    _matched := _matched + 1;
    _expected := _expected + (_unit * _qty);
    _svc_ids := _svc_ids || _svc.id;
    _svc_units := _svc_units || _unit;
    IF _is_renewal THEN
      _expected_renewal := _expected_renewal + (_unit * _qty);
    END IF;
  END LOOP;

  IF _matched = 0 THEN RETURN NEW; END IF;

  -- Camino 1: descuento de código promocional / cantidad, sobre el total
  -- crudo (_expected), igual que antes.
  IF NEW.promo_discount_percentage IS NOT NULL AND NEW.promo_discount_percentage > 0 THEN
    SELECT COALESCE(value::numeric, 50) INTO _promo_cap
    FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';
    _expected_discounted := (_expected - _expected_renewal)
      * (1 - LEAST(GREATEST(NEW.promo_discount_percentage, 0), COALESCE(_promo_cap, 50)) / 100.0)
      + _expected_renewal;
  ELSE
    SELECT COALESCE(MAX(value) FILTER (WHERE key = 'discount_active'), 'true')::boolean,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_enabled'), 'true')::boolean,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_min_items'), '2')::int,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_percentage'), '10')::numeric
    INTO _discount_active, _discount_applies_resellers, _discount_min_items, _discount_percentage
    FROM public.app_settings
    WHERE key IN ('discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage');

    IF _discount_active AND (NOT _is_reseller OR _discount_applies_resellers) AND _items >= _discount_min_items THEN
      _expected_discounted := _expected * (1 - _discount_percentage / 100.0);
    ELSE
      _expected_discounted := _expected;
    END IF;
  END IF;

  -- Camino 2: descuento de bundle-promotion (complemento), también sobre el
  -- total crudo (_expected), no sobre el ya descontado por código/cantidad.
  _expected_bundle := _expected;
  IF array_length(_svc_ids, 1) IS NOT NULL THEN
    WITH cart_items AS (
      SELECT unnest(_svc_ids) AS sid, unnest(_svc_units) AS unit
    )
    SELECT COALESCE(MAX(
      r.unit * (CASE WHEN _is_reseller THEN COALESCE(bp.reseller_discount_percentage, 0) ELSE bp.discount_percentage END) / 100.0
    ), 0) INTO _bundle_allowance
    FROM public.bundle_promotions bp
    JOIN cart_items r ON r.sid = bp.reward_service_id
    WHERE bp.is_active = true AND EXISTS (SELECT 1 FROM cart_items t WHERE t.sid = bp.trigger_service_id);

    _expected_bundle := GREATEST(_expected - COALESCE(_bundle_allowance, 0), 0);
  END IF;

  -- Código/cantidad y bundle son excluyentes entre sí: el piso aceptado es
  -- el que da el mayor descuento de los dos, nunca la suma de ambos.
  _expected := LEAST(_expected_discounted, _expected_bundle);

  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. enforce_subscription_price_on_insert(): versión de
--    20260913220445_bc344f48-9d67-446c-b933-3902d081580f.sql con el mismo
--    cambio para resellers (precio sobre el regular + LEAST con el promo).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_subscription_price_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _catalog numeric;
  _promo_regular numeric;
  _reseller_base numeric;
  _legit numeric;
  _rp record;
  _disc numeric := 0;
  _is_reseller boolean;
  _pending numeric;
  _accum_cap numeric;
  _bundle_pct numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.service_id IS NULL THEN
    NEW.custom_price := NULL;
    NEW.discount_percentage := NULL;
    NEW.reseller_sale_price := NULL;
    RETURN NEW;
  END IF;

  SELECT sv.price, sv.promo_regular_price INTO _catalog, _promo_regular
  FROM public.services sv WHERE sv.id = NEW.service_id;
  IF _catalog IS NULL THEN
    NEW.custom_price := NULL;
    NEW.discount_percentage := NULL;
    NEW.reseller_sale_price := NULL;
    RETURN NEW;
  END IF;

  _legit := _catalog;
  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  IF _is_reseller THEN
    -- Precio de reseller sobre el precio REGULAR (durante una promo,
    -- services.price es el precio promo).
    _reseller_base := COALESCE(_promo_regular, _catalog);
    _legit := _reseller_base;

    SELECT custom_price, discount_percent INTO _rp
    FROM public.reseller_prices
    WHERE reseller_id = NEW.user_id AND service_id = NEW.service_id
    LIMIT 1;

    IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
      IF _rp.custom_price IS NOT NULL THEN
        _legit := _rp.custom_price;
      ELSE
        _legit := _reseller_base * (1 - _rp.discount_percent / 100.0);
      END IF;
    ELSE
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_price_defaults
      WHERE service_id = NEW.service_id
      LIMIT 1;

      IF FOUND THEN
        IF _rp.custom_price IS NOT NULL THEN
          _legit := _rp.custom_price;
        ELSIF _rp.discount_percent IS NOT NULL THEN
          _legit := _reseller_base * (1 - _rp.discount_percent / 100.0);
        END IF;
      END IF;
    END IF;

    -- Promo activa: el reseller paga como el cliente, salvo que su precio
    -- normal sea todavía menor.
    IF _promo_regular IS NOT NULL THEN
      _legit := LEAST(_legit, _catalog);
    END IF;

    NEW.discount_percentage := NULL;

    -- Promoción de complemento para revendedores: porcentaje propio,
    -- aplicado sobre el precio de reseller. NULL/0 = no aplica.
    SELECT COALESCE(MAX(COALESCE(reseller_discount_percentage, 0)), 0) INTO _bundle_pct
    FROM public.bundle_promotions
    WHERE is_active = true AND reward_service_id = NEW.service_id;

    _legit := ROUND(_legit * (1 - COALESCE(_bundle_pct, 0) / 100.0), 2);
  ELSE
    IF NEW.promo_code_id IS NOT NULL AND COALESCE(NEW.discount_percentage, 0) > 0 THEN
      IF EXISTS (
        SELECT 1 FROM public.promo_codes
        WHERE id = NEW.promo_code_id AND is_active = true
      ) THEN
        _disc := LEAST(GREATEST(NEW.discount_percentage, 0), 30);
      END IF;
    ELSIF COALESCE(NEW.discount_percentage, 0) > 0 THEN
      SELECT COALESCE(pending_discount_percentage, 0) INTO _pending
      FROM public.profiles WHERE user_id = NEW.user_id;
      SELECT COALESCE(value::numeric, 50) INTO _accum_cap
      FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), COALESCE(_pending, 0), COALESCE(_accum_cap, 50));
    END IF;

    NEW.discount_percentage := NULLIF(_disc, 0);

    SELECT COALESCE(MAX(discount_percentage), 0) INTO _bundle_pct
    FROM public.bundle_promotions
    WHERE is_active = true AND reward_service_id = NEW.service_id;

    _legit := ROUND(_legit * (1 - GREATEST(_disc, COALESCE(_bundle_pct, 0)) / 100.0), 2);
  END IF;

  IF NEW.custom_price IS NULL OR NEW.custom_price < _legit THEN
    NEW.custom_price := _legit;
  END IF;

  NEW.reseller_sale_price := NULL;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.validate_order_total() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enforce_subscription_price_on_insert() FROM anon, authenticated, PUBLIC;

-- ---------------------------------------------------------------------------
-- 9. get_reseller_demo_prices(): misma regla para la demo pública de
--    /hazte-reseller.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_reseller_demo_prices()
 RETURNS TABLE(
   service_id uuid,
   service_name text,
   group_name text,
   category_name text,
   plan_type text,
   duration_days integer,
   regular_price numeric,
   reseller_price numeric,
   category_sort_order integer,
   service_sort_order integer
 )
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  SELECT
    s.id AS service_id,
    s.name AS service_name,
    coalesce(s.group_name, s.name) AS group_name,
    coalesce(s.category, 'Otros') AS category_name,
    s.plan_type,
    s.duration_days,
    s.price AS regular_price,
    CASE
      WHEN s.promo_regular_price IS NULL THEN rp.normal_price
      ELSE LEAST(rp.normal_price, s.price)
    END AS reseller_price,
    coalesce(c.sort_order, 2147483647) AS category_sort_order,
    coalesce(s.sort_order, 0) AS service_sort_order
  FROM public.services s
  JOIN public.reseller_price_defaults d ON d.service_id = s.id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN d.custom_price IS NOT NULL THEN d.custom_price
      WHEN d.discount_percent IS NOT NULL THEN coalesce(s.promo_regular_price, s.price) * (1 - d.discount_percent / 100)
      ELSE coalesce(s.promo_regular_price, s.price)
    END AS normal_price
  ) rp
  LEFT JOIN public.categories c ON c.name = s.category
  WHERE s.is_available = true
    AND s.is_upcoming = false
    AND (d.custom_price IS NOT NULL OR d.discount_percent IS NOT NULL)
  ORDER BY coalesce(c.sort_order, 2147483647), coalesce(s.sort_order, 0);
$function$;

-- ---------------------------------------------------------------------------
-- 10. pg_cron: sincroniza cada minuto. Si la extensión no está disponible,
--     no aborta la migración: avisa, y las promos igual se activan/vencen
--     cuando alguien abre la tienda o el panel.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'sync-service-promotions';
  PERFORM cron.schedule('sync-service-promotions', '* * * * *', 'select public.sync_service_promotions();');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo programar pg_cron (%): activá la extensión pg_cron en Supabase → Database → Extensions y volvé a correr solo esta sección.', SQLERRM;
END $$;
