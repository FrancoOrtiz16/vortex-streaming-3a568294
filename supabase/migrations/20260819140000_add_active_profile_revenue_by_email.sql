-- "Ganancia/perfil" en Costos de Proveedor aplicaba un único precio de venta
-- manual (provider_costs.sale_price_per_profile) a TODOS los perfiles activos
-- de una cuenta, sin distinguir que algunos de esos perfiles se vendieron a
-- través de un reseller a un precio distinto (más bajo) del que paga un
-- cliente directo. Esta función agrega el monto real cobrado por perfil
-- (payment_history.amount, que ya refleja el precio de reseller cuando
-- aplica — ver approvePayment() en orderService.ts, que graba
-- subscriptions.custom_price ?? services.price) para que el frontend pueda
-- calcular una ganancia mezclando precio real donde existe y el precio
-- manual como estimado donde no (p.ej. perfiles dentro de un combo, que no
-- tienen un pago propio desglosado por servicio).
--
-- Se toma el pago 'approved' más reciente por suscripción (DISTINCT ON +
-- ORDER BY created_at DESC): payment_history acumula una fila por cada
-- renovación aprobada, así que sumar todas duplicaría ingresos históricos en
-- vez de reflejar el precio vigente de ese perfil hoy.

CREATE FUNCTION public.get_active_profile_revenue_by_email(p_emails text[])
RETURNS TABLE(account_email text, priced_count bigint, total_revenue numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH latest_payment AS (
    SELECT DISTINCT ON (p.subscription_id) p.subscription_id, p.amount
    FROM public.payment_history p
    WHERE p.status = 'approved'
      AND p.subscription_id IS NOT NULL
    ORDER BY p.subscription_id, p.created_at DESC
  ),
  active_direct AS (
    SELECT s.id, lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email
    FROM public.subscriptions s
    WHERE s.status = 'active'
      AND s.credential_email IS NOT NULL
  )
  SELECT e.email AS account_email,
         COUNT(lp.amount) AS priced_count,
         COALESCE(SUM(lp.amount), 0) AS total_revenue
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN active_direct ad ON ad.decrypted_email = lower(trim(e.email))
  LEFT JOIN latest_payment lp ON lp.subscription_id = ad.id
  GROUP BY e.email;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_active_profile_revenue_by_email(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_profile_revenue_by_email(text[]) TO authenticated;
