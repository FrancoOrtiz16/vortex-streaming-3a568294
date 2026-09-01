
INSERT INTO public.app_settings (key, value)
VALUES ('push_trigger_secret', encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (key) DO NOTHING;
