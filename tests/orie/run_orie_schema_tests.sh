#!/usr/bin/env bash
# ORIE Conference Intelligence — tests for the Phase 1 DRAFT schema
# (docs/orie/orie_conference_intelligence.draft.sql). Real PostgreSQL, throwaway cluster,
# Unix socket only; never connects to Supabase.
#
#   1. Supabase-like stub + migrations 001-004 (as tests/rls/run_rls_tests.sh does)
#   2. the draft schema, applied twice (idempotency)
#   3. the EXISTING RLS suites (tests/rls/rls_tests*.sql) — must all still pass,
#      proving the draft does not change existing behaviour (incl. conferences)
#   4. tests/orie/orie_schema_tests.sql as the real anon / authenticated roles
#
# Requires PostgreSQL 14+ server binaries (set PG_BIN if not on PATH).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-orie.XXXXXX")"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "Running as root needs a 'postgres' OS user"; exit 2; }
  chown postgres "$WORK"; RUNAS=(runuser -u postgres --)
fi
cleanup() { "${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
"${RUNAS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres -A trust --no-sync >/dev/null
"${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null

export PGOPTIONS="-c client_min_messages=warning"
PSQL=("${RUNAS[@]}" "$PG_BIN/psql" -h "$WORK" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
run_file() { "${PSQL[@]}" -f "$1" >/dev/null; }
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/supabase/migrations" "$WORK/sql/migrations"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"
cp "$ROOT/docs/orie/orie_conference_intelligence.draft.sql" "$HERE/orie_schema_tests.sql" "$WORK/sql/"
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"

run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
for f in "$WORK"/sql/migrations/*.sql; do run_file "$f"; done
run_file "$WORK/sql/orie_conference_intelligence.draft.sql"
run_file "$WORK/sql/orie_conference_intelligence.draft.sql"   # idempotency
"${PSQL[@]}" -c "update tests.state set v = 'existing suites + ORIE draft' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
for f in "$WORK"/sql/rls_tests_*.sql; do run_file "$f"; done
"${PSQL[@]}" -c "update tests.state set v = 'orie' where k = 'suite'" >/dev/null
run_file "$WORK/sql/orie_schema_tests.sql"

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, '[' || suite || '] ' || name || coalesce(' — ' || detail, '') from tests.results order by id" | grep -E 'FAIL|\[orie\]' || true
read -r EP EF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results where suite <> 'orie'")
read -r OP OF < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results where suite = 'orie'")
V="$("${PSQL[@]}" -A -t -c 'show server_version')"
echo "RESULT existing rls suites with ORIE draft applied (real PostgreSQL $V): $EP passed, $EF failed"
echo "RESULT orie draft schema (real PostgreSQL $V): $OP passed, $OF failed"
[ "$EF" = "0" ] && [ "$OF" = "0" ]
