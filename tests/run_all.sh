#!/usr/bin/env bash
# Runs every OcuEd test suite and prints one RESULT line per suite.
# Needs: Node 22.18+, PostgreSQL 14+ server binaries, jsdom (cd tests/admin-sidebar && npm ci).
# Optional: DENO=/path/to/deno (Deno 2.x) for the Edge Function end-to-end tests.
# Optional: Playwright + Chromium for the real-browser test (downloads PostgREST once; SKIP_BROWSER=1 skips it).
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
status=0
run() { local out; out="$("$@" 2>&1)"; local rc=$?; echo "$out" | grep -E '^ *FAIL|^RESULT|^SKIP|out of date|preflight STOP|verify FAIL|rollback|must refuse|changed by'; [ $rc -eq 0 ] || { status=1; [ -n "$(echo "$out" | grep -E '^RESULT')" ] || echo "$out" | tail -5; }; }
run tests/rls/run_rls_tests.sh
run tests/rls/run_rls_tests.sh --deploy-file
run tests/rls/upgrade_005_test.sh
run tests/rls/upgrade_006_test.sh
run node tests/assets/assets.test.mjs
run node tests/phase2/phase2.test.js
run bash -c 'cd tests/admin-sidebar && node regression.test.js ../../index.html draft'
run node tests/production/production_core.test.mjs
run node tests/production/manual_thesis_fot.test.mjs
run node tests/production/manual_thesis_docx_export.test.mjs
run node tests/production/manual_thesis_quality.test.mjs
run node tests/production/manual_thesis_fot_editor.test.mjs
run node tests/production/thesis_studio.test.mjs
run node tests/production/thesis_brain.test.mjs
run node tests/production/thesis_results.test.mjs
run node tests/production/thesis_statistics_ui.test.mjs
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/manual_thesis_visual.py "${TMPDIR:-/tmp}/ocued-visual" || echo 'SKIP manual thesis visual check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/manual_thesis_fot_editor.py "${TMPDIR:-/tmp}/ocued-fot-editor" || echo 'SKIP FOT editor browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/manual_thesis_subsection_images.py "${TMPDIR:-/tmp}/ocued-subsection-images" || echo 'SKIP subsection image browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/dashboard_counts.py || echo 'SKIP dashboard count browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/digest_categories.py || echo 'SKIP digest category browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/student_activity_cards.py || echo 'SKIP student activity browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/clinical_pearls.py || echo 'SKIP clinical pearls browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/statistics_excel.py || echo 'SKIP statistics Excel browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/statistics_charts.py || echo 'SKIP statistics graph browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/thesis_studio.py "${TMPDIR:-/tmp}/ocued-thesis-studio" || echo 'SKIP Thesis Studio browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/thesis_brain.py "${TMPDIR:-/tmp}/ocued-thesis-brain" || echo 'SKIP Thesis Brain browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/thesis_easy.py "${TMPDIR:-/tmp}/ocued-thesis-easy" || echo 'SKIP simple thesis view browser check (needs Python Playwright and Chrome)'
run node --test tests/manual-thesis-docx-footer.test.mjs
run node tests/production/edge_function_e2e.mjs
[ -z "${DENO:-}" ] || run env E2E_TARGET=bundle node tests/production/edge_function_e2e.mjs
# ORIE (migrations 007 + 008, its Edge Functions, page and deploy module)
run tests/orie/run_orie_tests.sh
run tests/orie/orie_deploy_test.sh
run node --no-warnings tests/orie/orie_lib.test.mjs
run node tests/orie/orie_ui.test.js
run node --no-warnings tests/orie/orie_ai.test.mjs
run node tests/orie/orie_pptx.test.mjs "${TMPDIR:-/tmp}/ocued-pptx"
python3 -c 'import playwright' 2>/dev/null && [ -x /usr/bin/google-chrome ] && run python3 tests/browser/orie_assist.py "${TMPDIR:-/tmp}/ocued-assist" || echo 'SKIP ORIE AI help browser check (needs Python Playwright and Chrome)'
python3 -c 'import playwright, pptx' 2>/dev/null && [ -x /usr/bin/google-chrome ] && command -v ffprobe >/dev/null && run python3 tests/browser/orie_studio.py "${TMPDIR:-/tmp}/ocued-studio" || echo 'SKIP ORIE Presentation Studio browser check (needs Python Playwright, python-pptx, Chrome and ffmpeg)'
if [ -z "${SKIP_BROWSER:-}" ] && node -e "require('playwright')" 2>/dev/null; then run tests/browser/run_browser_tests.sh; run tests/orie/run_orie_e2e.sh; else echo 'SKIP browser tests (Playwright not installed or SKIP_BROWSER set)'; fi
echo "RLS evidence (001 alone, failures expected):"; tests/rls/run_rls_tests.sh --only-001 2>&1 | grep '^RESULT'
exit $status
