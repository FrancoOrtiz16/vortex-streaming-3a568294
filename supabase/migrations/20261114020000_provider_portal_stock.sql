-- Portal de proveedores: stock (cantidades disponibles).
--
-- Va después de 20261114000000_provider_portal.sql y
-- 20261114010000_provider_portal_store.sql.
--
-- El proveedor informa cuántas unidades tiene disponibles de cada producto
-- (y, opcionalmente, al cargar un producto o combo nuevo). Como todo lo
-- demás, queda pendiente hasta que el admin lo aprueba. Al aprobar:
--   * se guarda en providers.available_qty (con su fecha), que se ve en
--     Admin → Proveedores y en el portal del proveedor;
--   * si el admin lo marca, se conecta con el interruptor "Agotado" de la
--     tienda (services.manual_out_of_stock, ver
--     20261108020000_manual_out_of_stock.sql): 0 disponibles → agotado;
--     vuelve a haber → se quita el agotado. Ese interruptor ya bloquea las
--     compras nuevas con su propio trigger; aquí no se toca.
--
-- Redefine las tres funciones del portal (mismas firmas que la versión
-- anterior, así que el frontend sigue llamándolas igual).
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- 1. Columnas nuevas
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS available_qty integer CHECK (available_qty IS NULL OR available_qty >= 0),
  ADD COLUMN IF NOT EXISTS stock_updated_at timestamptz;

ALTER TABLE public.provider_submissions
  ADD COLUMN IF NOT EXISTS available_qty integer CHECK (available_qty IS NULL OR available_qty >= 0);

ALTER TABLE public.provider_submissions DROP CONSTRAINT IF EXISTS provider_submissions_kind_check;
ALTER TABLE public.provider_submissions
  ADD CONSTRAINT provider_submissions_kind_check
  CHECK (kind IN ('new_product', 'price_change', 'promo', 'combo', 'stock'));

-- 2. Lo que ve el proveedor (ahora con su stock)
CREATE OR REPLACE FUNCTION public.provider_portal_get(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _portal public.provider_portals%ROWTYPE;
BEGIN
  SELECT * INTO _portal FROM public.provider_portals
  WHERE token = _token AND is_active
  LIMIT 1;
  IF NOT FOUND OR length(coalesce(_token, '')) < 32 THEN
    RAISE EXCEPTION 'Enlace inválido o desactivado';
  END IF;

  UPDATE public.provider_portals SET last_used_at = now() WHERE id = _portal.id;

  RETURN jsonb_build_object(
    'provider_name', _portal.provider_name,
    'products', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id,
        'product_name', p.product_name,
        'cost', p.cost_per_account,
        'profiles_per_account', p.profiles_per_account,
        'available_qty', p.available_qty,
        'stock_updated_at', p.stock_updated_at,
        'promo_cost', CASE WHEN p.promo_ends_at > now() THEN p.promo_cost END,
        'promo_starts_at', CASE WHEN p.promo_ends_at > now() THEN p.promo_starts_at END,
        'promo_ends_at', CASE WHEN p.promo_ends_at > now() THEN p.promo_ends_at END
      ) ORDER BY p.product_name)
      FROM public.providers p
      WHERE p.is_active AND lower(btrim(p.name)) = lower(btrim(_portal.provider_name))
    ), '[]'::jsonb),
    'submissions', coalesce((
      SELECT jsonb_agg(row_to_json(s)::jsonb ORDER BY s.created_at DESC)
      FROM (
        SELECT id, kind, product_name, cost, previous_cost, available_qty, promo_starts_at, promo_ends_at,
               status, admin_note, created_at
        FROM public.provider_submissions
        WHERE portal_id = _portal.id
        ORDER BY created_at DESC
        LIMIT 40
      ) s
    ), '[]'::jsonb)
  );
END;
$$;

-- 3. Envío del proveedor (ahora también 'stock' y cantidad en productos nuevos)
CREATE OR REPLACE FUNCTION public.provider_portal_submit(_token text, _kind text, _data jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _portal public.provider_portals%ROWTYPE;
  _row public.providers%ROWTYPE;
  _name text := btrim(coalesce(_data->>'product_name', ''));
  _cost numeric;
  _profiles integer;
  _qty integer;
  _starts timestamptz;
  _ends timestamptz;
  _id uuid;
BEGIN
  SELECT * INTO _portal FROM public.provider_portals
  WHERE token = _token AND is_active
  LIMIT 1;
  IF NOT FOUND OR length(coalesce(_token, '')) < 32 THEN
    RAISE EXCEPTION 'Enlace inválido o desactivado';
  END IF;

  IF _kind NOT IN ('new_product', 'price_change', 'promo', 'combo', 'stock') THEN
    RAISE EXCEPTION 'Tipo de envío no válido';
  END IF;

  IF (SELECT count(*) FROM public.provider_submissions
      WHERE portal_id = _portal.id AND status = 'pending') >= 30 THEN
    RAISE EXCEPTION 'Tienes 30 envíos esperando revisión. Espera a que se revisen antes de enviar más.';
  END IF;

  BEGIN
    _profiles := greatest(1, least(coalesce(nullif(_data->>'profiles_per_account', '')::integer, 1), 50));
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Revisa los perfiles por cuenta';
  END;

  BEGIN
    _qty := nullif(_data->>'available_qty', '')::integer;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Escribe una cantidad válida';
  END;
  IF _qty IS NOT NULL AND (_qty < 0 OR _qty > 100000) THEN
    RAISE EXCEPTION 'Escribe una cantidad válida';
  END IF;

  IF _kind IN ('price_change', 'promo', 'stock') THEN
    BEGIN
      SELECT * INTO _row FROM public.providers
      WHERE id = nullif(_data->>'provider_row_id', '')::uuid
        AND is_active
        AND lower(btrim(name)) = lower(btrim(_portal.provider_name));
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Ese producto no es tuyo o ya no existe';
    END;
    IF _row.id IS NULL THEN
      RAISE EXCEPTION 'Ese producto no es tuyo o ya no existe';
    END IF;
    _name := _row.product_name;
    _profiles := _row.profiles_per_account;
  END IF;

  IF _kind = 'stock' THEN
    IF _qty IS NULL THEN
      RAISE EXCEPTION 'Escribe cuántas unidades tienes disponibles';
    END IF;
    IF _row.available_qty IS NOT DISTINCT FROM _qty THEN
      RAISE EXCEPTION 'La cantidad es igual a la que ya tienes informada';
    END IF;
    -- El stock no cambia el precio: se guarda el costo actual como referencia.
    _cost := _row.cost_per_account;
  ELSE
    BEGIN
      _cost := round((_data->>'cost')::numeric, 2);
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Escribe un precio válido';
    END;
    IF _cost IS NULL OR _cost <= 0 OR _cost > 100000 THEN
      RAISE EXCEPTION 'Escribe un precio válido';
    END IF;
  END IF;

  IF _kind = 'price_change' AND _cost = round(_row.cost_per_account, 2) THEN
    RAISE EXCEPTION 'El precio nuevo es igual al actual';
  END IF;

  IF _kind = 'promo' THEN
    IF _cost >= _row.cost_per_account THEN
      RAISE EXCEPTION 'El precio de promoción tiene que ser menor que el precio actual';
    END IF;
    BEGIN
      _starts := coalesce(nullif(_data->>'promo_starts_at', '')::timestamptz, now());
      _ends := nullif(_data->>'promo_ends_at', '')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Revisa las fechas de la promoción';
    END;
    IF _ends IS NULL OR _ends <= now() OR _ends <= _starts OR _ends > now() + interval '180 days' THEN
      RAISE EXCEPTION 'La promoción tiene que terminar en el futuro (máximo 180 días)';
    END IF;
  END IF;

  IF _kind IN ('new_product', 'combo') THEN
    IF length(_name) < 2 OR length(_name) > 120 THEN
      RAISE EXCEPTION 'Escribe el nombre del producto';
    END IF;
    IF _kind = 'combo' AND length(btrim(coalesce(_data->>'combo_items', ''))) < 3 THEN
      RAISE EXCEPTION 'Escribe qué incluye el combo';
    END IF;
  END IF;

  INSERT INTO public.provider_submissions (
    portal_id, provider_name, kind, provider_row_id, product_name, cost, previous_cost,
    profiles_per_account, duration_label, combo_items, promo_starts_at, promo_ends_at, notes, available_qty
  ) VALUES (
    _portal.id,
    _portal.provider_name,
    _kind,
    _row.id,
    _name,
    _cost,
    CASE WHEN _kind IN ('price_change', 'promo') THEN _row.cost_per_account END,
    _profiles,
    CASE WHEN _kind IN ('new_product', 'combo') THEN nullif(left(btrim(coalesce(_data->>'duration_label', '')), 40), '') END,
    CASE WHEN _kind = 'combo' THEN left(btrim(_data->>'combo_items'), 500) END,
    _starts,
    _ends,
    nullif(left(btrim(coalesce(_data->>'notes', '')), 500), ''),
    CASE WHEN _kind IN ('new_product', 'combo', 'stock') THEN _qty END
  )
  RETURNING id INTO _id;

  UPDATE public.provider_portals SET last_used_at = now() WHERE id = _portal.id;
  RETURN _id;
END;
$$;

-- 4. Aprobación (igual que la versión anterior + stock).
--    _store.stock_out: true = marcar "Agotado" en la tienda, false = quitarlo,
--    ausente = no tocar el interruptor de la tienda.
CREATE OR REPLACE FUNCTION public.provider_submission_review(
  _id uuid,
  _approve boolean,
  _admin_note text DEFAULT NULL,
  _store jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _s public.provider_submissions%ROWTYPE;
  _store_data jsonb := coalesce(_store, '{}'::jsonb);
  _mode text := coalesce(nullif(_store_data->>'mode', ''), 'none');
  _notes text;
  _service_id uuid;
  _linked_service uuid;
  _price numeric;
  _name text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Solo un administrador puede revisar envíos de proveedores';
  END IF;

  SELECT * INTO _s FROM public.provider_submissions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El envío no existe';
  END IF;
  IF _s.status <> 'pending' THEN
    RAISE EXCEPTION 'Este envío ya fue revisado';
  END IF;

  IF _approve THEN
    IF _s.kind IN ('new_product', 'combo') THEN
      IF _mode = 'create' THEN
        _name := btrim(coalesce(_store_data->>'name', ''));
        IF length(_name) < 2 THEN
          RAISE EXCEPTION 'Escribe el nombre del producto en tu tienda';
        END IF;
        BEGIN
          _price := round((_store_data->>'price')::numeric, 2);
        EXCEPTION WHEN OTHERS THEN
          _price := NULL;
        END;
        IF _price IS NULL OR _price <= 0 THEN
          RAISE EXCEPTION 'Escribe el precio de venta en tu tienda';
        END IF;

        INSERT INTO public.services (
          name, description, price, category, plan_type, duration_days, account_type,
          group_name, is_available, sort_order, image_url, image_scale
        ) VALUES (
          _name,
          coalesce(_s.combo_items, ''),
          _price,
          coalesce(nullif(_store_data->>'category', ''), CASE WHEN _s.kind = 'combo' THEN 'Combos' ELSE 'streaming' END),
          coalesce(nullif(_store_data->>'plan_type', ''), '1 Mes'),
          greatest(1, coalesce(nullif(_store_data->>'duration_days', '')::integer, 30)),
          nullif(btrim(coalesce(_store_data->>'account_type', '')), ''),
          nullif(btrim(coalesce(_store_data->>'group_name', '')), ''),
          coalesce((_store_data->>'is_available')::boolean, true),
          0,
          '',
          100
        )
        RETURNING id INTO _service_id;

        IF _s.kind = 'combo' AND jsonb_typeof(_store_data->'included_service_ids') = 'array' THEN
          INSERT INTO public.combo_items (combo_service_id, included_service_id, sort_order)
          SELECT _service_id, t.v::uuid, t.ord::integer
          FROM jsonb_array_elements_text(_store_data->'included_service_ids') WITH ORDINALITY AS t(v, ord)
          WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.id = t.v::uuid AND sv.id <> _service_id);
        END IF;
      ELSIF _mode = 'link' THEN
        _service_id := nullif(_store_data->>'service_id', '')::uuid;
      END IF;

      _notes := concat_ws(' · ',
        CASE WHEN _s.kind = 'combo' THEN 'Combo: ' || _s.combo_items END,
        _s.duration_label,
        _s.notes);
      INSERT INTO public.providers (
        name, product_name, service_id, cost_per_account, profiles_per_account, notes, is_active,
        available_qty, stock_updated_at
      ) VALUES (
        _s.provider_name, _s.product_name, _service_id, _s.cost, _s.profiles_per_account, nullif(_notes, ''), true,
        _s.available_qty, CASE WHEN _s.available_qty IS NOT NULL THEN now() END
      );
      _linked_service := _service_id;

    ELSIF _s.kind = 'price_change' THEN
      IF _s.provider_row_id IS NULL THEN
        RAISE EXCEPTION 'El producto de este envío ya no existe';
      END IF;
      UPDATE public.providers SET cost_per_account = _s.cost
      WHERE id = _s.provider_row_id
      RETURNING service_id INTO _linked_service;

      IF nullif(_store_data->>'sale_price', '') IS NOT NULL THEN
        IF _linked_service IS NULL THEN
          RAISE EXCEPTION 'Este producto del proveedor no está vinculado a tu tienda: no hay precio de venta que cambiar';
        END IF;
        _price := round((_store_data->>'sale_price')::numeric, 2);
        IF _price IS NULL OR _price <= 0 THEN
          RAISE EXCEPTION 'Escribe un precio de venta válido';
        END IF;
        UPDATE public.services SET price = _price
        WHERE id = _linked_service AND price IS DISTINCT FROM _price;
      END IF;
      _service_id := _linked_service;

    ELSIF _s.kind = 'promo' THEN
      IF _s.provider_row_id IS NULL THEN
        RAISE EXCEPTION 'El producto de este envío ya no existe';
      END IF;
      UPDATE public.providers
      SET promo_cost = _s.cost, promo_starts_at = _s.promo_starts_at, promo_ends_at = _s.promo_ends_at
      WHERE id = _s.provider_row_id
      RETURNING service_id INTO _linked_service;

      IF nullif(_store_data->>'promo_price', '') IS NOT NULL THEN
        IF _linked_service IS NULL THEN
          RAISE EXCEPTION 'Este producto del proveedor no está vinculado a tu tienda: no se puede poner en promoción';
        END IF;
        _price := round((_store_data->>'promo_price')::numeric, 2);
        IF _price IS NULL OR _price <= 0 THEN
          RAISE EXCEPTION 'Escribe un precio de promoción válido';
        END IF;
        INSERT INTO public.service_price_promotions (service_id, promo_price, starts_at, ends_at, label)
        VALUES (
          _linked_service,
          _price,
          greatest(coalesce(_s.promo_starts_at, now()), now()),
          _s.promo_ends_at,
          left('Promoción de ' || _s.provider_name, 80)
        );
        PERFORM public.sync_service_promotions();
      END IF;
      _service_id := _linked_service;

    ELSIF _s.kind = 'stock' THEN
      IF _s.provider_row_id IS NULL THEN
        RAISE EXCEPTION 'El producto de este envío ya no existe';
      END IF;
      UPDATE public.providers
      SET available_qty = _s.available_qty, stock_updated_at = now()
      WHERE id = _s.provider_row_id
      RETURNING service_id INTO _linked_service;
      _service_id := _linked_service;
    END IF;

    -- Interruptor "Agotado" de la tienda, solo si el admin lo pidió.
    IF nullif(_store_data->>'stock_out', '') IS NOT NULL THEN
      IF _linked_service IS NULL THEN
        RAISE EXCEPTION 'Este producto no está vinculado a tu tienda: no se puede marcar como agotado';
      END IF;
      UPDATE public.services
      SET manual_out_of_stock = (_store_data->>'stock_out')::boolean
      WHERE id = _linked_service;
    END IF;
  END IF;

  UPDATE public.provider_submissions
  SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
      admin_note = nullif(btrim(coalesce(_admin_note, '')), ''),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _id;

  RETURN _service_id;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_submission_review(uuid, boolean, text, jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.provider_submission_review(uuid, boolean, text, jsonb) TO authenticated;
