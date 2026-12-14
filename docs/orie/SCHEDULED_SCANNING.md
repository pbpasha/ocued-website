# ORIE scheduled conference scanning — security and rollout design

**Status:** implementation specification only. No cron job, secret, Edge Function setting, migration, or live project has been changed.
**Scope:** optional scheduled invocation of the existing rule-based conference scanner. It does not change the verification, approval, or publication workflow.

## 1. Current state

The current scanner is admin-session-only:
- `orie-conference-scan` calls `adminGate` before any database or external-network work.
- `orie_start_scan` checks that a source is enabled, attested as official, and has both robots.txt and terms reviews.
- Scan limits, URL allowlists, redirect validation, evidence capture, and the manual admin workflow remain authoritative.
- The browser's “Scan all due sources” action is an admin-initiated batch, not a background schedule.

Do not send an admin's personal access token to Cron, store it in Vault, or disable JWT verification on the existing admin endpoint.

## 2. Supabase scheduling primitives

Supabase documents `pg_cron` with `pg_net` for periodic Edge Function invocation and recommends Vault for credentials. Availability and configuration must be checked in the target project before deployment:
- [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)
- [Supabase Cron](https://supabase.com/docs/guides/cron)
- [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)

Do not send a raw long-lived secret in request headers: pg_net queues request headers until delivery. Use a timestamped HMAC-SHA256 signature over the timestamp and exact request body, with a short acceptance window, constant-time signature comparison, and replay/idempotency protection. Supabase's guidance for copied/restored projects also highlights rotating receiver-checked secrets to prevent copied jobs from calling production.

## 3. Required isolated scheduled path

Implement a separate scheduled entry point; do not weaken `adminGate` or the manual scan endpoint.

1. Cron invokes a dedicated scheduler Edge Function with JWT verification disabled only for that function. The handler rejects every request without a valid timestamped HMAC signature. Reject stale timestamps and malformed bodies; make each schedule tick idempotent.
2. The scheduler handler uses server-side credentials only. No service-role or scheduler secret may appear in browser assets, logs, responses, committed SQL snippets, or GitHub Actions output.
3. The privileged database path is narrow: it may claim a small bounded number of due sources and start, ingest, and finish scans only. It must not expose general table access or conference approval/publication operations to the scheduler.
4. The database independently re-checks enabled status, official attestation, robots and terms review, due time, scan interval, failure state, per-run limits, and concurrent-scan exclusion. The scheduler cannot choose arbitrary URLs or bypass source allowlists.
5. Each scan continues to use the existing safe network layer, including robots.txt, HTTPS, exact host allowlists, redirect revalidation, DNS/private-address checks, timeouts, size caps, and politeness delays.
6. Scheduled discoveries remain unverified. No scheduled code may call verification, duplicate resolution, approval, or publication RPCs.
7. Record scheduler tick ID, scan IDs, start/end times, per-source outcome, and bounded errors. Alert the admin on repeated failures; never expose unreviewed source content to students.

## 4. Deployment gates

Before implementation is enabled:
- Confirm the target Supabase project supports and has `pg_cron`, `pg_net`, and Vault enabled.
- Agree on a conservative cadence (initially daily) and a strict per-tick source cap.
- Add migration tests proving unauthenticated and ordinary authenticated users cannot execute scheduler-only RPCs, and that the scheduler cannot approve or publish.
- Add Edge Function tests for invalid signatures, stale timestamps, replay, disabled/unreviewed sources, concurrent ticks, and partial failures.
- Add a dry-run mode and verify it creates no scan logs or discoveries.
- Configure the secret in Vault and the Edge Function environment through the Supabase Dashboard; do not commit secret values.
- Deploy to a non-production project first, inspect Cron job runs and pg_net responses, then enable production only after admin review.
- Add a documented disable/rollback procedure and rotate the HMAC secret after project copies/restores.

## 5. Explicit non-goals

- No AI extraction.
- No automatic trust of seeded source candidates.
- No automatic approval or student-calendar publication.
- No personal admin JWT in scheduled infrastructure.
- No service-role key in client-side code.
- No live deployment or Cron activation as part of this code change.

## 6. Current operational fallback

Until the isolated scheduler path is implemented, use the admin-only **Scan all due sources** action. Candidate source records remain disabled until an admin attests each source and reviews its robots.txt and terms. This is intentional fail-closed behaviour, not a setup defect.
