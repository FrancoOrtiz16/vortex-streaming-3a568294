-- Apply and commit before installing the policies that use this enum value.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'support';
