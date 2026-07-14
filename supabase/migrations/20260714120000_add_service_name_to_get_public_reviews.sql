-- Add service_name to public get_public_reviews RPC output
CREATE OR REPLACE FUNCTION public.get_public_reviews()
RETURNS TABLE (
  id uuid,
  display_name text,
  rating integer,
  comment text,
  created_at timestamptz,
  service_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    sr.id,
    COALESCE(p.display_name, 'Cliente Vortex') AS display_name,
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
$function$;

GRANT EXECUTE ON FUNCTION public.get_public_reviews() TO authenticated, anon;
