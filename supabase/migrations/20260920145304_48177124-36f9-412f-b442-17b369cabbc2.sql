REVOKE EXECUTE ON FUNCTION public.delete_user_by_id(uuid) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reset_user_password(uuid, text) FROM anon, authenticated, PUBLIC;