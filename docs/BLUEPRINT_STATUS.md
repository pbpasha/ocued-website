# OcuEd ORIE Master Blueprint — verified status

**Checked:** 2026-12-16, against `main` at `c88e985` plus open pull requests. **Superseded for current status by `IMPLEMENTATION_REPORT.md`** (updated after the work on `work/blueprint-implementation`).
**Method:** code reading of `index.html` and `assets/js/*`, migrations, docs, open PRs, CI results, and local test runs.
**Not checked:** live Supabase staging/production (no database access in this session), so "done" means *built in code on main*, not *verified live*.

Legend: ✅ built on main · 🟡 partly built / built only in an open PR · ❌ not built · 🐞 bug found

## Phase 1 — Planning & architecture
- ✅ Sample thesis reviewed and recorded as the reference standard (`docs/MANUAL_THESIS_REFERENCE_PROFILE.md`; projects store `reference_profile = THESIS AC -1.docx`).
- ✅ Manual workflow defined (`docs/MANUAL_THESIS_PRODUCTION_PHASE1.md`, `PHASE2.md`).
- ✅ (2026-12-18: sidebar de-duplicated) Separate **Manual Thesis Production** sidebar tab exists (`#admin-manual-thesis`), but a second "Manual Thesis Production" link under Thesis Production Studio opens a different, older editor (`admin-production`, `manual` tab). Two entries with the same name.
- ✅ (2026-12-18: one "Statistics" entry) Separate **Statistical Analysis** page exists (`#admin-tables-statistics`), but three sidebar links (Data Management, Statistical Analysis, Tables and Statistics) open the same page.
- 🟡 Statistics independent of Manual Thesis: it is a separate module, but it only works with AI **Thesis Production** projects (`production_projects`), not Manual Thesis projects.
- ✅ Admin-only in the app (`requireAdmin`, `isOcuEdAdmin`) and in migrations 021/022 (RLS). Live policies not verified.
- ✅ Zero-cost: no paid APIs; DOCX writer has no dependencies.

## Phase 2 — Manual Thesis Production
- ✅ Create, list and open projects; dashboard counts.
- ✅ Chapter-wise editor (rich text: B/I/U, H2/H3, lists, alignment).
- ✅ Full chapter structure as templates (Introduction … Annexures, plus consent form and proforma); custom chapters allowed.
- 🟡 Headings/paragraphs: add, edit, delete ✅; chapters can be moved up/down ✅; **chapters cannot be deleted** ❌; moving paragraphs/tables only by cut-paste, and paste is plain-text only, so moving a table or figure that way loses it.
- 🟡 Tables ✅ and figures ✅; **academic references/citations in the editor** ❌ (Knowledge Base exists in ORIE but is not linked to the editor).
- ✅ Save, edit and immutable version history; restore old revision as a new version.

## Phase 3 — Image Gallery & figures
- ✅ Central Image Gallery inside Manual Thesis Production.
- ✅ Image upload (private storage, 20 MB, JPG/PNG/WEBP) and selection.
- ✅ Caption, source and source link recorded; permission and clinical-consent checks enforced.
- 🟡 Linked to exact paragraph by inserting at the cursor ✅; no "intended chapter/paragraph" field stored on the image ❌.
- ❌ Figure placeholders (insert a placeholder now, attach the image later).
- 🟡 Automatic numbering works per chapter. *Fixed in branch `fix/fot-caption-numbering-and-rls-stub`:* FOT used to double captions ("Figure 3 — Figure 1 — Fundus photo"). Cause: `manualThesisFotRenumber` in `index.html` uses `\\s`/`\\d` inside a regex literal, so the old number is never stripped. Same for tables.
- ✅ Insert selected image at the cursor position.
- ✅ Caption and source attribution kept in the caption.
- ✅ Automatic List of Figures (in FOT).
- ✅ Images included in FOT and in DOCX export (PR #57 merged).

## Phase 4 — Statistical Analysis
- 🟡 Topic/objectives/design come from the linked AI Thesis Production project; not entered in the module.
- 🟡 Master chart upload: **CSV only**, plus paste-from-Excel and a CSV template. Direct .xlsx upload ❌.
- ✅ Variable types detected; data dictionary.
- ✅ Validation and quality checks, including participant/eye integrity audit.
- ❌ Automatic recommendation of statistical methods from the study design.
- 🟡 Descriptive and inferential tests ✅ for: descriptive, frequency, Welch t, paired t, Bland–Altman, Pearson, chi-square, Fisher 2×2, Mann–Whitney, Wilcoxon, five sample-size calculators. **Missing** tests common in ophthalmology theses: ANOVA, Kruskal–Wallis, McNemar, Spearman, regression, kappa, ICC, ROC/sensitivity–specificity.
- 🟡 Tables ✅ (research tables with approval); graphs only simple bar charts.
- 🟡 Interpretation is typed by the admin; nothing is generated.
- 🟡 Reproducibility: runs, inputs and approvals are saved; no downloadable analysis report.
- ❌ **Transfer approved tables/graphs/results into Manual Thesis Production** (only into AI Thesis Production).
- ✅ Patient-level and eye-level relationships: cluster key, cluster-robust paired t, random-intercept Bland–Altman, Wilcoxon refuses repeated pairs.

## Phase 5 — FOT
- 🟡 FOT panel exists, but the tab is labelled **"Format of Thesis"**, not "FOT – Final Organising & Thesis Review" (the panel heading is correct).
- ✅ Assemble all saved chapters into one document (cover, contents, lists, chapters).
- 🟡 Reading view ✅; **editing view ❌** (FOT is read-only by design).
- ✅ Text, tables, figures and images arranged in chapter order.
- 🟡 Chapter order and numbering shown; figure/table numbering has the bug above; contents list has no page numbers.
- ❌ Corrections directly in FOT.
- ❌ Edit/reposition images and tables in FOT.
- ❌ Edit headings, captions, references in FOT.
- ❌ Undo/redo (beyond the browser's own) and version comparison.
- ✅ Original content and versions preserved (append-only revisions).

## Phase 6 — ORIE final quality verification (in FOT)
- ❌ Nearly all items: academic/factual checks, spelling and grammar, language improvement, flow, formatting/font checks, citation detection, finding and verifying publications, Vancouver citations, bibliography renumbering, similarity report, statistics cross-check, cross-chapter consistency, QC report, human approval gate.
- 🟡 FOT shows basic checks now (empty chapters, unauthorised images, figure/table counts, unsaved chapters).
- 🟡 In open PRs, not merged: bibliography presence checks (#84), figure source register and FOT quality checks (#82).
- 🟡 ORIE already has reference verification (ORIE-RVP-001) and literature search elsewhere; not connected to FOT.

## Phase 7 — Export
- ✅ Editable DOCX (PR #56) with images (PR #57).
- 🟡 PDF only through the browser's Print → Save as PDF.
- 🟡 Images ✅, tables ✅; table captions, inline formatting, numbered lists, merged cells and valid table cells are fixed only in **open PRs #77, #78, #80, #86, #79**.
- 🟡 Contents list ✅; page-numbered TOC only in open PR #81.
- ✅ Lists of Figures and Tables.
- ❌ Page numbers on main (open PR #75).
- ❌ Check of the exported file against the FOT preview.

## Phase 8 — Testing & deployment
- 🟡 Manual Thesis tests: FOT numbering test added; still no RLS test for migrations 021/022 and no UI test.
- 🟡 CI on main: "Real PostgreSQL RLS regression" fails because migration 023 calls `storage.foldername()`, which the test stub lacked. *Fixed in branch `fix/fot-caption-numbering-and-rls-stub`*, which also wraps 023 in a transaction, adds it to the rollback, and removes visitor (anon) write privileges on `thesis_request_details`.
- ✅ `tests/production/manual_thesis_fot.test.mjs` covers FOT figure/table numbering (new).
- 🟡 Local runs: production core 86/86, ORIE lib 123/123, statistics UI pass; assets 57/58 (one `<img>` without width/height); phase2 test needs `jsdom`, not run here.
- ❓ Whether migrations 021–022 are applied on staging/production: not verified (no database access in this session).
- ❌ End-to-end, mobile, security, export and live smoke tests for this blueprint.

## Suggested order of work
1. ~~Fix the FOT caption numbering bug and the CI stub~~ — done in `fix/fot-caption-numbering-and-rls-stub` (awaiting review).
2. Review and merge the open Manual Thesis PRs (#75–#86) after their checks pass.
3. Add RLS and UI tests for Manual Thesis Production.
4. Allow chapter delete; figure placeholders; rename the FOT tab; remove the duplicate sidebar entry.
5. Link Statistical Analysis to Manual Thesis projects and add "send approved table/result to chapter".
6. Make FOT editable (with undo/redo and version comparison).
7. ORIE QC inside FOT, starting with free, local checks (formatting, numbering, citations, cross-references), then reference verification.
8. Page numbers, PDF, export-vs-preview check; then staging, owner review, production.
