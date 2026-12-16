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
  cmp -s "$WORK/fresh_deploy.sql" "$ROOT/deploy/02_ocued_deploy.sql" || { echo "deploy/02_ocued_deploy.sql is out of date: run deploy/build_deploy.sh"; diff -u "$ROOT/deploy/02_ocued_deploy.sql" "$WORK/fresh_deploy.sql" | head -160 || true; exit 1; }
  # Existing-website data on the baseline; it must survive deploy and rollback unchanged.
  run_file "$WORK/sql/baseline_data.sql"
  # Preflight on the live-like baseline: nothing may say STOP (no admin exists yet in the stub, so that row is ignored).
  PRE=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/01_preflight_check.sql"); echo "$PRE" | sed 's/^/  preflight: /'
  STOPS=$(echo "$PRE" | grep '^STOP' | grep -v 'at least one administrator' || true)
  [ -z "$STOPS" ] || { echo "preflight STOP on the baseline: $STOPS"; exit 1; }
  fp() { "${PSQL[@]}" -A -t -f "$WORK/sql/$1"; }
  fp fingerprint.sql > "$WORK/fp_before.txt"; fp data_fingerprint.sql > "$WORK/data_before.txt"
  # Step 0 snapshot, step 2 deploy, then the emergency rollback: the catalogue must be back exactly.
  "${PSQL[@]}" -A -t -f "$WORK/sql/deploy/00_backup_snapshot.sql" | sed 's/^/  snapshot: /'
  sed -i "s/'ocued.rollback_confirm', 'NO'/'ocued.rollback_confirm', 'YES'/" "$WORK/sql/deploy/99_rollback.sql"
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
  fp data_fingerprint.sql > "$WORK/data_deployed.txt"
  diff "$WORK/data_before.txt" "$WORK/data_deployed.txt" || { echo "existing data changed by the deploy"; exit 1; }
  if "${PSQL[@]}" -f "$WORK/sql/deploy/00_backup_snapshot.sql" >/dev/null 2>&1; then echo "snapshot ran after deploy (must refuse)"; exit 1; fi
  # The Master Agent migration seeds one disabled singleton runtime-config row.
  # Preserve the rollback guard: first prove it refuses while that row exists,
  # then remove only the exact safe default from this disposable PostgreSQL cluster
  # so the schema round-trip can test an empty control-plane rollback.
  if [ "$("${PSQL[@]}" -A -t -c "select to_regclass('public.ocued_agent_runtime_config') is not null")" = "t" ]; then
    DEFAULT_CONFIG=$("${PSQL[@]}" -A -t -c "select count(*) from public.ocued_agent_runtime_config where singleton = true and enabled = false and kill_switch = true and max_concurrent_runs = 1 and lease_seconds = 300")
    [ "$DEFAULT_CONFIG" = "1" ] || { echo "unexpected runtime config in disposable rollback fixture; refusing cleanup"; exit 1; }
    if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then
      echo "rollback ran while the Master Agent runtime config row existed (must refuse)"; exit 1
    fi
    echo "  PASS rollback refuses while the disabled Master Agent runtime-config row exists"
    REMOVED=$("${PSQL[@]}" -A -t -c "delete from public.ocued_agent_runtime_config where singleton = true and enabled = false and kill_switch = true and max_concurrent_runs = 1 and lease_seconds = 300 returning 1" | grep -c '^1
  diff "$WORK/fp_before.txt" "$WORK/fp_after.txt" || { echo "rollback did not restore the baseline exactly (diff above)"; exit 1; }
  echo "  rollback round trip: catalogue, permissions, policies, triggers, functions and data identical to the baseline ($(wc -l < "$WORK/fp_before.txt") items)"
  # Refusals: unconfirmed rollback, and rollback with no snapshot.
  cp "$WORK/sql/deploy/99_rollback.sql" "$WORK/rb_noconfirm.sql"; sed -i "s/'ocued.rollback_confirm', 'YES'/'ocued.rollback_confirm', 'NO'/" "$WORK/rb_noconfirm.sql"
  if "${PSQL[@]}" -f "$WORK/rb_noconfirm.sql" >/dev/null 2>&1; then echo "unconfirmed rollback ran (must refuse)"; exit 1; fi
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
  "${PSQL[@]}" -c "alter schema ocued_backup rename to ocued_backup_hidden" >/dev/null
  if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then echo "rollback without snapshot ran (must refuse)"; exit 1; fi
  "${PSQL[@]}" -c "alter schema ocued_backup_hidden rename to ocued_backup" >/dev/null
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"   # idempotency
  fp data_fingerprint.sql > "$WORK/data_deployed.txt"
  diff "$WORK/data_before.txt" "$WORK/data_deployed.txt" || { echo "existing data changed by the re-deploy"; exit 1; }
  # ensure_rls still works after the deploy: a new public table gets RLS automatically.
  RLS_NEW=$("${PSQL[@]}" -A -t -c "create table public.ocued_ensure_rls_probe(id int); select relrowsecurity from pg_class where oid = 'public.ocued_ensure_rls_probe'::regclass; drop table public.ocued_ensure_rls_probe;")
  [ "$RLS_NEW" = "t" ] || { echo "ensure_rls did not enable RLS on a new table after deploy"; exit 1; }
  echo "  ensure_rls: a table created after the deploy got RLS automatically"
  VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql"); echo "$VER" | sed 's/^/  verify: /'
  FAILS=$(echo "$VER" | grep -v '^PASS' || true)
  [ -z "$FAILS" ] || { echo "verify FAIL after deploy: $FAILS"; exit 1; }
  echo "  deploy file: up to date, preflight without STOP, existing data unchanged, rollback exact, applied twice, verify all PASS"
else
  SUITE="all migrations"
  for f in "$WORK"/sql/migrations/*.sql; do case "$f" in *_orie_*) continue;; esac; run_file "$f"; done
  # Idempotency: every migration must apply a second time without error.
  for f in "$WORK"/sql/migrations/*.sql; do case "$f" in *_orie_*) continue;; esac; run_file "$f"; done
fi
"${PSQL[@]}" -c "update tests.state set v = '$SUITE' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
for f in "$WORK"/sql/rls_tests_*.sql; do [ -e "$f" ] && [ "$MODE" != "--only-001" ] && run_file "$f"; done
if [ "$MODE" = "--deploy-file" ]; then
  # With OcuEd data present (the seed), the rollback must refuse and change nothing.
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" > "$WORK/fp_seeded.txt"
  if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then echo "rollback ran with OcuEd data present (must refuse)"; exit 1; fi
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" | diff "$WORK/fp_seeded.txt" - >/dev/null || { echo "refused rollback changed something"; exit 1; }
  echo "  rollback refusals: unconfirmed, no snapshot, OcuEd data present (nothing changed)"
fi

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, name || coalesce(' — ' || detail, '') from tests.results order by id"
read -r PASS FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "RESULT rls ($SUITE, real PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
if [ "$MODE" != "--only-001" ] && [ "$FAIL" != "0" ]; then exit 1; fi
 || true)
    [ "$REMOVED" = "1" ] || { echo "could not remove exactly the default runtime-config row from disposable test database"; exit 1; }
  fi
  "${PSQL[@]}" -A -t -f "$WORK/sql/deploy/99_rollback.sql" | sed 's/^/  rollback: /'
  fp fingerprint.sql > "$WORK/fp_after.txt"
  diff "$WORK/fp_before.txt" "$WORK/fp_after.txt" || { echo "rollback did not restore the baseline exactly (diff above)"; exit 1; }
  echo "  rollback round trip: catalogue, permissions, policies, triggers, functions and data identical to the baseline ($(wc -l < "$WORK/fp_before.txt") items)"
  # Refusals: unconfirmed rollback, and rollback with no snapshot.
  cp "$WORK/sql/deploy/99_rollback.sql" "$WORK/rb_noconfirm.sql"; sed -i "s/'ocued.rollback_confirm', 'YES'/'ocued.rollback_confirm', 'NO'/" "$WORK/rb_noconfirm.sql"
  if "${PSQL[@]}" -f "$WORK/rb_noconfirm.sql" >/dev/null 2>&1; then echo "unconfirmed rollback ran (must refuse)"; exit 1; fi
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
  "${PSQL[@]}" -c "alter schema ocued_backup rename to ocued_backup_hidden" >/dev/null
  if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then echo "rollback without snapshot ran (must refuse)"; exit 1; fi
  "${PSQL[@]}" -c "alter schema ocued_backup_hidden rename to ocued_backup" >/dev/null
  run_file "$WORK/sql/deploy/02_ocued_deploy.sql"   # idempotency
  fp data_fingerprint.sql > "$WORK/data_deployed.txt"
  diff "$WORK/data_before.txt" "$WORK/data_deployed.txt" || { echo "existing data changed by the re-deploy"; exit 1; }
  # ensure_rls still works after the deploy: a new public table gets RLS automatically.
  RLS_NEW=$("${PSQL[@]}" -A -t -c "create table public.ocued_ensure_rls_probe(id int); select relrowsecurity from pg_class where oid = 'public.ocued_ensure_rls_probe'::regclass; drop table public.ocued_ensure_rls_probe;")
  [ "$RLS_NEW" = "t" ] || { echo "ensure_rls did not enable RLS on a new table after deploy"; exit 1; }
  echo "  ensure_rls: a table created after the deploy got RLS automatically"
  VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql"); echo "$VER" | sed 's/^/  verify: /'
  FAILS=$(echo "$VER" | grep -v '^PASS' || true)
  [ -z "$FAILS" ] || { echo "verify FAIL after deploy: $FAILS"; exit 1; }
  echo "  deploy file: up to date, preflight without STOP, existing data unchanged, rollback exact, applied twice, verify all PASS"
else
  SUITE="all migrations"
  for f in "$WORK"/sql/migrations/*.sql; do case "$f" in *_orie_*) continue;; esac; run_file "$f"; done
  # Idempotency: every migration must apply a second time without error.
  for f in "$WORK"/sql/migrations/*.sql; do case "$f" in *_orie_*) continue;; esac; run_file "$f"; done
fi
"${PSQL[@]}" -c "update tests.state set v = '$SUITE' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
for f in "$WORK"/sql/rls_tests_*.sql; do [ -e "$f" ] && [ "$MODE" != "--only-001" ] && run_file "$f"; done
if [ "$MODE" = "--deploy-file" ]; then
  # With OcuEd data present (the seed), the rollback must refuse and change nothing.
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" > "$WORK/fp_seeded.txt"
  if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then echo "rollback ran with OcuEd data present (must refuse)"; exit 1; fi
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" | diff "$WORK/fp_seeded.txt" - >/dev/null || { echo "refused rollback changed something"; exit 1; }
  echo "  rollback refusals: unconfirmed, no snapshot, OcuEd data present (nothing changed)"
fi

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, name || coalesce(' — ' || detail, '') from tests.results order by id"
read -r PASS FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "RESULT rls ($SUITE, real PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
if [ "$MODE" != "--only-001" ] && [ "$FAIL" != "0" ]; then exit 1; fi
