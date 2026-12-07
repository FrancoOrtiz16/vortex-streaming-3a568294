#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
container="$(docker run --rm -d -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)"
trap 'docker rm -f "$container" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
for source in supabase/tests/ves-rate-promotion/fixture.sql supabase/migrations/20261207000000_ves_checkout_rate_promotion.sql supabase/tests/ves-rate-promotion/checkout.sql; do
  docker exec -i "$container" psql -q -U postgres -v ON_ERROR_STOP=1 < "$root/$source"
done
