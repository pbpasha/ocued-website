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
4. **There is a source/live `search_path` discrepancy.** The authoritative candidate source migrations are present in PR #72 (`20261215_024_master_agent_control_plane.sql`, `20261216_025_master_agent_resumable_worker.sql`, and `20261216_026_master_agent_worker_claim_hardening.sql`). They declare an empty function `search_path`; the live catalog reports `public, pg_temp` for the three SECURITY DEFINER RPCs. Public-schema CREATE is denied to anon, authenticated and PUBLIC, reducing immediate shadowing exposure, but source/live parity is not complete. Do not silently alter staging or production; reconcile this in a separately reviewed staging-only change.
5. **Behavioral testing still has gaps.** PR #96 adds important edge-case tests, but CI must pass and a true multi-session simultaneous-claim race test remains outstanding.
6. **Security advisor findings elsewhere in the project remain open.** The staging advisor reported seven anonymous-callable SECURITY DEFINER functions in other features and multiple authenticated-callable SECURITY DEFINER functions. These are outside this agent-only audit and require separate owner-reviewed triage.

## Safe next implementation sequence

1. Review PR #72 as the canonical source for migrations 024–026 and PR #96 as its source/live audit and behavior-test extension; avoid creating replacement migration files.
2. Consolidate the stacked Master Agent PR chain (#72, #89, #91, #94, #96) with CI and ancestry checks before merging any part.
3. Add a genuine multi-session simultaneous-claim race test and source/live catalog parity assertions.
4. Reconcile the empty-vs-`public, pg_temp` function search_path discrepancy in a reviewed staging-only migration after security review.
5. Design a separate worker authentication mechanism that does not impersonate an administrator and does not expose the Supabase service-role key to n8n.
6. Define strict task schemas and deterministic adapters for each allowed task type. Start with repository tests and read-only health checks only.
7. Keep production deployment, migrations, security-policy changes, destructive operations and external data transfer behind explicit owner approval.

## Evidence boundaries

This report records schema and privilege metadata, function definitions, policy expressions, aggregate task counts and runtime flags. It does not contain student data, thesis content, credentials, tokens or secret values.

The Supabase security advisor also reported leaked-password protection disabled; the project history indicates this setting may require a paid plan. It is not changed here.


## CI failure investigation (2026-12-16 follow-up)

PR #72's earlier CI failure was traced in its workflow logs to generated deploy SQL: PostgreSQL stopped at `payload jsonb not null default '{}'::jsonb` because preceding PL/pgSQL dollar-quote blocks were not terminated. The same malformed generated bundle also caused the ORIE deploy test to stop. The RLS behavior suite itself reported 286 passed before the deploy-file parser rejected migration 023's transaction-boundary shape.

PR #85 proposes a focused repair in `deploy/02_ocued_deploy.sql` (five `$;` terminators corrected to `$$;`) and adds an early regression assertion. Its provider-free application regression and staging build checks passed on its head, but PR #85 is based on an older commit and is not automatically included in PR #72/#96. Do not assume the fix is present in the canonical worker chain; reconcile the exact patch and rerun the complete current-head CI before consolidation.

PR #96's own provider-free application regression and staging build checks passed on its head. Its behavior suite additions still need the full PostgreSQL/deploy CI path to be confirmed on the final consolidated head.
