# OcuEd — Testing

The PostgreSQL and browser suites test database security for real; the jsdom suites use a mock Supabase client.

| Suite | What it is | Command | Last result |
|---|---|---|---|
| RLS (real PostgreSQL) | Throwaway PostgreSQL cluster, live-like Supabase stub, migrations 001–006 applied twice, tests run as the real `anon`/`authenticated` roles. Includes the 006 approval rules (`rls_tests_006_publication_rules.sql`) and the final-audit checks (`rls_tests_007_final_audit.sql`: blank notes refused, a rejected or unverified reference blocks approval and submission of an already approved package, the live re-check functions reveal nothing to students and refuse visitors). | `tests/rls/run_rls_tests.sh` | 233 passed, 0 failed |
| Deploy file (real PostgreSQL) | Existing-website rows on the baseline; preflight (no STOP); snapshot; deploy; rows unchanged; rollback restores catalogue + data exactly; rollback refusals (unconfirmed, no snapshot, OcuEd data present); deploy twice; `ensure_rls` still enables RLS on a new table; verify all PASS; then all RLS tests. Fails if the deploy file is stale. | `tests/rls/run_rls_tests.sh --deploy-file` | 233 passed, 0 failed |
| Migration 005 upgrade (real PostgreSQL) | Live-like database with 001–004 and data in every table; follows `docs/DEPLOY_BROWSER.md`: snapshot refuses harmlessly, preflight read-only with no STOP, deploy file changes no existing row or catalogue item and adds only 005 and 006 objects, verify 25/25, idempotent, `98_rollback_005.sql` refuses while 006 is applied, `97` then `98` restore exactly, 005 and 006 security tests on the upgraded database, rollback with data copies rows to `ocued_backup`. | `tests/rls/upgrade_005_test.sh` | 25 passed, 0 failed |
| Migration 006 upgrade (real PostgreSQL) | As production is now: 001–005 applied with data in every table (Knowledge Base, references, a submitted package and an unapproved TEST DRAFT package). Preflight says "adds migration 006 only"; the deploy changes no existing row or catalogue item and adds only the 9 objects of 006; packages keep their status; no new privilege or definer function; verify 25/25; idempotent; `97_rollback_006.sql` refusals and exact restore; 006 security tests on the upgraded database. | `tests/rls/upgrade_006_test.sh` | 19 passed, 0 failed |
| Real browser (Chromium + PostgREST 12.2.3 + PostgreSQL) | The live page (`4b577a3`) and the new page, before and after the deploy: register (real sign-up trigger), login, profile save, thesis request, admin quotation, demo quiz; new page also quotation acceptance, live quiz, the login gate (homepage, blocked deep links, Admin Login refusal, student restrictions, session restore on reload, logout clears the stored session, forgot password and reset link with real tokens), logos/icons/manifest loading without security-policy blocks, phone layout, the opening intro (plays once, about 2 s, not on navigation or reload, not with reduced motion, tap to skip); the five Command Centre review decisions (status change, clarification/rejection message stored and readable by the student, audit log record and the audit trail wording); 18 forged HTTP requests with a real student login; Thesis Production workspace (one editor per stage and mode, compact stepper, manual save, send for review, pending-review queue, Approve with attestation), reference verification separate from adding, the Knowledge Base page (own page and highlight, add, verify through `prod_kb_verify`, search), Publication Studio (build from approved content, journal requirements confirmed by the admin, server refuses approval with placeholders and with unapproved stages (006), checklist saved before approval, reference list matched to the verified reference, approval, a reopened stage turns the approved package into "no longer valid" with only Return to draft offered, a forged submission call refused, recorded submission, frozen package), project rename (title only), internal note vs student-visible update (the student sees only the update), phone sidebar Close control and scrollable page tabs. Only Supabase Auth is a stub (it issues real JWTs that PostgREST verifies). | `tests/browser/run_browser_tests.sh` | 22 + 142 passed, 0 failed |
| Brand assets (Node, files only) | Every logo, icon and manifest file the page refers to exists, is a real PNG/ICO of the expected size; the header logo matches the approved reference pixel for pixel, is complete (nothing clipped), has a continuous divider, and the reversed logo changes only navy to white; web logos under 60 KB; alt text and image sizes set; approved colours; teal buttons with navy text. | `node tests/assets/assets.test.mjs` | 51 passed, 0 failed |
| RLS evidence for 001 | Same, migration 001 only. Failures are the confirmed weaknesses. | `tests/rls/run_rls_tests.sh --only-001` | 42 passed, 44 failed (expected) |
| Phase 2 functional (jsdom, **mock**) | Loads `index.html` with a fake Supabase client that emulates the policies and RPCs. Tests UI behaviour, not security. Includes the homepage and sign-in flows with a fake Auth (registration, confirmation, login, Admin Login, reset, logout, session restore, deep links) and the admin review decisions and audit panel (audit records shaped like the real ones: lower-case actions, no topic), and a late profile answer after a refused Admin Login; the Thesis Production workspace, Student Messages (separate internal / visible lists, unread markers), Knowledge Base, Publication Studio (requirements confirmation, checklist saved before approval, topic detection from NCT / GAT / CCT in the title, stale results cleared, 006 findings shown, `PUB_MAP` / checklist identical to migration 006, unconfirmed journal limits labelled as such, no journal suggestions without a topic and no journal disabled by article type, a slow package load cannot replace a later choice, a Stage 1 TEST DRAFT never reaches the manuscript, no duplicate Knowledge Base link), project rename, rejected requests kept out of production, and a static guard against form handlers broken by a control named `id`. | `node tests/phase2/phase2.test.js` | 334 passed, 0 failed |
| Navigation regression (jsdom, **mock**) | Approved navigation (admin sidebar with Thesis Production submenu, Command Centre and Production tabs, student top tabs, Thesis sub-tabs, account menu), roles, mobile sidebar; signed-out visitors get no dashboard; admin pages blocked for students; every sidebar item opens its own page and only that page, with the matching highlight (Knowledge Base and Publication Studio included). | `cd tests/admin-sidebar && node regression.test.js ../../index.html draft` | 160 passed, 0 failed |
| Production core (Node unit) | All 8 stage prompts, draft checks, handler with a fake DB and provider (only verified references of the project and approved stage text reach the prompt). No AI call. | `node tests/production/production_core.test.mjs` | 67 passed, 0 failed |
| Edge Function end to end (Deno) | Real `index.ts` in Deno 2.x with real supabase-js and Anthropic SDK, against local mock Supabase and Claude servers. Also run on the single-file dashboard build (`E2E_TARGET=bundle`). | `DENO=/path/to/deno node tests/production/edge_function_e2e.mjs` | 23 passed, 0 failed (source and bundle) |

`tests/run_all.sh` runs everything (set `DENO` to include the Edge Function tests; the browser test runs when Playwright is installed). Browser-only alternative: the GitHub Actions workflow in `docs/ci/tests.yml` (not yet run on GitHub).

## Setup

- **PostgreSQL**: server binaries 14+ (`initdb`, `pg_ctl`, `psql`). On Debian/Ubuntu: `apt-get install postgresql`.
  Set `PG_BIN` if they are not on `PATH`. As root, the script runs PostgreSQL as the `postgres` OS user.
  It uses a temporary directory and a Unix socket only; it never connects to Supabase.
- **jsdom suites**: `cd tests/admin-sidebar && npm ci` (installs jsdom into `tests/admin-sidebar/node_modules`;
  the Phase 2 suite uses the same install).
- **Production unit tests**: Node 22.18+ (built-in TypeScript type stripping).

## Type-checking the Edge Function

With Deno: `cd supabase/functions/thesis-ai-draft && deno check --no-lock index.ts` (passes with Deno 2.9).
Without Deno: To check by hand, install `typescript`, `@anthropic-ai/sdk@1.20.0` and
`@supabase/supabase-js@2.120.0` in a scratch folder, declare a minimal `Deno` global, and run `tsc --noEmit
--strict` over `supabase/functions/**/*.ts` with `allowImportingTsExtensions` and `paths` for the two bare
imports.

## Known gaps

- The sidebar suite's `baseline` mode needs `index_before_admin_sidebar.html`, which exists only in the original
  Termux copy; no committed `index.html` reproduces it.
- No test runs against the live Supabase project: `deploy/03_verify_deploy.sql` and the manual checks in
  `docs/DEPLOY_BROWSER.md` step 6 cover that after deployment. The live schema is modelled from the administrator's
  description (`deploy/fresh_project/00_base_schema.sql`); the preflight checks the assumed parts.
- Supabase Auth (email confirmation, password rules, rate limits) is simulated in the browser test.
- No real Claude API call has been made (step 10 of `docs/DEPLOY_BROWSER.md`).
- The supabase-js SRI hash was computed from the official npm package 2.120.0 (the browser test loads that file);
  jsDelivr serves the same package file.
- In a real browser: the admin dashboard and student flows are covered; the Thesis Production workspace and the
  messages / payments / conferences admin tabs are covered by jsdom (mock) and the RLS suite only.
