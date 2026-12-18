## 2026-12-17 — Follow-up generated core bundle corrections

- Run #1389 on earlier commit f581003 still failed reproducibility and identified three residual differences: truncated event_type check, an extra blank line before ocued_agent_finish, and an extra blank line before the final transaction commit.
- Corrected those exact fragments on the existing PR #96 branch. Latest bundle commit: 4d2f76f12d07d28b2ee2a23a751ea6d01f8361e7.
- No workflow run has yet been returned for the latest commit; exact-head PostgreSQL validation remains pending. No local generator/test pass is claimed.

## 2026-12-17 — Generated core deployment artifact repaired from exact CI diff

- PR #96 exact-head safe checks #271 passed. ORIE PostgreSQL run #1383 passed core RLS/deployment assertions (291/291) and ORIE migration/security/workflow assertions (227/227), then failed at the core deploy bundle reproducibility check and SQL parse.
- The CI diff showed a truncated Master Agent event_type constraint and stale duplicated SQL between two transaction commit markers. Repaired the exact observed differences on the existing PR #96 branch: restored the full anchored event_type expression and removed the stale duplicated fragment, leaving one final commit marker.
- Commit: f581003ede87748a50473276576786ef03a70e8d. Exact-head PostgreSQL run #1389 is in progress; no pass is claimed yet.
- Rechecked OcuEd-Staging read-only: claim/heartbeat/finish RPCs exist, remain admin-JWT-gated, and service_role EXECUTE alone cannot satisfy their body checks. Runtime remains disabled with kill switch engaged, concurrency 1 and lease 300s. No worker function is deployed.
- No live writes/migrations, production changes, secrets, deployments, worker activation, external model calls, student/manuscript access or paid resources.

## 2026-12-17 — Correct generated core deploy migration ordering

- Exact-head PostgreSQL run #1371 passed core RLS (291/291) and ORIE migration/security/workflow (227/227), then failed the ORIE deployment test's bundle reproducibility check.
- Diagnosed the generated bundle carried from PR #85: Master Agent migrations 024–026 were appended after later migrations and included nested transaction starts. Reordered these sections in PR #96 to match the filename order used by `deploy/build_deploy.sh`, and retained one outer transaction.
- Exact-head PostgreSQL validation of the corrected artifact is pending. No live database changes or deployment.

## 2026-12-17 — Reconcile PR #85 generated SQL fix with PR #96 lifecycle audit

- Diagnosed PostgreSQL run #1364: core RLS 291/291 and ORIE migration/security 227/227 passed; ORIE deploy test failed applying the five-terminator-stale generated core bundle.
- Verified PR #85's generated bundle contains five corrected `$$;` terminators and its regression script verifies reproducibility plus absence of standalone `$;`.
- Carried the repaired generated bundle and regression guard into PR #96's existing audit branch for exact-head PostgreSQL validation. PR #85 remains open; no merge or retarget.
- No database writes, migrations, deployments, secrets, production changes, worker activation, external model calls or paid resources.

## 2026-12-17 — Isolate retry test from queued concurrency fixture

- Inspected exact-head PR #96 PostgreSQL run #1354. The lifecycle heartbeat, mismatched-run rejection, successful finish, terminal-key replay, post-finish heartbeat and two-session concurrency assertions passed; the retry assertion failed because the synthetic concurrency task `...0004` remained queued and could be claimed before retry task `...0002`.
- Updated the disposable SQL test to cancel only that synthetic concurrency fixture after its limit assertion, using the test database owner, then restore the admin test identity. This isolates the subsequent retry test without modifying any RPC or migration.
- PR #96 head before correction: `762c728225945d99265a98dc688ea3e479d60775`; exact-head PostgreSQL run #1354 failed (291 passed, 1 failed). New validation is pending.
- Fresh read-only staging confirms lifecycle RPCs remain admin-gated; migrations 024–026 are present; proposed worker helper/function absent; runtime disabled, kill switch engaged, concurrency 1, lease 300 seconds. No live DDL or data rows queried.
- No live database writes, migrations, secrets, deployments, production changes, external model calls or student/manuscript access.

## 2026-12-17 — Correct lifecycle finish test ordering

- Inspected exact-head PR #96 PostgreSQL run #1350. The suite reached the lifecycle behavior test and failed at successful finish with `claim_expired_or_invalid`: the fixture had cancelled the claimed task before testing the mismatched-run and finish paths.
- The RPC correctly rejected a cancelled task. Updated the disposable test to check mismatched run ID while the claim is active, finish the task successfully, then assert that the completed idempotency key cannot be reused. No RPC/migration/live database code changed.
- PR #96 head before correction: `50ea30906cc88f506ee56f194110503abb2c745a`; safe checks #249 passed, PostgreSQL #1350 failed. Await a new exact-head PostgreSQL result.
- Fresh read-only staging: lifecycle RPCs exist and remain authenticated-admin-gated; runtime disabled, kill switch engaged, concurrency 1, lease 300s; no independent worker function deployed.
- No staging writes, migrations, secrets, deployments, production changes, external model calls or student/manuscript data access.

## 2026-12-17 — Fix lifecycle heartbeat test ordering

- The PostgreSQL regression run #1343 failed at the valid-heartbeat assertion because the terminal-idempotency fixture cancelled the active task before heartbeat was exercised.
- Reordered the disposable test so a valid active claim is heartbeated first; only then is its task cancelled to test terminal idempotency-key reuse. This preserves both intended assertions and changes no RPC or live database code.
- Exact failing run: https://github.com/pbpasha/ocued-website/actions/runs/49994080589. The corrected branch push triggers the existing `audit/**` PostgreSQL workflow; await its exact-head result.
- Fresh staging read-only evidence: project ACTIVE_HEALTHY; lifecycle RPCs exist and still require authenticated admin identity; helper `ocued_agent_is_admin_or_service_role()` is absent; runtime remains disabled with kill switch engaged (concurrency 1, lease 300s). The proposed OIDC worker authorization migration/function remains undeployed.
- No staging writes, migrations, secrets, deployments, production changes or student/manuscript data access.

## 2026-12-17 — PostgreSQL regression enabled for stacked audit branches

- Found why PR #96 had no exact-head PostgreSQL result: its base is the PR #72 feature branch, while the existing PostgreSQL workflow only triggered on pull requests targeting main or pushes to feature/orie-engine and work/**.
- Added the narrowly scoped `audit/**` push branch filter to the existing PostgreSQL workflow. This reuses the same disposable database regression suite; no new workflow, credentials, services or paid runner.
- Recorded exact-head CI: PR #127 `9c141230...` passed all four workflows (#244, #288, #1372, #1338); PR #96 `a6117f11...` safe checks #239 passed but PostgreSQL was not triggered.
- Live staging rechecked read-only. RPCs remain admin-gated and runtime disabled. Source migrations set empty SECURITY DEFINER search_path while live catalog reports `public, pg_temp`; no live change made.
- The next push on `audit/master-agent-rpc-source-live-parity` will exercise the full PostgreSQL suite. No test pass is claimed for this new trigger until the run finishes.

## 2026-12-17 — deterministic claim-race fixture isolation

- Tightened the disposable PostgreSQL two-session claim race in `tests/rls/run_rls_tests.sh`: after resetting any in-progress fixtures, the test cancels pre-existing queued fixtures before inserting its two uniquely identified synthetic race tasks.
- This prevents unrelated seed/earlier tasks from being claimed first and makes the race assertion exercise only the intended pair. The change is confined to the throwaway local PostgreSQL test cluster.
- No live database, task data, student/manuscript records, credentials or secrets were accessed or changed. CI must validate the updated PR head.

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


## 2026-12-16 — Master Agent source/live audit and lifecycle edge cases

- Read-only staging catalog audit confirmed existing claim/heartbeat/finish RPCs, admin checks, anon EXECUTE denial, authenticated EXECUTE, RLS/grants, bounded constraints, partial unique idempotency indexes and disabled runtime config.
- Identified a source/live function search_path discrepancy (migration source empty; live `public, pg_temp`). Recorded for review; no database changes.
- Expanded synthetic disposable-PostgreSQL behavior tests for cross-worker key reuse, single-run concurrency ceiling, terminal-key reuse, mismatched run ID and heartbeat after completion.
- CI is pending; no pass claimed. No staging writes, production changes, secrets, worker activation or student/manuscript access.


## 2026-12-16 — PR chain and verification checkpoint

- Confirmed PR #94 safe CI run #81 passed, including the Master Agent fixed-command execution adapter test.
- Reviewed the changed-file overlap: PRs #89, #91 and #94 are incremental changes to the same executor/test files; PR #72 is the self-contained control-plane and existing Intelligence-panel candidate; PR #38 overlaps older Intelligence work and remains open.
- Opened PR #96 for staging source/live audit evidence and additional synthetic lifecycle edge-case regression assertions. Its CI was not yet visible at checkpoint; no pass claimed.
- No PRs merged, no runtime activation, no secrets or deployment changes.


## 2026-12-17 — OADE concurrent claim regression

- Added a disposable-PostgreSQL multi-session race test to `tests/rls/run_rls_tests.sh`. Two authenticated claim sessions wait behind a deterministic lock barrier on the singleton runtime row; the test requires exactly one successful claim and one `concurrency_limit` response.
- The test harness restores runtime defaults to disabled, kill switch engaged, one concurrent run and a 300-second lease after the race.
- Updated the staging audit and durable queue. GitHub Actions validation for this new test is pending.
- No live database changes, credentials, deployment, worker activation, or student/manuscript data access.


## 2026-12-17 — Correct terminal idempotency test fixture

- Diagnosed PR #96 PostgreSQL run #1342: 291 assertions passed; the terminal idempotency assertion failed because its setup cancelled an unrelated queued concurrency fixture rather than the task associated with the captured active claim.
- Updated the disposable test to cancel the actual claimed task using the task ID in `test.ma_claim`. This tests the intended terminal replay behavior without changing RPC implementation or live data.
- Commit: `51cc63d517762b0a54ac87700c353306c06fe9b9`. Exact-head CI remains pending.


## 2026-12-17 — PR #96 lifecycle suite passed; separate deploy bundle remains failing

- Exact-head PostgreSQL run #1358 executed the core disposable PostgreSQL suite: 291 passed, 0 failed, including the Master Agent lifecycle assertions and retry/expired-lease recovery. The ORIE migration/security suite also passed 227/227.
- The overall workflow failed only in its final separate ORIE deployment-bundle test, where the combined core deploy SQL raised a syntax error near the JSONB `'{}'::jsonb` default around generated line 4020. This is not a failure in the lifecycle behavior assertions; the generator/delimiter issue remains to be diagnosed before claiming the full PostgreSQL workflow is green.
- Live staging was inspected read-only. All five Master Agent tables have RLS enabled; lifecycle RPC source/live search_path discrepancy remains unresolved. Runtime remains disabled with kill switch engaged. No live writes or deployments.


## 2026-12-17 — traced deploy-bundle parser failure to existing PR #85

- Follow-up review identified the exact root cause of PR #96 run #1358's final deploy test failure: five PL/pgSQL dollar-quote terminators in generated `deploy/02_ocued_deploy.sql` were truncated to `$;` instead of `$$;`. PostgreSQL then parsed subsequent SQL out of the function body and reported a later syntax error at the JSONB `'{}'::jsonb` default.
- Existing PR #85 already proposes these five delimiter repairs plus an early test guard. Its safe-check workflow passed (run ID 49736857779); no PostgreSQL run was found for that head. PR #85 is currently non-mergeable and based on an older PR #72 commit, so it must be reconciled and tested before integration.
- PR #96's own core lifecycle suite remains verified at 291/291, and the ORIE migration/security suite at 227/227. Full PostgreSQL workflow is not green yet.

## OADE run evidence — 2026-12-17 18:02 IST

- Rechecked repository metadata, open PRs, current durable files, exact-head Actions and live OcuEd-Staging. Main's durable state remains stale because PR #103 is still open and currently conflicting; its branch must be reconciled rather than assumed integrated.
- PR #96 head before this repair: b328f2a5069ffdbc43057bf47de93977edf96e0f. Exact-head safe checks #262 passed. PostgreSQL run #1376 failed only in ORIE deploy reproducibility/application after core RLS 291/291 and ORIE migration/security 227/227 passed.
- Inspected run #1376 job log. The checked-in deploy bundle differed from deterministic generator output in six exact places: one Master Agent event_type regex omitted its terminal $ anchor, and five SECURITY DEFINER function openers were as $ rather than as $$. The generator output had the correct forms. This is the verified cause; the later JSONB parse error was downstream.
- Corrected only deploy/02_ocued_deploy.sql on this existing PR #96 branch. Exact guarded replacements: 1 regex anchor and 5 dollar-quote openers. Verified in-memory that all five corrected openers exist and no truncated opener remains. Commit: e164613d05ae6acddd13366c8aedb53fc4098fc0. Full PostgreSQL reproducibility/application CI is pending; no pass claimed.
- Live staging project is ACTIVE_HEALTHY. All five ocued_agent_* tables have RLS enabled (not FORCE RLS); policy counts: approvals 3, events 2, runs 3, runtime_config 1, tasks 3. Claim/heartbeat/finish definitions remain SECURITY DEFINER with search_path=public, pg_temp; anon EXECUTE false and authenticated EXECUTE true. Their bodies require auth.uid() and is_ocued_admin(). Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. Migration history includes Master Agent 024–026; Edge Functions include ocued-intelligence v4 and no ocued-agent-worker.
- Source/live search_path discrepancy remains unresolved and requires a reviewed migration proposal. No live DDL, task rows, student records or manuscript content were accessed. No secret operations, worker activation, external model calls, production changes or paid resources.
- Current GitHub billing documentation reconfirmed: standard hosted runners in public repositories are free; larger runners are billed. Account-level billing was not inspected. Source: https://docs.github.com/en/actions/concepts/billing-and-usage (accessed 2026-12-17).


## 2026-12-17 — Correct final generated Master Agent dollar-quote mismatch

- Exact-head PR #96 PostgreSQL run #1397 passed core RLS/deployment assertions 291/291 and ORIE migration/security assertions 227/227, then failed deterministic deploy-bundle comparison because `deploy/02_ocued_deploy.sql` still contained one standalone `$;` where migration generation produced `$$;` for `ocued_agent_claim_next`.
- Corrected exactly one remaining terminator on the existing PR #96 branch; no migration source or live database was changed. Await a new exact-head PostgreSQL run; no pass is claimed.
- Rechecked staging read-only: existing RPCs remain admin-JWT-gated; service_role EXECUTE grant does not bypass the `auth.uid()`/`is_ocued_admin()` function-body check. Runtime remains disabled with kill switch engaged; migration 027 and worker Edge Function are not live.
- PR #114 exact-head safe, ORIE and PostgreSQL workflows (#243, #1371, #1337) passed, but it remains draft and undeployed pending migration/credential review.

## 2026-12-17 — Final exact-line correction in generated core deploy bundle

- After PostgreSQL run #1397, confirmed one remaining line exactly `$;` in the generated `ocued_agent_claim_next` function block. Replaced it with `$$;` using an exact single-match guard; verified zero truncated terminator lines remain in the edited file.
- Final correction commit: `3b78d1bf7f2fa562b42809558d1d3119dfe1c131`. PostgreSQL run #1403 is pending; no pass is claimed.


## 2026-12-18 — Master Agent negative authorization tests

- Added disposable PostgreSQL tests proving anon cannot EXECUTE claim, heartbeat or finish, and authenticated non-admin users are rejected by all three RPC bodies.
- The tests use synthetic UUIDs and the local disposable harness only. Exact-head PostgreSQL CI is pending; no live database calls or writes were made.
