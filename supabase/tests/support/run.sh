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
operations_migration=supabase/migrations/20261206040000_support_operations.sql

# A concurrent reader holds the same subscriptions lock that blocked production.
# It must be able to read an earlier target while the migration retries.
docker exec -i "$container" psql -q -U postgres -v ON_ERROR_STOP=1 > /dev/null <<'SQL' &
BEGIN;
LOCK TABLE public.subscriptions IN ACCESS SHARE MODE;
SELECT pg_sleep(0.75);
SET LOCAL lock_timeout = '1s';
SELECT count(*) FROM public.orders;
SELECT pg_sleep(5);
COMMIT;
SQL
reader=$!
has_reader_lock="SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'public.subscriptions'::regclass
  AND mode = 'AccessShareLock' AND granted)"
reader_locked=
for attempt in {1..30}; do
  reader_locked="$(docker exec "$container" psql -At -U postgres -c "$has_reader_lock")"
  [[ "$reader_locked" == t ]] && break
  sleep 0.1
done
[[ "$reader_locked" == t ]]

if output="$(run_sql "$operations_migration" 2>&1)"; then
  printf '%s\n' 'The migration unexpectedly succeeded while subscriptions was locked.' >&2
  exit 1
fi
if [[ "$output" != *"Hay actividad concurrente en las tablas de Soporte"* ]]; then
  printf '%s\n' "$output" >&2
  exit 1
fi
[[ "$(docker exec "$container" psql -At -U postgres -c "SELECT to_regprocedure('public.is_admin_or_support()') IS NULL")" == t ]]
wait "$reader"
run_sql "$operations_migration"
run_sql supabase/tests/support/operations.sql
run_sql supabase/tests/support/workspace_fixture.sql
run_sql supabase/migrations/20261206050000_support_workspace.sql
run_sql supabase/tests/support/workspace.sql
run_sql supabase/tests/support/access_fixture.sql
run_sql supabase/migrations/20261208000000_support_access_and_supervision.sql
run_sql supabase/tests/support/access_supervision.sql
run_sql supabase/tests/support/subscription_dashboard_fixture.sql
run_sql supabase/migrations/20261210000000_support_subscription_dashboard.sql
run_sql supabase/tests/support/subscription_dashboard.sql
run_sql supabase/migrations/20261211000000_recent_subscription_approvals.sql
run_sql supabase/tests/support/recent_subscription_approvals.sql
