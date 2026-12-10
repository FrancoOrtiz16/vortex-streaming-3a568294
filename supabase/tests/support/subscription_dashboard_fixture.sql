RESET ROLE;
ALTER TABLE public.subscriptions ADD COLUMN requested_email text, ADD COLUMN is_trial boolean NOT NULL DEFAULT false;
ALTER TABLE public.app_settings ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
