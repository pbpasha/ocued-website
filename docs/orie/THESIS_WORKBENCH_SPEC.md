# ORIE Thesis Workbench — Product and Implementation Specification

**Status:** approved product direction; implementation in progress  
**Scope:** staging only. No production database or production deployment changes.

## Product promise

A student starts with a thesis topic, synopsis or existing draft, identifies the university and course, supplies the applicable thesis guidelines, and progresses through a supervised research workflow to an editable Word document and PDF. The system assists research and production; it does not invent evidence, patient data, analyses or clinical conclusions.

## Student journey

1. Create a thesis project and provide title/topic, synopsis or current draft, university, course, speciality and academic year.
2. Select an approved university guideline pack or upload the current official guideline document. Admin reviews and versions uploaded guidelines before they become reusable institutional templates.
3. ORIE extracts a requirements checklist (chapter order, headings, formatting, word limits, citation style, figure/table rules and required declarations). Student/admin confirms the checklist before drafting.
4. Work through the project stages: project setup, literature, protocol, research tools, data, analysis, figures/tables, writing, and final assembly.
5. Submit the work for admin review. Approved content enters quality control; material clinical/data changes are suggestions requiring qualified human approval.
6. Export DOCX and PDF after final checks and admin release.

## Workbench navigation

The project workspace has persistent tabs:

- **Overview:** status, timeline, progress, outstanding items, approvals and activity history.
- **Thesis editor:** chapter tree and section editor; draft, edit, save version, compare versions, comment and submit for review.
- **Publications:** literature search, saved article library, paper comparison and source links. Each record displays bibliographic metadata and its verification state.
- **Protocol:** research question, objectives, hypothesis, design, setting, participants, eligibility criteria, outcomes, methodology and ethics checklist.
- **Research tools:** sample-size calculator and epidemiology utilities. Every calculation shows inputs, assumptions, formula/method and limitations.
- **Data:** controlled upload of CSV/XLSX, data dictionary, validation, missingness and outlier review, immutable source-file retention and analysis-ready dataset export.
- **Statistics:** descriptive and inferential analysis selected according to design, variable type, distribution and assumptions. Report test, assumptions, denominator, missing data, effect estimate, confidence interval and p-value where appropriate.
- **Figures & tables:** generated tables, charts, flow diagrams and illustrations in a replaceable figure library. Each figure has a caption, number, source/provenance and usage-rights status.
- **References:** citation library, in-text citation insertion, Vancouver bibliography and automatic renumbering from citation order. Reference status is visible; unverified records are never represented as verified.
- **Guidelines:** selected university pack, extracted checklist, version and any deviations requiring approval.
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

- Students can access only their own projects and files.
- Admins manage university guideline packs, approve project setup, review generated material, verify references and release final exports.
- Admin uploads are versioned; a project is pinned to the guideline version used at its start unless an admin approves a change.
- AI drafting remains disabled until an approved provider, cost policy, data-processing review and explicit opt-in are configured. Current staging has no AI provider installed; AI draft generation is therefore unavailable.
- Every generated draft is unapproved. No automatic publication or submission.

## Build sequence

### Phase 1 — Safe foundation
Project metadata, university/course/speciality, guideline uploads and versioning, student project access, project overview, chapter/stage mapping, file storage and audit trail.

### Phase 2 — Research workspace
Literature search and saved publications, protocol builder, sample-size/epidemiology tools, data dictionary and validated dataset import.

### Phase 3 — Analysis and visuals
Reproducible statistical analysis, tables, charts, flow diagrams, figure library, replacement and captions.

### Phase 4 — Writing and references
Chapter editor, verified reference integration, Vancouver citation manager and automatic numbering.

### Phase 5 — Quality control and delivery
Admin review, grammar/consistency checks, clinical flags, university formatting, DOCX/PDF export and release audit.

## Existing functionality versus this target

The staging branch already contains an admin-only production foundation: accepted-request project creation, eight stages, immutable manual/AI-version records, human review/approval, project references and a reference verification workflow. ORIE literature search and reference verification exist separately. Knowledge Base and Publication Studio are separate admin modules.

The following are not yet delivered by this specification alone: student-facing thesis projects, university guideline management, project file uploads, integrated chapter editor, dataset/statistics engine, figure library, citation-manager renumbering and DOCX/PDF assembly. AI drafting is currently disabled because no provider is installed. These must be implemented and tested in the phases above; do not label them available until they work end to end.
