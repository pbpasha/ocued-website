## OADE validation update — 2026-12-17 19:09 IST

- [ ] Run #1389 failed on earlier commit f581003 and identified three remaining generated-bundle differences: truncated event_type expression, one extra blank line before ocued_agent_finish, and one extra blank line before final commit. These were corrected in commit 4d2f76f12d07d28b2ee2a23a751ea6d01f8361e7. No workflow run has yet been returned for that latest commit; wait for exact-head PostgreSQL validation.
- [ ] PR #96 currently reports mergeability false against its stacked base #72. Keep open; resolve through reviewed integration, not an automatic retarget or merge.

---

## Current OADE run — 2026-12-17 19:09 IST

1. [ ] Verify PostgreSQL run #1389 on PR #96 commit f581003; it must pass generator byte comparison and full deployment/rollback tests before the bundle defect is complete.
2. [ ] Consolidate the existing #72 foundation and #89 → #91 → #94 executor chain against main. Preserve the existing Intelligence panel and five control-plane tables; do not merge protected PRs or retarget stacked branches without reviewing their full diffs.
3. [ ] Finish source-to-live lifecycle security tests, including negative authorization and real concurrent claim behavior. Existing RPC bodies require auth.uid() and is_ocued_admin(); service_role EXECUTE alone does not establish a worker path.
4. [ ] Review #114 OIDC gateway proposal and migration 027 as source-only. Keep worker disabled; staging has no deployed ocued-agent-worker and runtime remains disabled/kill switch true.
5. [ ] Keep provider registry empty and external AI disabled. Telegram task-level messages remain deferred until an operational worker exists.

---

## OADE run update — 2026-12-17 15:07 UTC

- [ ] PR #96 PostgreSQL run #1354: lifecycle heartbeat, finish, terminal idempotency and two-session concurrency assertions passed; retry assertion failed because the queued concurrency fixture `...0004` was left eligible and was claimed before retry fixture `...0002`.
- [ ] Corrected disposable test isolation: cancel the concurrency fixture after its assertion and before inserting/claiming the retry fixture. Await a new exact-head PostgreSQL run; do not mark the suite green yet.
- [ ] Keep independent worker blocked: live RPC bodies still require authenticated admin identity; proposed OIDC worker migration/helper and Edge Function are not deployed. Runtime remains disabled / kill switch true.

## OADE run update — 2026-12-17 14:05 UTC

- [ ] PR #96 lifecycle PostgreSQL suite: exact-head run #1350 failed at `ocued_agent_finish` because the test cancelled the active claim before the finish assertion. Corrected the disposable fixture to test mismatched-run rejection while active, finish successfully, then test terminal idempotency-key reuse after completion. Await exact-head PostgreSQL CI.
- [ ] Keep worker blocked: staging has no `ocued-agent-worker` Edge Function; existing lifecycle RPCs remain authenticated-admin-only and proposed worker authorization migration is not live. Runtime stays disabled with kill switch engaged.
- [ ] Reconcile source/live SECURITY DEFINER search_path discrepancy only through a reviewed migration; do not change live staging in this audit run.

## OADE run update — 2026-12-17 13:06 UTC

- [ ] PR #96 lifecycle behavior suite: run #1343 exposed a test-order defect: valid heartbeat was attempted after the fixture cancelled the active task. The test now heartbeats while the claim is active, then cancels it for terminal idempotency replay. Await exact-head PostgreSQL run.
- [ ] Keep worker deployment blocked: live `ocued_agent_is_admin_or_service_role()` helper is absent; all three RPC bodies still require authenticated admin identity. Proposed OIDC worker migration is not deployed. Runtime remains disabled/kill switch engaged.
- [ ] Reconcile SECURITY DEFINER search_path source/live discrepancy through a reviewed proposal only; no live DDL.

## OADE run update — 2026-12-17 11:05 UTC

- PR #127 latest exact head `9c1412300d9a4c73478955692ea4007e6564c293`: all four workflows passed (#244, #288, #1372, #1338).
- PR #96 head `a6117f115f5b63db60a90ba1de67beb49bb09313`: safe checks #239 passed; PostgreSQL regression was absent because PR #96 targets the PR #72 feature branch while the workflow only accepted pull requests targeting main.
- Added `audit/**` to the PostgreSQL regression workflow's push branch filter. The next commit to this audit branch should run the full disposable PostgreSQL suite; do not mark the race test passed until that run completes successfully.
- PR #72 is open and GitHub currently reports it not mergeable. Do not force-retarget or merge; resolve its branch conflicts during reviewed consolidation.
- Live staging still has three admin-gated lifecycle RPCs and disabled runtime (kill switch on, concurrency 1, lease 300 seconds). Source/live search_path discrepancy remains unresolved and must be handled by a reviewed migration proposal.

## 2026-12-17 — deterministic claim-race fixture isolation

- Tightened the disposable PostgreSQL two-session claim race in `tests/rls/run_rls_tests.sh`: after resetting any in-progress fixtures, the test cancels pre-existing queued fixtures before inserting its two uniquely identified synthetic race tasks.
- This prevents unrelated seed/earlier tasks from being claimed first and makes the race assertion exercise only the intended pair. The change is confined to the throwaway local PostgreSQL test cluster.
- No live database, task data, student/manuscript records, credentials or secrets were accessed or changed. CI must validate the updated PR head.


# OcuEd — persistent implementation queue

## Current evidence checkpoint — 2026-12-17

- [ ] PR #96 deploy bundle repair: exact-head safe checks #262 passed; PostgreSQL run #1376 exposed deterministic generated-file drift (one regex anchor and five dollar-quote openers). Corrected on PR #96 commit e164613d05ae6acddd13366c8aedb53fc4098fc0; await full PostgreSQL CI.
- [ ] Reconcile PR #103 (stale-state correction) with current main; it is open and GitHub reports a merge conflict. Do not treat its branch contents as current main.
- [ ] Continue RPC security audit and worker credential proof only after the bundle regression is green. Keep runtime disabled.


This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Consolidate the Master Agent PR chain (#38, #72, #89, #91, #94) against current main. PR #72 contains the self-contained existing control-plane + Intelligence panel candidate; #89/#91/#94 are incremental executor/test changes to the same files and PR #94 safe CI run #81 passed. PR #38 overlaps older Intelligence work and remains open. No PRs merged; inspect ancestry and review before any consolidation.
- [ ] Complete the staging `ocued_agent_*` source-to-live audit. Catalog review confirms constraints, partial unique idempotency indexes, RLS/grants and admin-gated RPCs; remaining discrepancy: migration source pins an empty SECURITY DEFINER search path but live catalog reports `public, pg_temp`. Reconcile migration provenance before marking parity complete. See `docs/MASTER_AGENT_STAGING_AUDIT.md`.
- [x] Add durable, resumable task lifecycle semantics: queued → claimed/in_progress → completed/blocked/failed/cancelled, with idempotent claims, bounded retries, stale-run recovery and event history (PR #72; migrations 024–026 applied and verified on staging).
- [x] Define a strict task allowlist for repository health, student regression, ORIE regression and documentation tasks; no arbitrary commands or student/manuscript payloads (PR #72).
- [x] Add a kill switch and concurrency limit. Runtime defaults to disabled with kill switch engaged; concurrency defaults to one (PR #72).
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [x] Add the admin-only read-only Intelligence panel and gateway for truthful worker configuration, task/run counts, active leases, heartbeat, last successful run, pending approvals and safe event metadata (source only; deployment remains pending).
- [ ] Complete behavioral regression coverage for unauthorized access, replay/idempotency, stale-lease recovery, retry backoff, finish semantics and kill-switch enforcement. Initial synthetic PostgreSQL test file added. This batch adds cross-worker idempotency, terminal-key replay, concurrency-ceiling, mismatched-run and post-finish heartbeat rejection assertions. CI validation is pending; approval enforcement and gateway data-minimization assertions remain outstanding. A deterministic two-session PostgreSQL claim race is now included in `tests/rls/run_rls_tests.sh`; its CI result is pending.

## Priority 1 — dependable development workflow

- [ ] Add a single documented development workflow: task intake → scope/allowlist check → implementation → tests → checkpoint → PR.
- [x] Add a provider-free CI workflow for stable application suites on pull requests, main pushes, manual dispatch and daily schedule; it has no deploy job and no secrets.
- [ ] Add the separate Supabase staging task-queue worker after the atomic claim/lease RPC and least-privilege credential path are implemented.
- [ ] Add a concise machine-readable task/result format with schema versioning and payload size limits.
- [ ] Add a recovery guide for a new ChatGPT conversation: read `PROJECT_STATE.md`, then `TASK_QUEUE.md`, then inspect the active PR.
- [ ] Ensure each completed batch updates `PROJECT_STATE.md`, `TASK_QUEUE.md` and `CHANGELOG.md`.

## Priority 2 — future integrations

- [ ] Optional Telegram/JARVIS notification bridge for task status and approval requests. Notifications must not expose student/manuscript data.
- [ ] Optional provider adapter for model-assisted drafting/coding, disabled by default and never required for deterministic tasks.
- [ ] Admin-only task creation and approval UI in the existing Intelligence panel; no duplicate dashboard.
- [ ] Read-only GitHub PR/CI status in the admin panel.

## Approval gates — never automate around these

- Production deployments or merges to production.
- Production database migrations, grants, RLS, Auth or security-policy changes.
- Secret or credential creation, rotation or disclosure.
- Destructive data operations or student/manuscript data export.
- Publishing student work or academic content externally.
- Paid services, API usage, subscriptions, billing changes or new paid infrastructure.
- Enabling a model provider or sending OcuEd/student data to an external model.

## Blocked pending evidence

- The active GitHub Actions runner executes tests only; it is not yet a Supabase task processor or AI coding agent. Atomic claim/lease RPCs now exist, but a secure staging-only worker credential path and worker deployment are still required. AI code generation needs an authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.


## Latest automation checkpoint — 2026-12-16

- PR #96: https://github.com/pbpasha/ocued-website/pull/96 — source/live audit and additional synthetic lifecycle edge-case tests. Stacked on PR #72; CI pending at checkpoint.
- PR #94 safe CI run #81 passed, including the fixed-command adapter test.
- Staging runtime remains `enabled=false`, `kill_switch=true`, one concurrent run, 300-second lease. No independent worker credential path has been proven.
- PR #95 Telegram delivery remains blocked on owner-provided repository secrets `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID`; no secret values were accessed.


## 2026-12-17 — PR #96 PostgreSQL failure follow-up

- Exact-head PostgreSQL run #1342 on `b17b0b9...` executed 291 assertions successfully and exposed one fixture error in the terminal idempotency test.
- The test cancelled task `...0004` (the concurrency fixture) instead of the claimed task referenced by `test.ma_claim`; the claim RPC correctly returned its active idempotent replay.
- Updated the test to cancel the task ID extracted from the captured claim envelope. No RPC/migration or live database change.
- New commit `51cc63d517762b0a54ac87700c353306c06fe9b9`; re-run the PostgreSQL suite and retain this task as pending until exact-head success.


## 2026-12-17 — exact-head lifecycle regression evidence

- PR #96 PostgreSQL run #1358 (head `16ec556c34304e82e32798382c45574e17807028`) completed the core disposable PostgreSQL RLS/deployment suite with **291 passed, 0 failed**. This includes the Master Agent lifecycle tests, including the retry and lease-recovery assertions. The ORIE migration/security suite also passed **227/227**.
- The overall job failed afterward in the distinct ORIE deploy-bundle integration test: the combined `deploy/02_ocued_deploy.sql` produced a syntax error near the JSONB default `'{}'::jsonb` around line 4020. Do not attribute this failure to the lifecycle tests or report the full PostgreSQL workflow as passing. Investigate the generated deploy bundle separately (existing deployment-bundle issue is tracked outside this audit).
- Keep the overall regression-validation item open until the deploy-bundle issue is resolved and the full workflow passes. Remaining lifecycle audit work: explicit approval-enforcement coverage and gateway data-minimization checks.


## 2026-12-17 — deploy-bundle failure root cause linked to existing PR #85

- Follow-up inspection of PR #85 confirms the final failure in PR #96 run #1358 is caused by five truncated PL/pgSQL dollar-quote terminators (`$;` instead of `$$;`) in the generated core deployment bundle. The reported syntax error at the later JSONB default is downstream of the malformed function delimiter.
- PR #85 already proposes the five repairs and an early regression guard. Its exact head `f5e42459f3ad39e40c6452327fe95b10116a342b` passed OcuEd safe checks (run ID 49736857779), but no PostgreSQL run was returned for that head. GitHub currently reports PR #85 non-mergeable and its base SHA predates the current PR #72 head; reconcile before integration.
- PR #96 lifecycle suite itself is green (291/291 core PostgreSQL assertions; 227/227 ORIE migration/security assertions). Keep overall CI pending until the existing #85 fix is reconciled and the full PostgreSQL workflow passes.


## 2026-12-17 17:09 IST — OADE current run

- Priority action: reconcile the existing PR #85 generated core deploy bundle repair with PR #96's lifecycle audit branch because exact-head PostgreSQL run #1364 failed only in the ORIE deploy step after core RLS 291/291 and ORIE migration/security 227/227 passed.
- Verified PR #85 head has five fixed dollar-quote terminators and a generated-bundle reproducibility guard. The repaired generated bundle and ORIE deploy test guard are now carried on PR #96's existing branch; no duplicate PR created.
- Await exact-head PostgreSQL regression on the new PR #96 commit. Do not mark PR #85 validated from its safe-check-only run.
- Current staging remains ACTIVE_HEALTHY; lifecycle RPCs exist and still require authenticated admin identity. Runtime remains disabled, kill switch true, concurrency 1, lease 300 seconds. No worker function or independent worker activation.


## 2026-12-17 — current run: generated bundle order repaired

- PR #96 PostgreSQL run #1371: core RLS 291/291 passed; ORIE migration/security/workflow 227/227 passed; ORIE deployment step failed the new reproducibility guard. The failure was due to migrations 024–026 being appended out of filename order and retaining nested transaction starts in the copied PR #85 artifact.
- Corrected the existing PR #96 generated bundle: 23 migration sections now follow filename order; one outer begin/commit remains. Kept the existing reproducibility/terminator regression guard.
- Await exact-head ORIE PostgreSQL validation before marking the deploy bundle fixed. PR #85 remains open/non-mergeable; its partial artifact was not treated as a complete integration.
- Live staging still has the three admin-gated lifecycle RPCs and runtime disabled/kill-switch true/concurrency 1/lease 300 seconds. No worker deployment or activation.

## OADE run evidence — 2026-12-17 18:02 IST

- Rechecked repository metadata, open PRs, current durable files, exact-head Actions and live OcuEd-Staging. Main's durable state remains stale because PR #103 is still open and currently conflicting; its branch must be reconciled rather than assumed integrated.
- PR #96 head before this repair: b328f2a5069ffdbc43057bf47de93977edf96e0f. Exact-head safe checks #262 passed. PostgreSQL run #1376 failed only in ORIE deploy reproducibility/application after core RLS 291/291 and ORIE migration/security 227/227 passed.
- Inspected run #1376 job log. The checked-in deploy bundle differed from deterministic generator output in six exact places: one Master Agent event_type regex omitted its terminal $ anchor, and five SECURITY DEFINER function openers were as $ rather than as $$. The generator output had the correct forms. This is the verified cause; the later JSONB parse error was downstream.
- Corrected only deploy/02_ocued_deploy.sql on this existing PR #96 branch. Exact guarded replacements: 1 regex anchor and 5 dollar-quote openers. Verified in-memory that all five corrected openers exist and no truncated opener remains. Commit: e164613d05ae6acddd13366c8aedb53fc4098fc0. Full PostgreSQL reproducibility/application CI is pending; no pass claimed.
- Live staging project is ACTIVE_HEALTHY. All five ocued_agent_* tables have RLS enabled (not FORCE RLS); policy counts: approvals 3, events 2, runs 3, runtime_config 1, tasks 3. Claim/heartbeat/finish definitions remain SECURITY DEFINER with search_path=public, pg_temp; anon EXECUTE false and authenticated EXECUTE true. Their bodies require auth.uid() and is_ocued_admin(). Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. Migration history includes Master Agent 024–026; Edge Functions include ocued-intelligence v4 and no ocued-agent-worker.
- Source/live search_path discrepancy remains unresolved and requires a reviewed migration proposal. No live DDL, task rows, student records or manuscript content were accessed. No secret operations, worker activation, external model calls, production changes or paid resources.
- Current GitHub billing documentation reconfirmed: standard hosted runners in public repositories are free; larger runners are billed. Account-level billing was not inspected. Source: https://docs.github.com/en/actions/concepts/billing-and-usage (accessed 2026-12-17).


## OADE verified next actions — 2026-12-17

- [ ] Re-run exact-head PostgreSQL regression after the remaining `$;` → `$$;` correction in the generated core deploy bundle; require reproducibility and disposable deployment/rollback tests to pass.
- [ ] Reconcile the #89 → #91 → #94 executor chain and #96 lifecycle/deploy audit with #72 without merging stacked work or duplicating the Intelligence panel.
- [ ] Keep #114 draft and staging-disabled until migration 027 and the worker function are reviewed and explicitly deployed to staging; service_role EXECUTE alone is insufficient while live RPC bodies require `auth.uid()` and `is_ocued_admin()`.
- [ ] Complete a real multi-session claim test and negative authorization coverage before any staging worker enablement.
- [ ] Resolve the live SECURITY DEFINER `search_path=public, pg_temp` versus source empty-path discrepancy through a reviewed migration proposal; do not apply it automatically.

- [ ] Verify PR #96 PostgreSQL run #1403 on commit `3b78d1bf7f2fa562b42809558d1d3119dfe1c131`; require full generator diff and deploy/rollback regression to pass.


## Lifecycle authorization test update — 2026-12-18

- [x] Added disposable PostgreSQL negative tests for anon and authenticated non-admin callers against all three lifecycle RPCs (claim, heartbeat, finish).
- [ ] Run the updated lifecycle suite on the exact PR #96 head; do not count the prior safe-check result as PostgreSQL validation.
- [ ] Keep live staging read-only; never run negative tests against the production or staging project.
