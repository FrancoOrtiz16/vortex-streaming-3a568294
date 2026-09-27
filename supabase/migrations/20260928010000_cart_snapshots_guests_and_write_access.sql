-- Carritos sin completar: arregla el guardado, suma visitantes sin cuenta y
-- cierra la vista al público.
--
-- Estado real en producción antes de este cambio (consultado el
-- 2026-09-28 con pg_policies / pg_get_viewdef, no versionado en el repo):
--   * cart_snapshots solo tenía dos políticas: SELECT y DELETE para admins.
--     No había NINGUNA política de INSERT/UPDATE, así que el upsert que hace
--     cartStore.ts al cambiar el carrito era rechazado siempre por RLS (el
--     frontend solo lo logueaba en consola): Admin → "Carritos sin
--     completar" mostraba 0 porque nunca se guardaba ningún carrito, ni de
--     compras nuevas ni de renovaciones.
--   * El admin tampoco podía hacer UPDATE: "Quitar producto del carrito"
--     decía "Producto eliminado" pero no cambiaba nada (UPDATE sin política
--     = 0 filas, sin error).
--   * abandoned_carts_view corría con los permisos de su dueño (sin
--     security_invoker), salteando la RLS de cart_snapshots/profiles: con
--     la tabla llena, cualquiera con la anon key podía leer nombre, email y
--     teléfono de cada carrito.
--
-- Cambios:
--   1. cart_snapshots admite visitantes sin cuenta (user_id opcional +
--      guest_id, un uuid aleatorio que el navegador guarda en localStorage).
--   2. save_cart_snapshot(): ÚNICA vía para que un cliente/visitante guarde
--      su carrito. No se abre INSERT/UPDATE directo sobre la tabla: la
--      función valida tamaño y forma, solo toca la fila de quien llama y
--      limita la frecuencia por IP (visitantes). Si un visitante inicia
--      sesión, su fila de visitante se borra (el frontend ya pasó sus
--      productos al carrito de la cuenta, ver initCartForUser).
--   3. Política de UPDATE para admins.
--   4. La vista suma visitantes (guest_id / is_guest al final, para que
--      CREATE OR REPLACE VIEW no falle) y pasa a security_invoker: solo la
--      ve quien pasa la RLS (admins).
--   5. Limpieza de carritos de visitantes con más de 30 días.
--
-- enforce_tenant_owner() (trigger de cart_snapshots) ya acepta filas sin
-- sesión: con auth.uid() NULL asigna current_tenant_owner() y no rechaza.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- ---------------------------------------------------------------------------
-- 1. Visitantes sin cuenta
-- ---------------------------------------------------------------------------
ALTER TABLE public.cart_snapshots ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.cart_snapshots ADD COLUMN IF NOT EXISTS guest_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS cart_snapshots_guest_id_key
  ON public.cart_snapshots (guest_id)
  WHERE guest_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS cart_snapshots_guest_updated_idx
  ON public.cart_snapshots (updated_at)
  WHERE user_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'cart_snapshots_user_or_guest' AND conrelid = 'public.cart_snapshots'::regclass
  ) THEN
    ALTER TABLE public.cart_snapshots
      ADD CONSTRAINT cart_snapshots_user_or_guest CHECK (user_id IS NOT NULL OR guest_id IS NOT NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Guardado del carrito
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_cart_snapshot(
  p_items jsonb,
  p_subtotal numeric,
  p_guest_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _items jsonb := COALESCE(p_items, '[]'::jsonb);
  _subtotal numeric := LEAST(GREATEST(COALESCE(p_subtotal, 0), 0), 100000);
  _ip text;
BEGIN
  -- El carrito de prueba de un admin no es un "carrito abandonado".
  IF _uid IS NOT NULL AND public.has_role(_uid, 'admin') THEN
    RETURN;
  END IF;
  IF _uid IS NULL AND p_guest_id IS NULL THEN
    RETURN;
  END IF;

  IF jsonb_typeof(_items) <> 'array' THEN
    RAISE EXCEPTION 'Carrito inválido';
  END IF;
  IF jsonb_array_length(_items) > 50 OR pg_column_size(_items) > 32768 THEN
    RAISE EXCEPTION 'Carrito demasiado grande';
  END IF;

  IF _uid IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cart_snapshot:' || _uid::text));

    UPDATE public.cart_snapshots
    SET items = _items, subtotal = _subtotal
    WHERE user_id = _uid;
    IF NOT FOUND THEN
      INSERT INTO public.cart_snapshots (user_id, items, subtotal)
      VALUES (_uid, _items, _subtotal);
    END IF;

    -- Ya inició sesión: su carrito de visitante (si lo tenía en este
    -- navegador) ya pasó a la cuenta, no debe quedar duplicado.
    IF p_guest_id IS NOT NULL THEN
      DELETE FROM public.cart_snapshots WHERE guest_id = p_guest_id AND user_id IS NULL;
    END IF;
    RETURN;
  END IF;

  -- Visitante: límite por IP para que nadie llene la tabla inventando
  -- guest_id nuevos (120 guardados por hora; un carrito normal usa pocos).
  _ip := split_part(COALESCE(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  IF NOT public.check_and_increment_rate_limit(
    'cart_snapshot:' || COALESCE(NULLIF(btrim(_ip), ''), p_guest_id::text), 120, 3600
  ) THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('cart_snapshot:guest:' || p_guest_id::text));

  UPDATE public.cart_snapshots
  SET items = _items, subtotal = _subtotal
  WHERE guest_id = p_guest_id AND user_id IS NULL;
  IF NOT FOUND THEN
    INSERT INTO public.cart_snapshots (user_id, guest_id, items, subtotal)
    VALUES (NULL, p_guest_id, _items, _subtotal);
  END IF;

  -- 5. Limpieza ocasional (~1 de cada 100 guardados de visitantes).
  IF random() < 0.01 THEN
    DELETE FROM public.cart_snapshots
    WHERE user_id IS NULL AND updated_at < now() - interval '30 days';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_cart_snapshot(jsonb, numeric, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_cart_snapshot(jsonb, numeric, uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. El admin puede editar un carrito (quitar un producto)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can update cart snapshots" ON public.cart_snapshots;
CREATE POLICY "Admins can update cart snapshots"
  ON public.cart_snapshots
  FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------------
-- 4. Vista del admin: suma visitantes y respeta la RLS
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.abandoned_carts_view AS
SELECT
  cs.id,
  cs.user_id,
  cs.items,
  jsonb_array_length(cs.items) AS items_count,
  cs.subtotal,
  cs.created_at,
  cs.updated_at,
  p.display_name,
  p.email,
  p.phone,
  (cs.user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.user_id = cs.user_id AND o.created_at >= cs.updated_at
  )) AS converted,
  cs.guest_id,
  (cs.user_id IS NULL) AS is_guest
FROM public.cart_snapshots cs
LEFT JOIN public.profiles p ON p.user_id = cs.user_id
WHERE jsonb_array_length(cs.items) > 0
  AND (cs.user_id IS NULL OR NOT public.has_role(cs.user_id, 'admin'::app_role));

ALTER VIEW public.abandoned_carts_view SET (security_invoker = true);
REVOKE ALL ON public.abandoned_carts_view FROM anon;
GRANT SELECT ON public.abandoned_carts_view TO authenticated;
