## 2026-12-18 — OADE exact-head failure diagnosis and live staging refresh

- Inspected current main at `676485576e272e1ef3f583c28b1a74d21ab37cd9` and the current open PR inventory; PR #145 is now merged, while #142/#143/#144/#139 remain open.
- PR #143 exact head passed all four workflows. PR #142 exact head had three successful workflows and one safe-check failure at the provider-policy assertion in `tests/oade/durable-state-consistency.test.mjs`; the test expected wording not present in TASK_QUEUE.md. Updated the assertion to match the actual blocked-PR policy statement, not weaken the policy.
- Reverified OcuEd-Staging project identity and the three lifecycle RPC definitions/runtime row read-only. Existing admin-JWT checks, live search path and disabled/kill-switch settings remain unchanged.
- Reconfirmed PR #144 proposes private thesis/manuscript routing to Cloudflare Workers AI; current OADE instruction forbids that external transmission. No provider call or configuration change.
- Public GitHub docs checked 2026-12-18: standard hosted runners are free for public repositories; larger runners and some storage are billed. New repositories after 2026-07-15 use immutable OIDC subject claims with owner/repository IDs. Account billing settings unverified.
- No database writes/migrations, deployments, secret operations, provider calls, production changes, student/manuscript access or paid resources.

## 2026-12-17 — OADE exact-head validation refresh

- Verified all four workflows passed on PR #127 head `76f6a549d28cda20012fcc3f19c82b267ccf39ce`: safe #294, Student Launch #311, ORIE PostgreSQL #1409 and ORIE regression #1387.
- Rechecked staging read-only: five control-plane tables have RLS enabled; lifecycle RPCs remain authenticated-admin gated; runtime disabled with kill switch engaged (concurrency 1, lease 300 seconds); no independent worker deployed.
- Checked current GitHub billing and OIDC documentation. Public-repository standard runners are free; larger runners are billed. Immutable OIDC subjects apply to repositories created after 2026-07-15.
- No database writes/migrations, secret changes, production changes, worker activation, model calls or paid resources.

## 2026-12-17 — final PR and staging index evidence

- Confirmed #72 remains merge-conflicted; #96 is mergeable and its exact head passed safe/PostgreSQL CI; #127's updated documentation head is mergeable but has no Actions run yet.
- Verified live unique idempotency indexes, active lease and claim indexes, attempt/metadata/payload/lease/concurrency constraints, absence of anon table grants and admin-gated authenticated RLS.
- Recorded that schema-level checks do not replace disposable-database concurrent-claim and negative-authorization tests.
- No staging writes, migrations, deployments, secret changes, model calls or paid resources.

## 2026-12-17 — Master Agent PR dependency review

- Compared #38, #89, #91 and #94 against current branch ancestry and main. #38 substantially diverges and overlaps #72's control-plane and Intelligence work; a non-destructive review comment was posted on #38.
- Verified #89 → #91 → #94 are cleanly stacked (six incremental commits at each later PR). Exact-head checks: #89 four workflows passed (#66/#152/#1146/#1162); #91 safe #70 passed; #94 safe #81 passed.
- Verified PR #96's canonical head `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6` passed safe #291 and PostgreSQL #1406.
- No merges, retargets, force pushes, staging writes, migrations, secrets, deployments or paid resources.

## 2026-12-17 — OADE exact-head and staging evidence refresh

- Re-read current default branch, all open PRs, the existing PR #127 reconciliation branch, and GitHub Actions for the exact current PR #96 and #127 heads.
- PR #96 current head `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6`: safe checks #291 and ORIE PostgreSQL #1406 both passed. PR #127 head `9c1412300d9a4c73478955692ea4007e6564c293`: all four workflows passed (#244, #288, #1372, #1338).
- Confirmed current `main` is `a60a7581412422dd36a637c3dc51df70e857d5ba`; #89 → #91 → #94 remain stacked in dependency order.
- Re-read live staging RPC definitions and RLS policies. All three lifecycle RPCs are SECURITY DEFINER, require authenticated admin identity, deny anon EXECUTE and grant authenticated/service_role EXECUTE. Live search path remains `public, pg_temp`. Runtime remains disabled with kill switch engaged, concurrency 1 and 300-second lease.
- Confirmed `ocued-intelligence` v4 is the existing JWT-verified gateway and no `ocued-agent-worker` function exists. PR #114 remains draft/source-only; no worker migration or credential path has been deployed.
- Updated PROJECT_STATE.md, TASK_QUEUE.md and CHANGELOG.md on the existing main-based PR #127 branch. Documentation-only changes; no database writes, migrations, deployment, secret changes, external model calls, production changes or paid resources.

## 2026-12-17 — fresh OADE live catalog verification

- Re-read staging RPC definitions, function ACLs, RLS policies, table grants and control-plane constraints. All three lifecycle RPCs are SECURITY DEFINER and explicitly require an authenticated OcuEd administrator; anon EXECUTE is denied, authenticated and service_role EXECUTE are granted.
- The live function search path is `public, pg_temp`; do not infer service-role EXECUTE alone creates a valid worker identity.
- Runtime remains disabled with kill switch engaged, concurrency 1 and a 300-second lease. Existing task/run/approval/event constraints and admin-gated RLS were inspected. No task/student/manuscript rows or secrets were queried.
- Staging migration history contains the existing control-plane migrations; the proposed OIDC worker gateway is not deployed. The separately named Manual Thesis migration `manual_thesis_references_quality_027` is already present.
- Read-only verification only. No schema, policy, grant, data, secret, deployment or production changes.

## 2026-12-17 — OADE corrected-head CI and staging migration recheck

- Verified all four workflows pass on PR #127 corrected head `6639063ba2789506e2f4c1ddfe8ef6909b75f3a9`: safe checks #236, Student Launch #285, ORIE regression #1352, ORIE PostgreSQL #1318. Earlier safe-check run #234 was on the prior failing head and is superseded.
- PR #96 exact inspected head has safe checks #231 passing; its PostgreSQL concurrency test still needs a dedicated workflow result on that same head.
- Rechecked staging migration history: 024–026 present, proposed worker migration 027 absent. Read-only function definitions continue to require signed-in admin identity; no worker credential path is live.
- No database writes/migrations, deployment, secret operations, worker activation, production change or student/manuscript data access.

## 2026-12-17 — OADE durable-state test syntax correction

- Inspected the exact failing GitHub Actions job for PR #127 run 234. Node 22 reported a SyntaxError in `tests/oade/durable-state-consistency.test.mjs`: a literal escaped newline had joined two assertions.
- Replaced the malformed sequence with two explicit `String.includes` assertions for the no-worker status and immutable OIDC repository identity; changed the changelog assertion from a start-anchored regex to a content check so prepended future entries do not break the test.
- Updated the project checkpoint and queue with the exact failure and pending revalidation. No local or CI pass is claimed yet.
- No application code, database, credentials, deployments, student/manuscript data or paid resources changed.

## 2026-12-17 — OADE live-state and queue reconciliation

- Re-checked live staging catalog read-only: claim, heartbeat and finish RPCs all exist, are SECURITY DEFINER, deny anon EXECUTE and grant authenticated EXECUTE; live search path is `public, pg_temp`.
- Re-checked runtime config: disabled, kill switch engaged, concurrency 1, lease 300 seconds.
- Superseded stale main-branch statements that atomic task RPCs are missing; preserved older checkpoint text as historical context.
- Reconciled the current open PR inventory: #96 is a stacked lifecycle audit/test branch; #114 is a draft OIDC worker proposal; #127 remains the main-based durable-state reconciliation; #89/#91/#94 are a stacked executor chain.
- No task/student/manuscript rows or secret values accessed. No database writes, migrations, deployments, worker activation or production changes.

# OcuEd development changelog

## 2026-12-17 — OADE exact-head CI and staging verification

- Rechecked the live staging function catalog and runtime row without modifying data: three lifecycle RPCs exist, are admin-gated, and runtime remains disabled with kill switch engaged.
- Verified PR #127 exact head passed all four workflows (#238, #287, #1354, #1320).
- Verified PR #96 exact head passed safe checks #239 only; no PostgreSQL run was returned for that SHA, so lifecycle SQL regression remains unverified.
- Verified PR #114 exact head passed safe checks #243, ORIE regression #1371 and ORIE PostgreSQL #1337; the PR remains draft and no worker is deployed.
- No migrations, writes, deployments, secrets, external model calls or student/manuscript access.

## 2026-12-16 — Dashboard counts open their lists

- Admin Command Centre: Total Requests, In Progress, Completed and Pending review open the Requests list with the matching status filter; Payments opens Payments; Students opens the student list; Unread messages opens the message inbox (Update Thesis).
- Manual Thesis dashboard: Total projects, Planning, In progress and Completed open Thesis Projects filtered to that status, with a "Show all" link.
- Cards work with the keyboard (Enter/Space). Appearance unchanged (visual regression pixel-identical).
- Tests: dashboard counts (desktop + mobile) 28/28; subsection images 48/48; FOT editor 47/47; visual 28/28.

## 2026-12-16 — Choosing an image in the picker works on phones

- Fixed: on phones, tapping an image in the "+ Image here" list did nothing. The keyboard replaces the text under the cursor while typing, and the saved cursor position no longer existed, so the picker closed without inserting. The picker now remembers the paragraph (and its position) and inserts after it; a placeholder the cursor was in is still replaced.
- Images in the list are real buttons (more reliable taps); failures show a message instead of closing silently.
- Tests: subsection images 48/48 (new keyboard-rewrite check fails on the previous version), FOT editor 47/47, visual 28/28.

## 2026-12-16 — Image Gallery tab fixed; Upload image button

- Fixed: the Image Gallery tab was blank. Its panel sits outside the workspace in the markup and was moved in only after the tabs had been switched, so the first opening always showed nothing (FOT had the same ordering). Both panels are now moved before switching.
- The gallery loads every time its tab opens (it previously loaded only when a project was opened).
- New "Upload image" button in the gallery: opens the file picker for the open project with the type set to Figure; asks to open a project first if none is open.
- Tests: subsection images 44/44, FOT editor 47/47, visual 28/28.

## 2026-12-16 — "+ Image here" at the cursor; phones always load the latest scripts

- Chapter editor and FOT editing: wherever the cursor is, a "+ Image here" button appears beside that line. The chosen image goes right after that paragraph (never inside a sentence); with the cursor in a figure placeholder it replaces the placeholder and keeps its caption. Works with touch.
- Manual Thesis scripts are loaded with a version number so phones do not keep an old copy.
- Tests: subsection/cursor images (desktop + mobile, mouse and touch) 44/44; FOT editor 47/47; visual regression 28/28.

## 2026-12-16 — "+ Image" on every subheading

- Chapter editor and FOT editing: every subheading (H2/H3/H4) has its own "+ Image" button and every figure placeholder has "Add image here". The chosen approved gallery image goes at the end of that subsection (before the next subheading of the same or higher level) or replaces the placeholder, keeping its caption. No cursor placement needed. Buttons are drawn in a separate layer and are never saved or exported. New `assets/js/manual-thesis-subsection-images.js`.
- Tests: subsection images browser (desktop + mobile) 32/32; FOT editor 47/47; visual regression 28/28.

## 2026-12-16 — "Open project" visible on phones; quick buttons

- Opening a Manual Thesis project now scrolls to it (it opened below the project list, off screen on phones, so the button seemed to do nothing).
- New "Edit chapters" and "Open full thesis (FOT)" buttons directly under the project title.
- Tests: FOT editor browser 47/47, visual regression 28/28.

## 2026-12-16 — Accepted student theses appear in Manual Thesis automatically (migration 028)

- When a student accepts the quotation for a Full Thesis Support request, an admin-only Manual Thesis project is created with the THESIS AC-1 chapter outline (Introduction … Annexures).
- Text already written for that request in Thesis Production Studio is copied once into the matching chapters as revision 1 (headings, bullet lists, tab tables with captions, figure placeholders; combined Discussion/Conclusion/Summary and Bibliography/annexure stages are split). Studio originals are not changed.
- Existing accepted requests are back-filled. Students and visitors cannot see the projects or call the functions.
- Tests: RLS all migrations 333/333 (16 new), deploy file + rollback round trip 333/333.

## 2026-12-16 — FOT direct editing, revision comparison, AC-1 fonts; Manual Thesis live on production database

- Production database (owner instruction): applied migrations 021 (Manual Thesis projects, documents, private bucket), 022 (chapters, immutable revisions, save/reorder functions), 027 (references, archiving, QC reviews) and the 023 privilege fix. All additive; no existing rows changed. Verified tables, admin-only RLS and grants match staging.
- New `assets/js/manual-thesis-fot-editor.js`: "Edit thesis" in FOT edits the complete thesis directly; saves each changed chapter as a new revision (manual, Ctrl+S, autosave after 60 s idle); conflict protection; add/move/archive sections; undo/redo; table and figure insertion; exports blocked while editing. "Compare with current" in revision history.
- Fixed: moving a section next to an archived chapter appeared to do nothing in FOT (archived chapters count in the order); FOT now steps past them.
- Word export, print/PDF and preview now default to Times New Roman like THESIS AC-1.docx (was Georgia); subheadings and captions 12 pt bold.
- Test fake: query results are now copies, like a real database; save/reorder RPCs emulate migration 022.
- Tests: FOT editor unit 17/17; FOT editor browser (Chrome, desktop + mobile) 47/47; existing visual regression 28/28 (unrelated pages pixel-identical to `main`); DOCX export 12/12; quality 20/20; FOT numbering 4/4; production_core 86/86.

## 2026-12-16 — Manual Thesis blueprint: export fixes, references, quality checks (branch `work/blueprint-implementation`)

- Fixed: FOT captions numbered twice; Word export ignored its styles (font, spacing, headings lost), wrong style element order, missing table grid; RLS CI broken by migration 023; migration 023 left visitor privileges on `thesis_request_details`.
- Merged the stacked Manual Thesis PR chain #75–#86 into the work branch.
- Added migration 027 (references with verification, chapter archiving, QC reviews), the reference library and citation tools, figure placeholders, Vancouver numbering and bibliography, and the ORIE final quality check with a database-enforced approval gate.
- Tests: 43 new RLS checks (317 total), quality 18, DOCX export 12, FOT 4, visual regression 26 (unrelated pages pixel-identical to `main`).
- Live (staging only): 023 privilege fix and 027 applied; 9/9 live checks in a rolled-back transaction. Production read-only inspection: Manual Thesis migrations 021–022 are not applied there.
- No production database or website change.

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


## 2026-12-17 — OADE checkpoint contradictions corrected

- Added a superseding evidence block to `PROJECT_STATE.md` correcting the stale claim that staging has no atomic task-claim RPCs.
- Reordered `TASK_QUEUE.md` around the actual existing RPCs, open Master Agent PR chain, source-to-live audit and unproven worker credential boundary.
- Recorded that staging runtime remains disabled and that PR #114 is proposed only; PR #95 is PR/CI notification only.
- Documentation-only change. No database access or writes, migrations, deployments, secrets, student/manuscript data or external model calls.


## 2026-12-17 — OADE live repository and staging re-verification

- Re-read all open PRs and the existing PR #127 branch. #127 remains open at c3c1617...; #72 reports merge conflict; #38 remains draft/overlapping; #89 → #91 → #94 remain stacked.
- Live staging PostgreSQL catalog re-read the three SECURITY DEFINER RPC definitions and grants. Each requires auth.uid() plus is_ocued_admin(); EXECUTE is granted to authenticated/service_role and not anon. Service-role grant does not bypass the function body.
- Confirmed RLS on five control-plane tables and FORCE RLS false. Authenticated grants: tasks/runs/approvals INSERT/SELECT/UPDATE; events INSERT/SELECT; runtime config SELECT. service_role remains broadly privileged.
- Runtime remains disabled with kill switch engaged, concurrency 1 and 300-second lease. No worker deployed. No staging writes or migrations.
- Rechecked official GitHub billing and OIDC documentation: standard public-repository hosted runners are free; larger runners are billed; post-2026-07-15 repositories use immutable owner/repository IDs in default OIDC subjects. Account-level billing remains unverified.

## 2026-12-18 — OADE live repository, worker and external-AI policy audit

- Re-read main, durable state, queue, open PRs #38/#72/#89/#91/#94/#95/#96/#114/#127/#139/#141 and live OcuEd-Staging catalog/function metadata.
- Confirmed the executor chain remains #89 → #91 → #94; #72 is merge-conflicted and #38 overlaps its Intelligence/control-plane implementation. No merge or retarget performed.
- Re-read live claim/heartbeat/finish definitions, grants, RLS, runtime configuration and migration history. Task retry cap is five; run.attempt has a separate cap of 100. Source 025/026 use empty search_path while live functions use public, pg_temp; correction remains review-gated.
- Confirmed staging runtime disabled with kill switch engaged (concurrency 1, 300-second lease); no independent worker exists. Live Intelligence v8 remains caller-JWT/admin-gated and read-only.
- Implemented on PR #139 source: block every ORIE external run/speak action before usage/provider calls; empty the Thesis AI external provider registry; synchronize generated bundles; add fake-transport zero-fetch tests; update AI policy docs. Latest head 059c88e has safe #339, Student Launch #356 and PostgreSQL #1450 in progress, ORIE regression #1428 pending. No exact-head pass claimed yet.
- Live staging orie-ai v6 and thesis-ai-draft v7 have not received these guards. Provider environment values were not inspected; no provider calls or student/manuscript data access occurred.
- PR #141's previous head 2909bfaa passed all four workflows (#331/#348/#1442/#1420); this new checkpoint will trigger fresh validation.
- Checked GitHub Actions billing/OIDC docs: public standard runners are free; larger runners/storage can incur charges; OcuEd's post-2026-07-15 repo subject includes immutable owner/repository IDs. Account billing remains unverified.
- No database writes/migrations, deployments, secrets, production changes, worker activation, student/manuscript access or paid resources.

## 2026-12-18 — PR #139 design-preservation follow-up

- Restored the existing sidebar labels, entries and ORIE/Thesis Production group order from main; appended only AI Council and Presentation Studio links to the existing ORIE group.
- Removed the CSS adjustment that affected existing ORIE checkbox alignment. Kept new preview and AI-help styling only.
- Replaced the misleading external-free-AI thesis prompt with a policy notice and early return.
- Latest PR #139 head 4b350c5 triggered safe #342 and PostgreSQL #1453 (in progress), Student Launch #359 and ORIE regression #1431 (queued). No exact-head pass claimed.
- Closed duplicate documentation-only PR #141; PR #127 remains the active evidence checkpoint.

## 2026-12-18 — PR #139 test and navigation correction

- Diagnosed exact-head failures #342/#359/#1431: old Phase2 tests expected a thesis stage prompt to reach an external provider, and browser/admin-sidebar tests expected a Thesis Management link missing from the interim sidebar edit.
- Restored the two original Thesis Management links and original sidebar structure, appended only AI Council/Presentation Studio links, and updated the sidebar regression to the preserved navigation.
- Replaced the obsolete AI-provider success test with assertions for the data-policy alert, zero thesis-ai-draft calls and zero AI-version writes.
- New PR #139 head f9ae23d92cf58bcc4c607266aec1d7faf95e91ed triggered fresh CI; results pending.


## 2026-12-18 — PR #139 exact-head CI green

- Exact head f9ae23d92cf58bcc4c607266aec1d7faf95e91ed passed OcuEd safe checks #346, Student Launch #363, ORIE PostgreSQL #1457 and ORIE regression #1435.
- This is source/test validation only. Live staging orie-ai v6 and thesis-ai-draft v7 still contain the pre-guard external paths; no deployment or provider request occurred.
- PR #114 OIDC worker review: OIDC claim pinning is positive, but broad service_role privileges mean least privilege is not proven. Keep worker and migration 027 undeployed.
- PR #127 and duplicate PR #141 closed without merge; PR #142 is the current-main replacement.


## 2026-12-18 — PR #96 negative authorization assertions

- Added anon and authenticated non-admin denial tests for claim, heartbeat and finish on PR #96.
- The exact head db98b18 has safe checks #350 in progress but no PostgreSQL workflow run. The ORIE PostgreSQL pull_request filter targets main while PR #96 is stacked on #72; SQL assertions remain unvalidated.

## 2026-12-18 — PR #96 SQL workflow dispatch blocker

- The latest PR #96 head 161afa71 has six anon/non-admin negative authorization assertions, but no exact-head PostgreSQL workflow run has been returned.
- The workflow exposes workflow_dispatch. Owner action: run ORIE PostgreSQL regression on branch audit/master-agent-rpc-source-live-parity using the GitHub Actions UI. No live database tests should be run.

## 2026-12-18 — live ORIE version correction

- Latest staging inventory reports orie-ai v7 and thesis-ai-draft v7. Live source still contains the pre-guard external routes and ORIE provider registry; the PR #139 block is not deployed.
- Runtime recheck remains disabled/kill-switch-on with concurrency 1 and a 300-second lease. No worker exists.
- No provider environment values/secrets were inspected and no provider request or student/manuscript access occurred.


## 2026-12-18 — PR #96 lifecycle PostgreSQL regression passed

- PR #96 exact head 161afa71 passed safe checks #353 and ORIE PostgreSQL regression #1468.
- The disposable suite validated anon and authenticated non-admin denial for claim/heartbeat/finish, idempotent active-claim replay, different-worker key rejection, concurrency ceiling, stale-lease recovery, retry/backoff, heartbeat and finish.
- The concurrency-ceiling assertion is sequential, not a genuine simultaneous two-session race. Source/live search_path discrepancy remains unresolved.

## 2026-12-18 — PR #139 scope cleanup

- Reset PROJECT_STATE.md and TASK_QUEUE.md to main on the ORIE feature branch so it no longer competes with the dedicated OADE reconciliation PR #142.
- The new PR #139 head 99a9316 triggered safe #358 (in progress), Student Launch #372 (queued), ORIE PostgreSQL #1473 (queued), ORIE regression #1444 (queued). Prior code head f9ae23d had all four workflows green.


## 2026-12-18 — stacked PostgreSQL CI coverage

- Opened PR #143 to remove the main-only pull_request filter from ORIE PostgreSQL regression so stacked security PRs targeting feature branches receive the disposable local PostgreSQL suite.
- Added tests/oade/postgres-pr-trigger.test.mjs and invoked it from provider-free safe checks to prevent the branch filter from silently returning.
- PR #143 exact head is 0043da80a4b3c1a3f08d36b4bf1afe5549d6aaf9. At first lookup, ORIE PostgreSQL #1475 and Student Launch #374 were queued; no passing result is claimed yet.
- Refreshed exact-head evidence: PR #139 head 99a9316 passed safe #358, Student Launch #372, PostgreSQL #1473 and ORIE #1444. PR #142 head d16cad0 passed safe #359, Student Launch #373, PostgreSQL #1474 and ORIE #1445.
- Reconfirmed staging lifecycle functions and runtime using read-only catalog queries. No database writes, migrations, provider calls, secret changes, worker activation or paid resources.


## 2026-12-18 — scheduled OADE live identity and lifecycle correction (08:10 IST)

- Corrected a project-targeting error in prior scheduled reporting: Supabase project listing identifies wkmzwmhwmbzmztktnuhq as OcuEd-Staging and lnmkirecnigsybzbcqeg as OcuEd-Production. Earlier evidence gathered from lnmk... while describing it as staging is invalid for staging; this run used wkm... for all live staging SQL and Edge Function inspection and did not query production SQL.
- Correct staging function inventory is ocued-intelligence v8, orie-ai v7, thesis-ai-draft v7, orie-literature v7, orie-conference-scan v7, orie-conference-scheduler v6. Staging migration history includes Master Agent migrations 024–026 and ORIE AI usage/assist migrations 038/040.
- Correct staging catalog confirms existing claim/heartbeat/finish RPCs, SECURITY DEFINER, auth.uid()+is_ocued_admin() checks, anon EXECUTE denied, authenticated EXECUTE granted, and live search_path public, pg_temp. Five control-plane tables have RLS; 12 admin-scoped policies; unique idempotency indexes; task retry cap 5; lease 60–900s; concurrency 1–2.
- Runtime is still enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. No live writes or migrations.
- PR #144 introduces an owner-authored proposal to route private thesis/manuscript data to Cloudflare Workers AI. That conflicts with the current run's explicit prohibition on sending student/manuscript data to any external model. The conflict is recorded as blocked; no provider call or configuration occurred. Cloudflare preview bot reports a PR preview on the existing ocued-staging Worker at c26df289; this is not a Supabase function deployment.
- PR #143 exact-head PostgreSQL workflow #1475 passed. Other exact-head checks are not inferred from that single result.
- Current GitHub billing docs confirm standard hosted runners are free for public repositories; larger runners are billed and storage limits are separate. Current OIDC docs confirm immutable owner/repository IDs in default subject claims for repositories created after 2026-07-15. Account billing remains unverified.


## 2026-12-18 — OADE project-target regression guard (08:10 IST)

- Added deterministic assertions to the existing durable-state test for the correct Supabase project mapping (wkm... staging, lnmk... production) and for the currently blocked private-data external-model proposal.
- This guards against repeating the prior scheduled-run project-target mix-up and against treating the PR #144 Cloudflare Workers AI route as approved under the current no-external-model data gate.
- Test is committed on PR #142; exact-head GitHub Actions validation is pending.


## 2026-12-18 — PR #143 full exact-head validation and OADE guard

- PR #143 head 0043da80 passed safe checks #360, Student Launch #374, ORIE regression #1446 and ORIE PostgreSQL regression #1475.
- PR #142 adds assertions for correct Supabase staging/production project identity and the current prohibition on private-data external-model routing. Final-head workflow runs were not returned at this inspection.


## 2026-12-18 — OADE exact-head CI correction and provider-policy block (09:10 IST)

- Diagnosed PR #142 safe-check failure #366 from job logs: test expected a bold project identity phrase not used by the canonical PROJECT_STATE header. Updated the regression to assert the actual explicit Staging/Production header fields; commit `7313c47c4bd29dcd44b5ee188e1d55e45d26062f`. New exact-head validation pending.
- On previous PR #142 head `406b548c`, PostgreSQL #1480, Student Launch #379 and ORIE regression #1451 passed; safe checks #366 failed only at the project identity assertion.
- Reconfirmed the correct staging target `wkmzwmhwmbzmztktnuhq` and live lifecycle grants/configuration using read-only access.
- Posted PR #144 policy-block comment 7829379155: private thesis/manuscript data may not be routed to Cloudflare Workers AI under the current hard gate. No provider call or deployment.
