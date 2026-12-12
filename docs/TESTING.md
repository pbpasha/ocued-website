# OcuEd — Testing

There are four suites. Only the first one tests database security.

| Suite | What it is | Command | Last result |
|---|---|---|---|
| RLS (real PostgreSQL) | Throwaway PostgreSQL cluster, Supabase-like stub, migrations applied twice, tests run as the real `anon`/`authenticated` roles. | `tests/rls/run_rls_tests.sh` | 128 passed, 0 failed |
| RLS evidence for 001 | Same, migration 001 only. Failures are the confirmed weaknesses. | `tests/rls/run_rls_tests.sh --only-001` | 42 passed, 43 failed (expected) |
| Phase 2 functional (jsdom, **mock**) | Loads `index.html` with a fake Supabase client that emulates the policies and RPCs. Tests UI behaviour, not security. | `node tests/phase2/phase2.test.js` | 172 passed, 0 failed |
| Admin sidebar regression (jsdom, **mock**) | Navigation, roles, mobile layout. | `cd tests/admin-sidebar && node regression.test.js ../../index.html draft` | 106 passed, 0 failed |
| Production core (Node unit) | Prompt builder, draft checks, Edge Function handler with a fake DB and provider. No AI call. | `node tests/production/production_core.test.mjs` | 47 passed, 0 failed |

## Setup

- **PostgreSQL**: server binaries 14+ (`initdb`, `pg_ctl`, `psql`). On Debian/Ubuntu: `apt-get install postgresql`.
  Set `PG_BIN` if they are not on `PATH`. As root, the script runs PostgreSQL as the `postgres` OS user.
  It uses a temporary directory and a Unix socket only; it never connects to Supabase.
- **jsdom suites**: `cd tests/admin-sidebar && npm ci` (installs jsdom into `tests/admin-sidebar/node_modules`;
  the Phase 2 suite uses the same install).
- **Production unit tests**: Node 22.18+ (built-in TypeScript type stripping).

## Type-checking the Edge Function

Not automated in the repository. To check by hand, install `typescript`, `@anthropic-ai/sdk@1.20.0` and
`@supabase/supabase-js@2.120.0` in a scratch folder, declare a minimal `Deno` global, and run `tsc --noEmit
--strict` over `supabase/functions/**/*.ts` with `allowImportingTsExtensions` and `paths` for the two bare
imports. Or use `deno check supabase/functions/thesis-ai-draft/index.ts` if Deno is installed.

## Known gaps

- The sidebar suite's `baseline` mode needs `index_before_admin_sidebar.html`, which exists only in the original
  Termux copy; no committed `index.html` reproduces it.
- No test runs against the live Supabase project. After applying migrations to staging, repeat the checks in
  `docs/MIGRATIONS.md` step 4 by hand, signed in as a test student and a test admin.
- The Claude adapter has not made a real API call. A manual smoke test after deployment is in `docs/DEPLOYMENT.md`.
- The supabase-js SRI hash was computed from the npm package; it must be confirmed against jsDelivr in a browser.
