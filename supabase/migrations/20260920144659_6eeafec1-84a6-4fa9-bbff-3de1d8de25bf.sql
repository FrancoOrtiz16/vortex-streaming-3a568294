GRANT EXECUTE ON FUNCTION public.delete_user_by_id(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_user_password(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_user_by_id(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reset_user_password(uuid, text) FROM anon, PUBLIC;