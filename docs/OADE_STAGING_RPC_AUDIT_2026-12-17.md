# OADE staging RPC source-to-live audit — 2026-12-17

## Scope and safety

Read-only catalog inspection of the existing OcuEd-Staging project. No student/manuscript rows were queried. No database writes, migrations, function deployments, secret operations, or runtime changes were performed.

## Live evidence

Project: `wkmzwmhwmbzmztktnuhq` (OcuEd-Staging), PostgreSQL 17.12.

The existing functions are present:
- `public.ocued_agent_claim_next(text,text)`
- `public.ocued_agent_heartbeat(uuid,uuid,uuid)`
- `public.ocued_agent_finish(uuid,uuid,uuid,text,text,text)`

All three are SECURITY DEFINER with live `search_path=public, pg_temp`. Their live bodies explicitly require both `auth.uid() IS NOT NULL` and `public.is_ocued_admin()`. The live helper `ocued_agent_is_admin_or_service_role()` proposed by PR #114 is absent. Therefore PR #114's service-role authorization path is source-only and not yet deployed.

Live function EXECUTE privileges:
- anon: false for all three
- authenticated: true for all three (body-level admin check remains required)
- service_role: true for all three (current body still rejects a service-role-only JWT because auth.uid() is null)

Runtime config observed:
- enabled=false
- kill_switch=true
- max_concurrent_runs=1
- lease_seconds=300

No worker activation was attempted.

## Catalog checks

- RLS policies on tasks, runs, approvals, events and runtime config are scoped to authenticated users with `is_ocued_admin()`.
- Events expose authenticated INSERT and SELECT policies only; no UPDATE/DELETE policy was returned.
- Task constraints include attempt_count 0..5, max_attempts 1..5, fixed task-type allowlist (repository_health, student_regression, orie_regression, documentation), bounded title/description/error/metadata sizes and explicit status/priority/source allowlists.
- Run constraints include attempt 1..100, status/finished_at consistency, bounded summary/error/metadata and a task foreign key.
- Runtime constraints enforce lease_seconds 60..900 and max_concurrent_runs 1..2.
- The three RPC bodies include idempotency-key handling, `FOR UPDATE SKIP LOCKED` task selection, stale-lease recovery, bounded retry count and capped exponential retry delay. Claim serialization also locks the singleton runtime-config row.

## Findings and gaps

1. **Search-path discrepancy confirmed:** all three live SECURITY DEFINER RPCs use `public, pg_temp`. PR #114 proposes replacing them with `SET search_path = ''` and schema-qualifying references. This is a security-hardening change and requires reviewed migration validation before staging application.
2. **Service-role execution is not yet live-authorized by function bodies:** grants exist, but live bodies require an authenticated admin user. PR #114 adds an internal service-role predicate and changes the RPC bodies; this must not be described as an active worker credential path until migration and function deployment are explicitly reviewed and performed.
3. **Concurrency is not fully proven:** `FOR UPDATE SKIP LOCKED` and singleton config-row locking are visible in the body, but no real two-session race test was executed in this read-only audit.
4. **Negative authorization coverage is incomplete:** live catalog confirms anon EXECUTE is false; body source confirms admin checks. No live calls were made under anon/non-admin identities because they would require auth-session setup and are not necessary for a read-only catalog pass.
5. **Idempotency and retry constraints need cross-check against source migration indexes and dedicated transactional tests.** Catalog constraints alone do not prove unique idempotency-key behavior or every race outcome.

## PR #114 CI evidence at its current head

Head: `99e4fe527921228b6c3055fa0610d26085635453`.

- OcuEd autonomous safe checks run #202: success.
- ORIE PostgreSQL regression run #1289: success.
- ORIE regression tests run #1323: failure.

This is mixed CI, not an all-green PR. The failure needs inspection and resolution before worker deployment review.

## Current decision

Do not deploy migration 027 or the Edge Function, configure credentials, enable the runtime, or send student/manuscript data to any provider. Keep the runtime disabled. First inspect the failing ORIE job, complete the real concurrent-claim test and negative authorization tests, compare source migration indexes/constraints to the live catalog, then review PR #114's service-role trust boundary and workflow URL handling.
