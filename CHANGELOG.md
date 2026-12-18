## 2026-12-18 — External AI transmission blocked by current data policy

- Disabled every `orie-ai` external `run` and `speak` request at the server boundary; status now reports disabled, no providers and `external_requests_blocked=true`.
- Emptied the Thesis AI external provider registry and synchronized its generated single-file deployment bundle. Setting `OCUED_AI_PROVIDER=orie` no longer selects an external provider.
- Added fake-transport negative tests for ORIE presentation, ideas, all eight thesis-assistance categories and narration; updated the Thesis AI Edge Function regression expectation.
- Updated AI Engine and AI Council documentation. The 2026-12-17/18 free-tier opt-in decisions are superseded for student/manuscript content by the current standing instruction.
- No live provider calls, secret reads, database writes, migrations or deployments. CI is required on the updated PR head.

# OcuEd development changelog

## 2026-12-18 — AI help on the admin pages; tidier admin menu

- One "AI help" box on each admin page (admin only; free-tier AIs; nothing existing removed): Help in Thesis Selection (suggest a full plan into empty boxes), Manual Thesis chapter editor (draft chapter, polish chapter or selected text, similarity check, undo), References (paste a list → read → PubMed/Crossref lookup → Vancouver, unverified), FOT (AI final review before Word export), Statistics (test suggestion, interpretation of computed results).
- Guards: numbers and citations can never be changed by the AI (server and page checks); interpretations with numbers not in the results are refused; reference lists cannot gain DOIs/PMIDs; only summary statistics are sent; no student names; one consent prompt per session.
- Thesis Projects → AI Thesis Writing runs on the same free engine (`OCUED_AI_PROVIDER=orie`).
- Admin menu: duplicate links to the same page merged (one entry per page); every page and tab kept.
- Migration 040 (usage log accepts AI help calls); staging applied; `orie-ai` v5 deployed.
- Tests: engine 88/88; real-Chrome AI help flow 54/54; Studio 55/55; ORIE PostgreSQL 286/286; deploy 36/36.

## 2026-12-17 — ORIE AI Council and Presentation Studio (free tiers only)

- New ORIE tabs (and sidebar entries under "ORIE – Research & Thesis"): **AI Council** and **Presentation Studio**. Existing entries, labels and order unchanged; existing styles reused.
- AI Council: Gemini, Groq, Cloudflare Workers AI and OpenRouter (`:free` models only) draft independently, one merges, a different one reviews. Off by default (`ORIE_AI_ENABLED=on`), admin-only, opt-in per run, per-AI daily ceiling in the database (migration 039 `orie_ai_usage`, no text stored), 402 refused, tokens capped, keys only as Supabase secrets.
- Presentation Studio: topic or PDF (read in the browser with PDF.js) → real ORIE literature records → council draft → editor (layouts, notes, images, charts from typed data only) → editable PowerPoint (dependency-free writer `assets/js/orie-pptx.js`) or a recorded video with captions and optional narration; drafts kept in the browser.
- Staging: migration 039 applied and verified (RLS on, no anon/service_role access); `orie-ai` function deployed, switched off. Production untouched.
- Tests: AI engine and handler 64/64 (fake providers); PPTX writer 13/13 (python-pptx + LibreOffice); ORIE PostgreSQL 285/285 incl. 10 new usage checks; ORIE deploy module 36/36; real-Chrome Studio flow with the site's CSP 55/55 (topic → PPTX, PDF input, preview, video with and without narration, saved draft, no-AI blank deck).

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
