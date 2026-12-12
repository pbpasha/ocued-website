# OcuEd — Testing

Only the PostgreSQL suites test database security; the jsdom suites use a mock Supabase client.

| Suite | What it is | Command | Last result |
|---|---|---|---|
| RLS (real PostgreSQL) | Throwaway PostgreSQL cluster, live-like Supabase stub, migrations 001–004 applied twice, tests run as the real `anon`/`authenticated` roles. | `tests/rls/run_rls_tests.sh` | 155 passed, 0 failed |
| Deploy file (real PostgreSQL) | Preflight on the baseline (no STOP), `deploy/02_ocued_deploy.sql` applied twice, verify all PASS, then all RLS tests. Fails if the deploy file is stale. | `tests/rls/run_rls_tests.sh --deploy-file` | 155 passed, 0 failed |
| RLS evidence for 001 | Same, migration 001 only. Failures are the confirmed weaknesses. | `tests/rls/run_rls_tests.sh --only-001` | 42 passed, 44 failed (expected) |
| Phase 2 functional (jsdom, **mock**) | Loads `index.html` with a fake Supabase client that emulates the policies and RPCs. Tests UI behaviour, not security. | `node tests/phase2/phase2.test.js` | 174 passed, 0 failed |
| Admin sidebar regression (jsdom, **mock**) | Navigation, roles, mobile layout. | `cd tests/admin-sidebar && node regression.test.js ../../index.html draft` | 106 passed, 0 failed |
| Production core (Node unit) | All 8 stage prompts, draft checks, handler with a fake DB and provider. No AI call. | `node tests/production/production_core.test.mjs` | 65 passed, 0 failed |
| Edge Function end to end (Deno) | Real `index.ts` in Deno 2.x with real supabase-js and Anthropic SDK, against local mock Supabase and Claude servers. Also run on the single-file dashboard build (`E2E_TARGET=bundle`). | `DENO=/path/to/deno node tests/production/edge_function_e2e.mjs` | 23 passed, 0 failed (source and bundle) |

`tests/run_all.sh` runs everything (set `DENO` to include the Edge Function tests).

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
  `docs/DEPLOY_TERMUX.md` step 8 cover that after deployment.
- No real Claude API call has been made (step 12 of the deploy guide).
- The supabase-js SRI hash was computed from the npm package; step 7 of the deploy guide checks it against jsDelivr.
- The admin workspace has not been looked at in a real browser (jsdom only).
