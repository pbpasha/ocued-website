#!/usr/bin/env bash
# Tests for the module-aware deploy kit (deploy/manifest.txt, deploy/build_deploy.sh,
# deploy/templates/module_rollback.sql and the module guard in deploy/99_rollback.sql).
#
#   A. Core files preserved byte-for-byte (hashes of main c5ddce8); the 99 guard is insertion-only.
#   B. Builder: core bundle identical, application order, and every refusal rule.
#   C. Real PostgreSQL (throwaway cluster, Unix socket only, never Supabase), with four TEST
#      FIXTURE modules (tests/deploy/fixtures): deploy orders, idempotency, core rollback
#      refused while any module is installed, module rollbacks (dependencies, data, confirmation,
#      not installed), and a full unwind back to the exact pre-deploy catalogue and data.
#      Optional: the real Thesis AI migration 005, read (never changed) from
#      origin/feature/thesis-ai-generator if that ref exists.
#
# Requires PostgreSQL 14+ server binaries (set PG_BIN if not on PATH).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
BUILD="$ROOT/deploy/build_deploy.sh"
PASSES=0; FAILS=0
ok()  { PASSES=$((PASSES + 1)); echo "  PASS $1"; }
bad() { FAILS=$((FAILS + 1)); echo "  FAIL $1${2:+ — $2}"; }
sha() { sha256sum "$1" | cut -d' ' -f1; }

# Hashes of the core deploy files on main (c5ddce8), before the module kit.
H00=f24addfed10609c0ea5ca01e03bfbae1a5568868e3e159ad2f8d8dffec1f7dd3
H01=2b4e1f8a213b971f6969399b730ce564799987deafeaff5af39c828247f38d34
H02=631a366de1433c02cd501860ce37209ec1fa9d75a4f36643ecf44ad1061e6987
H03=6adc428b98f80210450d082feea321b0188433eb8ab5af1f5fef8de9039fb4d1
H99=cd62d0066c6691b5b44bdf528cc87b30442739104d03224443f509f2c38fdd1f

if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }
WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-deploykit.XXXXXX")"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "Running as root needs a 'postgres' OS user"; exit 2; }
  RUNAS=(runuser -u postgres --)
fi
cleanup() { "${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

# =====================================================================
echo "A. core deploy files preserved"
[ "$(sha "$ROOT/deploy/00_backup_snapshot.sql")" = "$H00" ] && ok "00_backup_snapshot.sql byte-for-byte unchanged" || bad "00_backup_snapshot.sql changed"
[ "$(sha "$ROOT/deploy/01_preflight_check.sql")" = "$H01" ] && ok "01_preflight_check.sql byte-for-byte unchanged" || bad "01_preflight_check.sql changed"
[ "$(sha "$ROOT/deploy/02_ocued_deploy.sql")" = "$H02" ] && ok "02_ocued_deploy.sql byte-for-byte unchanged" || bad "02_ocued_deploy.sql changed"
[ "$(sha "$ROOT/deploy/03_verify_deploy.sql")" = "$H03" ] && ok "03_verify_deploy.sql byte-for-byte unchanged" || bad "03_verify_deploy.sql changed"
awk 'skip && /^$/ && ended { skip = 0; ended = 0; next }
     /^  -- >>> module guard/ { skip = 1 } skip && /^  -- <<< module guard <<<$/ { ended = 1; next } !skip' \
  "$ROOT/deploy/99_rollback.sql" > "$WORK/99_without_guard.sql"
[ "$(sha "$WORK/99_without_guard.sql")" = "$H99" ] && ok "99_rollback.sql = original + the module guard block only (insertion, nothing else changed)" \
  || bad "99_rollback.sql differs from the original outside the guard block"
[ "$(grep -c '^  -- >>> module guard' "$ROOT/deploy/99_rollback.sql")" = 1 ] && ok "99: exactly one module guard block" || bad "99: module guard block count"
g=$(grep -n '^  -- >>> module guard' "$ROOT/deploy/99_rollback.sql" | cut -d: -f1)
c1=$(grep -n 'if current_setting(.ocued.rollback_confirm' "$ROOT/deploy/99_rollback.sql" | head -1 | cut -d: -f1)
s1=$(grep -n "  -- 1. Refuse if a new OcuEd table holds data." "$ROOT/deploy/99_rollback.sql" | cut -d: -f1)
w1=$(grep -n -m1 -E '^ *execute format\(.(create|drop|alter|revoke|grant)' "$ROOT/deploy/99_rollback.sql" | cut -d: -f1)
[ "$c1" -lt "$g" ] && [ "$g" -lt "$s1" ] && [ "$g" -lt "$w1" ] && ok "99: guard runs after the confirmation and before the first change (line $g < first change line $w1)" \
  || bad "99: guard position" "confirm=$c1 guard=$g step1=$s1 firstchange=$w1"

# =====================================================================
echo "B. builder"
OUTD="$WORK/out-repo"; mkdir -p "$OUTD"
"$BUILD" --out-dir "$OUTD" >/dev/null 2>&1 && cmp -s "$OUTD/02_ocued_deploy.sql" "$ROOT/deploy/02_ocued_deploy.sql" \
  && [ "$(sha "$OUTD/02_ocued_deploy.sql")" = "$H02" ] && ok "core bundle rebuilt from the manifest is identical to main's 02_ocued_deploy.sql" \
  || bad "core bundle differs"
"$BUILD" "$WORK/compat.sql" >/dev/null 2>&1 && [ "$(sha "$WORK/compat.sql")" = "$H02" ] && ok "build_deploy.sh OUT (old interface) still writes the identical core bundle" || bad "old interface"
"$BUILD" --check >/dev/null 2>&1 && ok "--check: repository bundles up to date" || bad "--check on the repository"
[ "$("$BUILD" --list | tr '\n' ' ')" = "20261212_001_command_centre.sql 20261213_002_security_hardening.sql 20261213_003_thesis_production.sql 20261214_004_live_core_privileges.sql " ] \
  && ok "--list: 001-004 in order" || bad "--list order"

mkroot() {   # fresh copy of the repository's deploy kit and migrations
  local d="$WORK/root.$1"; rm -rf "$d"; mkdir -p "$d/supabase"
  cp -r "$ROOT/deploy" "$d/"; cp -r "$ROOT/supabase/migrations" "$d/supabase/"; echo "$d"
}
add_fixtures() {   # $1 = root: add the four fixture modules
  cp "$HERE"/fixtures/migrations/*.sql "$1/supabase/migrations/"
  mkdir -p "$1/deploy/modules"; cp "$HERE"/fixtures/modules/*.down.sql "$1/deploy/modules/"
  cp "$HERE"/fixtures/preflight/*.sql "$1/deploy/"
  cat "$HERE/fixtures/manifest.fixture.txt" >> "$1/deploy/manifest.txt"
}
refuses() {   # name root expected-message
  local out; mkdir -p "$2/out"
  if out=$(OCUED_ROOT="$2" OCUED_TODAY=20261213 "$BUILD" --out-dir "$2/out" 2>&1); then bad "$1" "builder accepted it"; return; fi
  if echo "$out" | grep -qF -- "$3"; then ok "$1"; else bad "$1" "message: $out"; fi
  [ -z "$(ls -A "$2/out")" ] || bad "$1: nothing written" "$(ls "$2/out")"
}

FX="$(mkroot fx)"; add_fixtures "$FX"
if OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" >/dev/null 2>&1; then ok "fixture modules build (bundles + generated rollbacks)"; else bad "fixture build" "$(OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" 2>&1)"; fi
[ "$(sha "$FX/deploy/02_ocued_deploy.sql")" = "$H02" ] && ok "core bundle unchanged when modules are added" || bad "core bundle changed by modules"
[ "$(OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" --list | tr '\n' ' ')" = "20261212_001_command_centre.sql 20261213_002_security_hardening.sql 20261213_003_thesis_production.sql 20261214_004_live_core_privileges.sql 20261213_901_fxa_items.sql 20261213_902_fxb_links.sql 20261213_903_fxc_calendar.sql 20261213_904_fxd_view.sql " ] \
  && ok "application order follows numbers, not dates (901 dated 20261213 comes after 004 dated 20261214)" || bad "number order"
grep -q "unnest('{fxb_}'::text\[\])" "$FX/deploy/81_fxa_rollback.sql" && grep -q "unnest('{}'::text\[\])" "$FX/deploy/83_fxc_rollback.sql" \
  && ok "generated rollbacks know which modules depend on them (fxa <- fxb; fxc none)" || bad "dependent prefixes in generated rollbacks"
grep -q "drop column if exists fxc_note" "$FX/deploy/83_fxc_rollback.sql" && ok "module-specific .down.sql steps included in the generated rollback" || bad "down.sql not included"
! grep -q 'cascade' "$FX"/deploy/8?_*_rollback.sql && ok "generated module rollbacks never use CASCADE" || bad "CASCADE in a module rollback"
OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" --check >/dev/null 2>&1 && ok "--check passes after a build" || bad "--check after build"
echo "-- edited by hand" >> "$FX/deploy/83_fxc_rollback.sql"
OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" --check >/dev/null 2>&1 && bad "--check must notice a stale generated rollback" || ok "--check notices a hand-edited generated file"
OCUED_ROOT="$FX" OCUED_TODAY=20261213 "$BUILD" >/dev/null 2>&1   # restore

r=$(mkroot unlisted); printf 'begin;\ncommit;\n' > "$r/supabase/migrations/20261213_007_extra.sql"
refuses "refuses a migration missing from the manifest" "$r" "not listed in deploy/manifest.txt"
r=$(mkroot dup); cp "$r/supabase/migrations/20261214_004_live_core_privileges.sql" "$r/supabase/migrations/20261213_004_copy.sql"
refuses "refuses a migration number used twice" "$r" "is used by both"
r=$(mkroot reserved); printf 'begin;\ncommit;\n' > "$r/supabase/migrations/20261213_006_orie_conference_intelligence.sql"
refuses "refuses a reserved number without its bundle line (ORIE 006 before Step 2)" "$r" "only reserved (for orie)"
r=$(mkroot reserved5); printf 'begin;\ncommit;\n' > "$r/supabase/migrations/20261213_005_other_module.sql"
refuses "refuses another module taking Thesis AI's reserved 005" "$r" "only reserved (for tai)"
r=$(mkroot badname); printf 'begin;\ncommit;\n' > "$r/supabase/migrations/orie_conferences.sql"
refuses "refuses a file name without YYYYMMDD_NNN_" "$r" "name must be YYYYMMDD_NNN_name.sql"
r=$(mkroot baddate); add_fixtures "$r"; mv "$r/supabase/migrations/20261213_904_fxd_view.sql" "$r/supabase/migrations/20261332_904_fxd_view.sql"
refuses "refuses an impossible date" "$r" "is not a real date"
r=$(mkroot future); add_fixtures "$r"; mv "$r/supabase/migrations/20261213_904_fxd_view.sql" "$r/supabase/migrations/20261214_904_fxd_view.sql"
refuses "refuses a future-dated migration from 006 on (004 dated 20261214 is grandfathered)" "$r" "Use the actual creation date"
r=$(mkroot prefix); add_fixtures "$r"; sed -i 's/public.fxd_upcoming/public.upcoming_conferences/' "$r/supabase/migrations/20261213_904_fxd_view.sql"
refuses "refuses a module object without the module prefix" "$r" "objects without the 'fxd_' prefix"
r=$(mkroot trgprefix); add_fixtures "$r"; sed -i 's/trigger fxc_guard/trigger guard_conf/g' "$r/supabase/migrations/20261213_903_fxc_calendar.sql"
refuses "refuses a module trigger without the module prefix" "$r" "triggers without the 'fxc_' prefix"
r=$(mkroot order); add_fixtures "$r"; sed -i 's/fxb_preflight.sql  82_fxb_rollback.sql  fxa  902/fxb_preflight.sql  82_fxb_rollback.sql  fxc  902/' "$r/deploy/manifest.txt"
refuses "refuses a bundle that requires a bundle listed after it" "$r" "requires 'fxc', which must be listed before it"
r=$(mkroot numorder); add_fixtures "$r"; sed -i 's/^bundle  fxa  \(.*\)  901$/bundle  fxa  \1  950/' "$r/deploy/manifest.txt"
mv "$r/supabase/migrations/20261213_901_fxa_items.sql" "$r/supabase/migrations/20261213_950_fxa_items.sql"
refuses "refuses migration numbers that do not increase through the manifest" "$r" "must increase through the manifest"
r=$(mkroot twobegin); add_fixtures "$r"; sed -i '0,/^begin;$/s//begin;\nbegin;/' "$r/supabase/migrations/20261213_904_fxd_view.sql"
refuses "refuses a migration with two top-level begin;" "$r" "exactly one top-level begin;/commit;"
r=$(mkroot nodown); add_fixtures "$r"; rm "$r/deploy/modules/fxd.down.sql"
refuses "refuses a module without deploy/modules/NAME.down.sql" "$r" "missing deploy/modules/fxd.down.sql"
r=$(mkroot nofile); add_fixtures "$r"; rm "$r/supabase/migrations/20261213_904_fxd_view.sql"
refuses "refuses a manifest entry with no migration file" "$r" "has no such file"
r=$(mkroot nopre); add_fixtures "$r"; rm "$r/deploy/74_fxd_preflight.sql"
refuses "refuses a bundle whose preflight file is missing" "$r" "preflight deploy/74_fxd_preflight.sql does not exist"
r=$(mkroot corefirst); sed -i 's/^bundle    core/bundle    first/' "$r/deploy/manifest.txt"
refuses "refuses a manifest whose first bundle is not core" "$r" "the first bundle must be 'core'"

# =====================================================================
echo "C. real PostgreSQL: deploy orders and rollbacks"
"${RUNAS[@]}" true 2>/dev/null
mkdir -p "$WORK/data"; [ ${#RUNAS[@]} -eq 0 ] || chown postgres "$WORK" "$WORK/data"
"${RUNAS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres -A trust --no-sync >/dev/null
"${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
SQL="$WORK/sql"; mkdir -p "$SQL"
cp -r "$FX/deploy" "$SQL/deploy"; cp "$ROOT/tests/rls/supabase_stub.sql" "$ROOT/tests/rls/baseline_data.sql" "$ROOT/tests/rls/fingerprint.sql" "$SQL/"
for f in "$SQL"/deploy/99_rollback.sql "$SQL"/deploy/8?_*_rollback.sql; do
  sed "s/'ocued.rollback_confirm', 'NO'/'ocued.rollback_confirm', 'YES'/" "$f" > "$SQL/yes_$(basename "$f")"
done
TAI=""
if git -C "$ROOT" cat-file -e origin/feature/thesis-ai-generator:supabase/migrations/20261215_005_thesis_ai_foundation.sql 2>/dev/null; then
  git -C "$ROOT" show origin/feature/thesis-ai-generator:supabase/migrations/20261215_005_thesis_ai_foundation.sql > "$SQL/tai_005.sql"; TAI=1
fi
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$SQL"

psql_db() { "${RUNAS[@]}" "$PG_BIN/psql" -h "$WORK" -U postgres -d "$1" -X -q -v ON_ERROR_STOP=1 "${@:2}"; }
fp() { psql_db "$1" -A -t -f "$SQL/fingerprint.sql"; }
OUT=""
run() { OUT="$(psql_db "$1" -f "$2" 2>&1)"; }
newdb() {   # live-like baseline with existing rows, snapshot, then the core deploy
  psql_db postgres -c "create database $1" >/dev/null
  run "$1" "$SQL/supabase_stub.sql" && run "$1" "$SQL/baseline_data.sql" || { bad "setup $1" "$OUT"; return 1; }
  fp "$1" > "$WORK/$1.base"
  run "$1" "$SQL/deploy/00_backup_snapshot.sql" && run "$1" "$SQL/deploy/02_ocued_deploy.sql" || { bad "core deploy $1" "$OUT"; return 1; }
}
deploys() {   # name db file
  if run "$2" "$3"; then ok "$1"; else bad "$1" "$(echo "$OUT" | grep -m1 ERROR)"; fi
}
refused() {   # name db file expected-message: must fail, say why, and change nothing
  local before; before="$(fp "$2")"
  if run "$2" "$3"; then bad "$1" "it ran"; return; fi
  echo "$OUT" | grep -qF -- "$4" || { bad "$1" "unexpected error: $(echo "$OUT" | grep -m1 ERROR)"; return; }
  [ "$before" = "$(fp "$2")" ] && ok "$1 (nothing changed)" || bad "$1" "the catalogue or data changed"
}
same_as_base() { [ "$(fp "$2")" = "$(cat "$WORK/$2.base")" ] && ok "$1" || bad "$1" "$(diff <(cat "$WORK/$2.base") <(fp "$2") | head -5)"; }
D="$SQL/deploy"; Y="$SQL"
GUARD="an OcuEd module is still installed"

# --- order core -> fxa -> fxb -> fxc -> fxd, then unwind ---
newdb s1
for m in 91_fxa 92_fxb 93_fxc 94_fxd; do deploys "s1: deploy $m" s1 "$D/${m}_deploy.sql"; done
for m in 91_fxa 92_fxb 93_fxc 94_fxd; do deploys "s1: re-deploy $m (idempotent)" s1 "$D/${m}_deploy.sql"; done
refused "s1: core rollback refused while 4 modules are installed" s1 "$Y/yes_99_rollback.sql" "$GUARD"
refused "s1: fxa rollback refused while fxb (which requires it) is installed" s1 "$Y/yes_81_fxa_rollback.sql" "need this module and are still installed"
refused "s1: module rollback refused without YES" s1 "$D/84_fxd_rollback.sql" "not confirmed"
psql_db s1 -c "insert into public.conferences(name, start_date) values ('Linked', current_date + 9);
               insert into public.fxc_records(conference_id) select id from public.conferences where name = 'Linked'" >/dev/null
refused "s1: fxc rollback refused while its table holds rows" s1 "$Y/yes_83_fxc_rollback.sql" "holds 1 row(s)"
psql_db s1 -c "delete from public.fxc_records; delete from public.conferences where name = 'Linked'" >/dev/null
deploys "s1: fxd rollback" s1 "$Y/yes_84_fxd_rollback.sql"
deploys "s1: fxc rollback" s1 "$Y/yes_83_fxc_rollback.sql"
[ "$(psql_db s1 -A -t -c "select count(*) from information_schema.columns where table_name = 'conferences' and column_name = 'fxc_note'")" = 0 ] \
  && [ "$(psql_db s1 -A -t -c "select count(*) from pg_trigger where tgname = 'fxc_guard'")" = 0 ] \
  && ok "s1: fxc rollback removed its column and trigger from the core table conferences" || bad "s1: fxc leftovers on conferences"
deploys "s1: fxd rollback again when not installed (no-op)" s1 "$Y/yes_84_fxd_rollback.sql"
refused "s1: core rollback still refused while fxa and fxb are installed" s1 "$Y/yes_99_rollback.sql" "$GUARD"
deploys "s1: fxb rollback" s1 "$Y/yes_82_fxb_rollback.sql"
deploys "s1: fxa rollback (after fxb)" s1 "$Y/yes_81_fxa_rollback.sql"
deploys "s1: core rollback once no module is left" s1 "$Y/yes_99_rollback.sql"
same_as_base "s1: catalogue, permissions and data identical to before the deploy" s1

# --- order core -> fxc -> fxa (independent modules, other order) ---
newdb s2
deploys "s2: deploy fxc first" s2 "$D/93_fxc_deploy.sql"
deploys "s2: then fxa" s2 "$D/91_fxa_deploy.sql"
refused "s2: core rollback refused (fxc + fxa)" s2 "$Y/yes_99_rollback.sql" "$GUARD"
deploys "s2: fxa rollback first (independent of fxc)" s2 "$Y/yes_81_fxa_rollback.sql"
deploys "s2: fxc rollback" s2 "$Y/yes_83_fxc_rollback.sql"
deploys "s2: core rollback" s2 "$Y/yes_99_rollback.sql"
same_as_base "s2: back to the exact pre-deploy state" s2

# --- prerequisites ---
newdb s3
refused "s3: fxb refused before fxa (missing prerequisite)" s3 "$D/92_fxb_deploy.sql" "deploy module fxa first"
psql_db postgres -c "create database s4" >/dev/null; run s4 "$SQL/supabase_stub.sql"; run s4 "$SQL/baseline_data.sql"
refused "s4: a module refused before the core deploy" s4 "$D/91_fxa_deploy.sql" "apply the core deploy first"

# --- guard detection paths, one module at a time ---
newdb s5
deploys "s5: deploy fxd only (a view on a core table, no function or table)" s5 "$D/94_fxd_deploy.sql"
refused "s5: core rollback refused for a view-only module (dependency detection)" s5 "$Y/yes_99_rollback.sql" "view fxd_upcoming"
deploys "s5: fxd rollback" s5 "$Y/yes_84_fxd_rollback.sql"
deploys "s5: core rollback" s5 "$Y/yes_99_rollback.sql"
same_as_base "s5: back to the exact pre-deploy state" s5

newdb s6
deploys "s6: deploy fxa" s6 "$D/91_fxa_deploy.sql"
psql_db s6 -c "create view public.rogue_report as select count(*) from public.fxa_items" >/dev/null
refused "s6: fxa rollback refused when an undeclared object depends on it" s6 "$Y/yes_81_fxa_rollback.sql" "view rogue_report"
refused "s6: core rollback refused (fxa + the undeclared view)" s6 "$Y/yes_99_rollback.sql" "$GUARD"
psql_db s6 -c "drop view public.rogue_report" >/dev/null
deploys "s6: fxa rollback once the dependent view is gone" s6 "$Y/yes_81_fxa_rollback.sql"
deploys "s6: core rollback" s6 "$Y/yes_99_rollback.sql"
same_as_base "s6: back to the exact pre-deploy state" s6

newdb s7
psql_db s7 -c "create function public.handmade_helper() returns int language sql as 'select 1'" >/dev/null
refused "s7: core rollback refused when an unknown function was added after the snapshot" s7 "$Y/yes_99_rollback.sql" "function handmade_helper()"

# --- the real Thesis AI migration 005 (read-only from the other branch) ---
if [ -n "$TAI" ]; then
  newdb s8
  deploys "s8: real Thesis AI 005 on top of the core" s8 "$SQL/tai_005.sql"
  refused "s8: core rollback refused while Thesis AI is installed (it used to fail half-way)" s8 "$Y/yes_99_rollback.sql" "$GUARD"
else
  echo "  SKIP s8: origin/feature/thesis-ai-generator not fetched"
fi

echo "RESULT deploy kit (builder + real PostgreSQL $(psql_db postgres -A -t -c 'show server_version')): $PASSES passed, $FAILS failed"
[ "$FAILS" = 0 ]
