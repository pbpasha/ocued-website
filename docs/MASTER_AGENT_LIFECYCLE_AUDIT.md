# Master Agent lifecycle and security audit

Audit date: 2026-12-16
Environment inspected: OcuEd-Staging only
Scope: read-only inspection of the existing `public.ocued_agent_*` control plane.

## Executive result

The existing control plane already contains resumable task fields, run leases, heartbeat timestamps, retry limits, an atomic-claim RPC, a finish RPC, a heartbeat RPC, runtime kill switch and concurrency cap. **Do not create duplicate task, run, approval or event tables.**

The live staging runtime is safely disabled: `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`; there are no active runs and no queued task records at the time of inspection.

This is an audit report, not a migration. No database writes, settings changes, task claims or production access were performed.

## Verified live controls

- All five agent tables have RLS enabled: tasks, runs, events, approvals and runtime config.
- Every inspected policy is restricted to the `authenticated` role and calls `is_ocued_admin()` for row access or mutation.
- `anon` cannot execute the three `ocued_agent_*` RPCs.
- The three RPCs reject callers without a signed-in administrator identity.
- Claim RPC checks the runtime enable flag and kill switch, serializes access to runtime config, uses `FOR UPDATE SKIP LOCKED`, creates a per-claim UUID token and enforces the configured concurrency cap.
- Lease recovery marks expired runs failed, clears the task claim, and either requeues or fails the task according to the bounded attempt count.
- Heartbeat and finish RPCs require the task/run/token tuple and reject expired or invalid claims.
- Task constraints currently allow only `repository_health`, `student_regression`, `orie_regression` and `documentation`; attempts are capped at five.
- Authenticated users have SELECT/INSERT but no UPDATE/DELETE/TRUNCATE grant on the event table. The privileged database roles retain administrative privileges, as expected.

## Important gaps before an autonomous worker

1. **No independent worker identity is established.** The current claim, heartbeat and finish RPCs require an authenticated OcuEd administrator. The caller-supplied `p_worker_id` is a label, not proof of worker identity. Do not treat a generic n8n credential or a service-role key as a safe substitute.
2. **No allowlist of executable task payloads is yet verified.** The task-type CHECK constraint is a useful first boundary, but execution still needs a deterministic per-type input schema and an explicit list of permitted repository operations.
3. **The event log is append-only for normal authenticated API clients, not absolutely immutable against privileged database roles.** Service-role and database-owner access can still mutate it; keep those credentials out of n8n and the browser.
4. **The live function definitions use `search_path = public, pg_temp`.** Public-schema CREATE is currently denied to anon, authenticated and service_role, and the functions schema-qualify their application tables. Still, harden these SECURITY DEFINER functions to a minimal trusted search path (prefer `pg_catalog` plus fully qualified application references) as a separately reviewed security migration.
5. **Migration-source reconciliation is incomplete.** The live migration history contains `master_agent_control_plane_024`, `master_agent_resumable_worker` and `master_agent_worker_claim_hardening`, but the matching source files were not found in the repository migration directory during this audit. Do not create a replacement migration until the authoritative source is recovered and compared.
6. **Security advisor findings elsewhere in the project remain open.** The staging advisor reported seven anonymous-callable SECURITY DEFINER functions in other features and multiple authenticated-callable SECURITY DEFINER functions. These are outside this agent-only audit and require separate owner-reviewed triage.

## Safe next implementation sequence

1. Recover and version the exact SQL source for the three existing Master Agent migrations.
2. Add migration-source/live-catalog drift tests for table columns, RLS policies, grants, RPC signatures, constraints and function definitions.
3. Design a separate worker authentication mechanism that does not impersonate an administrator and does not expose the Supabase service-role key to n8n.
4. Define strict task schemas and deterministic adapters for each allowed task type. Start with repository tests and read-only health checks only.
5. Add concurrency, retry, replay, stale-lease and kill-switch tests against an isolated test database.
6. Only after review, add a staging-only worker credential path and prove that unauthenticated, non-admin and stale-token calls fail.
7. Keep production deployment, migrations, security-policy changes, destructive operations and external data transfer behind explicit owner approval.

## Evidence boundaries

This report records schema and privilege metadata, function definitions, policy expressions, aggregate task counts and runtime flags. It does not contain student data, thesis content, credentials, tokens or secret values.

The Supabase security advisor also reported leaked-password protection disabled; the project history indicates this setting may require a paid plan. It is not changed here.
