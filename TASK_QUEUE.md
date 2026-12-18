## OADE current priority refresh — 2026-12-18 10:07 IST

1. [ ] Verify PR #142 after correcting its durable-state test assertion; the previous exact head failed only because the test expected a phrase absent from the actual queue. Do not mark green until all four exact-head workflows pass.
2. [ ] Keep PR #144's private-data Cloudflare Workers AI route blocked under the current hard instruction prohibiting student/manuscript data transmission to any external model. Public-only Gemini is a separate path and still requires server-enforced provenance checks.
3. [ ] Complete the two-session concurrent claim race in disposable PostgreSQL; do not run race tests against live staging.
4. [ ] Reconcile migration source and live SECURITY DEFINER search path (`''` in source versus `public, pg_temp` live) with a reviewed migration proposal; do not change live functions in this run.
5. [ ] Consolidate the existing #72 foundation and #89 → #91 → #94 executor chain against current main without a duplicate control plane or Intelligence panel. #38 overlaps #72 and remains draft.
6. [ ] Prove a least-privilege worker credential that satisfies the existing authenticated-admin RPC guard without service-role exposure or a long-lived personal JWT. OIDC workflow identity alone is not a Supabase user identity; PR #114 remains a draft proposal.
7. [ ] Keep provider-neutral execution provider-free by default; no external model may receive student/manuscript data.
8. [ ] Add worker heartbeat/task status to the existing Intelligence v8 panel only after a worker exists. Task-level Telegram notifications remain deferred; PR #95 is PR/CI only.
9. [ ] Preserve the runtime settings exactly: enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300.

## OADE automation verification — 2026-12-17 22:09 IST

- Re-read the canonical open-PR inventory and the current main-based reconciliation branch. PR #127 remains open and unmerged; its branch is 39 commits ahead and 9 behind the current main base reported by GitHub compare. Do not treat the earlier main SHA in historical notes as current.
- Verified all four GitHub Actions workflows completed successfully on PR #127 head `76f6a549d28cda20012fcc3f19c82b267ccf39ce`: OcuEd autonomous safe checks #294 (run ID 50090814130), Student Launch #311 (50090814360), ORIE PostgreSQL #1409 (50090814019), and ORIE regression #1387 (50090814317).
- Live staging read-only query confirms the five Master Agent tables all have RLS enabled (3/3/2/3/1 policies respectively); FORCE ROW LEVEL SECURITY is false on all five. Runtime remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Live definitions for claim, heartbeat and finish were re-read. All three are SECURITY DEFINER, use live `search_path=public, pg_temp`, deny anon EXECUTE and grant authenticated EXECUTE. Their bodies require a signed-in user and `is_ocued_admin()`; service-role EXECUTE alone does not satisfy that identity guard.
- The migration history includes control-plane/resumable-worker migrations. The proposed OIDC worker function is not deployed; `ocued-intelligence` remains the existing gateway. No worker was activated.
- Public GitHub documentation checked 2026-12-17: standard hosted runners are free for public repositories; larger runners are billed. OIDC immutable default subject claims apply to repositories created after 2026-07-15 and include owner/repository IDs. Account-level billing remains unverified.
- No database writes, migrations, secret operations, production changes, model calls, student/manuscript data access or paid resources. No merge or branch retarget performed.

## Final evidence addendum — 2026-12-17 21:07 IST

- Current PR metadata: #72 remains open and GitHub reports mergeable=false; #96 is open/mergeable=true with current head `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6`; #127 is open/mergeable=true with updated documentation head `f8f5fa0df603dbb4442a29b5dd3b5f4a718b082e`.
- No Actions run is currently associated with the latest documentation-only PR #127 head; do not claim CI validation for these three doc commits. Earlier exact head `9c141230...` passed all four workflows.
- Fresh live index inspection confirms unique partial idempotency indexes for tasks, runs, events and approvals, plus an active-run lease index and queue-claim index. Live task constraints cap attempts/max_attempts at 5, task type is allowlisted, event payloads and metadata are bounded, runtime lease is constrained to 60–900 seconds and concurrency to 1–2.
- Live table grants show no anon table privileges in the inspected control-plane tables. Authenticated grants are limited by the admin RLS policies; events expose INSERT/SELECT only. service_role has broad table privileges and must remain server-side.
- This confirms schema-level idempotency/claim support, but does not substitute for a true multi-session race test or negative JWT authorization tests. Those must be validated in disposable PostgreSQL CI.
- No branch retarget, merge, force push, staging write, migration, deployment, secret operation or paid resource was used.

## PR dependency audit — 2026-12-17

- #38 is draft, 49 ahead / 110 behind main, and overlaps #72's Intelligence/control-plane/migration surface. Do not integrate as a second panel or set of tables; comment recorded on PR #38.
- #89 → #91 → #94 are cleanly stacked: #91 is six commits ahead of #89; #94 is six commits ahead of #91. Exact-head CI evidence: #89 safe #66, Student #152, PostgreSQL #1146, ORIE #1162 all passed; #91 safe #70 passed; #94 safe #81 passed.
- #89 is 10 ahead / 78 behind current main. Keep its current main base; do not force-update or retarget. Prepare a dependency-aware review against current main before any merge.
- PR #96 exact head `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6` has safe #291 and PostgreSQL #1406 green. Its current PR head, not older chat-reported SHAs, is authoritative.

## Current priority checkpoint — 2026-12-17 21:05 IST

1. **Executor chain consolidation:** inspect the three PR diffs and commit ancestry together (#89 → #91 → #94) against current main `a60a7581412422dd36a637c3dc51df70e857d5ba`. Keep each existing dependency branch; no duplicate executor, control-plane tables or Intelligence panel. Do not merge protected work.
2. **PR #96 exact-head validation is green:** safe #291 and ORIE PostgreSQL #1406 both passed for `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6`. Earlier pending claims for this SHA are superseded. PR #96 remains stacked on #72.
3. **Complete remaining assurance from source and tests:** validate constraint/grant inventories, negative anon/non-admin authorization, two-session duplicate-claim race, idempotency replay, stale-lease recovery, retry cap and approval enforcement in disposable PostgreSQL. Live staging remains read-only.
4. **Worker identity gate:** PR #114 remains draft and not deployed. Live RPCs still require `auth.uid()` plus admin check; service-role EXECUTE is not sufficient. Do not deploy its migration/function or enable runtime.
5. Resolve the migration-source empty search-path versus live `public, pg_temp` discrepancy only through a reviewed migration proposal.
6. Keep external model registry empty/disabled; no student/manuscript data to external models.
7. Add worker heartbeat/task status to existing Intelligence only after a worker exists. Task-level Telegram notifications remain deferred; PR #95 is PR/CI only.

## Fresh live evidence — 2026-12-17

The staging RPCs exist and remain administrator-JWT-gated. Their live `search_path` is `public, pg_temp`; the service-role grant does not bypass the in-function `auth.uid()`/admin check. Runtime is disabled with kill switch engaged (concurrency 1; lease 300 seconds). Authenticated RLS policies are admin-gated; events have append/read-only authenticated policies. Continue with disposable-database negative authorization, concurrent claim, idempotency, stale-lease and retry-cap tests. Do not change live policies or deploy the proposed worker in this run.

## Current OADE priority order — 2026-12-17 (supersedes stale queue statements below)

## Latest exact-head validation — 2026-12-17

- PR #127 corrected head `6639063ba2789506e2f4c1ddfe8ef6909b75f3a9`: all four workflows passed — safe checks #236, Student Launch #285, ORIE regression #1352, ORIE PostgreSQL #1318. Earlier run #234 on the prior head failed; it is superseded by this successful exact-head validation.
- PR #96 head `ccb653cce9442029173e3632a341ce07ec8a0bbf`: safe checks #231 passed. No dedicated PostgreSQL workflow was returned for that exact SHA, so the concurrent-session regression is not yet validated by CI.
- Staging migrations 024–026 are present; worker migration 027 is absent. Existing RPCs still require authenticated admin identity; service-role EXECUTE alone does not establish the proposed worker path.



1. **Consolidate existing PRs without duplication:** review #38 and #72 against current `main`; then reconcile #89 → #91 → #94 in dependency order. Do not merge protected work or create a second control plane/Intelligence panel.
2. **Finish source-to-live lifecycle assurance:** existing claim/heartbeat/finish RPCs are present. Validate authorization negatives, true concurrent claims, idempotency, stale-lease recovery, retry caps, approval enforcement and finish semantics in disposable PostgreSQL. Resolve the empty-source-search-path versus live `public, pg_temp` discrepancy only through a separately reviewed migration proposal.
3. **Prove worker identity before implementation/deployment:** PR #114 is a draft proposal, not a deployed worker. Require short-lived OIDC validation bound to repository/owner IDs where available, expected workflow/ref/event and audience; pin the HTTPS token destination and reject redirects. Do not use a long-lived personal JWT or expose service-role credentials.
4. **Keep the execution adapter provider-neutral:** fixed allowlisted commands only; provider registry empty/disabled. No student/manuscript data to external models.
5. **Use the existing Intelligence panel:** add truthful worker/task/heartbeat status there only after a worker exists; no duplicate dashboard.
6. **Telegram after worker exists:** PR #95 covers PR/CI events only. Task-level completed/blocked messages remain deferred. Owner-only secret names: `OCUED_TELEGRAM_BOT_TOKEN`, `OCUED_TELEGRAM_CHAT_ID`.
7. **Maintain provider-free CI and verify account-level free allowance** without enabling paid runners/resources.

### Latest validation note — 2026-12-17
- PR #127 safe-check run 234 failed at parse time in the newly added durable-state test due to a literal escaped newline; the test has been corrected on the same dedicated PR branch, including a changelog assertion that permits newer entries to be prepended. Await a fresh exact-head run before treating the fix as validated.

### Verified blockers / guardrails
- Live staging runtime is disabled with kill switch engaged (one concurrent run; 300-second lease).
- The three RPCs exist; do not mark atomic claim/heartbeat/finish as missing or recreate them.
- Independent worker credential and deployment are not established. No worker activation.
- GitHub reports this repository was created 2026-12-11, so the post-2026-07-15 immutable subject format applies: `repo:pbpasha@266500118/ocued-website@1492699147:ref:refs/heads/<branch>`. Validate owner/repository numeric IDs, audience, workflow/ref and event; reject unknown subject formats.
- No production migrations/deployments, schema/RLS/grant/Auth changes, secrets, destructive data operations, external model calls or paid resources.

---

# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Latest verified run — 2026-12-17 04:36 UTC

- PR #127 exact head `c79b12907487c3aaefc522412f6d48dbf5cc3328`: four workflows passed (#238, #287, #1354, #1320).
- PR #96 exact head `a6117f115f5b63db60a90ba1de67beb49bb09313`: safe checks #239 passed; no PostgreSQL workflow result for that SHA was returned. Do not mark the lifecycle SQL tests validated.
- PR #114 exact head `f57a88bd117ff037b057b1c0c4eb3167160edc40`: safe checks #243, ORIE regression #1371 and ORIE PostgreSQL #1337 passed; PR remains draft and undeployed.
- Live staging at 04:36 UTC: all three lifecycle RPCs exist; SECURITY DEFINER; `search_path=public, pg_temp`; anon EXECUTE false; authenticated EXECUTE true; function bodies require authenticated admin identity. Runtime remains disabled, kill switch engaged, concurrency 1, lease 300 seconds.
- Next unblocked task: obtain exact-head PostgreSQL validation for PR #96, then compare its lifecycle tests with source/live function semantics. Do not deploy worker migration 027 or enable runtime.

---
 
## Priority 0 — establish reliable continuity and safe execution

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [ ] Review the staging `ocued_agent_*` RLS policies, grants, constraints and RPC surface against the migration source and live catalog. Confirm admin-only access and append-only event behavior.
- [ ] Add durable, resumable task lifecycle semantics: queued → claimed/in_progress → completed/blocked/failed/cancelled, with idempotent claims, bounded retries, stale-run recovery and event history.
- [ ] Define a strict task allowlist. Initial worker may run repository tests, static checks, documentation updates and non-production health checks only.
- [ ] Add a kill switch and concurrency limit. Default worker state remains disabled until a reviewed deployment and explicit enablement.
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [ ] Connect the existing Intelligence panel to truthful worker/task health, last heartbeat, last successful run, queued/blocked counts and recent safe operational events.
- [ ] Add tests for unauthorized access, replay/idempotency, duplicate claims, stale-run recovery, retry caps, approval enforcement, kill switch and data minimization.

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

## Manual Thesis Production + Statistical Analysis (master blueprint)

Status per item: `docs/BLUEPRINT_STATUS.md`; full report: `IMPLEMENTATION_REPORT.md`. Work branch: `work/blueprint-implementation`.

- [x] FOT caption double-numbering; RLS CI for migration 023; Word export formatting, style order and table grid.
- [x] Migration 027: references with verification, chapter archiving, append-only QC reviews (staging applied and live-tested).
- [x] Citations, Vancouver numbering, bibliography, figure placeholders, ORIE local quality checks and approval gate.
- [x] Send approved Statistical Analysis tables/results into a Manual Thesis chapter (exact values, provenance kept).
- [x] FOT direct editing, undo/redo, version comparison, autosave, conflict protection (`assets/js/manual-thesis-fot-editor.js`).
- [ ] Statistics: .xlsx upload, McNemar, Spearman, ANOVA, Kruskal–Wallis, kappa, ICC, ROC, method recommendation, downloadable report.
- [ ] Cross-check thesis numbers against approved statistics outputs.

### BLOCKED — needs the owner
- [x] Production: migrations 021, 022, 027 and the 023 privilege fix applied 2026-12-16 on the owner's instruction; verified against staging.
- Merge `work/blueprint-implementation` to `main` (this deploys the website), then production smoke tests.
- Design directive: whether to keep the second "Manual Thesis Production" sidebar link under Thesis Production Studio (opens the older editor).
- Zero cost: external plagiarism comparison (no free licensed database); Supabase leaked-password protection (paid plan).

## Approval gates — never automate around these

- Production deployments or merges to production.
- Production database migrations, grants, RLS, Auth or security-policy changes.
- Secret or credential creation, rotation or disclosure.
- Destructive data operations or student/manuscript data export.
- Publishing student work or academic content externally.
- Paid services, API usage, subscriptions, billing changes or new paid infrastructure.
- Enabling a model provider or sending OcuEd/student data to an external model.

## Blocked pending evidence

- The active GitHub Actions runner executes tests only; it is not yet a Supabase task processor or AI coding agent. A task processor needs a secure staging credential path and atomic task-claim RPC. AI code generation needs an authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.

## OADE authoritative priority correction — 2026-12-17

The older Priority 0 statements claiming that atomic task-claim RPCs are absent are superseded. Staging already has `ocued_agent_claim_next`, `ocued_agent_heartbeat` and `ocued_agent_finish`; do not recreate them. Their authorization and the disabled runtime values are recorded in the current OADE checkpoint. Reorder work as follows:

1. Consolidate/review the existing Master Agent PR chain (#38, #89, #91, #94 and related #112/#114) against current `main`; do not merge protected work.
2. Finish source-to-live audit and regression evidence for RPC grants, RLS, constraints, idempotency, concurrent claims, stale-lease recovery, retry caps and negative authorization.
3. Prove a least-privilege staging worker credential path that uses neither service-role credentials in GitHub nor a long-lived personal JWT. Keep worker disabled pending review and explicit staging enablement.
4. Keep provider-neutral execution with external providers disabled by default; no student/manuscript data may be sent to an external model.
5. Integrate truthful run/heartbeat/task status into the existing Intelligence panel only.
6. Add task-level Telegram messages only after a worker exists. PR #95 is PR/CI notification only; owner may configure `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID` later.
7. Preserve hourly provider-free CI and verify billing/free-tier constraints without enabling paid usage.



## OADE run checkpoint — 2026-12-17 23:03 IST

1. **Reconcile PR #127 with current main.** It remains open at c3c161787c5710dcc5887a3a084d3b979801bfa3. The branch's earlier comparison recorded 39 commits ahead and 9 behind. Main still has stale pre-RPC statements; rebase/resolve conflict-aware and review before integration. Do not force-push.
2. **Consolidate existing control plane:** #72 is open/conflicting; #38 is draft and overlaps #72. #89 → #91 → #94 remain a clean dependency stack. Review combined diffs against current main; no duplicate dashboard/tables.
3. **Lifecycle security:** live claim/heartbeat/finish are SECURITY DEFINER, search_path public,pg_temp, require auth.uid()+is_ocued_admin(), grant EXECUTE to authenticated/service_role but not anon. service_role grant alone is not worker identity. Five control-plane tables have RLS enabled, FORCE RLS false; authenticated grants are recorded in PROJECT_STATE.
4. **Worker gate:** no worker deployed and no least-privilege worker identity proven. Runtime stays disabled and kill switch engaged. Do not apply worker migration or enable runtime.
5. **Source/live discrepancy:** source empty search_path versus live public,pg_temp requires a separately reviewed migration proposal.
6. Keep external model registry empty/disabled; never send student/manuscript data to external models. Task-level Telegram remains deferred until a worker exists. PR #95 is PR/CI only; owner-configured secrets required are OCUED_TELEGRAM_BOT_TOKEN and OCUED_TELEGRAM_CHAT_ID.

## OADE queue refresh — 2026-12-18 07:02 IST

### Priority 0 — consolidation and security blockers
1. [ ] Reconcile PR #72's merge conflict against current main; review PR #38's overlapping Intelligence/control-plane changes and keep one existing panel/schema only. Do not merge protected work.
2. [ ] Review the combined #72 + #96 lifecycle foundation and #89 → #91 → #94 executor chain against current main. Preserve dependency order; no blind retarget or merge.
3. [x] PR #96 exact head 161afa71 passed safe checks #353 and ORIE PostgreSQL #1468, including anon/non-admin denial for all three RPCs, active-claim idempotency, key reuse rejection, concurrency ceiling, stale-lease recovery, retry/backoff, heartbeat and finish. [ ] Add a genuine simultaneous two-session claim race test; current concurrency-ceiling assertion is sequential.
4. [ ] Prepare a reviewed migration proposal for the source/live SECURITY DEFINER search-path drift (source 025/026 empty path; live public, pg_temp). Do not apply it automatically.
5. [x] PR #139 exact-head CI passed on f9ae23d (safe #346, Student Launch #363, ORIE PostgreSQL #1457, ORIE regression #1435). [ ] Complete screenshot-based visual review and owner review; live staging v6/v7 still contain prior external paths. Keep guards source-only until a staging-only deployment is reviewed.
6. [ ] Review PR #114's OIDC gateway and service-role scope. A short-lived GitHub OIDC token is proposed, but broad service_role privileges mean least privilege is not proven. Keep worker undeployed and runtime disabled.
7. [ ] Keep external model providers unregistered/disabled for student/manuscript data. No free endpoint or authorized data boundary is established; no paid fallback.
8. [ ] Preserve one existing Intelligence panel; ocued-intelligence v8 is read-only caller-JWT/admin-gated. Do not add a second panel.
9. [ ] Keep hourly provider-free CI. Public standard runners are free, but larger runners and storage can be billed; account-level billing remains unverified.
10. [ ] PR #95 is PR/CI Telegram only. Owner may later add OCUED_TELEGRAM_BOT_TOKEN and OCUED_TELEGRAM_CHAT_ID; task-level notifications remain deferred until a worker exists.

### Priority 1 — after P0 evidence is complete
- [ ] Prove a least-privilege staging worker credential path without exposing service-role keys to GitHub or relying on a long-lived personal JWT.
- [ ] Implement/retain a provider-neutral executor that works with no model provider; keep registry empty.
- [ ] Integrate truthful task/run/heartbeat status into the existing Intelligence panel only after a worker exists.
- [ ] Add task-level completed/blocked Telegram notifications only after a worker exists; never include student/manuscript data.
- [ ] Keep staging runtime enabled=false, kill_switch=true, concurrency 1, lease 300 seconds until review and explicit staging enablement.

## OADE follow-up queue — 2026-12-18

- [ ] Verify all four workflows on PR #139 head 4b350c55e74a3bd0d7d12f920a1a13bd0ff2ac08 (safe #342, PostgreSQL #1453 in progress; Student Launch #359 and ORIE regression #1431 queued).
- [ ] Run/inspect screenshot-based visual regression for the restored sidebar order and new ORIE links before approving #139.
- [ ] Keep staging ORIE v6 / Thesis AI v7 unchanged until #139 exact-head CI and owner review; the data-policy guards are source-only.
- [ ] After the privacy/design work is settled, resume Master Agent conflict-aware consolidation: #72/#38 overlap; #89 → #91 → #94 remain stacked; #96 and #114 depend on #72.
- [ ] Keep #127 as the only active OADE durable-state checkpoint; #141 was closed as duplicate, no merge performed.

## OADE CI follow-up — 2026-12-18

- [x] Verify exact-head CI for PR #139 f9ae23d92cf58bcc4c607266aec1d7faf95e91ed: all four workflows passed. The prior 4b350c5 failures were stale test expectations, not database regressions; the latest head restores the original sidebar and asserts no external AI calls.
- [ ] If CI still fails, inspect the exact job logs and fix only the failing assertion/implementation; do not weaken security assertions or restore external AI calls.
- [ ] Keep the current external AI block in source until all exact-head tests and owner review pass; live staging v6/v7 remains unchanged.


## OADE SQL CI trigger blocker — 2026-12-18

- PR #96 negative authorization assertions are committed, but the ORIE PostgreSQL workflow did not trigger for its stacked base. Its pull_request filter targets main only; safe checks #350 is not SQL validation. Do not mark the lifecycle audit complete until exact-head disposable PostgreSQL tests pass.

## Lifecycle SQL validation completed

The PR #72 base workflow trigger was updated to include the foundation branch. PR #96 exact head 161afa71 then passed ORIE PostgreSQL regression #1468 using disposable local PostgreSQL. No manual owner dispatch is required for these six authorization assertions. A genuine two-session race test remains open.
## Live ORIE deployment correction — 2026-12-18

- Current live versions are orie-ai v7 and thesis-ai-draft v7 (not v6/v7 as previously recorded). The live sources still contain the external provider routes/registry; PR #139's fail-closed changes remain source-only.
- Keep external AI blocked in source and do not add provider secrets or set enablement flags. Owner review and a staging-only deployment plan are required before relying on the guard.
- Runtime remains enabled=false, kill_switch=true, concurrency 1, lease 300 seconds. No worker is deployed.

## PR #139 final scope validation

- [x] Removed OADE PROJECT_STATE/TASK_QUEUE changes from the ORIE feature PR; PR #142 is the sole active OADE state checkpoint.
- [ ] Verify all four workflows on PR #139 cleanup head 99a931656969e04fb4334499a46ce5af53442860 before considering the feature PR validated at its current head.


## Current OADE queue — 2026-12-18 02:02 UTC

1. **Validate PR #143 exact-head workflows** for the new all-target-branch PostgreSQL trigger and guard test. Do not treat queued runs as passed.
2. **Keep PR #96 lifecycle assurance evidence current:** six negative authorization assertions passed disposable PostgreSQL CI #1468; genuine simultaneous two-session claim race remains untested.
3. **Resolve lifecycle source/live search_path drift** only with a reviewed migration proposal and regression test. Source migrations 025/026 set an empty search_path; live three RPCs use public, pg_temp. No live change.
4. **Consolidate #72 and #89 → #91 → #94** against current main; #72 is still conflicting. Avoid duplicate control-plane tables and Intelligence panels.
5. **Worker identity remains blocked:** PR #114's gateway uses broad service_role privileges. Require a narrowly scoped, short-lived identity and prove its auth path before any worker implementation/deployment.
6. **External model boundary:** no student/manuscript data may be sent to external models. Keep providers disabled; live orie-ai v7 and thesis-ai-draft v7 still contain provider pathways, while PR #139 source guards are not deployed.
7. **Status UI and Telegram:** integrate into the existing Intelligence panel only after a worker exists. Task-level Telegram remains deferred; PR #95 is PR/CI only.

PR #143 changes only CI trigger scope and a deterministic guard test. It runs disposable local PostgreSQL on standard GitHub-hosted jobs; no Supabase credentials or deployment permissions are introduced.


## OADE queue refresh — 2026-12-18 08:10 IST

1. [x] Correct the live project identity before further staging claims: staging is `wkmzwmhwmbzmztktnuhq`; production is `lnmkirecnigsybzbcqeg`. Prior scheduled evidence that queried lnmk... while calling it staging is superseded and must not be reused.
2. [x] Re-read correct staging lifecycle RPC definitions, grants, RLS, constraints, indexes, migration history and runtime gate. Runtime remains disabled/kill-switch-on.
3. [x] Confirm PR #96 disposable PostgreSQL negative authorization assertions passed on exact head via #1468 (recorded in PR #96); keep genuine simultaneous two-session race test open.
4. [ ] Prepare a reviewed source/live search_path reconciliation proposal; no live DDL. Migration source 025/026 empty search_path versus live public, pg_temp.
5. [ ] Complete a genuine two-session duplicate-claim race test in disposable PostgreSQL.
6. [ ] Continue conflict-aware consolidation of #72 and #89 → #91 → #94; #38 must not create a duplicate control plane/Intelligence panel.
7. [ ] Worker identity remains blocked until a truly least-privilege credential path is proven. PR #114's service_role credential is broad. Do not deploy or enable a worker.
8. [ ] **External model policy conflict:** PR #144 proposes Cloudflare Workers AI for private thesis/manuscript material, while the current run's hard safety gate forbids sending student/manuscript data to any external model. Treat as blocked; do not merge/deploy/configure/enable private-data provider routes without an explicit resolution that supersedes the current hard gate.
9. [ ] Preserve existing Intelligence v8 as the single read-only status gateway. Do not create a duplicate panel.
10. [ ] PR #143 exact-head PostgreSQL regression #1475 passed. Safe and ORIE unit workflow results must be verified separately before calling the whole PR green.
11. [ ] PR #95 remains PR/CI Telegram only. Do not configure secrets. Task-level notifications remain deferred until an independent worker exists.
12. [ ] Keep runtime disabled=true? No: exact state is enabled=false, kill_switch=true, concurrency=1, lease=300 seconds; never auto-enable.


## OADE run 11 verification update — 2026-12-18 08:10 IST

- [x] PR #143 exact head passed all four workflows: safe #360, Student Launch #374, ORIE regression #1446, ORIE PostgreSQL #1475.
- [x] Added project-target and provider-policy assertions to the existing durable-state test on PR #142.
- [ ] Validate the latest PR #142 head with exact-head CI; GitHub returned zero runs for the final head at this inspection.
- [ ] Resolve GitHub mergeability status for PR #142. Compare shows 34 ahead / 0 behind from current main, but PR metadata reports mergeable=false. Do not merge until reconciled.


## OADE run 11 queue adjustment — 2026-12-18 09:10 IST

1. [ ] Verify corrected PR #142 safe-check run after test assertion format fix (`7313c47c`). Previous failure #366 was a test-fixture expectation mismatch, not a project-identity defect; PostgreSQL #1480, Student Launch #379 and ORIE #1451 passed on the previous exact head.
2. [ ] Keep PR #144 private-data Cloudflare Workers AI route blocked under the current no-student/manuscript-to-external-model instruction. Policy comment 7829379155 posted. Public-only Gemini is a separate scope and still requires server-side provenance enforcement.
3. [ ] Resolve PR #142 integration/mergeability only after exact-head CI and GitHub comparison state are consistent; do not merge automatically.
4. [ ] Complete genuine simultaneous two-session claim-race regression in disposable PostgreSQL.
5. [ ] Prepare reviewed migration proposal for source/live SECURITY DEFINER search_path drift; no live DDL.
6. [ ] Continue conflict-aware consolidation of #72 and #89 → #91 → #94; avoid duplicate control plane/Intelligence panel.
7. [ ] Worker identity remains blocked until a least-privilege path avoids service_role and long-lived personal JWT; runtime stays disabled.
8. [ ] Keep Telegram task notifications deferred until worker exists. Existing PR/CI secrets remain owner-configured only.
