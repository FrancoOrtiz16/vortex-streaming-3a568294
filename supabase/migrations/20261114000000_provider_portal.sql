-- Portal de proveedores: un enlace privado por proveedor para que cargue
-- productos nuevos, cambios de precio (subidas o bajadas), promociones por
-- tiempo limitado y combos. NADA se aplica solo: cada envío queda
-- "pendiente" hasta que el admin lo aprueba o lo rechaza desde
-- Admin → Proveedores, y cada envío nuevo le manda un push al admin.
--
-- Seguridad:
--   * El proveedor no inicia sesión: entra con un token largo y aleatorio
--     (provider_portals.token). Las tablas nuevas son solo del admin (RLS);
--     el proveedor solo puede usar las dos funciones provider_portal_get y
--     provider_portal_submit, que validan el token y nunca muestran notas
--     internas, teléfonos ni datos de otros proveedores.
--   * Aprobar/rechazar pasa por provider_submission_review, que exige rol
--     admin y aplica el cambio en la misma transacción.
--   * Al aprobar un cambio de precio se actualiza providers.cost_per_account
--     igual que si el admin lo editara a mano, así que los triggers que ya
--     sincronizan los costos vinculados (provider_costs) corren igual.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- 1. Promoción vigente de un producto del proveedor (informativa: el costo
--    regular sigue en cost_per_account).
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS promo_cost numeric,
  ADD COLUMN IF NOT EXISTS promo_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS promo_ends_at timestamptz;

-- 2. Un enlace por proveedor (providers.name agrupa sus productos).
CREATE TABLE IF NOT EXISTS public.provider_portals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_name text NOT NULL,
  token text NOT NULL UNIQUE
    DEFAULT replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS provider_portals_name_key
  ON public.provider_portals (lower(btrim(provider_name)));

ALTER TABLE public.provider_portals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage provider portals" ON public.provider_portals;
CREATE POLICY "Admins manage provider portals" ON public.provider_portals
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 3. Envíos del proveedor, pendientes de aprobación.
CREATE TABLE IF NOT EXISTS public.provider_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid REFERENCES public.provider_portals(id) ON DELETE CASCADE,
  provider_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('new_product', 'price_change', 'promo', 'combo')),
  provider_row_id uuid REFERENCES public.providers(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  cost numeric NOT NULL CHECK (cost > 0),
  previous_cost numeric,
  profiles_per_account integer NOT NULL DEFAULT 1 CHECK (profiles_per_account >= 1),
  duration_label text,
  combo_items text,
  promo_starts_at timestamptz,
  promo_ends_at timestamptz,
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_submissions_status_idx
  ON public.provider_submissions (status, created_at DESC);

ALTER TABLE public.provider_submissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage provider submissions" ON public.provider_submissions;
CREATE POLICY "Admins manage provider submissions" ON public.provider_submissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 4. Lo que ve el proveedor con su enlace: sus productos y sus envíos.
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
        SELECT id, kind, product_name, cost, previous_cost, promo_starts_at, promo_ends_at,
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

-- 5. Envío del proveedor. Valida todo en la base (el formulario también,
--    pero no se confía en él).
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
  _profiles integer := greatest(1, least(coalesce((_data->>'profiles_per_account')::integer, 1), 50));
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

  IF _kind NOT IN ('new_product', 'price_change', 'promo', 'combo') THEN
    RAISE EXCEPTION 'Tipo de envío no válido';
  END IF;

  IF (SELECT count(*) FROM public.provider_submissions
      WHERE portal_id = _portal.id AND status = 'pending') >= 30 THEN
    RAISE EXCEPTION 'Tienes 30 envíos esperando revisión. Espera a que se revisen antes de enviar más.';
  END IF;

  BEGIN
    _cost := round((_data->>'cost')::numeric, 2);
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Escribe un precio válido';
  END;
  IF _cost IS NULL OR _cost <= 0 OR _cost > 100000 THEN
    RAISE EXCEPTION 'Escribe un precio válido';
  END IF;

  IF _kind IN ('price_change', 'promo') THEN
    SELECT * INTO _row FROM public.providers
    WHERE id = (_data->>'provider_row_id')::uuid
      AND is_active
      AND lower(btrim(name)) = lower(btrim(_portal.provider_name));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ese producto no es tuyo o ya no existe';
    END IF;
    _name := _row.product_name;
    _profiles := _row.profiles_per_account;

    IF _kind = 'price_change' AND _cost = round(_row.cost_per_account, 2) THEN
      RAISE EXCEPTION 'El precio nuevo es igual al actual';
    END IF;

    IF _kind = 'promo' THEN
      IF _cost >= _row.cost_per_account THEN
        RAISE EXCEPTION 'El precio de promoción tiene que ser menor que el precio actual';
      END IF;
      BEGIN
        _starts := coalesce((_data->>'promo_starts_at')::timestamptz, now());
        _ends := (_data->>'promo_ends_at')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Revisa las fechas de la promoción';
      END;
      IF _ends IS NULL OR _ends <= now() OR _ends <= _starts OR _ends > now() + interval '180 days' THEN
        RAISE EXCEPTION 'La promoción tiene que terminar en el futuro (máximo 180 días)';
      END IF;
    END IF;
  ELSE
    IF length(_name) < 2 OR length(_name) > 120 THEN
      RAISE EXCEPTION 'Escribe el nombre del producto';
    END IF;
    IF _kind = 'combo' AND length(btrim(coalesce(_data->>'combo_items', ''))) < 3 THEN
      RAISE EXCEPTION 'Escribe qué incluye el combo';
    END IF;
  END IF;

  INSERT INTO public.provider_submissions (
    portal_id, provider_name, kind, provider_row_id, product_name, cost, previous_cost,
    profiles_per_account, duration_label, combo_items, promo_starts_at, promo_ends_at, notes
  ) VALUES (
    _portal.id,
    _portal.provider_name,
    _kind,
    CASE WHEN _kind IN ('price_change', 'promo') THEN _row.id END,
    _name,
    _cost,
    CASE WHEN _kind IN ('price_change', 'promo') THEN _row.cost_per_account END,
    _profiles,
    nullif(left(btrim(coalesce(_data->>'duration_label', '')), 40), ''),
    CASE WHEN _kind = 'combo' THEN left(btrim(_data->>'combo_items'), 500) END,
    _starts,
    _ends,
    nullif(left(btrim(coalesce(_data->>'notes', '')), 500), '')
  )
  RETURNING id INTO _id;

  UPDATE public.provider_portals SET last_used_at = now() WHERE id = _portal.id;
  RETURN _id;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_portal_get(text) FROM public;
REVOKE ALL ON FUNCTION public.provider_portal_submit(text, text, jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.provider_portal_get(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provider_portal_submit(text, text, jsonb) TO anon, authenticated;

-- 6. Aprobar o rechazar (solo admin). Al aprobar:
--    new_product / combo → se crea el producto en el catálogo del proveedor
--                          (opcionalmente vinculado a un servicio de tu tienda)
--    price_change        → se cambia cost_per_account
--    promo               → se guarda la promoción con sus fechas
CREATE OR REPLACE FUNCTION public.provider_submission_review(
  _id uuid,
  _approve boolean,
  _admin_note text DEFAULT NULL,
  _service_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _s public.provider_submissions%ROWTYPE;
  _notes text;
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
      UPDATE public.providers SET cost_per_account = _s.cost WHERE id = _s.provider_row_id;
    ELSIF _s.kind = 'promo' THEN
      IF _s.provider_row_id IS NULL THEN
        RAISE EXCEPTION 'El producto de este envío ya no existe';
      END IF;
      UPDATE public.providers
      SET promo_cost = _s.cost, promo_starts_at = _s.promo_starts_at, promo_ends_at = _s.promo_ends_at
      WHERE id = _s.provider_row_id;
    END IF;
  END IF;

  UPDATE public.provider_submissions
  SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
      admin_note = nullif(btrim(coalesce(_admin_note, '')), ''),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _id;
END;
$$;

REVOKE ALL ON FUNCTION public.provider_submission_review(uuid, boolean, text, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.provider_submission_review(uuid, boolean, text, uuid) TO authenticated;

-- 7. Push al admin con cada envío nuevo (mismo camino que reseñas y compras:
--    send-admin-push arma el mensaje leyendo la fila real).
CREATE OR REPLACE FUNCTION public.notify_admin_provider_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  _secret text;
BEGIN
  SELECT value INTO _secret FROM public.app_settings WHERE key = 'push_trigger_secret';
  PERFORM net.http_post(
    url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/send-admin-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-trigger-secret', COALESCE(_secret, '')
    ),
    body := jsonb_build_object('type', 'provider_submission', 'id', NEW.id)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS provider_submissions_notify_admin ON public.provider_submissions;
CREATE TRIGGER provider_submissions_notify_admin
  AFTER INSERT ON public.provider_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_provider_submission();

-- 8. Realtime para que la bandeja del admin se actualice sola.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.provider_submissions;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
