# OcuEd — Manual Thesis Production + Statistical Analysis: implementation report

**Updated:** 2026-12-16 · **Branch:** `work/blueprint-implementation` (not merged; the live site is unchanged)
**Specification:** ORIE Master Implementation Blueprint (8 phases) · **Directives:** Master Autonomous Implementation Directive, `docs/DESIGN_PRESERVATION_DIRECTIVE.md`, zero-cost rule (`PROJECT_STATE.md`)

Status words: **COMPLETE** = built and verified · **PARTIAL** = built but incomplete or not fully tested · **NOT IMPLEMENTED** · **BROKEN** · **BLOCKED** = needs an external dependency or the owner's decision.
"Simulated" tests run real code against fakes or a local PostgreSQL; "live" tests ran against the staging Supabase project.

## Live environment (inspected 2026-12-16 with Supabase access)

| | Staging `wkmzwmhwmbzmztktnuhq` | Production `lnmkirecnigsybzbcqeg` |
|---|---|---|
| PostgreSQL | 17 | 17 |
| Manual Thesis 021–022 | applied | **not applied**: the live Manual Thesis page cannot load projects |
| 023 privilege fix | applied this session | **not applied**: `anon`/`authenticated` hold TRUNCATE on `thesis_request_details` (table empty, 0 files) |
| 027 references / archiving / QC | applied this session, 9/9 live checks | not applied |

## Phase status

### Phase 1 — Planning & architecture
- COMPLETE: reference thesis profile recorded (`docs/MANUAL_THESIS_REFERENCE_PROFILE.md`); workflow documented; separate Manual Thesis Production page; admin-only (app + RLS, 43 security tests); zero cost.
- PARTIAL: Statistical Analysis is a separate page but works only with AI Thesis Production projects (`production_projects`), not with Manual Thesis projects.
- Left as is by design directive: a second, older "Manual Thesis Production" link under Thesis Production Studio. Removing or renaming it changes existing navigation → **owner decision**.

### Phase 2 — Manual Thesis Production
- COMPLETE: projects; chapter-wise editor; full chapter templates; headings/paragraphs; tables; figures; immutable version history with restore; chapter reorder; **chapter archive/restore (new, revisions kept)**; **citations from the project reference library (new)**.
- PARTIAL: moving a table or figure inside a chapter is cut/paste only (paste is plain text, so it drops the table/figure).

### Phase 3 — Image gallery & figures
- COMPLETE: central gallery; private upload; caption, source and link; permission/consent checks; insert at cursor; **figure placeholders, replaced in place when an image is inserted inside them (new)**; automatic numbering (**FOT double-numbering bug fixed**); List of Figures; images in FOT and DOCX.
- PARTIAL: no stored "intended chapter/paragraph" field on an image; placement is the cursor position.

### Phase 4 — Statistical Analysis
- COMPLETE: variable typing, data dictionary, validation, participant/eye integrity audit, cluster-aware paired t, random-intercept Bland–Altman, Wilcoxon guard; 11 tests and 5 sample-size calculators; approval workflow.
- PARTIAL: CSV and paste-from-Excel only (no .xlsx upload); bar charts only; interpretation typed by the admin; no downloadable analysis report.
- COMPLETE: **approved tables and results can be inserted into a Manual Thesis chapter** ("Insert approved statistics"), copied exactly as approved with their provenance; saving the chapter records a new revision.
- NOT IMPLEMENTED: method recommendation from study design; ANOVA, Kruskal–Wallis, McNemar, Spearman, regression, kappa, ICC, ROC.

### Phase 5 — FOT
- COMPLETE: tab named "FOT – Final Organising & Thesis Review" (blueprint name; the only label changed); assembly of saved chapters, skipping archived ones; cover, contents, lists of figures and tables; generated bibliography; originals preserved.
- COMPLETE: **direct editing of the complete thesis inside FOT** ("Edit thesis", `assets/js/manual-thesis-fot-editor.js`): every saved chapter in order as one continuous editable document; edit titles, headings, paragraphs, lists, tables and captions; insert tables and approved figures at the cursor; move paragraphs between sections (cut/paste); add, move and archive sections; undo/redo; manual save (button or Ctrl+S) and automatic saving 60 s after typing stops; each changed chapter saved as a new immutable revision through `manual_thesis_save_chapter` with a revision note; conflict protection (a chapter changed elsewhere is never overwritten); assembly, PDF and Word export blocked until editing is finished so exports always use saved content.
- COMPLETE: **revision comparison** ("Compare with current" in each chapter's revision history): paragraph- and word-level differences, added/removed/changed counts.
- PARTIAL: comments/correction notes inside the text are not stored (the sanitizer keeps only thesis markup); use revision notes. Moving a figure is cut/paste.
- Formatting matched to THESIS AC-1.docx: Times New Roman 12 pt (Word export, print/PDF and preview default; was Georgia), subheadings 12 pt bold, captions bold 12 pt, Letter page, 1.5″ left / 1″ other margins, double spacing, centred page numbers.

### Phase 6 — ORIE final quality verification
- COMPLETE (local, free checks, `assets/js/manual-thesis-quality.js`): required sections; empty and never-saved chapters; chapter order; heading hierarchy; capitals and very long paragraphs; figures (missing image/caption, unfilled placeholders); tables (placeholder titles/cells); cross-references to non-existent figures/tables; unreferenced figures/tables; citations to unknown, rejected, unverified and partially verified references; uncited references; statements that may need a citation; basic spelling list, repeated words, spacing, brackets; impossible p-values, "p = 0.000", percentages over 100, sample-size mismatch between Methods and Results; sentences repeated across chapters; QC report; **human approval recorded in `manual_thesis_qc_reviews`, refused by the database while blocking issues remain**.
- COMPLETE: reference lookup through the existing ORIE literature service (PubMed, Crossref, Europe PMC), Vancouver formatting, numbering in order of first citation, bibliography generation and renumbering; verification states verified / partially verified / unverified / rejected with a required note (database-enforced; edits reset verification).
- PARTIAL: spelling is a short built-in list, not a full spell/grammar checker; statistics are checked for internal consistency, not yet against approved Statistical Analysis outputs.
- BLOCKED (zero cost): plagiarism / external similarity report. No free licensed comparison database exists; the report says so and directs to the university's approved service. A within-thesis repetition check is provided and labelled as not plagiarism detection.
- NOT IMPLEMENTED: academic-language rewriting suggestions (would need AI; AI must stay optional and is out of scope for this phase).

### Phase 7 — Export
- COMPLETE: editable DOCX with images, tables (captions, merged cells, footer rows, header shading, valid cells, table grid), inline formatting, numbered lists, page-numbered contents, page-number footer, Lists of Figures/Tables. **Three bugs fixed this session**: styles part was never linked (all formatting lost), style element order, missing table grid. Verified by opening the file with python-docx and rendering with LibreOffice.
- PARTIAL: PDF through the browser's Print → Save as PDF only.
- NOT IMPLEMENTED: automatic comparison of the exported file with the FOT preview inside the app (done by tests here, not by the app).

### Phase 8 — Testing & deployment
- COMPLETE (simulated): see "Tests" below.
- COMPLETE (live, staging): migration 027 and the 023 privilege fix applied; 9 live behaviour checks as a real staging admin inside a rolled-back transaction; staging left with 0 test rows.
- COMPLETE (live, production, owner instruction 2026-12-16 "implement and publish… no need to ask"): migrations 021, 022, 027 and the 023 privilege fix applied to production `lnmkirecnigsybzbcqeg`; tables, RLS (admin-only) and grants verified to match staging; anon has no access.
- Website deployment: pending merge to `main` and the production deploy workflow.

## Files changed on this branch
- `index.html` — FOT caption regex; sanitizer keeps citation/placeholder markers; placeholder replacement; chapter archive/restore; FOT skips archived chapters and runs quality hooks; FOT tab name; loads the quality module. No style changes.
- `assets/js/manual-thesis-quality.js` (new), `assets/js/manual-thesis-docx.js` (stacked PRs #75–#86 + three fixes).
- `supabase/migrations/20261216_023_…` (transaction, privileges), `supabase/migrations/20261228_027_manual_thesis_references_quality.sql` (new).
- `deploy/02_ocued_deploy.sql` (regenerated), `deploy/99_rollback.sql`, `deploy/03_verify_deploy.sql` (rows 45–46).
- Tests: `tests/rls/rls_tests_manual_thesis.sql`, `tests/rls/supabase_stub.sql`, `tests/rls/rls_tests*.sql`, `tests/production/manual_thesis_{fot,docx_export,quality}.test.mjs`, `tests/lib/mini-dom.mjs`, `tests/browser/{fake-supabase.js,manual_thesis_visual.py}`, `tests/manual-thesis-docx-footer.test.mjs`, CI and `tests/run_all.sh`.
- Docs: `IMPLEMENTATION_REPORT.md`, `PROJECT_STATE.md`, `TASK_QUEUE.md`, `CHANGELOG.md`, `docs/BLUEPRINT_STATUS.md`, `docs/MIGRATIONS.md`, `docs/DEPLOY_BROWSER.md`, `docs/DESIGN_PRESERVATION_DIRECTIVE.md`.

## Database changes
- 027 (additive): `manual_thesis_references`, `manual_thesis_qc_reviews`, `manual_thesis_chapters.archived_at`, trigger `manual_thesis_reference_guard`. No deletes, no existing rows changed; rollback script removes them.
- 023 (tightening): `thesis_request_details` — no access for `anon`; `authenticated` select/insert/update only (RLS policies unchanged).

## Tests (latest run)
| Suite | Kind | Result |
|---|---|---|
| RLS, all migrations (PostgreSQL 16) | simulated | 317 / 317 |
| RLS, deploy file + rollback round trip | simulated | 317 / 317, rollback identical (164 items) |
| Manual Thesis quality (incl. statistics insertion) | simulated | 20 / 20 |
| Manual Thesis DOCX export (+ python-docx, LibreOffice render) | simulated | 12 / 12 |
| Manual Thesis FOT numbering | simulated | 4 / 4 |
| DOCX source checks | simulated | 14 / 14 |
| Visual regression (Chrome, desktop + mobile) | simulated | 28 / 28 |
| production_core, ORIE lib, statistics UI | simulated | 86/86, 123/123, pass |
| assets | simulated | 58 / 59 — the failure exists on `main` too (an `<img>` without width/height) |
| Migration 027 behaviour on staging | **live** | 9 / 9 (rolled back) |
| GitHub CI on PR #97 | CI | 7 / 7 |

## Security findings
1. Fixed in code, applied on staging, **pending on production**: TRUNCATE privilege for `anon`/`authenticated` on `thesis_request_details` (migration 023 left Supabase defaults).
2. Production advisor (existing, not changed): 7 SECURITY DEFINER functions callable by `anon` (quiz and ORIE scheduler RPCs, which appear intentional and are guarded inside the functions); leaked-password protection is off (a paid-plan feature → not enabled under the zero-cost rule).
3. The Supabase CDN script keeps its SRI pin; the visual test removes it only inside the test.

## Known limitations
- Live Manual Thesis on production needs migrations 021, 022 and 027 (owner approval).
- Literature search depends on the ORIE edge function being deployed on the target project.
- Quality checks are rule-based and in English; they assist but do not replace proofreading.

## Current blockers
- Owner approval: production migrations; merging to `main` (deploys the site); production smoke tests.
- Zero cost: external plagiarism comparison; leaked-password protection.
- Owner decision (design directive): the duplicate "Manual Thesis Production" sidebar link.

## Next implementation tasks
1. FOT direct editing with undo/redo and version comparison.
2. .xlsx upload (browser-native unzip), more tests (McNemar, Spearman, ANOVA, Kruskal–Wallis, kappa, ICC, ROC), method recommendation.
3. Cross-check thesis statistics against approved Statistical Analysis outputs.
