#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$root"
container="vortex-automatic-delivery-$$"
output=$(mktemp)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -f "$output"' EXIT
docker run --name "$container" --network none --rm -d   -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
db() { docker exec -i "$container" psql -X -U postgres -v ON_ERROR_STOP=1 "$@"; }

for attempt in {1..20}; do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1 && db -tAc 'SELECT 1' >/dev/null; then
    break
  fi
  sleep 1
done

{
  cat supabase/tests/automatic-delivery/fixture.sql
  cat supabase/migrations/202612020{00000_provider_profiles,10000_confirm_binance_payment,20000_automatic_delivery,30000_verified_payment_history}.sql
  printf '%s\n' 'CREATE TRIGGER validate_history BEFORE INSERT ON public.payment_history FOR EACH ROW EXECUTE FUNCTION public.validate_payment_amount();'
  cat supabase/tests/automatic-delivery/prepare.sql
} | db --quiet

# Keep the first allocation open while the second PostgreSQL session attempts delivery.
db --quiet >"$output" <<'SQL' &
BEGIN;
SELECT retry_binance_delivery(uuid_n(30));
SELECT pg_advisory_xact_lock(43561342);
SELECT pg_sleep(5);
COMMIT;
SQL
first=$!
locked=false
for attempt in {1..20}; do
  if [[ $(db -tAc 'SELECT NOT pg_try_advisory_lock(43561342)') == t ]]; then
    locked=true
    break
  fi
  sleep 0.1
done
[[ "$locked" == true ]]
[[ $(db -tAc 'SELECT retry_binance_delivery(uuid_n(31))') == pending ]]
wait "$first"
cat "$output"
db --quiet < supabase/tests/automatic-delivery/assert.sql

{
  cat supabase/tests/automatic-delivery/transfers.sql
  cat supabase/migrations/20261203000000_binance_transfer_reconciliation.sql
  cat supabase/tests/automatic-delivery/transfer-assert.sql
} | db --quiet

{
  cat supabase/migrations/20261203010000_binance_read_only_checkout.sql
  cat supabase/tests/automatic-delivery/read-only-assert.sql
} | db --quiet

{
  cat supabase/migrations/20261203020000_cancel_binance_checkout.sql
  cat supabase/tests/automatic-delivery/cancel-assert.sql
} | db --quiet

{
  cat supabase/migrations/20261203030000_binance_renewals_without_immediate_delivery.sql
  cat supabase/tests/automatic-delivery/renewal-assert.sql
} | db --quiet

{
  cat supabase/migrations/20261203040000_binance_read_only_exact_window.sql
  cat supabase/tests/automatic-delivery/exact-window-assert.sql
} | db --quiet

{
  cat supabase/migrations/20260926000000_reseller_can_edit_profile_name_pin_sale_price.sql
  cat supabase/tests/automatic-delivery/profile-name-fixture.sql
  cat supabase/migrations/20261203060000_sync_assigned_profile_names.sql
  cat supabase/tests/automatic-delivery/profile-name-assert.sql
} | db --quiet

{
  printf '%s\n' 'CREATE TABLE public.app_settings (key text PRIMARY KEY, value text NOT NULL);'
  cat supabase/migrations/20261204000000_binance_pay_discount.sql
  cat supabase/tests/automatic-delivery/binance-discount-assert.sql
} | db --quiet

{
  printf '%s\n' 'ALTER TABLE public.subscriptions ADD COLUMN requested_email text;'
  cat supabase/migrations/20260923000000_requires_password_and_requested_password.sql
  printf '%s\n' 'CREATE TABLE public.delivered_orders_log (kind text, ref_id uuid);'
  cat supabase/migrations/20261206020000_binance_manual_delivery.sql
  cat supabase/tests/automatic-delivery/manual-binance-assert.sql
} | db --quiet
