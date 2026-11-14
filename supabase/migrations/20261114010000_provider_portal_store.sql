-- Portal de proveedores conectado al inventario de la tienda.
--
-- Va después de 20261114000000_provider_portal.sql. Cambia SOLO la función
-- de aprobación: ahora, además del catálogo del proveedor, puede crear o
-- cambiar el producto de la tienda (services) en el mismo paso, de modo que
-- lo que manda el proveedor queda pendiente en Inventario y, al aprobarlo,
-- se muestra en el catálogo:
--
--   new_product / combo  _store.mode = 'create' → crea el producto en la
--                        tienda (nombre, categoría, plan, precio de VENTA,
--                        visible o no) y lo vincula al producto del
--                        proveedor. En un combo, además, carga sus
--                        servicios incluidos (combo_items).
--                        _store.mode = 'link' → solo lo vincula a un
--                        producto que ya existe. 'none' → no toca la tienda.
--   price_change         siempre cambia el costo del proveedor; si viene
--                        _store.sale_price, cambia también el precio de venta
--                        del producto vinculado.
--   promo                siempre anota la promo en el proveedor; si viene
--                        _store.promo_price, programa una promoción de precio
--                        en la tienda (service_price_promotions) con las
--                        mismas fechas y la activa con sync_service_promotions().
--
-- Triggers que intervienen y siguen valiendo tal cual:
--   * guard_services_price_promotion: si el producto ya tiene una promoción
--     activa, no deja cambiar su precio (el error llega al admin y no se
--     aprueba nada, porque todo va en una sola transacción).
--   * guard_service_price_promotions / índice de una promo abierta por
--     servicio: si ya hay una promo programada o activa, la nueva se rechaza.
--   * Los triggers de providers que sincronizan los costos vinculados.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

DROP FUNCTION IF EXISTS public.provider_submission_review(uuid, boolean, text, uuid);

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
      INSERT INTO public.providers (name, product_name, service_id, cost_per_account, profiles_per_account, notes, is_active)
      VALUES (_s.provider_name, _s.product_name, _service_id, _s.cost, _s.profiles_per_account, nullif(_notes, ''), true);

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
