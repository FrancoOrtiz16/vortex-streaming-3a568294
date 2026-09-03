-- "Costos de Proveedor" (cuentas completas) calcula Activos/Libres/Ganancia
-- cruzando `provider_costs.account_email` (texto libre, tipeado a mano)
-- contra el correo real de las suscripciones. Un typo rompe el cálculo en
-- silencio. Este cambio la hace confiable en dos frentes:
--
-- 1) Aplica la función de desglose de ganancia por tipo de comprador
--    (reseller vs. cliente particular) que había quedado documentada como
--    "pendiente de aplicar" el 2026-09-01. Sin esto, el frontend cae al
--    modo anterior de un solo precio para todos los perfiles sin pago
--    propio registrado.
-- 2) Agrega `provider_account_id`, vínculo real (FK) hacia la cuenta real
--    de Stock (`provider_accounts`), para que el correo se resuelva desde
--    ahí en vez de escribirse a mano cada vez. Se deja `account_email`
--    intacto (lo siguen usando las 3 RPCs de conteo/ingreso tal cual),
--    solo que ahora, cuando la fila está vinculada, ese valor se llena
--    automáticamente desde la cuenta real y ya no se puede desalinear.

-- 1) Desglose de ganancia por tipo de comprador (reseller vs. cliente).
CREATE OR REPLACE FUNCTION public.get_active_profile_buyer_breakdown_by_email(p_emails text[])
RETURNS TABLE(
  account_email text,
  reseller_active_count bigint,
  client_active_count bigint,
  reseller_priced_count bigint,
  client_priced_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  RETURN QUERY
  WITH latest_payment AS (
    SELECT DISTINCT ON (p.subscription_id) p.subscription_id, p.amount
    FROM public.payment_history p
    WHERE p.status = 'approved' AND p.subscription_id IS NOT NULL
    ORDER BY p.subscription_id, p.created_at DESC
  ),
  active_subs AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(s.user_id, 'reseller') AS is_reseller,
      (lp.amount IS NOT NULL) AS is_priced
    FROM public.subscriptions s
    LEFT JOIN latest_payment lp ON lp.subscription_id = s.id
    WHERE s.status = 'active' AND s.credential_email IS NOT NULL
  ),
  active_combo_items AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(ci.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(cs.user_id, 'reseller') AS is_reseller,
      false AS is_priced
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status = 'active' AND ci.credential_email IS NOT NULL
  ),
  all_active AS (
    SELECT decrypted_email, is_reseller, is_priced FROM active_subs
    UNION ALL
    SELECT decrypted_email, is_reseller, is_priced FROM active_combo_items
  )
  SELECT
    e.email,
    COUNT(*) FILTER (WHERE a.is_reseller),
    COUNT(*) FILTER (WHERE NOT a.is_reseller),
    COUNT(*) FILTER (WHERE a.is_reseller AND a.is_priced),
    COUNT(*) FILTER (WHERE NOT a.is_reseller AND a.is_priced)
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN all_active a ON a.decrypted_email = lower(trim(e.email))
  GROUP BY e.email;
END;
$function$;

-- A diferencia de los triggers de validación de precio (que sí revocan
-- EXECUTE público porque nunca deben invocarse directo), esta función la
-- llama el panel admin vía supabase.rpc(...) — se deja con el privilegio
-- por defecto de Postgres (EXECUTE a PUBLIC), igual que sus hermanas
-- get_active_profile_counts_by_email / get_active_profile_revenue_by_email.
-- El control de acceso real ya lo hace el chequeo has_role(...) de adentro.

-- 2) Vínculo real hacia la cuenta de Stock, para dejar de tipear el correo.
ALTER TABLE public.provider_costs
  ADD COLUMN IF NOT EXISTS provider_account_id uuid REFERENCES public.provider_accounts(id) ON DELETE SET NULL;

-- Backfill best-effort de filas existentes: si el correo tipeado a mano
-- coincide (desencriptado) con una cuenta real de Stock, se vincula sola.
-- Las que no matcheen (typos, cuentas no registradas en Stock) quedan
-- igual que antes — se pueden vincular a mano reabriendo la fila.
UPDATE public.provider_costs pc
SET provider_account_id = pa.id
FROM public.provider_accounts pa
WHERE pc.tipo = 'account'
  AND pc.account_email IS NOT NULL
  AND pc.provider_account_id IS NULL
  AND lower(trim(public._try_decrypt_legacy(pa.credential_email, private.enc_key()))) = lower(trim(pc.account_email));

-- 3) Backfill de `service_id` para cuentas completas: hoy solo se guarda
-- para tipo "profile"; para "account" el precio de reseller/cliente se
-- resolvía por coincidencia de nombre en el frontend. Se deja resuelto acá
-- también, con la misma regla, para que las filas existentes no dependan
-- de que el nombre siga matcheando exacto en cada carga de la página.
UPDATE public.provider_costs pc
SET service_id = s.id
FROM public.services s
WHERE pc.tipo = 'account'
  AND pc.service_id IS NULL
  AND lower(trim(pc.service_name)) = lower(trim(s.name));
