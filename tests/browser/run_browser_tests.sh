#!/usr/bin/env bash
# REAL-BROWSER compatibility test: the existing live page and the new page, in Chromium,
# against a REAL PostgREST server on a REAL PostgreSQL database that models the live schema.
#
#   1. live-like baseline (tests/rls/supabase_stub.sql) + existing-website data
#   2. old live page (git commit 4b577a3) and the new page, BEFORE the deploy
#   3. deploy/02_ocued_deploy.sql applied
#   4. old live page and the new page AFTER the deploy, plus forged HTTP requests
#   5. deploy/thesis_ai/05_deploy.sql applied, then the Thesis AI Generator page (thesis_ai_browser.mjs)
#
# Only Supabase Auth is simulated (a small in-process stub that signs real HS256 JWTs which
# PostgREST verifies). Database permissions, RLS, triggers and functions are all real.
# Nothing here connects to Supabase.
#
# Needs: PostgreSQL 14+ server binaries, Node 18+, Playwright with Chromium, git, curl.
# Downloads (once, checksum-pinned) into ${OCUED_TEST_CACHE:-~/.cache/ocued-tests}:
#   PostgREST v12.2.3 static binary (github.com) and @supabase/supabase-js 2.120.0 (npm).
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

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ocued-browser.XXXXXX")"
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
# PostgREST logs in as "authenticator" and switches to anon / authenticated per request, as on Supabase.
"${PSQL[@]}" -c "create role authenticator login noinherit; grant anon, authenticated to authenticator;" >/dev/null

git -C "$ROOT" show 4b577a3:index.html > "$WORK/old_live.html"
cp "$ROOT/index.html" "$WORK/new.html"

JWT_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PORT="${OCUED_PGRST_PORT:-3911}"
cat > "$WORK/pgrst.conf" <<EOF
db-uri = "postgres://authenticator@/postgres?host=$WORK"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = $PORT
log-level = "error"
EOF
start_pgrst() {
  "$CACHE/postgrest" "$WORK/pgrst.conf" >> "$WORK/pgrst.log" 2>&1 &
  PGRST_PID=$!
  for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && return 0; sleep 0.2; done
  echo "PostgREST did not start:"; cat "$WORK/pgrst.log"; exit 1
}
stop_pgrst() { kill "$PGRST_PID"; wait "$PGRST_PID" 2>/dev/null || true; PGRST_PID=""; }

export OCUED_PGRST="http://127.0.0.1:$PORT" OCUED_JWT_SECRET="$JWT_SECRET" OCUED_WORK="$WORK" \
       OCUED_SUPABASE_JS="$CACHE/supabase.js" OCUED_PSQL="$(printf '%q ' "${PSQL[@]}")"

start_pgrst
node "$HERE/browser_compat.mjs" before
stop_pgrst
"${PSQL[@]}" -f "$WORK/sql/deploy/02_ocued_deploy.sql" >/dev/null
echo "  deploy/02_ocued_deploy.sql applied"
start_pgrst
node "$HERE/browser_compat.mjs" after
stop_pgrst
# Thesis AI Generator (migration 005) on top of the deployed database, then its page tests.
"${PSQL[@]}" -f "$WORK/sql/deploy/thesis_ai/05_deploy.sql" >/dev/null
echo "  deploy/thesis_ai/05_deploy.sql applied"
start_pgrst
node "$HERE/thesis_ai_browser.mjs"
