#!/usr/bin/env bash
# ORIE END-TO-END test: the Definition of Completion, in a real browser.
#
#   PostgreSQL (live-like baseline + deploy/02_ocued_deploy.sql + deploy/orie/02_orie_deploy.sql)
#   + PostgREST v12.2.3 (real RLS, triggers and RPCs, with real HS256 JWTs)
#   + the REAL orie-literature and orie-conference-scan handlers, run in-process (Node type stripping)
#     with the real supabase-js client and the admin's own JWT; only the OUTSIDE world is faked:
#     PubMed / Crossref / Europe PMC / a conference website answer with FICTIONAL fixtures
#   + Chromium driving index.html (assets/js/orie.js) as an administrator and as a student.
#
# Only Supabase Auth and the upstream websites are simulated. Nothing here connects to Supabase,
# NCBI, Crossref, EBI or any conference website.
# Needs: PostgreSQL 14+ server binaries, Node 22.6+ (type stripping), Playwright with Chromium, curl.
# Downloads (once, checksum-pinned; the same cache as tests/browser): PostgREST 12.2.3 and supabase-js 2.120.0.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
CACHE="${OCUED_TEST_CACHE:-$HOME/.cache/ocued-tests}"
mkdir -p "$CACHE"

PGRST_SHA=9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c
SBJS_SHA=6a117574ed33494a1e71e18b0955c62543689ac692c8b77a0f8a8bb2afb1ca50
fetch() { # url file sha256
  if [ ! -f "$2" ] || ! echo "$3  $2" | sha256sum -c --quiet - 2>/dev/null; then
    curl -sSLf -o "$2.part" "$1"
    echo "$3  $2.part" | sha256sum -c --quiet - || { echo "checksum mismatch for $1"; rm -f "$2.part"; exit 2; }
    mv "$2.part" "$2"
  fi
}
fetch https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz "$CACHE/postgrest-12.2.3.tar.xz" "$PGRST_SHA"
fetch https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.120.0.tgz "$CACHE/supabase-js-2.120.0.tgz" "$SBJS_SHA"
[ -x "$CACHE/postgrest" ] || tar -xJf "$CACHE/postgrest-12.2.3.tar.xz" -C "$CACHE"
[ -f "$CACHE/supabase.js" ] || tar -xzf "$CACHE/supabase-js-2.120.0.tgz" -C "$CACHE" --strip-components=3 package/dist/umd/supabase.js

if [ -z "${PG_BIN:-}" ]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PG_BIN)"; exit 2; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-orie-e2e.XXXXXX")"
chmod 755 "$WORK"
RUNAS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "Running as root needs a 'postgres' OS user"; exit 2; }
  chown postgres "$WORK"
  RUNAS=(runuser -u postgres --)
fi
PGRST_PID=""
cleanup() {
  [ -z "$PGRST_PID" ] || kill "$PGRST_PID" 2>/dev/null || true
  "${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"${RUNAS[@]}" "$PG_BIN/initdb" -D "$WORK/data" -U postgres -A trust --no-sync >/dev/null
"${RUNAS[@]}" "$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
PSQL=("${RUNAS[@]}" "$PG_BIN/psql" -h "$WORK" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
cp -r "$ROOT/tests/rls" "$WORK/sql"; cp -r "$ROOT/deploy" "$WORK/sql/deploy"
[ ${#RUNAS[@]} -eq 0 ] || chown -R postgres "$WORK/sql"
"${PSQL[@]}" -f "$WORK/sql/supabase_stub.sql" >/dev/null
"${PSQL[@]}" -f "$WORK/sql/baseline_data.sql" >/dev/null
"${PSQL[@]}" -f "$WORK/sql/deploy/02_ocued_deploy.sql" >/dev/null
"${PSQL[@]}" -f "$WORK/sql/deploy/orie/02_orie_deploy.sql" >/dev/null
echo "  core deploy and ORIE deploy applied ($("$PG_BIN/postgres" --version))"
"${PSQL[@]}" -c "create role authenticator login noinherit; grant anon, authenticated to authenticator;" >/dev/null

JWT_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PORT="${OCUED_PGRST_PORT:-3913}"
cat > "$WORK/pgrst.conf" <<EOF
db-uri = "postgres://authenticator@/postgres?host=$WORK"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = $PORT
log-level = "error"
EOF
"$CACHE/postgrest" "$WORK/pgrst.conf" >> "$WORK/pgrst.log" 2>&1 &
PGRST_PID=$!
for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.2; done
curl -s -o /dev/null "http://127.0.0.1:$PORT/" || { echo "PostgREST did not start:"; cat "$WORK/pgrst.log"; exit 1; }

export OCUED_PGRST="http://127.0.0.1:$PORT" OCUED_JWT_SECRET="$JWT_SECRET" OCUED_WORK="$WORK" \
       OCUED_SUPABASE_JS="$CACHE/supabase.js" OCUED_PSQL="$(printf '%q ' "${PSQL[@]}")"
node --no-warnings "$HERE/orie_e2e.mjs"
