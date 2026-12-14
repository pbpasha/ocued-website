#!/usr/bin/env bash
# ORIE deploy-module test on a throwaway PostgreSQL cluster (never a real Supabase project).
#
# Simulates production as it is: live website schema and rows, the core deploy (001-006) applied, data in
# every core table. Then follows docs/orie/DEPLOY_ORIE.md:
#   build check -> preflight (no STOP, read-only) -> deploy/orie/02 -> verify (20 PASS) -> re-run (no change)
#   -> core rollbacks refuse while ORIE is installed -> ORIE rollback refusals -> exact restore
#   -> ORIE with data: rollback refuses; archive mode keeps every row in orie_archive_* and restores the rest
# and checks that the ORIE deploy changes no existing row or catalogue item and only adds ORIE objects.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-oriedeploy.XXXXXX")"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "Running as root needs a 'postgres' OS user"; exit 2; }
  chown postgres "$WORK"; RUNAS=(runuser -u postgres --)
fi
cleanup() { "${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
"${RUNAS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres -A trust --no-sync >/dev/null || exit 2
"${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null || exit 2
export PGOPTIONS="-c client_min_messages=warning"
PSQL=("${RUNAS[@]}" "$PG_BIN/psql" -h "$WORK" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
run_file() { "${PSQL[@]}" -f "$1" >/dev/null || { echo "  FAIL running $(basename "$1") (setup error above)"; echo "RESULT orie_deploy: stopped"; exit 1; }; }
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/supabase/migrations" "$WORK/sql/migrations"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"; cp -r "$ROOT/tests/orie" "$WORK/sql/orie"
yes_file() { sed -e "s/'$2', 'NO'/'$2', 'YES'/" "$1" > "$3"; [ ${#RUNAS[@]} -eq 0 ] || chown postgres "$3"; }
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"

PASS=0; FAIL=0
ok()   { echo "  PASS $1"; PASS=$((PASS + 1)); }
bad()  { echo "  FAIL $1"; FAIL=$((FAIL + 1)); }
expect() { if [ "$1" = 0 ]; then ok "$2"; else bad "$2${3:+ — $3}"; fi; }
fingerprint() {
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql"
  "${PSQL[@]}" -A -t -c "select 'index ' || indexrelid::regclass::text || ' ' || pg_get_indexdef(indexrelid)
                         from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace"
  "${PSQL[@]}" -A -t -c "select 'schema ' || nspname from pg_namespace where nspname not like 'pg\_%' and nspname <> 'information_schema'"
  local q
  q=$("${PSQL[@]}" -A -t -c "select string_agg(format('select %L || '' '' || count(*) || '' '' || md5(coalesce(string_agg(t::text, ''|'' order by t::text), '''')) from public.%I t',
                              'rows ' || relname, relname), ' union all ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'")
  "${PSQL[@]}" -A -t -c "$q"
}
fp() { fingerprint | sort > "$WORK/$1"; }
source_fingerprint() {
  "${PSQL[@]}" -A -t -c "select md5(coalesce(string_agg((to_jsonb(s) - 'id' - 'created_at' - 'updated_at')::text, '|' order by short_code), '')) from public.orie_conference_sources s"
}
ORIE_RE='orie_'

echo "ORIE deploy-module test (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version'))"

# 0. The committed deploy file is the build of the ORIE migrations; the core deploy contains no ORIE.
"$ROOT/deploy/orie/build_orie_deploy.sh" "$WORK/fresh.sql" >/dev/null
if cmp -s "$WORK/fresh.sql" "$ROOT/deploy/orie/02_orie_deploy.sql"; then
  expect 0 "deploy/orie/02_orie_deploy.sql is up to date (rebuild is identical)"
else
  diff -u "$ROOT/deploy/orie/02_orie_deploy.sql" "$WORK/fresh.sql" | head -40 || true
  expect 1 "deploy/orie/02_orie_deploy.sql is up to date (rebuild is identical)"
fi
! grep -q 'orie_' "$ROOT/deploy/02_ocued_deploy.sql"; expect $? "the core deploy file contains no ORIE object"

# 1. Production as it is: core deploy applied, data in every core table.
run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
run_file "$WORK/sql/baseline_data.sql"
"${PSQL[@]}" -A -t -f "$WORK/sql/deploy/00_backup_snapshot.sql" >/dev/null
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (core data)' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
for f in "$WORK"/sql/rls_tests.sql "$WORK"/sql/rls_tests_*.sql; do run_file "$f"; done
read -r CP CF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$CF" = 0 ]; expect $? "starting point: core deploy with data, core suites green ($CP passed)"
fp before.txt

# 2. Preflight: read-only, no STOP.
PRE=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/orie/01_orie_preflight.sql"); echo "$PRE" | sed 's/^/    preflight: /'
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "preflight changes nothing"
! echo "$PRE" | grep -q '^STOP'; expect $? "preflight shows no STOP on the production-like database"

# 3. Deploy.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"
fp after.txt
SOURCE_BASELINE=$(source_fingerprint)
comm -23 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/removed.txt"
comm -13 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/added.txt"
[ ! -s "$WORK/removed.txt" ]; expect $? "the ORIE deploy changes or removes nothing that existed ($(wc -l < "$WORK/before.txt") items: catalogue and every row)" "$(head -5 "$WORK/removed.txt")"
! grep -v "$ORIE_RE" "$WORK/added.txt" | grep -q .; expect $? "the ORIE deploy only adds ORIE objects ($(wc -l < "$WORK/added.txt") items)" "$(grep -v "$ORIE_RE" "$WORK/added.txt" | head -5)"
grep -E '^trigger ' "$WORK/added.txt" | grep -E 'ON public\.(production_publications|conferences) ' | sed 's/^/      + /' | cut -c1-160
[ "$(grep -E '^trigger ' "$WORK/added.txt" | grep -cE 'ON public\.(production_publications|conferences) ')" = 2 ]; expect $? "on core tables ORIE adds exactly two triggers (publication gate, calendar guard)"
! grep -E '^column ' "$WORK/added.txt" | grep -vE '^column orie_' | grep -q .; expect $? "no column added to any core table"

# 4. Verify.
VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/orie/03_orie_verify.sql")
N=$(echo "$VER" | grep -c '^PASS' || true); F=$(echo "$VER" | grep -v '^PASS' || true)
[ -z "$F" ] && [ "$N" = 20 ]; expect $? "verify: all 20 checks PASS" "$F"
VERC=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql"); FC=$(echo "$VERC" | grep -v '^PASS' || true)
[ -z "$FC" ]; expect $? "the core verify still passes with ORIE installed" "$FC"

# 5. Idempotent.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "running the ORIE deploy again changes nothing"

# 6. Core rollbacks refuse while ORIE is installed (and change nothing).
for spec in "97_rollback_006.sql ocued.rollback006_confirm" "98_rollback_005.sql ocued.rollback005_confirm" "99_rollback.sql ocued.rollback_confirm"; do
  set -- $spec
  yes_file "$WORK/sql/deploy/$1" "$2" "$WORK/core_$1"
  OUT=$("${PSQL[@]}" -f "$WORK/core_$1" 2>&1); RC=$?
  fp t.txt
  [ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE is installed' && cmp -s "$WORK/after.txt" "$WORK/t.txt"
  expect $? "core rollback $1 (confirmed) refuses while ORIE is installed and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
done

# 7. ORIE rollback: unconfirmed refuses; confirmed restores the pre-ORIE state exactly.
if "${PSQL[@]}" -f "$WORK/sql/deploy/orie/97_orie_rollback.sql" >/dev/null 2>&1; then bad "unconfirmed ORIE rollback refuses"
else fp t.txt; cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "unconfirmed ORIE rollback refuses and changes nothing"; fi
yes_file "$WORK/sql/deploy/orie/97_orie_rollback.sql" ocued.orie_rollback_confirm "$WORK/rb.sql"
grep -q "'ocued.orie_rollback_archive', 'NO'" "$WORK/rb.sql"; expect $? "the archive option stays off unless set separately"
! grep -rqiE 'service_role|SERVICE_ROLE_KEY|sb_secret_' "$ROOT/deploy/orie/edge-functions" "$ROOT/supabase/functions/orie-literature" "$ROOT/supabase/functions/orie-conference-scan" "$ROOT/supabase/functions/orie-conference-scheduler" "$ROOT/supabase/functions/_shared/orie" "$ROOT/assets/js/orie.js"
expect $? "no ORIE Edge Function or browser asset reads a service-role or secret key"
grep -q 'ORIE_SCHEDULER_HMAC_SECRET' "$ROOT/supabase/functions/orie-conference-scheduler/handler.ts" && grep -q 'x-orie-signature' "$ROOT/supabase/functions/orie-conference-scheduler/handler.ts"
expect $? "scheduler verifies HMAC and never receives the raw secret in a header"
grep -q 'orie-conference-scheduler' "$ROOT/deploy/orie/build_orie_edge_functions.sh"
expect $? "Edge Function bundle builder includes the scheduled scanner"
SCHED_SETUP="$ROOT/deploy/orie/04_orie_scheduler_setup.sql"
[ "$(grep -Fc 'do $preflight$' "$SCHED_SETUP")" = 1 ] && [ "$(grep -c '^begin;$' "$SCHED_SETUP")" = 1 ] && [ "$(grep -c '^commit;$' "$SCHED_SETUP")" = 1 ] && [ "$(grep -Fc 'cron.schedule(' "$SCHED_SETUP")" = 1 ] && grep -Fq "to_regnamespace('net')" "$SCHED_SETUP" && grep -Fq "coalesce(v_url, '') !~ '^https://[a-z0-9]{20}\\.supabase\\.co$'" "$SCHED_SETUP"
expect $? "scheduler setup validates Vault, exact project URL and pg_net before atomic Cron changes"
! grep -v '^ *--' "$ROOT/deploy/orie/97_orie_rollback.sql" | grep -qi 'cascade'
expect $? "the ORIE rollback never uses CASCADE"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" 2>&1 | tail -2); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "ORIE rollback restores the pre-ORIE state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "ORIE rollback refuses when ORIE is not installed"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "ORIE rollback refuses when ORIE is not installed, and changes nothing"; fi

# 8. Re-deploy, then use ORIE (data in every part), and check the rollback refusals and archive mode.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
SOURCE_REDEPLOY=$(source_fingerprint)
diff "$WORK/after.txt" "$WORK/t.txt" | grep '^[<>]' | grep -v '^[<>] rows orie_providers ' | grep -v '^[<>] rows orie_conference_sources ' > "$WORK/redeploy.diff"
[ ! -s "$WORK/redeploy.diff" ] && [ "$SOURCE_BASELINE" = "$SOURCE_REDEPLOY" ]; expect $? "re-deploy restores the same logical catalogue (generated source IDs/timestamps and provider timestamps normalized)" "$(head -4 "$WORK/redeploy.diff")"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (orie in use)' where k = 'suite'; delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do run_file "$f"; done
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$OF" = 0 ] && [ "$OP" -gt 100 ]; expect $? "ORIE security and workflow suites pass on the deployed module ($OP passed, $OF failed)"
"${PSQL[@]}" -A -t -F ' ' -c "select '    FAIL', name from tests.results where not ok"
fp used.txt
OUT=$("${PSQL[@]}" -f "$WORK/rb.sql" 2>&1); RC=$?
fp t.txt
[ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE holds data' && cmp -s "$WORK/used.txt" "$WORK/t.txt"
expect $? "with ORIE data, the rollback refuses and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "create view public.ocued_report_probe as select count(*) from public.orie_references" >/dev/null
yes_file "$WORK/rb.sql" ocued.orie_rollback_archive "$WORK/rb_archive.sql"
OUT=$("${PSQL[@]}" -f "$WORK/rb_archive.sql" 2>&1); RC=$?
[ $RC != 0 ] && echo "$OUT" | grep -q 'depend on ORIE'; expect $? "a foreign view on an ORIE table blocks the rollback (dependency check)" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "drop view public.ocued_report_probe" >/dev/null
CORE_ROWS() { "${PSQL[@]}" -A -t -c "select string_agg(x, ',') from (select count(*)::text x from public.conferences union all select count(*)::text from public.production_references
                                       union all select count(*)::text from public.production_publications union all select md5(string_agg(to_jsonb(c)::text, '|' order by c.id)) from public.conferences c) s"; }
CR0=$(CORE_ROWS)
ORIE_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'orie\_%'")
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb_archive.sql" 2>&1 | tail -1); echo "    rollback (archive): $RB"
SCHEMA=$("${PSQL[@]}" -A -t -c "select nspname from pg_namespace where nspname like 'orie_archive_%'")
[ -n "$SCHEMA" ]; expect $? "archive mode: ORIE data copied into schema $SCHEMA"
ARCH_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', '$SCHEMA', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = '$SCHEMA'::regnamespace and relkind = 'r'")
[ "$ORIE_COUNTS" = "$ARCH_COUNTS" ]; expect $? "archive mode: every ORIE table and row is kept (24 tables, row counts identical)" "$ORIE_COUNTS vs $ARCH_COUNTS"
[ -n "$CR0" ] && [ "$(CORE_ROWS)" = "$CR0" ]; expect $? "archive mode: calendar, project references and publication packages unchanged (ORIE-published conferences stay on the calendar)"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'")" = 0 ] \
  && [ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%'")" = 0 ]
expect $? "archive mode: no ORIE table or function left in public"
"${PSQL[@]}" -A -t -c "select 'PASS' where has_schema_privilege('authenticated', '$SCHEMA', 'usage')" | grep -q PASS
[ $? != 0 ]; expect $? "the archive schema is not reachable from the app"
# Manual calendar still works exactly as before without ORIE.
"${PSQL[@]}" -c "select tests.login(tests.id('a1')); insert into public.conferences(name, start_date, published) values ('After ORIE', current_date + 9, true); update public.conferences set published = false where name = 'After ORIE'; delete from public.conferences where name = 'After ORIE';" >/dev/null 2>&1
expect $? "after removal, the manual conference workflow works as before"

echo "RESULT orie_deploy (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
 "$SCHED_SETUP")" = 1 ] \
  && [ "$(grep -c '^begin;
! grep -v '^ *--' "$ROOT/deploy/orie/97_orie_rollback.sql" | grep -qi 'cascade'
expect $? "the ORIE rollback never uses CASCADE"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" 2>&1 | tail -2); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "ORIE rollback restores the pre-ORIE state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "ORIE rollback refuses when ORIE is not installed"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "ORIE rollback refuses when ORIE is not installed, and changes nothing"; fi

# 8. Re-deploy, then use ORIE (data in every part), and check the rollback refusals and archive mode.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
SOURCE_REDEPLOY=$(source_fingerprint)
diff "$WORK/after.txt" "$WORK/t.txt" | grep '^[<>]' | grep -v '^[<>] rows orie_providers ' | grep -v '^[<>] rows orie_conference_sources ' > "$WORK/redeploy.diff"
[ ! -s "$WORK/redeploy.diff" ] && [ "$SOURCE_BASELINE" = "$SOURCE_REDEPLOY" ]; expect $? "re-deploy restores the same logical catalogue (generated source IDs/timestamps and provider timestamps normalized)" "$(head -4 "$WORK/redeploy.diff")"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (orie in use)' where k = 'suite'; delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do run_file "$f"; done
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$OF" = 0 ] && [ "$OP" -gt 100 ]; expect $? "ORIE security and workflow suites pass on the deployed module ($OP passed, $OF failed)"
"${PSQL[@]}" -A -t -F ' ' -c "select '    FAIL', name from tests.results where not ok"
fp used.txt
OUT=$("${PSQL[@]}" -f "$WORK/rb.sql" 2>&1); RC=$?
fp t.txt
[ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE holds data' && cmp -s "$WORK/used.txt" "$WORK/t.txt"
expect $? "with ORIE data, the rollback refuses and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "create view public.ocued_report_probe as select count(*) from public.orie_references" >/dev/null
yes_file "$WORK/rb.sql" ocued.orie_rollback_archive "$WORK/rb_archive.sql"
OUT=$("${PSQL[@]}" -f "$WORK/rb_archive.sql" 2>&1); RC=$?
[ $RC != 0 ] && echo "$OUT" | grep -q 'depend on ORIE'; expect $? "a foreign view on an ORIE table blocks the rollback (dependency check)" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "drop view public.ocued_report_probe" >/dev/null
CORE_ROWS() { "${PSQL[@]}" -A -t -c "select string_agg(x, ',') from (select count(*)::text x from public.conferences union all select count(*)::text from public.production_references
                                       union all select count(*)::text from public.production_publications union all select md5(string_agg(to_jsonb(c)::text, '|' order by c.id)) from public.conferences c) s"; }
CR0=$(CORE_ROWS)
ORIE_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'orie\_%'")
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb_archive.sql" 2>&1 | tail -1); echo "    rollback (archive): $RB"
SCHEMA=$("${PSQL[@]}" -A -t -c "select nspname from pg_namespace where nspname like 'orie_archive_%'")
[ -n "$SCHEMA" ]; expect $? "archive mode: ORIE data copied into schema $SCHEMA"
ARCH_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', '$SCHEMA', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = '$SCHEMA'::regnamespace and relkind = 'r'")
[ "$ORIE_COUNTS" = "$ARCH_COUNTS" ]; expect $? "archive mode: every ORIE table and row is kept (24 tables, row counts identical)" "$ORIE_COUNTS vs $ARCH_COUNTS"
[ -n "$CR0" ] && [ "$(CORE_ROWS)" = "$CR0" ]; expect $? "archive mode: calendar, project references and publication packages unchanged (ORIE-published conferences stay on the calendar)"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'")" = 0 ] \
  && [ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%'")" = 0 ]
expect $? "archive mode: no ORIE table or function left in public"
"${PSQL[@]}" -A -t -c "select 'PASS' where has_schema_privilege('authenticated', '$SCHEMA', 'usage')" | grep -q PASS
[ $? != 0 ]; expect $? "the archive schema is not reachable from the app"
# Manual calendar still works exactly as before without ORIE.
"${PSQL[@]}" -c "select tests.login(tests.id('a1')); insert into public.conferences(name, start_date, published) values ('After ORIE', current_date + 9, true); update public.conferences set published = false where name = 'After ORIE'; delete from public.conferences where name = 'After ORIE';" >/dev/null 2>&1
expect $? "after removal, the manual conference workflow works as before"

echo "RESULT orie_deploy (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
 "$SCHED_SETUP")" = 1 ] \
  && [ "$(grep -c '^commit;
! grep -v '^ *--' "$ROOT/deploy/orie/97_orie_rollback.sql" | grep -qi 'cascade'
expect $? "the ORIE rollback never uses CASCADE"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" 2>&1 | tail -2); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "ORIE rollback restores the pre-ORIE state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "ORIE rollback refuses when ORIE is not installed"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "ORIE rollback refuses when ORIE is not installed, and changes nothing"; fi

# 8. Re-deploy, then use ORIE (data in every part), and check the rollback refusals and archive mode.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
SOURCE_REDEPLOY=$(source_fingerprint)
diff "$WORK/after.txt" "$WORK/t.txt" | grep '^[<>]' | grep -v '^[<>] rows orie_providers ' | grep -v '^[<>] rows orie_conference_sources ' > "$WORK/redeploy.diff"
[ ! -s "$WORK/redeploy.diff" ] && [ "$SOURCE_BASELINE" = "$SOURCE_REDEPLOY" ]; expect $? "re-deploy restores the same logical catalogue (generated source IDs/timestamps and provider timestamps normalized)" "$(head -4 "$WORK/redeploy.diff")"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (orie in use)' where k = 'suite'; delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do run_file "$f"; done
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$OF" = 0 ] && [ "$OP" -gt 100 ]; expect $? "ORIE security and workflow suites pass on the deployed module ($OP passed, $OF failed)"
"${PSQL[@]}" -A -t -F ' ' -c "select '    FAIL', name from tests.results where not ok"
fp used.txt
OUT=$("${PSQL[@]}" -f "$WORK/rb.sql" 2>&1); RC=$?
fp t.txt
[ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE holds data' && cmp -s "$WORK/used.txt" "$WORK/t.txt"
expect $? "with ORIE data, the rollback refuses and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "create view public.ocued_report_probe as select count(*) from public.orie_references" >/dev/null
yes_file "$WORK/rb.sql" ocued.orie_rollback_archive "$WORK/rb_archive.sql"
OUT=$("${PSQL[@]}" -f "$WORK/rb_archive.sql" 2>&1); RC=$?
[ $RC != 0 ] && echo "$OUT" | grep -q 'depend on ORIE'; expect $? "a foreign view on an ORIE table blocks the rollback (dependency check)" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "drop view public.ocued_report_probe" >/dev/null
CORE_ROWS() { "${PSQL[@]}" -A -t -c "select string_agg(x, ',') from (select count(*)::text x from public.conferences union all select count(*)::text from public.production_references
                                       union all select count(*)::text from public.production_publications union all select md5(string_agg(to_jsonb(c)::text, '|' order by c.id)) from public.conferences c) s"; }
CR0=$(CORE_ROWS)
ORIE_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'orie\_%'")
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb_archive.sql" 2>&1 | tail -1); echo "    rollback (archive): $RB"
SCHEMA=$("${PSQL[@]}" -A -t -c "select nspname from pg_namespace where nspname like 'orie_archive_%'")
[ -n "$SCHEMA" ]; expect $? "archive mode: ORIE data copied into schema $SCHEMA"
ARCH_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', '$SCHEMA', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = '$SCHEMA'::regnamespace and relkind = 'r'")
[ "$ORIE_COUNTS" = "$ARCH_COUNTS" ]; expect $? "archive mode: every ORIE table and row is kept (24 tables, row counts identical)" "$ORIE_COUNTS vs $ARCH_COUNTS"
[ -n "$CR0" ] && [ "$(CORE_ROWS)" = "$CR0" ]; expect $? "archive mode: calendar, project references and publication packages unchanged (ORIE-published conferences stay on the calendar)"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'")" = 0 ] \
  && [ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%'")" = 0 ]
expect $? "archive mode: no ORIE table or function left in public"
"${PSQL[@]}" -A -t -c "select 'PASS' where has_schema_privilege('authenticated', '$SCHEMA', 'usage')" | grep -q PASS
[ $? != 0 ]; expect $? "the archive schema is not reachable from the app"
# Manual calendar still works exactly as before without ORIE.
"${PSQL[@]}" -c "select tests.login(tests.id('a1')); insert into public.conferences(name, start_date, published) values ('After ORIE', current_date + 9, true); update public.conferences set published = false where name = 'After ORIE'; delete from public.conferences where name = 'After ORIE';" >/dev/null 2>&1
expect $? "after removal, the manual conference workflow works as before"

echo "RESULT orie_deploy (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
 "$SCHED_SETUP")" = 1 ] \
  && [ "$(grep -c 'cron.schedule(' "$SCHED_SETUP")" = 1 ] \
  && grep -Fq "to_regnamespace('net')" "$SCHED_SETUP" \
  && grep -Fq "coalesce(v_url, '') !~ '^https://[a-z0-9]{20}\\.supabase\\.co
! grep -v '^ *--' "$ROOT/deploy/orie/97_orie_rollback.sql" | grep -qi 'cascade'
expect $? "the ORIE rollback never uses CASCADE"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" 2>&1 | tail -2); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "ORIE rollback restores the pre-ORIE state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "ORIE rollback refuses when ORIE is not installed"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "ORIE rollback refuses when ORIE is not installed, and changes nothing"; fi

# 8. Re-deploy, then use ORIE (data in every part), and check the rollback refusals and archive mode.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
SOURCE_REDEPLOY=$(source_fingerprint)
diff "$WORK/after.txt" "$WORK/t.txt" | grep '^[<>]' | grep -v '^[<>] rows orie_providers ' | grep -v '^[<>] rows orie_conference_sources ' > "$WORK/redeploy.diff"
[ ! -s "$WORK/redeploy.diff" ] && [ "$SOURCE_BASELINE" = "$SOURCE_REDEPLOY" ]; expect $? "re-deploy restores the same logical catalogue (generated source IDs/timestamps and provider timestamps normalized)" "$(head -4 "$WORK/redeploy.diff")"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (orie in use)' where k = 'suite'; delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do run_file "$f"; done
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$OF" = 0 ] && [ "$OP" -gt 100 ]; expect $? "ORIE security and workflow suites pass on the deployed module ($OP passed, $OF failed)"
"${PSQL[@]}" -A -t -F ' ' -c "select '    FAIL', name from tests.results where not ok"
fp used.txt
OUT=$("${PSQL[@]}" -f "$WORK/rb.sql" 2>&1); RC=$?
fp t.txt
[ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE holds data' && cmp -s "$WORK/used.txt" "$WORK/t.txt"
expect $? "with ORIE data, the rollback refuses and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "create view public.ocued_report_probe as select count(*) from public.orie_references" >/dev/null
yes_file "$WORK/rb.sql" ocued.orie_rollback_archive "$WORK/rb_archive.sql"
OUT=$("${PSQL[@]}" -f "$WORK/rb_archive.sql" 2>&1); RC=$?
[ $RC != 0 ] && echo "$OUT" | grep -q 'depend on ORIE'; expect $? "a foreign view on an ORIE table blocks the rollback (dependency check)" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "drop view public.ocued_report_probe" >/dev/null
CORE_ROWS() { "${PSQL[@]}" -A -t -c "select string_agg(x, ',') from (select count(*)::text x from public.conferences union all select count(*)::text from public.production_references
                                       union all select count(*)::text from public.production_publications union all select md5(string_agg(to_jsonb(c)::text, '|' order by c.id)) from public.conferences c) s"; }
CR0=$(CORE_ROWS)
ORIE_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'orie\_%'")
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb_archive.sql" 2>&1 | tail -1); echo "    rollback (archive): $RB"
SCHEMA=$("${PSQL[@]}" -A -t -c "select nspname from pg_namespace where nspname like 'orie_archive_%'")
[ -n "$SCHEMA" ]; expect $? "archive mode: ORIE data copied into schema $SCHEMA"
ARCH_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', '$SCHEMA', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = '$SCHEMA'::regnamespace and relkind = 'r'")
[ "$ORIE_COUNTS" = "$ARCH_COUNTS" ]; expect $? "archive mode: every ORIE table and row is kept (24 tables, row counts identical)" "$ORIE_COUNTS vs $ARCH_COUNTS"
[ -n "$CR0" ] && [ "$(CORE_ROWS)" = "$CR0" ]; expect $? "archive mode: calendar, project references and publication packages unchanged (ORIE-published conferences stay on the calendar)"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'")" = 0 ] \
  && [ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%'")" = 0 ]
expect $? "archive mode: no ORIE table or function left in public"
"${PSQL[@]}" -A -t -c "select 'PASS' where has_schema_privilege('authenticated', '$SCHEMA', 'usage')" | grep -q PASS
[ $? != 0 ]; expect $? "the archive schema is not reachable from the app"
# Manual calendar still works exactly as before without ORIE.
"${PSQL[@]}" -c "select tests.login(tests.id('a1')); insert into public.conferences(name, start_date, published) values ('After ORIE', current_date + 9, true); update public.conferences set published = false where name = 'After ORIE'; delete from public.conferences where name = 'After ORIE';" >/dev/null 2>&1
expect $? "after removal, the manual conference workflow works as before"

echo "RESULT orie_deploy (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
" "$SCHED_SETUP"
expect $? "scheduler setup validates Vault, exact project URL and pg_net before atomic Cron changes"
! grep -v '^ *--' "$ROOT/deploy/orie/97_orie_rollback.sql" | grep -qi 'cascade'
expect $? "the ORIE rollback never uses CASCADE"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" 2>&1 | tail -2); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "ORIE rollback restores the pre-ORIE state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "ORIE rollback refuses when ORIE is not installed"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "ORIE rollback refuses when ORIE is not installed, and changes nothing"; fi

# 8. Re-deploy, then use ORIE (data in every part), and check the rollback refusals and archive mode.
run_file "$WORK/sql/deploy/orie/02_orie_deploy.sql"; fp t.txt
SOURCE_REDEPLOY=$(source_fingerprint)
diff "$WORK/after.txt" "$WORK/t.txt" | grep '^[<>]' | grep -v '^[<>] rows orie_providers ' | grep -v '^[<>] rows orie_conference_sources ' > "$WORK/redeploy.diff"
[ ! -s "$WORK/redeploy.diff" ] && [ "$SOURCE_BASELINE" = "$SOURCE_REDEPLOY" ]; expect $? "re-deploy restores the same logical catalogue (generated source IDs/timestamps and provider timestamps normalized)" "$(head -4 "$WORK/redeploy.diff")"
"${PSQL[@]}" -c "update tests.state set v = 'orie deploy (orie in use)' where k = 'suite'; delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do run_file "$f"; done
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
[ "$OF" = 0 ] && [ "$OP" -gt 100 ]; expect $? "ORIE security and workflow suites pass on the deployed module ($OP passed, $OF failed)"
"${PSQL[@]}" -A -t -F ' ' -c "select '    FAIL', name from tests.results where not ok"
fp used.txt
OUT=$("${PSQL[@]}" -f "$WORK/rb.sql" 2>&1); RC=$?
fp t.txt
[ $RC != 0 ] && echo "$OUT" | grep -q 'ORIE holds data' && cmp -s "$WORK/used.txt" "$WORK/t.txt"
expect $? "with ORIE data, the rollback refuses and changes nothing" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "create view public.ocued_report_probe as select count(*) from public.orie_references" >/dev/null
yes_file "$WORK/rb.sql" ocued.orie_rollback_archive "$WORK/rb_archive.sql"
OUT=$("${PSQL[@]}" -f "$WORK/rb_archive.sql" 2>&1); RC=$?
[ $RC != 0 ] && echo "$OUT" | grep -q 'depend on ORIE'; expect $? "a foreign view on an ORIE table blocks the rollback (dependency check)" "rc=$RC $(echo "$OUT" | grep -m1 ERROR)"
"${PSQL[@]}" -c "drop view public.ocued_report_probe" >/dev/null
CORE_ROWS() { "${PSQL[@]}" -A -t -c "select string_agg(x, ',') from (select count(*)::text x from public.conferences union all select count(*)::text from public.production_references
                                       union all select count(*)::text from public.production_publications union all select md5(string_agg(to_jsonb(c)::text, '|' order by c.id)) from public.conferences c) s"; }
CR0=$(CORE_ROWS)
ORIE_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'orie\_%'")
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb_archive.sql" 2>&1 | tail -1); echo "    rollback (archive): $RB"
SCHEMA=$("${PSQL[@]}" -A -t -c "select nspname from pg_namespace where nspname like 'orie_archive_%'")
[ -n "$SCHEMA" ]; expect $? "archive mode: ORIE data copied into schema $SCHEMA"
ARCH_COUNTS=$("${PSQL[@]}" -A -t -c "select string_agg(relname || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', '$SCHEMA', relname), false, true, '')))[1]::text, ',' order by relname)
                                     from pg_class where relnamespace = '$SCHEMA'::regnamespace and relkind = 'r'")
[ "$ORIE_COUNTS" = "$ARCH_COUNTS" ]; expect $? "archive mode: every ORIE table and row is kept (24 tables, row counts identical)" "$ORIE_COUNTS vs $ARCH_COUNTS"
[ -n "$CR0" ] && [ "$(CORE_ROWS)" = "$CR0" ]; expect $? "archive mode: calendar, project references and publication packages unchanged (ORIE-published conferences stay on the calendar)"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'")" = 0 ] \
  && [ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%'")" = 0 ]
expect $? "archive mode: no ORIE table or function left in public"
"${PSQL[@]}" -A -t -c "select 'PASS' where has_schema_privilege('authenticated', '$SCHEMA', 'usage')" | grep -q PASS
[ $? != 0 ]; expect $? "the archive schema is not reachable from the app"
# Manual calendar still works exactly as before without ORIE.
"${PSQL[@]}" -c "select tests.login(tests.id('a1')); insert into public.conferences(name, start_date, published) values ('After ORIE', current_date + 9, true); update public.conferences set published = false where name = 'After ORIE'; delete from public.conferences where name = 'After ORIE';" >/dev/null 2>&1
expect $? "after removal, the manual conference workflow works as before"

echo "RESULT orie_deploy (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
