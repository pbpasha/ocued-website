## 2026-12-18 — ORIE regression assertion binding corrected (CI pending)

- PR #139 test now explicitly loads `supabase/functions/orie-ai/handler.ts` before asserting source/deployment-bundle parity; commit `57d3535d6e03cf4031f194cf121a9a71aaa69f79`.
- GitHub returned no workflow runs for this commit on push or pull_request at checkpoint time; validation remains pending.
- No deployment or provider request.

## 2026-12-18 — live OADE lifecycle audit and CI failure correction record

- Re-read the live staging migration inventory, Edge Function inventory, runtime configuration, lifecycle RPC definitions, table grants, RLS flags and constraints.
- Confirmed claim/heartbeat/finish RPCs already exist; corrected stale queue/state statements that claimed no atomic lifecycle RPC existed.
- Confirmed runtime remains disabled with kill switch on; no independent worker or worker credential verified.
- Recorded exact PR #139 ORIE regression failure: undefined `handlerSource` reference in the new test assertion (run #1410). Other workflows on that exact head: safe checks PASS, Student Launch PASS, PostgreSQL regression PASS.
- Read-only audit only. No staging writes, migrations, deployments, provider calls, secrets operations or student/manuscript data access.

## 2026-12-18 — explicit fail-closed legacy thesis-assist route

- PR #139 now responds to legacy `task: assist` with `503 data_policy` before prompt construction/provider fetch, preserving an explicit API response while refusing external AI for thesis-text and analysis inputs until a verifiable public-only boundary exists.
- Added fake-provider zero-fetch tests for all eight assist categories and generated deployment bundle parity; updated the deployment bundle and AI Council documentation.
- New exact-head CI is pending; no staging deployment or real provider request was made.

## 2026-12-18 — OADE live reconciliation and PR #139 deployment-parity blocker

- Rechecked current main, open PRs, durable queue/state and OcuEd-Staging read-only catalog/function metadata.
- Verified all four workflows passed on PR #139 exact head `8949b870a7145ae68c9ed71a79f6fbeb19403da3`: safe checks #317, Student Launch #334, ORIE PostgreSQL #1428, ORIE regression #1406.
- Compared PR #139's replacement handler with deployed staging `orie-ai` v5. Live v5 contains thesis-assistance behavior; PR #139's handler exposes only presentation/ideas and omits that route. Recorded a deployment blocker; no merge/deploy.
- Reconfirmed staging lifecycle RPC authorization, grants, SECURITY DEFINER settings and disabled runtime. Proposed OIDC worker migration is not live.
- No database writes, migrations, deployments, provider requests, secret operations, worker activation or student/manuscript data access.

# OcuEd development changelog


## 2026-12-18 — OADE current live reconciliation (06:09 IST)

- Rechecked GitHub main, all open PRs, current PR #139 exact-head workflows, Supabase staging migration history, Edge Function inventory and live Master Agent RPC definitions.
- PR #139 head `f49078788df6d089ef63c00393351aec4cf845e5` passed all four exact-head workflows: safe checks #330, Student Launch #347, ORIE PostgreSQL #1441 and ORIE regression #1419.
- Staging now reports `orie-ai` v6, `orie-literature` v7, `ocued-intelligence` v8, `thesis-ai-draft` v7, conference scan v7 and scheduler v6. Migration history includes Master Agent 024–026 and ORIE AI usage/assist 039–040.
- Re-read all three live lifecycle RPC definitions and confirmed admin checks, anon EXECUTE denial, authenticated EXECUTE, SECURITY DEFINER, live `search_path=public, pg_temp`, task retry cap and lease recovery behavior. Source migrations 025/026 on the PR #72 branch set empty search_path; live catalog differs. No migration applied.
- Current user instruction for this run prohibits sending student/manuscript data to external models; this supersedes the older option-B note for those payloads. No provider calls or student/manuscript data access occurred.
- Confirmed `ocued-intelligence` v8 remains a read-only caller-JWT/admin-gated gateway, not a worker. Runtime remains disabled with kill switch true, concurrency 1 and lease 300 seconds.
- Remaining work: disposable negative authorization and two-session race tests; review external-provider paths including `orie-ai` and `thesis-ai-draft`; prove least-privilege worker identity; consolidate #72 and #89 → #91 → #94. No live writes, migrations, deployments, secret operations or paid resources.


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


## 2026-12-18 — OADE review of ORIE external-AI data boundary

- Inspected current main, all open PR metadata, staging migration history and deployed `orie-ai` Edge Function source.
- Found that the live handler can pass PDF-extracted `source_text` to external providers after only email/phone redaction. This does not establish that thesis/manuscript/student content is excluded or that the exact payload is owner-authorized.
- Posted the finding and requested a server-enforced boundary on PR #139. Formal REQUEST_CHANGES was unavailable because the connected GitHub identity authored that PR; a normal conversation comment was successfully added.
- Updated the OADE queue/checkpoint in a separate main-based branch. No code, database schema, secrets, provider settings, or student/manuscript records were changed or accessed.


## 2026-12-18 — OADE exact-head CI and live ORIE v5 recheck

- Verified PR #141 commit `06d636cd980bfbf355037eb5d000836302be9754` passed four exact-head workflows: safe checks #308, Student launch #325, ORIE PostgreSQL #1419, ORIE regression #1397.
- GitHub Cloudflare integration reported an automatic `ocued-staging` Worker preview for the documentation PR commit; no production deployment occurred.
- Rechecked Supabase staging: `orie-ai` ACTIVE v5, `orie-literature` v6, `ocued-intelligence` v7, `thesis-ai-draft` v5; migrations `orie_ai_usage_038` and `orie_ai_assist_040` are present.
- Re-read deployed v5 handler: generic `ai_opt_in` gates provider use, while assist/presentation/ideas/narration paths can accept user-provided text including thesis/manuscript-derived categories. No exact provider environment values or secrets were read; no content or provider calls were made.
- Updated the task queue to require server-side pre-provider rejection and synthetic-only negative tests across every text-bearing route.


## 2026-12-18 — exact staging control-plane catalog audit

- Re-read staging migrations, Edge Function inventory and PostgreSQL catalog in read-only mode. Confirmed migrations 024–026, `orie_ai_usage_038`, and `orie_ai_assist_040`; live function versions are orie-ai v5, orie-literature v6, ocued-intelligence v7 and thesis-ai-draft v5.
- Confirmed all three Master Agent RPCs remain SECURITY DEFINER with live `search_path=public, pg_temp`, anon EXECUTE denied, authenticated EXECUTE granted, and both `auth.uid()` and `is_ocued_admin()` checks in each body.
- Confirmed five control-plane tables have RLS enabled but FORCE RLS disabled; inspected policy counts, task/run constraints, idempotency indexes and runtime settings. Task retry cap is 5; separate run.attempt check permits up to 100, so effective retry enforcement still needs code-path tests.
- Recorded unresolved source/live search-path discrepancy and outstanding negative authorization/two-session disposable tests. No live DDL, writes, task data, student/manuscript content or secrets accessed.
- Re-read deployed `orie-ai` v5 handler; generic opt-in does not block all student/manuscript-derived text before external provider prompts. Added a focused follow-up comment to PR #139; no provider calls made.


## 2026-12-18 — ORIE v5 deployed assist-route parity finding

- Inspected the live staging `orie-ai` v5 Edge Function source (read-only). It includes an `assist` route for thesis selection, chapter drafts, text polishing, statistical explanations/recommendations, reference parsing, originality review and final thesis review. The deployed v5 handler does not contain the PR #139 `ORIE_AI_PUBLIC_DATA_ONLY` server gate or `public_data_only` request check.
- PR #139's branch handler has the new public-data gate but lacks the deployed v5 `assist` route. This is a deployment-parity blocker: preserve assist functionality and gate all assist text before provider fetch; do not deploy the PR branch as-is.
- Exact-head PR #139 CI run #1403 had 70 passing and one failing AI assertion; corrected the research-ideas fake request to include `public_data_only: true`. The new head checks were pending/in progress. No provider calls, student/manuscript content access, staging writes, deployments or secret reads.
