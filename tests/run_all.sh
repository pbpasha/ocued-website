#!/usr/bin/env bash
# Runs every OcuEd test suite and prints one RESULT line per suite.
# Needs: Node 22.18+, PostgreSQL 14+ server binaries, jsdom (cd tests/admin-sidebar && npm ci).
# Optional: DENO=/path/to/deno (Deno 2.x) for the Edge Function end-to-end tests.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
status=0
run() { local out; out="$("$@" 2>&1)"; local rc=$?; echo "$out" | grep -E '^ *FAIL|^RESULT|^SKIP|out of date|preflight STOP|verify FAIL'; [ $rc -eq 0 ] || status=1; }
run tests/rls/run_rls_tests.sh
run tests/rls/run_rls_tests.sh --deploy-file
run node tests/phase2/phase2.test.js
run bash -c 'cd tests/admin-sidebar && node regression.test.js ../../index.html draft'
run node tests/production/production_core.test.mjs
run node tests/production/edge_function_e2e.mjs
[ -z "${DENO:-}" ] || run env E2E_TARGET=bundle node tests/production/edge_function_e2e.mjs
echo "RLS evidence (001 alone, failures expected):"; tests/rls/run_rls_tests.sh --only-001 2>&1 | grep '^RESULT'
exit $status
