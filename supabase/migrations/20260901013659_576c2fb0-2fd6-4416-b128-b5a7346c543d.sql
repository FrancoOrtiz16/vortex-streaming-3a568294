
CREATE OR REPLACE FUNCTION public.notify_admin_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  _type text;
  _secret text;
BEGIN
  IF TG_TABLE_NAME = 'service_reviews' THEN
    _type := 'review';
  ELSIF TG_TABLE_NAME = 'payment_history' THEN
    _type := 'purchase';
  ELSE
    _type := 'order';
  END IF;

  SELECT value INTO _secret FROM public.app_settings WHERE key = 'push_trigger_secret';

  PERFORM net.http_post(
    url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/send-admin-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-trigger-secret', COALESCE(_secret, '')
    ),
    body := jsonb_build_object('type', _type, 'id', NEW.id)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
