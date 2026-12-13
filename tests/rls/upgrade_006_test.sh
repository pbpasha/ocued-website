#!/usr/bin/env bash
# Migration 006 upgrade test on a throwaway PostgreSQL cluster (never a real Supabase project).
#
# Simulates the production database as it is now: migrations 001-005 ALREADY applied, with
# data in every table, including Knowledge Base entries, verified project references and
# publication packages (draft and submitted). Then follows docs/DEPLOY_BROWSER.md:
#   preflight (no STOP, says "adds migration 006 only") -> deploy/02 (whole file) -> verify (25 PASS)
#   -> 97 rollback of 006 (refusals, exact restore) -> re-deploy -> 006 security tests
# and checks:
#   * the deploy changes NO existing row in ANY table and NO existing catalogue item; it only
#     ADDS the 006 functions and triggers (and the existing packages keep their status);
#   * running the deploy twice changes nothing more;
#   * deploy/97 removes exactly those objects: catalogue and all data identical to before;
#     unconfirmed or repeated rollback refuses and changes nothing.
set -uo pipefail   # no -e: a failed check is reported as FAIL; setup errors stop explicitly

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-up006.XXXXXX")"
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
run_file() { "${PSQL[@]}" -f "$1" >/dev/null || { echo "  FAIL running $(basename "$1") (setup error above)"; echo "RESULT upgrade_006: stopped"; exit 1; }; }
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

echo "Migration 006 upgrade test (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version'))"

# 1. "Production" as it is: live website schema and rows, 001-005 applied, data everywhere.
run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
run_file "$WORK/sql/baseline_data.sql"
"${PSQL[@]}" -A -t -f "$WORK/sql/deploy/00_backup_snapshot.sql" >/dev/null
for f in "$WORK"/sql/migrations/2026121[2345]_*.sql; do run_file "$f"; done
"${PSQL[@]}" -c "update tests.state set v = 'upgrade 006 (data)' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
run_file "$WORK/sql/rls_tests_003_production.sql"
run_file "$WORK/sql/rls_tests_004_live.sql"
run_file "$WORK/sql/rls_tests_005_knowledge_publication.sql"
# An unapproved draft package, as the live TEST DRAFT would be (it must stay untouched).
"${PSQL[@]}" -c "insert into public.production_publications(project_id, title, journal_name, manuscript) select project_id, 'TEST DRAFT', 'Journal of Glaucoma', 'TEST DRAFT [data needed: results]' from public.production_publications limit 1" >/dev/null || { echo "RESULT upgrade_006: stopped (setup)"; exit 1; }
EMPTY=$("${PSQL[@]}" -A -t -c "select string_agg(t, ', ') from unnest(array['thesis_updates','thesis_messages','payments','quiz_questions','digest_posts','conferences',
         'ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references',
         'production_knowledge','production_publications']) t
         where (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, '')))[1]::text::int = 0")
[ -z "$EMPTY" ]; expect $? "starting point: 001-005 applied and every OcuEd table holds data" "empty: $EMPTY"
[ "$("${PSQL[@]}" -A -t -c "select to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is null")" = t ]; expect $? "starting point: migration 006 not present"
PKG0=$("${PSQL[@]}" -A -t -c "select string_agg(title || ':' || status, ',' order by title) from public.production_publications")
fp before.txt

# 2. Preflight: read-only, no STOP, reports 001-005, says it adds 006 only.
PRE=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/01_preflight_check.sql"); echo "$PRE" | grep -E 'already present|deploy step' | sed 's/^/    preflight: /'
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "preflight changes nothing"
! echo "$PRE" | grep -q '^STOP'; expect $? "preflight shows no STOP"
echo "$PRE" | grep -q 'migration objects already present | 001, 002, 003, 004, 005$'; expect $? "preflight reports 001-005 present, 006 absent"
echo "$PRE" | grep -q 'adds migration 006 only'; expect $? "preflight says the deploy adds migration 006 only"

# 3. Deploy the whole deploy file.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"
fp after.txt
comm -23 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/removed.txt"
comm -13 "$WORK/before.txt" "$WORK/after.txt" > "$WORK/added.txt"
[ ! -s "$WORK/removed.txt" ]; expect $? "deploy changes or removes nothing that existed (every row of every table, every catalogue item: $(wc -l < "$WORK/before.txt") items)" "$(head -5 "$WORK/removed.txt")"
! grep -v -E "$NEW006" "$WORK/added.txt" | grep -q .; expect $? "deploy only adds migration 006 objects" "$(grep -v -E "$NEW006" "$WORK/added.txt" | head -5)"
echo "    added by 006: $(grep -c . "$WORK/added.txt") catalogue items"
grep -E '^(function|trigger) ' "$WORK/added.txt" | sed 's/ md5=[0-9a-f]*//' | cut -c1-140 | sed 's/^/      + /'
[ "$("${PSQL[@]}" -A -t -c "select string_agg(title || ':' || status, ',' order by title) from public.production_publications")" = "$PKG0" ]
expect $? "existing packages keep their status (the TEST DRAFT stays an unapproved draft): $PKG0"
! grep -E '^(grant|colgrant) ' "$WORK/added.txt" | grep -q .; expect $? "006 adds no table or column privilege"
[ "$("${PSQL[@]}" -A -t -c "select count(*) from pg_proc where proname ~ '^($NEW006)' and prosecdef")" = 0 ]; expect $? "006 adds no SECURITY DEFINER function"

# 4. Verify: all PASS.
VER=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql")
N=$(echo "$VER" | grep -c '^PASS' || true); F=$(echo "$VER" | grep -v '^PASS' || true)
[ -z "$F" ] && [ "$N" = 25 ]; expect $? "verify: all 25 checks PASS" "$F"

# 5. Idempotent.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"; fp t.txt
cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "running the deploy file again changes nothing"

# 6. Rollback of 006: refusals, then exact restore.
sed "s/'ocued.rollback006_confirm', 'NO'/'ocued.rollback006_confirm', 'YES'/" "$WORK/sql/deploy/97_rollback_006.sql" > "$WORK/rb6.sql"
[ ${#RUNAS[@]} -eq 0 ] || chown postgres "$WORK/rb6.sql"
if "${PSQL[@]}" -f "$WORK/sql/deploy/97_rollback_006.sql" >/dev/null 2>&1; then bad "unconfirmed 006 rollback refuses"
else fp t.txt; cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "unconfirmed 006 rollback refuses and changes nothing"; fi
RB=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/rb6.sql" | tail -1); echo "    rollback: $RB"
fp t.txt; cmp -s "$WORK/before.txt" "$WORK/t.txt"; expect $? "006 rollback restores the pre-deploy state exactly (catalogue and every row)" "$(diff "$WORK/before.txt" "$WORK/t.txt" | head -5)"
VER0=$("${PSQL[@]}" -A -t -F ' | ' -f "$WORK/sql/deploy/03_verify_deploy.sql" 2>&1); RC=$?
FAILED=$(echo "$VER0" | grep '^FAIL' | sed 's/^FAIL | //' | tr '\n' ';')
[ $RC = 0 ] && [ "$FAILED" = "006: publication approval rules and reference-note rule in force (2 triggers, 7 functions);006: rule functions not callable by visitors; trigger functions not callable from the app;" ]
expect $? "without 006, verify reports FAIL on exactly the two 006 checks" "rc=$RC $FAILED"
if "${PSQL[@]}" -f "$WORK/rb6.sql" >/dev/null 2>&1; then bad "006 rollback refuses when 006 is not applied"
else fp t2.txt; cmp -s "$WORK/t.txt" "$WORK/t2.txt"; expect $? "006 rollback refuses when 006 is not applied, and changes nothing"; fi

# 7. Re-deploy and run the 006 security tests on this upgraded database.
run_file "$WORK/sql/deploy/02_ocued_deploy.sql"; fp t.txt
cmp -s "$WORK/after.txt" "$WORK/t.txt"; expect $? "re-deploy after rollback gives the same result as the first deploy"
"${PSQL[@]}" -c "update tests.state set v = 'upgrade 006' where k = 'suite'; delete from tests.results" >/dev/null
run_file "$WORK/sql/rls_tests_006_publication_rules.sql"
read -r P6 F6 < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
"${PSQL[@]}" -A -t -F ' ' -c "select '    ' || case when ok then 'PASS' else 'FAIL' end, name from tests.results where not ok"
[ "$F6" = 0 ] && [ "$P6" -gt 0 ]; expect $? "006 security tests on the upgraded database with live data: $P6 passed, $F6 failed"

echo "RESULT upgrade_006 (throwaway PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
