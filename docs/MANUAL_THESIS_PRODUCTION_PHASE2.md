# OcuEd Manual Thesis Production — Phase 2 editor foundation

**Status:** Implemented on `work/manual-thesis-production-phase1`; pending automated tests and owner review.  
**Production:** No production database migration or deployment has been run.

## Scope

Phase 2 adds a chapter-wise manual editor to the separate admin-only Manual Thesis Production workspace. It does not modify AI Production Studio, the existing Thesis Production project model, student pages, or Statistical Analysis.

## Chapter workspace

- Configurable outline templates and custom chapter titles based on the structure observed in the supplied `THESIS AC -1.docx`.
- Each chapter has a title, key, order, draft/review/approved state and current revision number.
- Rich-text editing for headings, bold, italic, underline, bulleted and numbered lists, and paragraph alignment.
- Inline insertion of project figures/clinical images at the active cursor position.
- Inline bordered tables with editable cells and automatic caption numbering within the current chapter.
- Live page-style preview using the reference's Letter page size, 1.5-inch left margin, 1-inch other margins and 12 pt body size. Font family and line spacing are configurable. The supplied DOCX does not explicitly declare its Normal font family, so the editor defaults to generic serif rather than asserting an unverified font.
- Page preview is a style/layout preview only; it is not pagination-accurate and does not replace final DOCX/PDF rendering.

## Content and image handling

- Chapter HTML is allow-list sanitized on load and save.
- Content size is limited to 1 MB per chapter.
- Figures persist by the ID of a private project document; expiring signed Storage URLs are not stored in chapter content.
- Only project images with confirmed permission and, for clinical images, confirmed consent are offered for insertion.
- Captions and source notes are included at the insertion point. Source metadata remains attached to the image record.
- Tables are stored as editable table markup in the chapter content.

## Revision model

- Every save calls `public.manual_thesis_save_chapter`.
- The function checks administrator status, writes a new immutable version row, updates the current chapter content and resets its state to draft in one database transaction.
- Prior revisions are read-only to application roles. Loading an old revision places it in the editor; saving creates a new revision rather than overwriting history.
- Change notes are optional and limited to 500 characters.

## Database migration

`20261227_022_manual_thesis_chapter_editor.sql` adds:

- `manual_thesis_chapters`
- `manual_thesis_chapter_versions`
- Admin-only RLS policies and least-privilege grants
- The admin-checked atomic chapter save function
- The admin-only chapter reorder function (does not alter chapter content or revision history)
- Empty chapter placeholders remain at version 0 until their first non-empty content save

Migration 022 depends on migration 021, which creates the separate Manual Thesis Production project and private source-document foundation. The generated core deployment bundle and read-only verification checks include both.

## Not yet included

- Pagination-accurate multi-page preview and configurable page-break handling.
- Whole-thesis compilation and final DOCX/PDF export.
- Explicit Move up / Move down chapter controls backed by an admin-only reorder RPC; reordering changes outline positions without creating content revisions. Drag-and-drop remains a later UX enhancement.
- Cross-chapter global figure/table numbering and renumbering after moving items between chapters.
- Automated reference validation, literature retrieval or AI drafting.
- Full browser/mobile, RLS, Storage and database regression sign-off.

## Acceptance checks before production

- [ ] Admin can create/open/save/reopen a chapter.
- [ ] Every save creates a new immutable revision; older revisions cannot be updated or deleted through the app.
- [ ] Restoring a historical revision and saving creates a new revision.
- [ ] Inline images resolve through private signed URLs and never store an expiring URL in chapter HTML.
- [ ] Non-admin and anonymous users cannot read or write chapter or revision records or private files.
- [ ] Pasted markup is sanitized and cannot inject scripts or event handlers.
- [ ] Tables and figures remain editable and captions renumber within the chapter.
- [ ] FOT preview matches the reference profile's page size, margins and typography settings.
- [ ] Core deployment and rollback regression suites pass on an isolated test database.
- [ ] Owner reviews staging before any production database change or website deployment.
