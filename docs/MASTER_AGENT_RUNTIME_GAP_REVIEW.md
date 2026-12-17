# Master Agent runtime gap review

Date: 2026-12-16

## Decision

Do not enable or deploy the worker from the current PR #38 implementation yet. Its resumable queue primitives are a useful foundation, but the RPC authorization contract does not currently support a genuinely independent server-side worker, and the runtime safety gate has no supported owner-controlled transition.

This review is based on the source files in PR #38:
- `supabase/migrations/20261216_025_master_agent_resumable_worker.sql`
- `supabase/migrations/20261216_026_master_agent_worker_claim_hardening.sql`
- `tests/rls/rls_tests_master_agent_worker.sql`
- `docs/MASTER_AGENT_WORKER.md`

No database or deployment was changed during this review.

## Blocking findings

### 1. The claim RPC is authenticated-admin-only, not worker-authenticated

The claim, heartbeat and finish functions all reject calls when `auth.uid()` is null and require `public.is_ocued_admin()`. That is appropriate for an interactive administrator, but a server-side worker using a non-user service identity does not naturally have an administrator user JWT. The current contract therefore does not establish a viable unattended worker identity.

Do not solve this by placing an administrator JWT or service-role key in the browser, GitHub repository, task payload, or logs. A separate server-side worker identity and narrow authorization mechanism must be designed and tested.

### 2. Runtime gate is permanently default-off in the proposed interface

The migration creates `ocued_agent_runtime_config` with `enabled=false` and `kill_switch=true`, revokes authenticated INSERT/UPDATE/DELETE, and provides no owner-only configuration RPC. This is safe as a default, but leaves no reviewed operational mechanism to enable the runtime or release the kill switch. Do not weaken table grants to make it convenient. Design a narrow, audited, owner-authorized control operation with explicit validation and tests; keep it out of the browser.

### 3. Current SQL test is catalog-focused, not behavioral concurrency proof

The worker RLS test checks catalog, grants, default-off configuration and RPC signatures. It does not exercise two simultaneous claimers, lost-response idempotency, stale-lease recovery, token replay, heartbeat expiry, retry backoff, or kill-switch races. Those need isolated-database integration tests before any worker can be enabled.

### 4. The task payload contract needs an execution boundary

The claim response includes task title and task type, but a worker must not interpret arbitrary task text as shell commands or SQL. The executor must map each allowlisted task type to fixed code and fixed argument construction, with no arbitrary command field. The worker must not receive student/manuscript content or production credentials.

## Required next implementation sequence

1. Agree and implement a server-only worker identity that cannot be forged by a browser client and does not require exposing a user JWT or service-role secret.
2. Add an owner-only, audited runtime-control RPC with a hard default-off state, bounded concurrency and a kill-switch path. It must not permit arbitrary configuration.
3. Add isolated integration tests for duplicate concurrent claims, idempotency replay, stale leases, expired-token rejection, retry cap/backoff, heartbeat, finish, kill switch and unauthorized callers.
4. Add a minimal worker adapter that only maps the four fixed task types to existing provider-free scripts. Do not add AI, arbitrary shell, student data access or deployment capability.
5. Keep the worker disabled until the security review, negative tests and staging smoke test pass. Production remains out of scope.

## Existing work to preserve

PR #38 already contains the four `ocued_agent_*` control-plane tables, staging deployment notes, the read-only Intelligence panel, lease/heartbeat/finish SQL, and worker catalog tests. Reuse and consolidate that work; do not create duplicate tables or a second dashboard.

PR #69 is a separate provider-free GitHub Actions orchestrator. It is not a Supabase queue worker and does not consume `ocued_agent_tasks`.

## Validation performed for this review

- Inspected the current `main` task queue and project checkpoint.
- Inspected PR #38 file list and the worker claim/hardening migrations, worker documentation and worker RLS test.
- Confirmed the three RPCs require an authenticated administrator and the runtime configuration is not writable through the authenticated client grants.
- No SQL was executed, no migration was applied, no credentials were read, and no tests are claimed as run.
