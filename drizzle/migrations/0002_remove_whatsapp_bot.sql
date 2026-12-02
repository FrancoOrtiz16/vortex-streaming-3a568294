DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'enqueue-whatsapp-renewal-reminders') THEN
    PERFORM cron.unschedule('enqueue-whatsapp-renewal-reminders');
  END IF;
END $$;
UPDATE public.app_settings SET value = 'false' WHERE key = 'whatsapp_bot_enabled';
REVOKE EXECUTE ON FUNCTION public.whatsapp_bot_claim(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.whatsapp_bot_report(text, uuid, boolean, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.whatsapp_bot_opt_out(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.whatsapp_bot_heartbeat(text, text) FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.whatsapp_outbox IS 'DEPRECATED: WhatsApp bot removed; kept as history';