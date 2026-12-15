# OcuEd Manual Thesis Production — Phase 1

**Status:** Scope and implementation baseline  
**Work branch:** `work/manual-thesis-production-phase1`  
**Production:** No production deployment or database change is included in Phase 1 development.

## Purpose

Build a dedicated, administrator-only workspace for human-led thesis production. This is separate from AI Production Studio and the existing Statistical Analysis workspace.

## Phase 1 deliverable

An administrator can open **Manual Thesis Production**, create and manage a manual thesis project, attach its source documents, and enter a dedicated project workspace. The uploaded approved thesis supplied by OcuEd's owner is the reference standard for document structure and formatting.

## Navigation

Add a separate Admin sidebar entry named **Manual Thesis Production**. It must open its own page, not merely switch the existing Thesis Production Studio's `manual` editor mode.

Students, signed-out visitors and non-admin accounts must not be able to open the page by navigation, URL hash, or direct API calls. Student navigation remains unchanged.

## Project creation fields

- Student / project display name
- Thesis title / research topic
- University
- Course / degree
- Specialty
- Study design (optional at creation; can be completed during requirement analysis)
- Target submission date (optional)
- Internal project notes
- Source documents and university guidelines

Do not duplicate student contact information into the production workspace when an existing request/profile reference is sufficient.

## Project workspace foundation

- Project overview and status
- Source-document list
- Reference-thesis template indicator
- Project activity / audit history
- Save and reopen project
- Clear distinction between source files and working thesis content

## Document handling and security

- Use a private Supabase Storage bucket; never make thesis files publicly readable.
- Enforce administrator authorization in Storage policies and database policies, not only in the browser.
- Validate allowed file types and size; use generated storage paths rather than trusting user filenames.
- Keep source uploads immutable; replacing a source document creates a new version/record.
- Do not expose document URLs or contents to students or public visitors.
- Do not upload patient-identifiable information. Add a visible de-identification warning before upload.

## Academic-integrity rules

- Manual mode only. No AI generation, AI rewrite, or AI provider call in this workspace.
- Never invent patient data, study results, statistical values, citations, approvals or university requirements.
- Preserve the student's original data and source documents.
- The reference thesis guides layout and presentation only; its research content must never be copied into another student's thesis.
- Keep authorship, supervisor review and student responsibility explicit.

## Out of scope for Phase 1

- AI Production Studio changes
- Statistical Analysis implementation (separate Admin tab/workstream)
- Automated literature retrieval or reference verification
- Automatic thesis writing
- Final Word/PDF assembly and publication submission
- Production deployment

## Acceptance checks

- [ ] Dedicated sidebar entry and independent page exist.
- [ ] Admin-only route guard blocks signed-out and non-admin users.
- [ ] Backend and Storage policies independently enforce admin-only access.
- [ ] Admin can create, save, reopen and update a manual project.
- [ ] Admin can upload and list private source documents.
- [ ] File type, size, privacy and de-identification checks are visible and enforced.
- [ ] Source document version history is preserved.
- [ ] Uploaded reference thesis is recorded as the formatting/structure standard.
- [ ] Existing student records and existing Thesis Production workflows remain unchanged.
- [ ] Desktop/mobile, regression, authorization and storage tests pass.
- [ ] Owner reviews the staging result before any production deployment.

## Implementation sequence

1. Dedicated Admin navigation and page shell.
2. Additive database migration for manual projects and document metadata.
3. Private Storage bucket and administrator-only policies.
4. Project creation/list/detail UI.
5. Secure upload, document listing and version preservation.
6. Regression, authorization and mobile tests.
7. Staging verification and owner review.
8. Production deployment only after explicit approval.
