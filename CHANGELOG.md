## 2026-12-18 — Scope Deno read permission for OIDC workflow identity test

- Inspected PR #114 workflow job logs. The new test reads the checked-in worker workflow to prevent OIDC fixture drift, but Deno's default test permissions denied that read.
- Granted `--allow-read=.github/workflows/ocued-agent-worker.yml` to the two existing Deno test invocations (safe checks and ORIE regression). This is a single-file read grant, not broad filesystem access.
- Prior results: PR #114 PostgreSQL passed; safe checks and ORIE regression failed at the same permission boundary after six OIDC tests passed. Exact-head CI for this correction is pending.
- No worker deployment, migration, secrets, runtime enablement or provider calls.

## 2026-12-17 — Pin OIDC worker token destination to staging

- Added a fail-closed workflow step that compares the configured worker URL to the exact OcuEd-Staging Edge Function endpoint before requesting a GitHub OIDC token.
- Added a provider-free regression assertion that destination validation precedes token acquisition and matches the reviewed staging URL.
- Wired the worker OIDC handler tests and task executor contract tests into the existing safe-check workflow. No new runner, schedule, secret, database change or deployment was added.

## 2026-12-17 — Require immutable GitHub OIDC subject in worker gateway

- The staging worker gateway now checks the exact default immutable `sub` claim (owner ID + repository ID + configured branch) in addition to the separate signed repository identity and workflow claims.
- Added negative Deno tests for mismatched repository ID, owner ID, immutable subject and legacy name-only subject; all must be rejected before an RPC call.
- Provider-free source change only. No OIDC settings, secrets, database schema, deployment or runtime configuration changed. CI validation is pending.

## 2026-12-16 — Master Agent periodic lease renewal

- Added a non-overlapping 60-second heartbeat loop around the allowlisted task runner. Each renewal obtains a fresh GitHub Actions OIDC token and calls only the existing worker heartbeat endpoint.
- A failed renewal terminates the child process so work cannot continue after lease loss. Added deterministic Node tests for repeated renewals, failure propagation and invalid intervals.
- Source-only on the existing OIDC worker PR branch. CI has not yet validated this change; no staging migration/function deployment or runtime activation occurred.

# OcuEd development changelog

## 2026-12-18 — OIDC worker test fixture aligned with real workflow

- Found that PR #114's OIDC handler test fixture referred to `.github/workflows/ocued-task-execution.yml`, but the actual workflow is `.github/workflows/ocued-agent-worker.yml`. This mismatch meant the test could validate a synthetic path instead of the checked-in worker workflow.
- Corrected the fixture and added a Deno regression test that reads the checked-in workflow, verifies `id-token: write`, and checks the exact `workflow_ref` used by the fixture.
- Live staging recheck: migrations 024–026 are present; proposed migration 027 and `ocued-agent-worker` are not deployed. Existing three lifecycle RPCs retain admin checks and the runtime remains disabled.
- PR #146 exact-head four-workflow CI is now green; its branch remains four commits behind main and requires a reviewed refresh.
- Source-only change on the existing PR #114 branch. No deployment, migration, secret change, provider call or worker activation. Exact-head CI pending.


## 2026-12-16 — Master Agent recovery foundation

- Added `PROJECT_STATE.md` as the durable evidence-based current-state checkpoint.
- Added `TASK_QUEUE.md` with ordered implementation work and explicit approval gates.
- Added `docs/MASTER_AGENT_OPERATIONS.md` documenting the intended task lifecycle, worker allowlist, security requirements, zero-cost strategy and chat recovery process.
- Confirmed that the existing staging Master Agent control-plane tables and read-only Intelligence status endpoint already exist; no duplicate schema or dashboard was introduced.
- Recorded that the independent worker is not implemented and the runtime remains disabled.
- No Supabase data/schema, Cloudflare Worker, production resource, secret or deployment was changed.
- Validation in this batch: documentation and repository state inspection only; no application test suite was run because application code was not changed.

## 2026-12-16 — preliminary staging control-plane audit

- Read the live RLS policy and table-grant catalog for the four existing Master Agent tables.
- Confirmed the inspected policies are admin-gated for authenticated users; events have authenticated INSERT/SELECT only and no authenticated UPDATE/DELETE grant.
- Found no public-schema task/agent RPC in the inspected function-name query; atomic task claiming/leases are not implemented.
- Audit remains incomplete pending source-to-live constraint comparison and negative authorization tests.
- Read-only inspection only; no database writes.

## 2026-12-16 — first independent safe runner activated

- Merged PR #68 to `main` (merge commit `4f0cdb83372cd6e4de6247e84845bd56376d648a`).
- Activated `.github/workflows/ocued-safe-checks.yml` for pull requests, manual dispatch, pushes to `main`, and a daily UTC schedule.
- The provider-free application regression workflow passed on PR run #4 (GitHub Actions run `49700127446`).
- Student Launch regression passed on the same PR head; real PostgreSQL RLS regression passed; ORIE PostgreSQL regression passed; ORIE scheduler/UI and PostgreSQL security/deployment regression passed.
- A first broad legacy `tests/run_all.sh` attempt exposed pre-existing stale test expectations and was not green. The scheduled workflow was narrowed to independently validated suites; dedicated PostgreSQL workflows remain responsible for database/security regression.
- The active runner uses read-only repository permissions and has no Supabase credentials, production access, external AI provider or deployment job.
- This is the first independent deterministic runner, not yet the Supabase task processor or an autonomous coding agent.


## 2026-12-16 — resumable Master Agent worker foundation

- Opened PR #72 from current `main`: adds migrations 024–026, worker safety regression SQL and implementation notes.
- Implemented an allowlisted technical task type, atomic `SKIP LOCKED` claim, active-claim idempotency, bounded lease/heartbeat, stale-lease recovery, capped exponential retries, run/event recording and a concurrency ceiling.
- Added a singleton runtime safety gate that defaults to disabled with kill switch engaged; authenticated clients have read-only access to the config.
- Applied migrations 024–026 to OcuEd-Staging only. The worker catalog/RLS/grant regression SQL passed.
- An authenticated-admin smoke test confirmed the claim RPC returns `runtime_disabled`; no task was claimed.
- No worker, scheduler, model provider, external API, production migration, production deployment or production data change.


## 2026-12-16
- Added read-only OcuEd Intelligence admin panel integration for Master Agent runtime/task health; no runtime controls or execution enablement.
- Hardened worker RPC SECURITY DEFINER search paths to the empty path following CI feedback.


## 2026-12-16 — Master Agent lifecycle behavior tests

- Added synthetic PostgreSQL regression coverage for default-disabled runtime, non-admin denial, claim/idempotency, heartbeat, successful completion, retry backoff, kill switch and expired-lease recovery.
- The test is discovered by the existing disposable PostgreSQL RLS harness; no staging or production data is used.
- CI validation is pending; no test pass is claimed yet.


## 2026-12-16 — PostgreSQL RLS harness compatibility

- Added the Supabase Storage `storage.foldername(text)` helper to the disposable PostgreSQL test stub after CI showed the thesis-intake storage migration depended on it.
- Test-only change; no production migration, storage policy, database or student data was changed.
- Awaiting a fresh full PostgreSQL CI run; no pass is claimed.


## 2026-12-16 — GitHub OIDC worker gateway (source only)

- Added the OcuEd GitHub Actions OIDC trust gateway and narrowly scoped service-role RPC authorization for the existing Master Agent control plane.
- Added a manual-only, single-concurrency GitHub Actions worker with fixed task-type allowlists; no arbitrary task commands, model calls, student/manuscript content or service-role credentials enter GitHub Actions.
- Added OIDC verification and handler tests, function-specific JWT configuration, and the migration 027 deployment-bundle entry. Reconciled the deployment bundle with the SQL delimiter fix.
- No staging/production migration, Edge Function deployment, secret setup, repository variable setup, schedule activation or runtime enablement was performed. CI remains the validation gate.

## 2026-12-16 — Fixed Master Agent worker executor entrypoint

- Added the missing `scripts/master-agent/run-task.mjs` entrypoint referenced by the OIDC worker workflow, with four fixed task-type command maps and shell-free child execution.
- Added `tests/master-agent/task-executor.test.mjs` for allowlist boundaries, unknown task rejection, command-copy isolation and failure propagation.
- Combined with the periodic lease supervisor, this resolves two source-level gaps found during PR #114 review. GitHub Actions validation for the latest head is still pending; no pass is claimed.


## 2026-12-17 — Preserve rollback safety in Master Agent disposable-database tests

- The core rollback regression now explicitly verifies that rollback refuses while the disabled Master Agent runtime-config singleton exists.
- The test then removes only the exact default (`enabled=false`, `kill_switch=true`, concurrency 1, lease 300s) from its isolated throwaway PostgreSQL cluster before checking the empty-schema rollback round-trip.
- No live database, staging data or production resource is touched.
