# OcuEd access model — admin-only ORIE and Thesis Workbench

**Status:** implemented on `staging/orie`; database migrations 016–017 applied to `OcuEd-Staging` only.  
**Production:** unchanged.

## Student surface

Students can:
- Register and maintain their own profile.
- Submit a thesis-support request with topic/title, service, university, college, course, speciality, academic year, study design/progress, deadline and requirements.
- Paste a synopsis/research summary and describe their university formatting requirements.
- Upload their own supporting document to the private thesis-intake storage path.
- View only their own request, quotation, student-visible updates/messages and explicitly released deliverables.

Students cannot:
- Open any admin page, including the University Guidelines Library.
- Browse or download OcuEd's internal university guideline packs.
- Select, change or clear an internal guideline version pinned to their request.
- Access ORIE search/verification, research workspaces, knowledge base, thesis production projects/stages/versions/reviews, production dataset metadata or files, statistical or writing tools, publication studio, or internal notes.
- Read any other student's requests, files or messages.

## Administrator surface

Administrators alone operate:
- Admin Command Centre and thesis request review.
- University Guidelines Library and versioning.
- ORIE literature intelligence, reference verification and conference intelligence.
- Thesis Production and all nine planned work areas.
- Research protocol, research toolbox, data/statistical analysis, figures/tables, thesis editor, citation management, quality control, Publication Studio and final export.
- Student-visible release of approved progress updates and deliverable files.

Students may submit their own university guideline notes or a copy of their institution's document. An administrator reviews it and selects/pins the appropriate internal guideline version.

## Enforcement layers

1. **Frontend route guard:** every admin page ID is listed in `ADMIN_PAGES`; direct hashes and `showPage()` calls redirect non-admins to the student home.
2. **Navigation:** the admin sidebar is rendered only for server-confirmed administrators. The student Thesis Update page does not contain the internal guideline library.
3. **Database RLS:** ORIE and production tables remain administrator-only. Student policies on thesis requests/details/messages/updates continue to scope records to the owning student and student-visible content.
4. **Guidelines:** migration 016 drops the student SELECT policy on `university_guidelines` and the student SELECT policy on `storage.objects` for `university-guidelines`. The administrator policies remain.
5. **Production datasets:** the production_datasets table has forced RLS and an administrator-only policy. The private production-data bucket has an administrator-only Storage policy; student intake bucket permissions do not grant access to this bucket.
6. **Pinned guideline assignment:** the `thesis_guideline_selection_guard` trigger now rejects student attempts to set, replace or clear `selected_guideline_id`; only an administrator can change it.
7. **Server functions:** ORIE Edge Functions use `adminGate`; thesis AI checks `is_ocued_admin()` before reading project data or calling a provider. Definer RPCs used by ORIE/production enforce administrator access.

## Verification requirements before release

- Student: direct-link every admin route (including `#admin-guidelines`); all must redirect to `#home`.
- Student: no internal guideline listing or download controls are present.
- Student: can submit intake details and their own file, read own request/quotation and visible updates, and cannot read another student's records.
- Student: cannot SELECT guideline rows or read objects from the `university-guidelines` bucket; cannot set/change `selected_guideline_id`; cannot read or upload production dataset metadata/files.
- Administrator: all admin routes work; can manage guidelines, pin a version, upload and review de-identified project CSVs, use ORIE and Thesis Production, and issue student-visible releases.
- Edge Functions/RPCs: unauthenticated and non-admin calls are denied before any provider call or protected data access.
- Formal SQL regressions: `tests/orie/admin_only_access_tests.sql` (migrations 009–016) and `tests/orie/admin_dataset_access_tests.sql` (migration 017); both create transaction-scoped probe rows, verify admin/non-admin access and write guards, then roll back.
- No production database or deployment change is part of this staging implementation.
