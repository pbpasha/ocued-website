#!/usr/bin/env bash
# REAL PostgreSQL RLS tests for OcuEd.
#   Starts a throwaway PostgreSQL cluster (temp dir, Unix socket only, no TCP),
#   loads the Supabase-like stub, applies the migrations, seeds data and runs
#   tests/rls/rls_tests.sql as the real anon / authenticated roles.
#
# Usage:
#   tests/rls/run_rls_tests.sh            # all migrations (must pass: exit 1 on any failure)
#   tests/rls/run_rls_tests.sh --only-001 # migration 001 alone (failures = evidence; exit 0)
#   tests/rls/run_rls_tests.sh --deploy-file # deploy/02_ocued_deploy.sql (the file you run on Supabase),
#                                            # with deploy/01 preflight before and deploy/03 verify after
#
# Requires PostgreSQL 14+ server binaries (initdb, pg_ctl, postgres, psql).
# Set PG_BIN to their directory if they are not on PATH.
# This never connects to Supabase or any existing database.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${1:-all}"

if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-rls.XXXXXX")"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  # initdb refuses to run as root; use the unprivileged postgres account.
  id postgres >/dev/null 2>&1 || { echo "Running as root needs a 'postgres' OS user"; exit 2; }
  chown postgres "$WORK"
  RUNAS=(runuser -u postgres --)
fi
cleanup() { "${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUNAS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres -A trust --no-sync >/dev/null
"${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null

export PGOPTIONS="-c client_min_messages=warning"
PSQL=("${RUNAS[@]}" "$PG_BIN/psql" -h "$WORK" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
run_file() { "${PSQL[@]}" -f "$1" >/dev/null; }
# psql runs as the postgres user: give it readable copies of the SQL files.
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/supabase/migrations" "$WORK/sql/migrations"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"

run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
if [ "$MODE" = "--only-001" ]; then
  SUITE="migration 001 only"
  run_file "$WORK/sql/migrations/20261212_001_command_centre.sql"
elif [ "$MODE" = "--deploy-file" ]; then
  SUITE="deploy file"
  "$ROOT/deploy/build_deploy.sh" "$WORK/fresh_deploy.sql" >/dev/null
  cmp -s "$WORK/fresh_deploy.sql" "$ROOT/deploy/02_ocued_deploy.sql" || { echo "deploy/02_ocued_deploy.sql is out of date: run deploy/build_deploy.sh"; exit 1; }
  # Preflight on the live-like baseline: nothing may say STOP (no admin exists yet in the stub, so that row is ignored).
  PRE=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/01_preflight_check.sql"); echo "$PRE" | sed 's/^/  preflight: /'
  STOPS=$(echo "$PRE" | grep '^STOP' | grep -v 'at least one administrator' || true)
  [ -z "$STOPS" ] || { echo "preflight STOP on the baseline: $STOPS"; exit 1; }
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"   # idempotency
  VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql"); echo "$VER" | sed 's/^/  verify: /'
  FAILS=$(echo "$VER" | grep -v '^PASS' || true)
  [ -z "$FAILS" ] || { echo "verify FAIL after deploy: $FAILS"; exit 1; }
  echo "  deploy file: up to date, preflight without STOP, applied twice, verify all PASS"
else
  SUITE="all migrations"
  for f in "$WORK"/sql/migrations/*.sql; do run_file "$f"; done
  # Idempotency: every migration must apply a second time without error.
  for f in "$WORK"/sql/migrations/*.sql; do run_file "$f"; done
fi
"${PSQL[@]}" -c "update tests.state set v = '$SUITE' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
for f in "$WORK"/sql/rls_tests_*.sql; do [ -e "$f" ] && [ "$MODE" != "--only-001" ] && run_file "$f"; done

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, name || coalesce(' — ' || detail, '') from tests.results order by id"
read -r PASS FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "RESULT rls ($SUITE, real PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
if [ "$MODE" != "--only-001" ] && [ "$FAIL" != "0" ]; then exit 1; fi
