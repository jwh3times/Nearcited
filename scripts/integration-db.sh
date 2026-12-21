#!/usr/bin/env bash
# Turns an empty Postgres database into a stand-in for a Supabase project, for the store
# integration tests: API roles and auth shim, then the real migrations, then three test users.
#
#   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5833/nearcited_test scripts/integration-db.sh
#
# (5833 is this project's local test-database port, `docs/agents/local-runs.md` "Ports"; CI's
# service container listens on 5432 on its own runner.)
#
# Point PostgREST at the same database as the `authenticator` role (password `postgres`).
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to a throwaway Postgres database}"
root="$(cd "$(dirname "$0")/.." && pwd)"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --quiet "$@"; }

run -f "$root/packages/db/test/supabase-shim.sql"
for migration in "$root"/supabase/migrations/*.sql; do
  run -f "$migration"
done

run <<'SQL'
-- Advance only the fake provider to the Raleigh fixture's delivery window.
create or replace function public.review_clock() returns timestamptz language sql as $$
  select (((now() at time zone 'America/New_York')::date+1)+time '10:00') at time zone 'America/New_York'
$$;
-- Synthetic capability for the disposable PostgREST fixture only.
insert into public.review_stop_config(digest)
values (encode(sha256(convert_to(repeat('s',64),'UTF8')),'hex'));
insert into auth.users (id, email) values
  ('d0000000-0000-4000-8000-000000000004', 'sample-owner@example.test'),
  ('e0000000-0000-4000-8000-000000000005', 'sample-operator@example.test'),
  ('a0000000-0000-4000-8000-000000000001', 'alice@example.com'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@example.com'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@example.com');
notify pgrst, 'reload schema';
SQL

echo "Database ready."
