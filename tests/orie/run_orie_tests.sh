#!/usr/bin/env bash
# REAL PostgreSQL tests for the ORIE module (migrations *_orie_*).
#   Throwaway cluster (temp dir, Unix socket only, no TCP). Never connects to Supabase.
#   Order = the realistic upgrade path on the live site:
#     1. Supabase-like stub + test helpers
#     2. core migrations 001-006, each applied twice
#     3. seed + every existing core RLS suite (must stay green: proves ORIE is not needed by the core)
#     4. ORIE migrations (007, 008, ...), each applied twice (idempotent upgrade with data present)
#     5. tests/orie/orie_*_tests.sql
# Usage: tests/orie/run_orie_tests.sh       (PG_BIN=/path/to/bin to choose the PostgreSQL version)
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
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/supabase/migrations" "$WORK/sql/migrations"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"; cp -r "$ROOT/tests/orie" "$WORK/sql/orie"
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"

run_file "$WORK/sql/supabase_stub.sql"
run_file "$WORK/sql/helpers.sql"
for pass in 1 2; do
  for f in "$WORK"/sql/migrations/*.sql; do case "$f" in *_orie_*) continue;; esac; run_file "$f"; done
done
"${PSQL[@]}" -c "update tests.state set v = 'core before ORIE' where k = 'suite'" >/dev/null
run_file "$WORK/sql/seed.sql"
run_file "$WORK/sql/rls_tests.sql"
for f in "$WORK"/sql/rls_tests_*.sql; do run_file "$f"; done
read -r CORE_PASS CORE_FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "  core suites before ORIE: $CORE_PASS passed, $CORE_FAIL failed"
if [ "$CORE_FAIL" != "0" ]; then
  echo "  core regression failures:"
  "${PSQL[@]}" -A -t -F ' | ' -c "select name || coalesce(' — ' || detail, '') from tests.results where not ok order by id" | sed 's/^/    /'
fi

N_ORIE=0
for pass in 1 2; do
  for f in "$WORK"/sql/migrations/*_orie_*.sql; do [ -e "$f" ] || continue; run_file "$f"; [ $pass = 1 ] && N_ORIE=$((N_ORIE + 1)); done
done
echo "  ORIE migrations applied twice on the populated database: $N_ORIE"
"${PSQL[@]}" -c "delete from tests.results" >/dev/null
for f in "$WORK"/sql/orie/orie_*_tests.sql; do
  run_file "$f"
done

"${PSQL[@]}" -A -t -F ' ' -c "select case when ok then '  PASS' else '  FAIL' end, name || coalesce(' — ' || detail, '') from tests.results order by id"
read -r PASS FAIL < <("${PSQL[@]}" -A -t -F ' ' -c "select count(*) filter (where ok), count(*) filter (where not ok) from tests.results")
echo "RESULT orie (real PostgreSQL $("${PSQL[@]}" -A -t -c 'show server_version')): $PASS passed, $FAIL failed (core suites before ORIE: $CORE_PASS passed, $CORE_FAIL failed)"
if [ "$FAIL" != "0" ] || [ "$CORE_FAIL" != "0" ]; then exit 1; fi
