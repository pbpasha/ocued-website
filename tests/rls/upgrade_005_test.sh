#!/usr/bin/env bash
# Migration 005 upgrade test on a throwaway PostgreSQL cluster (never a real Supabase project).
#
# Simulates a production database that ALREADY has migrations 001-004 and live data in every
# table, then follows docs/DEPLOY_BROWSER.md exactly:
#   snapshot (must refuse harmlessly) -> preflight (no STOP) -> deploy/02 (whole file) -> verify (all PASS)
#   -> 005 and 006 security tests -> deploy/97 rollback of 006, then deploy/98 rollback of 005
#      (with data: rows copied to ocued_backup)
# The deploy file now carries 006 as well, so the objects it adds are those of 005 and 006.
# and checks:
#   * the deploy changes NO existing row in ANY table and NO existing catalogue item
#     (columns, RLS flags, grants, column grants, policies, constraints, triggers, functions,
#     indexes); it only ADDS the expected 005 objects;
#   * running the deploy twice changes nothing more;
#   * the 005 rollback removes exactly those objects: the catalogue and all data are then
#     identical to the pre-deploy state; refusals (unconfirmed, not applied) change nothing;
#   * after rollback, re-deploy works again.
# The fresh-install path (none of 001-005 present) is covered by run_rls_tests.sh --deploy-file.
set -uo pipefail   # no -e: a failed check is reported as FAIL; setup errors stop explicitly

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-up005.XXXXXX")"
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
run_file() { "${PSQL[@]}" -f "$1" >/dev/null || { echo "  FAIL running $(basename "$1") (setup error above)"; echo "RESULT upgrade_005: stopped"; exit 1; }; }
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/supabase/migrations" "$WORK/sql/migrations"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"

PASS=0; FAIL=0
ok()   { echo "  PASS $1"; PASS=$((PASS + 1)); }
bad()  { echo "  FAIL $1"; FAIL=$((FAIL + 1)); }
expect() { if [ "$1" = 0 ]; then ok "$2"; else bad "$2${3:+ — $3}"; fi; }

# Everything in the public schema (and auth triggers): catalogue + every row of every table.
fingerprint() {
  "${PSQL[@]}" -A -t -f "$WORK/sql/fingerprint.sql"
  "${PSQL[@]}" -A -t -c "select 'index ' || indexrelid::regclass::text || ' ' || pg_get_indexdef(indexrelid)
                         from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace"
  local q
  q=$("${PSQL[@]}" -A -t -c "select string_agg(format('select %L || '' '' || count(*) || '' '' || md5(coalesce(string_agg(t::text, ''|'' order by t::text), '''')) from public.%I t',
                              'rows ' || relname, relname), ' union all ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'")
  "${PSQL[@]}" -A -t -c "$q"
}
fp() { fingerprint | sort > "$WORK/$1"; }
NEW005='production_knowledge|production_publications|prod_kb_verify|prod_pub_set_status|prod_pub_validate|prod_guard_knowledge|prod_guard_publication'
NEW006='prod_pub_required_stages|prod_pub_checklist_keys|prod_pub_reference_check|prod_pub_rules|prod_pub_approval_rules|prod_reference_note_rule'
NEW="$NEW005|$NEW006"

echo "Migration 005 upgrade test (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version'))"

# 1. A "production" database: live website schema and rows, then 001-004 as already deployed.
run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
run_file "$WORK/sql/baseline_data.sql"
"${PSQL[@]}" -A -t -f "$WORK/sql/deploy/00_backup_snapshot.sql" >/dev/null   # the snapshot a 001-004 deploy would have taken
for f in "$WORK"/sql/migrations/2026121[234]_*.sql; do run_file "$f"; done
# Live data in every OcuEd table: messages, updates, payments, quiz, digest, conferences, production, audit log.
"${PSQL[@]}" -c "update tests.state set v = 'upgrade 005 (data)' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
run_file "$WORK/sql/rls_tests_003_production.sql"
run_file "$WORK/sql/rls_tests_004_live.sql"
EMPTY=$("${PSQL[@]}" -A -t -c "select string_agg(t, ', ') from unnest(array['thesis_updates','thesis_messages','payments','quiz_questions','digest_posts','conferences',
         'ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references']) t
         where (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, '')))[1]::text::int = 0")
[ -z "$EMPTY" ]; expect $? "starting point: 001-004 applied and every OcuEd table holds data" "empty: $EMPTY"
[ "$("${PSQL[@]}" -A -t -c "select to_regclass('public.production_knowledge') is null")" = t ]; expect $? "starting point: migration 005 not present"
fp before.txt

# 2. Step 1 of the guide (snapshot) refuses harmlessly when OcuEd is already deployed.
if "${PSQL[@]}" -f "$WORK/sql/deploy/00_backup_snapshot.sql" >/dev/null 2>&1; then bad "snapshot refuses when 001-004 are already deployed"
else fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "snapshot refuses when 001-004 are already deployed, and changes nothing"; fi

# 3. Preflight: read-only, no STOP, reports 001-004.
PRE=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/01_preflight_check.sql"); echo "$PRE" | sed 's/^/    preflight: /'
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "preflight changes nothing"
! echo "$PRE" | grep -q '^STOP'; expect $? "preflight shows no STOP"
echo "$PRE" | grep -q 'migration objects already present | 001, 002, 003, 004$'; expect $? "preflight reports 001-004 present, 005 absent"

# 4. Deploy the whole deploy file, as in the guide.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
fp after.txt
comm -23 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/removed.txt"
comm -13 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/added.txt"
[ ! -s "$WORK/removed.txt" ]; expect $? "deploy changes or removes nothing that existed (every row of every table, every catalogue item: $(wc -l < "$WORK/before.txt") items)" "$(head -5 "$WORK/removed.txt")"
! grep -v -E "$NEW" "$WORK/added.txt" | grep -q .; expect $? "deploy only adds migration 005 and 006 objects" "$(grep -v -E "$NEW" "$WORK/added.txt" | head -5)"
echo "    added by 005 and 006: $(grep -c . "$WORK/added.txt") catalogue items"
grep -E '^(rls|policy|grant|colgrant|function|trigger|index) ' "$WORK/added.txt" | sed 's/ md5=[0-9a-f]*//' | sed 's/^/      + /'
grep -q '^rls production_knowledge true force=false$' "$WORK/added.txt" && grep -q '^rls production_publications true force=false$' "$WORK/added.txt"
expect $? "both new tables have RLS enabled"
! grep -E '^(grant|colgrant) production_(knowledge|publications)[^ ]* (anon|PUBLIC) ' "$WORK/added.txt" | grep -q .; expect $? "visitors (anon) get no privilege on the new tables"
! grep -E '^grant production_(knowledge|publications) authenticated (DELETE|TRUNCATE|INSERT|UPDATE)$' "$WORK/added.txt" | grep -q .
expect $? "signed-in users get no table-wide write, delete or truncate (column grants only)"

# 5. Verify: all PASS.
VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql")
N=$(echo "$VER" | grep -c '^PASS' || true); F=$(echo "$VER" | grep -v '^PASS' || true)
[ -z "$F" ] && [ "$N" = 25 ]; expect $? "verify: all 25 checks PASS" "$F"

# 6. Idempotent: a second run changes nothing.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"; fp t.txt
cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "running the deploy file again changes nothing"

# 7. Rollback of 006 then 005 with an empty Knowledge Base: refusals first, then exact restore.
sed "s/'ocued.rollback005_confirm', 'NO'/'ocued.rollback005_confirm', 'YES'/" "$WORK/sql/deploy/98_rollback_005.sql" > "$WORK/rb.sql"
sed "s/'ocued.rollback006_confirm', 'NO'/'ocued.rollback006_confirm', 'YES'/" "$WORK/sql/deploy/97_rollback_006.sql" > "$WORK/rb6.sql"
[ ${#RUNAS[@]} -eq 0 ] || chown postgres "$WORK/rb.sql" "$WORK/rb6.sql"
if "${PSQL[@]}" -f "$WORK/sql/deploy/98_rollback_005.sql" >/dev/null 2>&1; then bad "unconfirmed 005 rollback refuses"
else fp t.txt; cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "unconfirmed 005 rollback refuses and changes nothing"; fi
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>"$WORK/rb.err"; then bad "005 rollback refuses while 006 is applied"
else fp t.txt; cmp -s "$WORK/after.txt" "$WORK/t.txt" && grep -q '97_rollback_006.sql first' "$WORK/rb.err"; expect $? "005 rollback refuses while 006 is applied (says: run 97 first), and changes nothing"; fi
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb6.sql" | tail -1); echo "    rollback 006: $RB"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" | tail -1); echo "    rollback 005: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "005 rollback restores the pre-deploy state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
VER0=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql" 2>&1); RC=$?
echo "$VER0" | grep -v '^PASS' | sed 's/^/    verify without 005: /'
FAILED=$(echo "$VER0" | grep '^FAIL' | sed 's/^FAIL | //' | tr '\n' ';')
[ $RC = 0 ] && [ "$FAILED" = "all 14 OcuEd tables exist;005: Knowledge Base and Publication tables are for administrators only (6 policies);005: no deletes; verification and approval only through their functions;005: guard triggers and admin-checked functions present;006: publication approval rules and reference-note rule in force (2 triggers, 7 functions);006: rule functions not callable by visitors; trigger functions not callable from the app;" ]
expect $? "without 005 and 006, verify still runs and reports FAIL on exactly the table count and the 005 / 006 checks" "rc=$RC $FAILED"
if "${PSQL[@]}" -f "$WORK/rb.sql" >/dev/null 2>&1; then bad "005 rollback refuses when 005 is not applied"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "005 rollback refuses when 005 is not applied, and changes nothing"; fi

# 8. Re-deploy, run the 005 and 006 security tests on this upgraded database, then roll back with data.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"; fp t.txt
cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "re-deploy after rollback gives the same result as the first deploy"
"${PSQL[@]}" -c "update tests.state set v = 'upgrade 005' where k = 'suite'; delete from tests.results" >/dev/null
run_file "$WORK/sql/rls_tests_005_knowledge_publication.sql"
run_file "$WORK/sql/rls_tests_006_publication_rules.sql"
read -r P5 F5 < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
"${PSQL[@]}" -A -t -F ' ' -c "select '    ' || case when ok then 'PASS' else 'FAIL' end, name from tests.results where not ok"
[ "$F5" = 0 ] && [ "$P5" -gt 0 ]; expect $? "005 and 006 security tests on the upgraded database with live data: $P5 passed, $F5 failed"
KP=$("${PSQL[@]}" -A -t -c "select (select count(*) from public.production_knowledge) || ' ' || (select count(*) from public.production_publications)")
"${PSQL[@]}" -A -t -c "select md5(string_agg(t::text, '|' order by t.id)) from public.production_knowledge t" > "$WORK/k_md5.txt"
fp withdata.txt
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb6.sql" | tail -1); echo "    rollback 006: $RB"
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb.sql" | tail -1); echo "    rollback 005: $RB"
read -r K P <<< "$KP"
SAVED=$("${PSQL[@]}" -A -t -c "select string_agg(c.relname, ' ' order by c.relname) from pg_class c where c.relnamespace = 'ocued_backup'::regnamespace and c.relname like 'rollback005_%'")
[ "$K" -gt 0 ] && echo "$SAVED" | grep -q 'rollback005_knowledge_'; expect $? "005 rollback with data: $K Knowledge Base row(s) copied to ocued_backup before removal" "$SAVED"
KT=$(echo "$SAVED" | tr ' ' '\n' | grep rollback005_knowledge_)
"${PSQL[@]}" -A -t -c "select md5(string_agg(t::text, '|' order by t.id)) from ocued_backup.$KT t" | cmp -s - "$WORK/k_md5.txt"; expect $? "the saved copy is identical to the removed Knowledge Base rows"
if [ "$P" -gt 0 ]; then echo "$SAVED" | grep -q 'rollback005_publications_'; expect $? "005 rollback with data: $P publication package(s) copied to ocued_backup"; fi
[ "$("${PSQL[@]}" -A -t -c "select has_schema_privilege('anon', 'ocued_backup', 'USAGE') or has_schema_privilege('authenticated', 'ocued_backup', 'USAGE')")" = f ]
expect $? "the saved copies are not reachable by visitors or signed-in users"
fp t.txt
grep -v -E "$NEW" "$WORK/withdata.txt" > "$WORK/a.txt"; cmp -s "$WORK/a.txt" "$WORK/t.txt"
expect $? "005 rollback with data leaves every other table, row and catalogue item unchanged" "$(diff "$WORK/a.txt" "$WORK/t.txt" | head -5)"

echo "RESULT upgrade_005 (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
