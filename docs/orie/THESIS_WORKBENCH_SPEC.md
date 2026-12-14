# ORIE Thesis Workbench — Product and Implementation Specification

**Status:** approved product direction; implementation in progress  
**Scope:** staging only. No production database or production deployment changes.

## Product promise

A student submits a thesis-support request with a topic, university/course details, synopsis or existing draft, their own guideline notes/document and other basic requirements. The OcuEd team alone operates ORIE and the Thesis Workbench, performs the supervised research and production workflow, and releases approved deliverables. The system does not invent evidence, patient data, analyses or clinical conclusions.

## Student journey

1. Submit a thesis-support request: topic/title, service required, university, college, course, specialty, academic year, study design/progress (if known), deadline, synopsis/summary, requirements and optional document upload.
2. Students may describe their university format requirements and upload their own official guideline document. They cannot browse, download or select from OcuEd's internal University Guidelines Library; the student Thesis Update page does not query the internal guideline table.
3. An administrator reviews the request, checks the uploaded material, selects and pins the applicable internal guideline version, and manages the quotation and project setup.
4. Administrators use ORIE and the Thesis Workbench for literature, protocol, research tools, data, analysis, figures/tables, writing, references and final assembly.
5. Administrators review and approve all work. Only explicitly released progress updates and deliverable files are visible to the owning student.
6. Administrators run final checks and release DOCX/PDF deliverables. Students can download only files explicitly released to them.

## Workbench navigation

The administrator-only project workspace has persistent tabs:

- **Overview:** status, timeline, progress, outstanding items, approvals and activity history.
- **Thesis editor:** chapter tree and section editor; draft, edit, save version, compare versions, comment and submit for review.
- **Publications:** literature search, saved article library, paper comparison and source links. Each record displays bibliographic metadata and its verification state.
- **Protocol:** research question, objectives, hypothesis, design, setting, participants, eligibility criteria, outcomes, methodology and ethics checklist.
- **Research tools (admin-only):** six transparent preliminary calculators: single proportion, single mean, two independent proportions, two independent means, paired mean difference and correlation. Each result records inputs, confidence/power where applicable, formula, design effect, non-response allowance, assumptions and limitations; calculations are saved to the project's sample-size/statistics stage.
- **Data (admin-only, initial implementation):** private de-identified CSV upload, SHA-256 integrity hash, structural validation, editable variable labels/types/units, missingness summary, preliminary numeric descriptive summaries, exploratory Tukey 1.5×IQR outlier-flag counts and private original-file retention. Current implementation supports CSV only, up to 20 MB / 100,000 rows / 250 columns. It does not yet perform clinical range checks, Excel parsing or analysis-ready export. Tukey flags are exploratory aggregate counts only; they do not identify or remove records and require clinical/statistical review.
- **Statistics (initial inferential implementation):** admin can run a Welch independent-samples t-test (two groups), paired-samples t-test (matched rows), Pearson correlation, Pearson chi-square test of independence or Fisher's exact test for a 2×2 table from the private CSV. Continuous methods report analyzed n, excluded-row count, test statistic, degrees of freedom, two-sided p-value, confidence interval where applicable, an effect estimate and explicit assumptions/warnings. Categorical methods report the contingency table, chi-square statistic and degrees of freedom or Fisher two-sided p-value, expected-cell warnings, and Cramér's V or sample odds ratio where applicable. Categorical analyses use complete cases for the selected variables; Fisher's exact method requires exactly two observed levels per variable. Raw rows are fetched into the administrator's browser, processed in memory and never written to analysis metadata; only aggregate result summaries and selected variable/level labels are saved with the dataset validation report. The software does not choose a test automatically, inspect normality, generate diagnostic plots, validate study design, adjust for confounding, or handle clustering/repeated-measures beyond a simple matched-pair t-test. Results are preliminary and require qualified statistical review; the module is not a complete statistical package.
- **Figures & tables:** generated tables, charts, flow diagrams and illustrations in a replaceable figure library. Each figure has a caption, number, source/provenance and usage-rights status.
- **References:** citation library, in-text citation insertion, Vancouver bibliography and automatic renumbering from citation order. Reference status is visible; unverified records are never represented as verified.
- **Guidelines (admin only):** internal guideline library, selected/pinned university pack, extracted checklist, version and deviations requiring approval. Students cannot browse or select internal packs.
- **Review & activity:** reviewer comments, admin decisions, quality-control findings and immutable version history.
- **Final export:** preview, document checks, DOCX and PDF generation.

## Nine production stages

1. Project management and requirements.
2. Literature intelligence.
3. Research protocol.
4. Research toolbox (sample size and epidemiology).
5. Data management.
6. Statistical analysis.
7. Tables, figures and illustrations.
8. Thesis writing (abstract, introduction, review of literature, materials and methods, results, discussion, summary and conclusion).
9. Final delivery (complete thesis, Vancouver citations/references, university formatting, DOCX/PDF).

The existing database currently has an eight-stage catalogue. Before changing it, create a reviewed migration that safely maps existing projects and stage history to the nine-stage workflow. Never rewrite or discard existing approvals or versions. A transition may retain the eight underlying stages while presenting nine user-facing work areas if the mapping is explicit and tested.

## Reference and evidence integrity

- Search sources: PubMed, Crossref and Europe PMC, with publication/publisher links where available.
- Preserve source provenance and bibliographic metadata.
- Verification is a separate, auditable human decision under ORIE-RVP-001. A DOI resolver or matching metadata alone must not be overstated as full-text or clinical-content verification.
- Vancouver citations are generated from verified bibliographic metadata; missing fields are flagged rather than fabricated.
- Citation numbering follows first appearance in the document and updates when citations are inserted, removed or reordered.
- A reference list is regenerated from the actual in-text citation set; uncited items are not silently included.

## Data, statistics and clinical safeguards

- Only the student's actual dataset can produce study-specific results. No synthetic or inferred patient rows.
- Preserve the original uploaded file and create a validated working copy; log transformations and exclusions.
- Do not choose a statistical test solely from a paper's precedent. Select it from the study design, outcome type, paired/unpaired structure, distribution and assumptions; explain the choice.
- Display reproducible analysis inputs, methods, software/version, outputs and interpretation. Never invent p-values, confidence intervals, sample sizes or results.
- Clinical, statistical and factual corrections are flagged with proposed edits and rationale. A qualified reviewer approves substantive changes.
- Check grammar, spelling, clarity, consistency, headings, citation links, figure/table numbering and university formatting. Automated checks are advisory and never certify clinical correctness.
- Images must be original, student-supplied, openly licensed or explicitly permission-cleared. Store attribution and usage-rights information; never scrape copyrighted clinical images for thesis reuse.
- Preserve de-identified data; do not send identifiable patient information to any external AI provider.

## Admin and permissions

- Students can submit intake details and their own supporting files, then view only their own request status, quotation, student-visible updates/messages and explicitly released deliverables.
- Students cannot access the ORIE interface, Thesis Workbench, production projects/stages/versions/reviews, research notes, literature verification, internal knowledge base, publication tools or the University Guidelines Library.
- Admin-only access is enforced in the UI route guard, database RLS, guideline Storage policies and server-side Edge Function/RPC checks; hiding navigation is not treated as security.
- Only administrators create production projects, manage internal guideline packs, approve setup, review generated material, verify references and release final exports.
- Students may provide their own university guideline notes/document with intake; an administrator selects and pins any internal guideline pack.
- Admin uploads are versioned; a project is pinned to the guideline version used at its start unless an admin approves a change.
- AI drafting remains disabled until an approved provider, cost policy, data-processing review and explicit opt-in are configured. Current staging has no AI provider installed; AI draft generation is therefore unavailable.
- Every generated draft is unapproved. No automatic publication or submission.

## Build sequence

### Phase 1 — Safe foundation
Student intake metadata and private uploads; admin-only university guideline library/versioning; admin-only project overview, stage mapping, file storage and audit trail.

### Phase 2 — Research workspace
Literature search and project reference saving, structured protocol builder, six-method sample-size toolbox and initial private CSV Data Management are now integrated in the admin project workspace. Remaining: paper comparison, editable data dictionary, clinical/range validation, outlier review, Excel parsing and validated analysis-ready export.

### Phase 3 — Analysis and visuals
Reproducible statistical analysis, tables, charts, flow diagrams, figure library, replacement and captions.

### Phase 4 — Writing and references
Chapter editor, verified reference integration, Vancouver citation manager and automatic numbering.

### Phase 5 — Quality control and delivery
Admin review, grammar/consistency checks, clinical flags, university formatting, DOCX/PDF export and release audit.

## Existing functionality versus this target

The staging branch already contains an admin-only production foundation: accepted-request project creation, eight stages, immutable manual/AI-version records, human review/approval, project references and a reference verification workflow. ORIE literature search and reference verification exist separately. Knowledge Base and Publication Studio are separate admin modules.

The following are not yet delivered by this specification alone: complete admin project timeline/activity overview, integrated chapter editor, full dataset/statistics engine beyond CSV structural checks, preliminary numeric summaries and the three initial inferential methods, figure library, citation-manager renumbering and DOCX/PDF assembly. The six-method sample-size toolbox is implemented and saved per project; it is a preliminary calculator, not a replacement for design-specific statistical review. The student-facing request form and admin university guideline library exist; students do not access the internal library. AI drafting is currently disabled because no provider is installed. These must be implemented and tested in the phases above; do not label them available until they work end to end.
