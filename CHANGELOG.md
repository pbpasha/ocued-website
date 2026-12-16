# OcuEd development changelog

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


## 2026-12-16 — provider-free Master Agent execution adapter

- Added a fixed-command task dispatcher for repository health, student regression, ORIE regression and documentation tasks.
- Rejected arbitrary task fields and unsupported task types; disabled shell interpretation and restricted child-process environment.
- Added deterministic contract tests and included them in the existing safe CI workflow.
- Queue polling, authenticated RPC integration and a deployed worker remain unimplemented and disabled. No database, secrets, provider, deployment or production resources were accessed.


## 2026-12-16 — strict Master Agent claim-envelope validation

- Replaced permissive 36-character UUID matching with canonical UUID shape validation and explicit string type checks.
- Required ISO-8601 lease timestamps with timezone information; natural-language and timezone-less date strings are rejected.
- Added deterministic negative and positive contract tests. Runtime remains disconnected and disabled.


## 2026-12-16 — bound Master Agent child-process duration

- Added a 120-second timeout and SIGTERM expiry signal to each fixed allowlisted command.
- Added a contract test for timeout configuration and propagation of spawn timeout errors.
- No queue integration, credentials, database access, deployment or runtime activation.
