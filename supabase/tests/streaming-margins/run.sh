#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
container="$(docker run --rm -d -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)"
trap 'docker rm -f "$container" >/dev/null' EXIT

for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

for source in \
  supabase/tests/combo-costs/fixture.sql \
  supabase/tests/streaming-margins/fixture.sql \
  supabase/migrations/20261206070000_stock_paid_costs.sql \
  supabase/migrations/20261206080000_streaming_sale_margins.sql \
  supabase/tests/streaming-margins/margins.sql \
  supabase/migrations/20260903020000_auto_profile_provider_cost.sql \
  supabase/migrations/20261206100000_delete_subscription_profile_cost.sql \
  supabase/tests/streaming-margins/profile_cost_deletion.sql \
  supabase/migrations/20261206110000_provider_profile_payment_margins.sql \
  supabase/tests/streaming-margins/provider_profile_payments.sql \
  supabase/migrations/20261207010000_combo_margin_review.sql \
  supabase/migrations/20261207020000_complete_combo_margin_components.sql \
  supabase/tests/streaming-margins/combo_margin_review.sql \
  supabase/tests/streaming-margins/combo_component_counts.sql; do
  docker exec -i "$container" psql -q -U postgres -v ON_ERROR_STOP=1 < "$root/$source"
done
