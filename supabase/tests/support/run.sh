#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
container="$(docker run --rm -d -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)"
trap 'docker rm -f "$container" >/dev/null' EXIT

for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

run_sql() {
  docker exec -i "$container" psql -q -U postgres -v ON_ERROR_STOP=1 < "$repo/$1"
}
run_sql supabase/tests/support/fixture.sql
run_sql supabase/migrations/20261206030000_support_role.sql
run_sql supabase/migrations/20261206040000_support_operations.sql
run_sql supabase/tests/support/operations.sql
