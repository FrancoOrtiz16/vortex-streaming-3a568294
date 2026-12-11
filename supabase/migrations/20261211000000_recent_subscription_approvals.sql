BEGIN;
SET LOCAL lock_timeout = '4s';

CREATE OR REPLACE FUNCTION public.subscription_recent_approvals(p_subscription_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  window_start timestamptz := now() - interval '24 hours';
  result jsonb;
BEGIN
  IF NOT public.support_has_section('subscriptions') THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  -- A settled sale or an audited decision has the approval time, which can
  -- be later than the date on which the customer uploaded a receipt.
  WITH events AS (
    SELECT sale.payment_id, sale.sold_at AS approved_at
    FROM public.streaming_sale_margins sale WHERE sale.sold_at > window_start
    UNION ALL
    SELECT a.record_id, a.created_at
    FROM public.support_operation_audit a
    WHERE a.created_at > window_start AND a.table_name = 'payment_history'
      AND a.new_status = 'approved' AND a.previous_status IS DISTINCT FROM 'approved'
    UNION ALL
    SELECT ph.id, ph.created_at
    FROM public.payment_history ph
    WHERE ph.created_at > window_start AND ph.status = 'approved' AND ph.subscription_id IS NOT NULL
      AND ph.amount > 0 AND ph.gaming_order_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.streaming_sale_margins sale WHERE sale.payment_id = ph.id)
  ), approvals AS (
    SELECT DISTINCT ON (ph.subscription_id) ph.subscription_id, ph.is_renewal, e.approved_at
    FROM events e
    JOIN public.payment_history ph ON ph.id = e.payment_id
    JOIN public.subscriptions s ON s.id = ph.subscription_id AND s.user_id = ph.user_id
    WHERE ph.status = 'approved' AND ph.amount > 0 AND ph.gaming_order_id IS NULL
      AND e.approved_at <= now()
      AND (p_subscription_ids IS NULL OR s.id = ANY(p_subscription_ids))
      AND private.support_can_access_customer(s.user_id)
    ORDER BY ph.subscription_id, e.approved_at DESC, ph.id DESC
  )
  SELECT coalesce(jsonb_object_agg(subscription_id::text,
    jsonb_build_object('kind', CASE WHEN is_renewal THEN 'renewed' ELSE 'approved' END, 'at', approved_at)), '{}'::jsonb)
  INTO result FROM approvals;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.subscription_recent_approvals(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.subscription_recent_approvals(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
