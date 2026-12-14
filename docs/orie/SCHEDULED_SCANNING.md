# ORIE scheduled conference scanning

**Status:** implementation and migration 009 are on feature/orie-engine. Nothing is deployed and no cron job is active.

## 1. Authentication and replay protection

Supabase documents pg_cron with pg_net for scheduled Edge Function invocation and recommends Vault for credentials:
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/cron
- https://supabase.com/docs/guides/database/extensions/pg_net

A raw long-lived secret is not sent in pg_net headers because pg_net queues request headers until delivery. Instead:

1. Vault stores a high-entropy HMAC key. The same value is configured as ORIE_SCHEDULER_HMAC_SECRET in the scheduler Edge Function.
2. The Cron SQL generates a timestamp and random tick UUID. It signs the exact string timestamp + "." + tick UUID using HMAC-SHA256.
3. Only the timestamp, signature and tick UUID are sent to the Edge Function. The raw HMAC key remains in Vault and the Edge Function secret store.
4. The Edge Function verifies the signature and a five-minute freshness window before creating a database client.
5. The database RPC orie_claim_scheduler_tick checks the anon invocation, validates the HMAC and timestamp again, and records the tick UUID once. Replayed tick IDs are rejected. The claimed tick capability expires after 15 minutes.

The scheduler Edge Function has Verify JWT disabled only for this function. Its timestamped HMAC is the authentication gate. The interactive literature and manual conference functions retain Verify JWT and the administrator's own JWT.

## 2. Narrow database privileges

Migration 009:
- Creates an inaccessible, RLS-enabled one-time tick ledger.
- Revokes service_role EXECUTE on every public.orie_* function and revokes all direct table privileges on every ORIE table, including Supabase default grants.
- Grants anon only five tick-bound RPCs: claim tick, select due sources, start scan, ingest discovery and finish scan.
- Does not expose conference verification, duplicate resolution, approval or publication to anon.
- Does not create a Cron job.

The due-source selector returns at most one source that is enabled, officially attested, robots-reviewed as allowed, terms-reviewed as allowed, non-manual, and due according to its configured interval. The start wrapper re-checks that the source is due, then binds the scan log to the tick. Ingest and finish wrappers refuse scan IDs not started by that same tick.

The scheduled Edge Function uses the publishable key only. The raw HMAC secret stays in Vault and Edge Function secrets; only a timestamped signature and random tick UUID travel in the request. The manual scanner remains unchanged and continues to use the administrator's own JWT.

## 3. Scan behaviour

Each scheduled invocation:
- Claims one unique tick and selects at most one due source.
- Uses the existing safe network pipeline: HTTPS, exact host allowlists, DNS/private-address checks, redirect revalidation, robots.txt, timeouts, response-size caps and politeness delays.
- Uses rule-based extraction only; evidence is required for each stored field.
- Creates discoveries and pending change logs only.
- Never verifies, approves, resolves duplicates or publishes a conference.

## 4. Deployment gates

1. Apply migration 009 as part of deploy/orie/02_orie_deploy.sql.
2. Run deploy/orie/03_orie_verify.sql; all 20 checks must PASS. In particular, service_role must not be able to execute ORIE RPCs; anon must be limited to the five HMAC tick-bound scheduler wrappers.
3. Build the scheduler bundle with deploy/orie/build_orie_edge_functions.sh and deploy orie-conference-scheduler with Verify JWT OFF for this function only.
4. Configure ORIE_SCHEDULER_HMAC_SECRET in the Edge Function environment. The scheduler needs only SUPABASE_URL and a publishable/anon key in addition to that HMAC secret. Use a random secret of at least 32 bytes.
5. Enable pg_cron, pg_net, pgcrypto and Vault in Database → Extensions. Store project_url, publishable_key and orie_scheduler_hmac_secret in Vault. The Vault HMAC value must exactly match the Edge Function secret.
6. Review and then run deploy/orie/04_orie_scheduler_setup.sql. This explicitly creates the six-hourly job at minute 17. Migration 009 does not schedule anything.
7. Inspect cron.job_run_details, Edge Function logs, scan logs and discoveries after the first run. Disable the Cron job if any unexpected behaviour appears.

Never store an administrator's JWT in Vault or Cron. No service-role key is used by the scheduler.

## 5. Tests

- bash tests/orie/run_orie_scheduler_tests.sh — Deno unit tests for HMAC validation, bounded source selection and scheduled trigger.
- bash tests/orie/run_orie_tests.sh — real PostgreSQL migration and privilege tests, including migration idempotency.
- bash tests/orie/orie_deploy_test.sh — deploy bundle, rollback and privilege regression tests.

CI validation on commit `e3ef23d99d9808dcd269c09da8a710d16b027ac2` completed successfully: the scheduler handler (Deno), ORIE PostgreSQL regression, ORIE regression tests, and the core PostgreSQL security/deployment regression all passed. This confirms automated test coverage only; it does not replace staging validation against a real Supabase staging project. The Cloudflare staging preview build was reported failed and not deployed.
