# ORIE scheduled conference scanning

**Status:** the scanner implementation, migration 009 and scheduler Edge Function are present in the OcuEd deployment. The recurring Cron job is intentionally **not activated**. Conference sources remain disabled until an administrator completes the official-source attestation and both policy reviews. Manual scanning and human review remain available.

## 1. Authentication and replay protection

Supabase uses pg_cron with pg_net for scheduled Edge Function invocation and Vault for secrets:
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/cron
- https://supabase.com/docs/guides/database/extensions/pg_net

The HMAC secret is held **only in Supabase Vault**. It is not duplicated in Edge Function secrets.

1. Cron reads the project URL, publishable key and HMAC secret from Vault.
2. It creates a timestamp and random tick UUID, then signs the exact string `timestamp.tick_uuid` using HMAC-SHA256.
3. Only the timestamp, signature, tick UUID and publishable key are sent to the scheduler Edge Function. The raw HMAC secret is never sent in HTTP headers.
4. The Edge Function performs inexpensive envelope and freshness checks, then calls `orie_claim_scheduler_tick`.
5. PostgreSQL independently verifies the signature against the Vault-held secret, checks the timestamp window and claims the tick UUID once. Replayed tick IDs are rejected. The claimed tick capability expires after 15 minutes.

The scheduler Edge Function has Verify JWT disabled only for this function. The timestamped HMAC is verified by PostgreSQL, not by an Edge Function secret. Interactive literature and manual conference functions retain Verify JWT and the administrator's own JWT.

## 2. Narrow database privileges

Migration 009:
- Creates an inaccessible, RLS-enabled one-time tick ledger.
- Revokes service_role EXECUTE on every public.orie_* function and revokes direct table privileges on ORIE tables.
- Grants anon only five tick-bound RPCs: claim tick, select due sources, start scan, ingest discovery and finish scan.
- Does not expose conference verification, duplicate resolution, approval or publication to anon.
- Does not create a Cron job.

The due-source selector returns at most one source that is enabled, officially attested, robots-reviewed as allowed, terms-reviewed as allowed, non-manual, and due according to its configured interval. The start wrapper re-checks that the source is due, then binds the scan log to the tick. Ingest and finish wrappers refuse scan IDs not started by that same tick.

The scheduled Edge Function uses the publishable key only. The manual scanner continues to use the administrator's own JWT.

## 3. Scan behaviour

Each scheduled invocation:
- Claims one unique tick and selects at most one due source.
- Processes at most three configured URLs for that source.
- Uses the safe network pipeline: HTTPS, exact host allowlists, DNS/private-address checks when the runtime resolver is available, redirect revalidation, robots.txt, timeouts, response-size caps and politeness delays.
- Uses rule-based extraction only; extracted fields carry source evidence.
- Creates discoveries and pending change logs only.
- Never verifies, approves, resolves duplicates or publishes a conference.

## 4. Activation procedure — deliberately separate from deployment

Do not activate recurring scans merely because the code is deployed. First complete source onboarding in the admin Conference Intelligence workspace:

1. Confirm each organisation's canonical domain and official event page.
2. Review robots.txt for the configured paths.
3. Review the site's current terms. If automated retrieval is prohibited or unclear, leave the source disabled and use Manual Entry.
4. Record the source attestation and both policy decisions through the admin workflow.
5. Enable only sources for which all three gates are affirmative.
6. Run a manual scan first. Inspect the source URL, evidence, extracted dates and fields. A scan creates discoveries only.
7. Verify each event against the organiser's official page; resolve duplicates and pending changes before approval and publication.

Only after at least one source has been deliberately onboarded should an administrator consider enabling the optional schedule.

## 5. Scheduler deployment prerequisites

Before running `deploy/orie/04_orie_scheduler_setup.sql`:

1. Confirm migration 009 is applied and `deploy/orie/03_orie_verify.sql` passes.
2. Confirm `orie-conference-scheduler` is deployed with Verify JWT OFF for this function only.
3. Enable pg_cron, pg_net, pgcrypto and Vault in Database → Extensions.
4. Store these values in Vault (never commit real values):
   - `project_url`: the exact Supabase project URL.
   - `publishable_key`: the project's publishable key (or legacy anon key).
   - `orie_scheduler_hmac_secret`: a random high-entropy secret of at least 32 characters.
5. Review the setup SQL and run it only with explicit operational approval. It creates the six-hourly job at minute 17 UTC.
6. Inspect Cron run details, Edge Function logs, scan logs and discoveries after activation. Disable the job if anything unexpected occurs.

The Vault HMAC secret is the sole signing-secret authority. Do not create a duplicate Edge Function secret. Never store an administrator JWT or service-role key in Cron. No service-role key is used by the scheduler.

## 6. Tests

- `bash tests/orie/run_orie_scheduler_tests.sh` — Deno unit tests for timestamp validation, Vault-backed tick claim orchestration, bounded source selection and scheduled trigger.
- `bash tests/orie/run_orie_tests.sh` — real PostgreSQL migration and privilege tests, including migration idempotency.
- `bash tests/orie/orie_deploy_test.sh` — deploy bundle, rollback and privilege regression tests.

Automated tests do not replace a live staging run against a deliberately enabled, policy-reviewed test source. No production Cron activation or source attestation is implied by a passing test suite.
