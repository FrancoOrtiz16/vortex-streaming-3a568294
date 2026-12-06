BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.delete_subscription_profile_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.provider_costs
  WHERE linked_subscription_id = OLD.id
    AND tipo = 'profile'
    AND inventory_profile_id IS NULL
    AND provider_account_id IS NULL;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION private.delete_subscription_profile_cost() FROM PUBLIC, anon, authenticated;

LOCK TABLE public.subscriptions, public.provider_costs IN SHARE ROW EXCLUSIVE MODE NOWAIT;

CREATE INDEX IF NOT EXISTS provider_costs_subscription_profile_idx
  ON public.provider_costs(linked_subscription_id)
  WHERE linked_subscription_id IS NOT NULL AND tipo = 'profile'
    AND inventory_profile_id IS NULL AND provider_account_id IS NULL;

-- Keep the subscription link available before the foreign key handles deletion.
CREATE OR REPLACE TRIGGER delete_subscription_profile_cost
BEFORE DELETE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION private.delete_subscription_profile_cost();

COMMIT;
