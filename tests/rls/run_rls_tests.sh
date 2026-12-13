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
#   tests/rls/run_rls_tests.sh --thesis-ai-deploy # deploy/thesis_ai/05_* on top of the 001-004 deploy file:
#                                            # preflight, deploy x2, verify, rollback refusals, exact rollback,
#                                            # general-rollback guard, redeploy, then every suite incl. 005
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
elif [ "$MODE" = "--thesis-ai-deploy" ]; then
  SUITE="thesis ai deploy"
  "${PSQL[@]}" -c "update tests.state set v = '$SUITE' where k = 'suite'" >/dev/null
  D="$WORK/sql/deploy"
  # Records a deploy-workflow check in tests.results (counted in the RESULT line).
  rec() { printf "select tests.check(:'n', :'ok'::boolean, nullif(:'d', ''));\n" | "${PSQL[@]}" -v n="deploy 005: $1" -v ok="$2" -v d="${3:-}" >/dev/null; }
  is() { if "$@" >/dev/null 2>&1; then echo true; else echo false; fi; }
  fpa() { "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint_all.sql"; }
  # Runs a file that must FAIL with a given message; prints true/false.
  refuses() { local out; if out=$("${PSQL[@]}" -f "$1" 2>&1); then echo false; else echo "$out" | grep -q -- "$2" && echo true || echo false; fi; }
  # Status rows of a preflight/verify file; an SQL error becomes a non-PASS line instead of ending the run.
  status_rows() { "${PSQL[@]}" -A -t -F ' | ' -f "$1" 2>&1 || echo "ERROR running $(basename "$1")"; }
  no_fail() { ! echo "$1" | grep -qv '^PASS'; }

  # 1. Bundles: the approved 001-004 bundle is byte-identical; 05_deploy.sql is current and equals migration 005.
  "$ROOT/deploy/build_deploy.sh" "$WORK/fresh_deploy.sql" >/dev/null
  rec "02_ocued_deploy.sql is byte-identical to its build from 001-004" "$(is cmp -s "$WORK/fresh_deploy.sql" "$ROOT/deploy/02_ocued_deploy.sql")"
  rec "02_ocued_deploy.sql contains nothing of migration 005" "$(is bash -c "! grep -q 'tai_' '$ROOT/deploy/02_ocued_deploy.sql'")"
  "$ROOT/deploy/thesis_ai/build_05_deploy.sh" "$WORK/fresh_05.sql" >/dev/null
  rec "05_deploy.sql is up to date (deploy/thesis_ai/build_05_deploy.sh)" "$(is cmp -s "$WORK/fresh_05.sql" "$ROOT/deploy/thesis_ai/05_deploy.sql")"
  rec "05_deploy.sql contains migration 005 unchanged" \
    "$(is bash -c "tail -n +8 '$ROOT/deploy/thesis_ai/05_deploy.sql' | cmp -s - '$ROOT/supabase/migrations/20261215_005_thesis_ai_foundation.sql'")"

  # 2. Live-like project: existing data, snapshot, 001-004 deploy file.
  run_file "$WORK/sql/baseline_data.sql"
  "${PSQL[@]}" -A -t -f "$D/00_backup_snapshot.sql" >/dev/null
  fpa > "$WORK/fp_pre02.txt"
  run_file "$D/02_ocued_deploy.sql"
  VER03=$(status_rows "$D/03_verify_deploy.sql")
  rec "03_verify_deploy.sql all PASS before 005" "$(is no_fail "$VER03")"
  fpa > "$WORK/fp_pre05.txt"
  cp "$D/thesis_ai/05_rollback.sql" "$WORK/05_rollback_yes.sql"
  sed -i "s/'ocued.tai_rollback_confirm', 'NO'/'ocued.tai_rollback_confirm', 'YES'/" "$WORK/05_rollback_yes.sql"
  cp "$D/99_rollback.sql" "$WORK/99_rollback_yes.sql"
  sed -i "s/'ocued.rollback_confirm', 'NO'/'ocued.rollback_confirm', 'YES'/" "$WORK/99_rollback_yes.sql"
  [ ${#RUNAS[@]} -eq 0 ] || chown postgres "$WORK/05_rollback_yes.sql" "$WORK/99_rollback_yes.sql"
  rec "confirmation lines were found and switched to YES in the test copies" \
    "$(is bash -c "grep -q \"'ocued.tai_rollback_confirm', 'YES'\" '$WORK/05_rollback_yes.sql' && grep -q \"'ocued.rollback_confirm', 'YES'\" '$WORK/99_rollback_yes.sql'")"

  # 3. Preflight before 005 (no admin exists yet in the stub baseline, so that STOP row is ignored here).
  PRE=$(status_rows "$D/thesis_ai/05_preflight.sql"); echo "$PRE" | sed 's/^/  05 preflight: /'
  rec "05_preflight: no STOP on a live-like 001-004 project" "$(is bash -c "! echo \"\$1\" | grep '^STOP' | grep -qv 'at least one administrator'" _ "$PRE")"
  rec "05_preflight: reports migration 005 not applied yet" "$(is bash -c "echo \"\$1\" | grep -q '^INFO | migration 005 status | not applied yet'" _ "$PRE")"
  rec "05_preflight changed nothing" "$(is bash -c "diff -q '$WORK/fp_pre05.txt' <(\"\$@\") >/dev/null" _ "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint_all.sql")"
  rec "05_rollback without 005 present: reports nothing to roll back and changes nothing" \
    "$(is bash -c "\"\$@\" -f '$WORK/05_rollback_yes.sql' >/dev/null 2>&1" _ "${PSQL[@]}")"
  rec "  ... catalogue and data identical afterwards" "$(is bash -c "diff -q '$WORK/fp_pre05.txt' <(\"\$@\") >/dev/null" _ "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint_all.sql")"

  # 4. Deploy 005 twice, verify.
  rec "05_deploy.sql applies" "$(is bash -c "\"\$@\" -f '$D/thesis_ai/05_deploy.sql' >/dev/null" _ "${PSQL[@]}")"
  rec "05_deploy.sql applies a second time (idempotent)" "$(is bash -c "\"\$@\" -f '$D/thesis_ai/05_deploy.sql' >/dev/null" _ "${PSQL[@]}")"
  VER=$(status_rows "$D/thesis_ai/05_verify.sql"); echo "$VER" | sed 's/^/  05 verify: /'
  rec "05_verify: every row PASS" "$(is no_fail "$VER")" "$(echo "$VER" | grep -v '^PASS' | tr '\n' ';')"
  rec "05_verify: all 26 checks ran" "$(is test "$(echo "$VER" | grep -c '^PASS')" = 26)"
  VER03=$(status_rows "$D/03_verify_deploy.sql")
  rec "03_verify_deploy.sql still all PASS after 005" "$(is no_fail "$VER03")" "$(echo "$VER03" | grep -v '^PASS' | tr '\n' ';')"
  PRE=$(status_rows "$D/thesis_ai/05_preflight.sql")
  rec "05_preflight after 005: no STOP, reports already applied" \
    "$(is bash -c "! echo \"\$1\" | grep '^STOP' | grep -qv 'at least one administrator' && echo \"\$1\" | grep -q 'already applied'" _ "$PRE")"
  fpa > "$WORK/fp_with05.txt"
  rec "005 changed no pre-existing catalogue item or row" "$(is diff -q <(grep -v 'tai_' "$WORK/fp_pre05.txt") <(grep -v 'tai_' "$WORK/fp_with05.txt"))"

  # 5. Refusals while 005 is present (nothing may change).
  rec "99_rollback (confirmed) refuses while tai_* objects exist" "$(refuses "$WORK/99_rollback_yes.sql" 'Thesis AI Generator (migration 005')"
  rec "99_rollback (unconfirmed) refuses for the same reason first" "$(refuses "$D/99_rollback.sql" 'Thesis AI Generator (migration 005')"
  rec "05_rollback (unconfirmed) refuses" "$(refuses "$D/thesis_ai/05_rollback.sql" 'Thesis AI rollback: not confirmed')"
  rec "  ... nothing changed by the three refusals" "$(is diff -q "$WORK/fp_with05.txt" <(fpa))"
  "${PSQL[@]}" -c "create function public.tai_probe_only() returns int language sql as 'select 1'" >/dev/null
  rec "99_rollback also refuses when only a stray tai_* function remains" "$(refuses "$WORK/99_rollback_yes.sql" 'Thesis AI Generator (migration 005')"
  "${PSQL[@]}" -c "drop function public.tai_probe_only()" >/dev/null

  # 6. Exact rollback of 005 (no Thesis AI data yet), then the full chain back to before 001-004.
  rec "05_rollback (confirmed, no Thesis AI data) succeeds" "$(is bash -c "\"\$@\" -f '$WORK/05_rollback_yes.sql' >/dev/null" _ "${PSQL[@]}")"
  rec "  ... catalogue and data are exactly as before 005 (every item)" "$(is diff -q "$WORK/fp_pre05.txt" <(fpa))"
  VER03=$(status_rows "$D/03_verify_deploy.sql")
  rec "  ... 03_verify_deploy.sql all PASS after the 005 rollback" "$(is no_fail "$VER03")"
  rec "99_rollback works again once 005 is rolled back" "$(is bash -c "\"\$@\" -f '$WORK/99_rollback_yes.sql' >/dev/null" _ "${PSQL[@]}")"
  rec "  ... catalogue and data exactly as before 001-004" "$(is diff -q <(grep -v '^data ocued_backup' "$WORK/fp_pre02.txt") <(fpa | grep -v '^data ocued_backup'))"

  # 7. Redeploy 001-004 and 005 for the suites below.
  run_file "$D/02_ocued_deploy.sql"
  run_file "$D/thesis_ai/05_deploy.sql"
  VER=$(status_rows "$D/thesis_ai/05_verify.sql")
  rec "redeploy after rollback: 05_verify every row PASS" "$(is no_fail "$VER")"
  echo "  thesis ai deploy: bundles current, preflight, deploy x2, verify, refusals, exact rollback chain, redeploy"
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
if [ "$MODE" = "--deploy-file" ]; then
  # With OcuEd data present (the seed), the rollback must refuse and change nothing.
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" > "$WORK/fp_seeded.txt"
  if "${PSQL[@]}" -f "$WORK/sql/deploy/99_rollback.sql" >/dev/null 2>&1; then echo "rollback ran with OcuEd data present (must refuse)"; exit 1; fi
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql" | diff "$WORK/fp_seeded.txt" - >/dev/null || { echo "refused rollback changed something"; exit 1; }
  echo "  rollback refusals: unconfirmed, no snapshot, OcuEd data present (nothing changed)"
fi
if [ "$MODE" = "--thesis-ai-deploy" ]; then
  # The suites above created Thesis AI data (templates, theses, versions, reviews).
  fpa > "$WORK/fp_tai_data.txt"
  rec "05_rollback (confirmed) refuses while Thesis AI data exists" "$(refuses "$WORK/05_rollback_yes.sql" 'Thesis AI data exists')"
  rec "99_rollback (confirmed) refuses while Thesis AI data exists" "$(refuses "$WORK/99_rollback_yes.sql" 'Thesis AI Generator (migration 005')"
  rec "  ... nothing changed by either refusal (catalogue and every row)" "$(is diff -q "$WORK/fp_tai_data.txt" <(fpa))"
  VER=$(status_rows "$D/thesis_ai/05_verify.sql")
  rec "05_verify every row PASS after real use" "$(is no_fail "$VER")" "$(echo "$VER" | grep -v '^PASS' | tr '\n' ';')"
  VER03=$(status_rows "$D/03_verify_deploy.sql")
  rec "03_verify_deploy.sql all PASS after real use" "$(is no_fail "$VER03")"
  PRE=$(status_rows "$D/thesis_ai/05_preflight.sql")
  rec "05_preflight on a project with Thesis AI data: no STOP" "$(is bash -c "! echo \"\$1\" | grep -q '^STOP'" _ "$PRE")" "$(echo "$PRE" | grep -E '^(STOP|WARN)' | tr '\n' ';')"
  echo "  thesis ai rollback refusals with data: 05 rollback, 99 rollback (nothing changed)"
fi

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, name || coalesce(' — ' || detail, '') from tests.results order by id"
read -r PASS FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "RESULT rls ($SUITE, real PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
if [ "$MODE" != "--only-001" ] && [ "$FAIL" != "0" ]; then exit 1; fi
