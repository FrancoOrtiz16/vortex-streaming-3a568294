DO $$
DECLARE r record;
  allow_anon text[] := ARRAY[
    'get_public_stock','get_public_reviews','get_combo_stock','get_combo_stock_breakdown',
    'get_top_selling_services','get_reseller_demo_prices','is_maintenance_mode',
    'is_email_domain_blocked','has_role','check_and_increment_rate_limit',
    'find_subscription_by_code','current_tenant_owner','get_default_tenant_owner'
  ];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname, pg_get_function_result(p.oid) AS res
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    IF r.res = 'trigger' THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon, authenticated, PUBLIC', r.sig);
    ELSIF r.proname = ANY(allow_anon) THEN
      CONTINUE;
    ELSE
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon, PUBLIC', r.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    END IF;
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.delete_user_by_id(uuid) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reset_user_password(uuid, text) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public._try_decrypt_legacy(text, text) FROM anon, authenticated, PUBLIC;