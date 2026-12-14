## 0n. Preliminary descriptive statistics added (2026-12-14)

- CSV processing now calculates exploratory numeric summaries for variables inferred/marked as numeric: n, mean, sample SD, median, Q1, Q3, minimum and maximum. These are aggregate summaries only; raw cell values are not written into dataset metadata.
- Variables with identifier-like headers (e.g. study_id, record_no, serial_no) are classified as identifiers and excluded from numeric descriptive summaries. Direct personal identifiers remain blocked by the CSV header check.
- Dataset cards display a separate preliminary numeric summary table. Administrators can change variable analysis type in the editable data dictionary; summaries are displayed only for variables currently marked numeric.
- The Statistical Analysis work-area card and specification now clearly state that inferential tests, p-values, confidence intervals, outlier detection and clinical validation are not yet implemented.
- GitHub Actions run #42 — Staging access regression: **21 static checks, 12 sample-size tests, 31 CSV/data-summary tests and 174 browser regression tests passed; 0 failures**.
- This is not a complete statistical engine; design-specific inferential analysis remains a separate implementation phase.
## 0m. Editable data dictionary and Data Management regression (2026-12-14)

- Added administrator editing for each dataset's variable label, analysis type (numeric/categorical/text/date/identifier) and unit. Dictionary edits update only production_datasets.data_dictionary; the original CSV object is unchanged.
- Strengthened direct-identifier header checks to include common patient, participant, subject, record, contact and hospital identifiers.
- GitHub Actions run #33 — Staging access regression: **18 static checks, 12 sample-size formula tests, 19 CSV parser/data-management tests and 174 browser regression tests passed; 0 failures**.
- Data Management remains CSV-only and structural; it does not perform statistical inference, outlier detection, clinical range validation or certify de-identification.
## 0l. Admin-only Data Management — first secure CSV release (2026-12-14)

- Added and applied migration 017 to OcuEd-Staging only. It creates production_datasets with forced RLS and an admin-only policy, plus a private production-data Storage bucket restricted to administrators. The bucket allows CSV only and has a 20 MB size limit.
- Added an admin-only project Data Management panel. Administrators can upload a de-identified CSV, require an explicit de-identification confirmation, and download the original through a short-lived signed URL.
- CSV processing runs locally in the administrator's browser. It checks row widths, non-empty/unique headers, common direct-identifier header names, row/column limits and missingness. It creates a variable dictionary with inferred type, missing counts/percentages, distinct counts and numeric ranges.
- SHA-256 hash and structural summary are saved with dataset metadata. Cell values are not copied into metadata. Original file is stored privately under the project ID. File display name is generic to avoid leaking identifiers through filenames.
- Limits: CSV only (Excel parsing not yet implemented), 20 MB, 100,000 rows, 250 columns. This is structural validation only; it does not certify de-identification, clinical validity, outliers, range correctness or statistical suitability. Manual review remains required.
- SQL regression tests/orie/admin_dataset_access_tests.sql passed against OcuEd-Staging: administrator can read dataset metadata and files; non-admin cannot read or insert metadata or upload to the bucket. Probe rows were rolled back.
- GitHub Actions run #30 — Staging access regression: 16 static checks, 12 sample-size tests, 19 CSV data-management tests and 174 browser regression tests passed; 0 failures.
- Updated docs/MIGRATIONS.md, docs/orie/THESIS_WORKBENCH_SPEC.md and docs/orie/ADMIN_ACCESS_MODEL.md.
- Production remains untouched; no merge or deployment performed.
## 0l. Admin-only Data Management — first secure CSV release (2026-12-14)

- Added and applied migration 017 to OcuEd-Staging only. It creates production_datasets with forced RLS and an admin-only policy, plus a private production-data Storage bucket restricted to administrators. The bucket allows CSV only and has a 20 MB size limit.
- Added an admin-only project Data Management panel. Administrators can upload a de-identified CSV, require an explicit de-identification confirmation, and download the original through a short-lived signed URL.
- CSV processing runs locally in the administrator's browser. It checks row widths, non-empty/unique headers, common direct-identifier header names, row/column limits and missingness. It creates a variable dictionary with inferred type, missing counts/percentages, distinct counts and numeric ranges.
- SHA-256 hash and structural summary are saved with dataset metadata. Cell values are not copied into metadata. Original file is stored privately under the project ID. File display name is generic to avoid leaking identifiers through filenames.
- Limits: CSV only (Excel parsing not yet implemented), 20 MB, 100,000 rows, 250 columns. This is structural validation only; it does not certify de-identification, clinical validity, outliers, range correctness or statistical suitability. Manual review remains required.
- SQL regression tests/orie/admin_dataset_access_tests.sql passed against OcuEd-Staging: administrator can read dataset metadata and files; non-admin cannot read or insert metadata or upload to the bucket. Probe rows were rolled back.
- GitHub Actions run #30 — Staging access regression: 16 static checks, 12 sample-size tests, 19 CSV data-management tests and 174 browser regression tests passed; 0 failures.
- Updated docs/MIGRATIONS.md, docs/orie/THESIS_WORKBENCH_SPEC.md and docs/orie/ADMIN_ACCESS_MODEL.md.
- Production remains untouched; no merge or deployment performed.
## 0k. Admin Research Toolbox — first calculator module (2026-12-14)

- Implemented an administrator-only, project-linked sample-size toolbox in the Thesis Production workspace.
- Six methods: single population proportion, single population mean, two independent proportions, two independent means, paired mean difference and Pearson correlation.
- Every calculation shows the formula, raw estimate, adjusted whole-number sample size, group/pair count, confidence level, power where applicable, design effect, non-response allowance and assumptions.
- Results are saved into the existing admin-only sample_size_statistics stage inputs as a sample_size record; existing stage brief and other inputs are preserved.
- The calculator is a planning aid. It explicitly states limitations (e.g. no finite-population correction, continuity correction or complex clustered designs) and requires statistician review. It does not invent inputs.
- Extracted formulas into assets/js/sample-size.js for independent unit testing; added tests/orie/sample_size.test.cjs and wired it into tests/run_all.sh and the staging workflow.
- Updated nine-work-area status cards: Project Management, Literature Intelligence and Research Protocol are marked integrated; Research Toolbox is marked implemented; Data Management, full Statistical Analysis, Figures & Tables library, chapter studio and final export remain staged future work.
- GitHub Actions run #17 — Staging access regression: **13 static checks passed, 12 sample-size formula tests passed, 174 browser regression tests passed; 0 failures**.
- Production remains untouched; no merge or deployment performed.
## 0j. Student/admin browser regression passed (2026-12-14)

- Removed the remaining student Thesis Update guideline selector, save handler, internal guideline table query and selected-guideline ID from the student request-details query. Student-submitted university guideline notes and their own supporting document remain visible in their own request.
- Added the missing administrator breadcrumb label for admin-guidelines.
- Corrected the nested request-details template literal discovered by the first browser run.
- Updated the existing sidebar regression fake Supabase client to support .in() and .lte() query chains and safe empty tables; this lets student request-detail queries be exercised rather than silently failing in the mock.
- Updated the workbench card regression to assert the nine defined work areas rather than an obsolete eight-item navigation list.
- Dependency-free static suite: **10 passed, 0 failed**.
- GitHub Actions run #8 — Staging access regression: **174 passed, 0 failed**. This includes student route guards, absence of internal guideline controls/table queries, student intake fields, admin page reachability and sidebar behaviour.
- Staging SQL security regression tests/orie/admin_only_access_tests.sql had already passed: admin-only guideline table and Storage access; student attempts to assign/change internal guideline selection rejected.
- Production remains untouched. No merge or production deployment performed.
## 0i. Student guideline-selection path removed (2026-12-14)

- Deeper route audit found a second student-facing guideline control embedded in Thesis Update, beyond the removed student library browser. The database trigger already rejected student saves, but the UI exposed the control and queried published internal guideline rows.
- Removed the student guideline selector, save handler and internal guideline lookup from `loadMyRequests()`. Student request details no longer select `selected_guideline_id`; they still display the student's own submitted guideline notes and own uploaded document metadata.
- Updated the admin guideline page to describe packs as internal/admin-only; "published" database state is now labelled "Approved for internal use" and admin action says "Approve for admin use".
- Updated nine-area workbench copy to state all nine areas are admin-only and planned modules are future admin tools, not student features.
- Expanded `tests/admin-sidebar/regression.test.js` to assert students have no internal guideline selector, no library query and no selected-guideline field in their request-details query.
- Added a GitHub Actions workflow `.github/workflows/staging-access-regression.yml` to run the jsdom student/admin regression on pushes to `staging/orie`. The workflow has not yet returned a run result; browser regression remains unverified until Actions reports completion.
- Production remains untouched; no merge or deployment performed.

## 0h. Admin-only ORIE / Thesis Workbench boundary (2026-12-14)

- Product decision confirmed: students use only the thesis intake, own request/quotation, student-visible updates/messages and explicitly released deliverables. ORIE, Thesis Production, research tools, internal guideline packs, verification, internal notes and publication tools are administrator-only.
- Frontend: added `admin-guidelines` to the central `ADMIN_PAGES` guard (it was the missing admin route); removed the student-facing published University Guidelines browser and loader. Student intake still accepts university guideline notes and a student-supplied supporting document.
- Database migration `20261220_016_admin_only_thesis_workbench.sql`: removed student SELECT policies from `university_guidelines` and the `university-guidelines` Storage bucket; trigger now rejects student attempts to set, change or clear `selected_guideline_id`. Admin policies remain.
- Applied migration 016 to **OcuEd-Staging** only using the Supabase migration workflow. OcuEd-Production was not modified.
- Staging SQL checks passed: admin can read a test guideline row and Storage object; non-admin cannot; admin can pin a guideline; non-admin insert/update attempts are rejected. Formal `tests/orie/admin_only_access_tests.sql` also passed against OcuEd-Staging; all probe rows rolled back.
- Added student/admin regression assertions in `tests/admin-sidebar/regression.test.js`; browser/jsdom suite has not yet been executed in this session. Run it before release.
- Specification and access model updated: `docs/orie/THESIS_WORKBENCH_SPEC.md`, `docs/orie/ADMIN_ACCESS_MODEL.md`, `docs/MIGRATIONS.md`.
- Still not done: full student/admin browser E2E, staging live UI smoke test, remaining student/admin access audit, release review. Do not merge to main or deploy production yet.

# OcuEd — Development Checkpoint

**Last updated:** 2026-12-13 (cloud session, production audit after migration 005)
**Repository:** GitHub `pbpasha/ocued-website`
**Branch:** `feature/admin-command-centre` (`main` untouched). GitHub had `d694056` at the start of round 2.
**Current work:** Deployment prepared and tested (incl. real browser + rollback); nothing applied to Supabase; nothing deployed.
**Next action for the administrator:** `PROJECT_HANDOVER.md`, then `docs/DEPLOY_BROWSER.md` step 1 (browser only).

> Standing rule: when the user asks to finish a development session, Claude Code updates this file first.

## 0g. Production audit after migration 005 (cloud, 2026-12-13)

- The administrator applied 005 (verify 23/23), saved a TEST DRAFT version (kept unapproved) and a verified
  OHTS Knowledge Base entry (not linked to the project). Both are preserved; no production data was touched.
- Audit found seven server-side gaps (D1–D7, `docs/MIGRATION_006.md`). New migration 006 adds rules only
  (7 functions, 2 triggers; no table, row, policy or grant changed). **Not applied to production.**
- Website: project Rename (title only); journal requirements need an admin confirmation and the author-
  instructions address; the ticked checklist is saved before approval; the approval summary shows the
  server findings and warns while 006 is not applied; topic detection knows NCT / GAT / CCT / tonometry /
  pachymetry; switching package clears the previous package's results.
- Deploy kit: 02 now 001–006; verify 25 checks; preflight reports 006; new `97_rollback_006.sql`; 98 refuses
  while 006 is applied. Tests: RLS 217, upgrade_005 25, new upgrade_006 19, browser 22 + 139, phase2 328.
- One pull request, not merged (merging deploys the site).

## 0f. Migration 005 deployment package (cloud, 2026-12-13)

- `docs/DEPLOY_BROWSER.md` rewritten for the current state:
  - the site is live from `main`; only the database step remains
  - one file changes anything (`deploy/02_ocued_deploy.sql`: 001–005, safe whatever is already applied)
  - preflight and verify are read-only; 005-only and full rollback
- `docs/MIGRATION_005.md`: exact file (blob, SHA-256), every table, column, policy, function and permission, and the evidence.
- New `deploy/98_rollback_005.sql`: removes 005 only, after copying its rows to `ocued_backup`; typed confirmation.
- `deploy/03_verify_deploy.sql`: 23 checks; 21–23 cover 005. `deploy/01_preflight_check.sql`: new row "what the deploy step will do".
- New `tests/rls/upgrade_005_test.sh` (24 checks): 001–004 with live data → deploy changes no existing row or
  catalogue item, adds only 005; rollback exact; with data, the rows are kept in `ocued_backup`.
- **Nothing applied to the live Supabase project.**

## 0e. UI corrections round (cloud, 2026-12-13)

### Done
- **Knowledge Base bug fixed**: the sidebar item pointed at Thesis Production's references tab, so the old page stayed
  on screen. Knowledge Base is now its own admin page (`#admin-knowledge`): search ophthalmology entries and project
  references by words, subspecialty, source and status; separate verification queue; add/edit entries. Every sidebar
  item now opens only its own page with the matching highlight (tested per item, jsdom and real browser).
- **Publication Studio** (`#admin-publication`, admin only): manuscript built from approved stage versions only
  (missing parts marked `[data needed]`), journal matching (22 ophthalmology journals, limits entered by hand from the
  journal's instructions), DOI/PMID check against verified project references, formatting checks, cover letter draft,
  checklist, and human approval enforced by the server. OcuEd never submits; a person records the submission.
- **Thesis Production workspace**: compact 8-stage stepper; one editor per stage and mode (AI, Manual, Review,
  History, References); unsaved drafts kept when switching; pending-review queue; Approve / Request revision buttons.
- **References**: adding a citation is separate from verifying it (method, notes, confirmation); only verified ones
  go to AI drafting (already enforced by the Edge Function; now stated in the UI).
- **Student Messages**: messages, student-visible updates and internal notes in separate tabs with counts,
  timestamps and unread markers; publishing asks for confirmation; rejected requests shown as unable to enter
  production (also refused in the UI and by `prod_create_project`, tested on real PostgreSQL).
- **Mobile**: sidebar Close control; page tabs scroll sideways with edge fades; duplicate dashboard panels hidden.
- **Student homepage**: the Thesis & research support section moved into the Thesis tab.
- **Migration 005** (`20261215_005_knowledge_publication.sql`) in the repo and the deploy kit (preflight, deploy,
  verify, rollback). **Not applied to production.**
- Bug found by the real-browser test: the Knowledge Base form has a hidden `id` input, which hides `form.id`, so
  Save did nothing in a real browser (jsdom does not show this). Fixed; a static guard was added.

### Limitations
- Students have no unread marker for admin messages (no `student_read` column; adding one needs a migration).
- Journal word/abstract/reference limits are not stored; the admin enters them from the journal's current guide.

## 0c. Round 3: browser-only deployment, compatibility and rollback (cloud)

### Done
- **No Termux needed to deploy**: `docs/DEPLOY_BROWSER.md` (SQL Editor + GitHub). Terminal only for a downloadable
  full backup (`docs/DEPLOY_TERMUX.md`, now short).
- **Compatibility**: the live page (`4b577a3`) uses only profiles / thesis_requests / `is_ocued_admin`; it keeps
  working after the deploy. Earlier claim ("old quiz and quotation buttons break") was about the unreleased
  `37281f7` page and is withdrawn. Order: database first, then the page; no downtime.
- **Backup / rollback**: `deploy/00_backup_snapshot.sql` (private `ocued_backup` schema), `deploy/99_rollback.sql`
  (gated; exact restore of permissions, policies, triggers; refuses to lose data).
- **Base schema for new projects**: `deploy/fresh_project/00_base_schema.sql` (also the test baseline).
- **Verify** now 20 checks (adds `ensure_rls`, `is_ocued_admin`/`handle_new_user`, website permissions).
- **Real-browser test** `tests/browser/run_browser_tests.sh`: Chromium + PostgREST 12.2.3 + PostgreSQL; old and new
  pages before and after deploy; 16 forged requests. Confirmed L3 on the live-like schema before the deploy.
- **AI function**: timeout capped at 145 s (Supabase request idle limit is 150 s on every plan); Verify JWT stays on
  (it accepts the new signing keys); 401 message updated. Earlier advice to raise the timeout to 380 s or switch
  Verify JWT off is withdrawn.
- `PROJECT_HANDOVER.md`, `docs/INDEPENDENT_SETUP.md` (setup from scratch, backups, recovery, costs, maintenance),
  optional GitHub Actions workflow `docs/ci/tests.yml` (not yet run on GitHub).

### Test results (exact, round 3, `tests/run_all.sh`)
| Suite | Result |
|---|---|
| RLS, all migrations | 155 passed, 0 failed |
| RLS, deploy file (+ data preservation, rollback round trip, refusals, ensure_rls) | 155 passed, 0 failed |
| Browser before / after deploy | 22 / 45 passed, 0 failed |
| Phase 2 (mock) | 174 passed, 0 failed |
| Sidebar draft (mock) | 106 passed, 0 failed |
| Production core | 65 passed, 0 failed |
| Edge Function e2e (source / bundle) | 23 / 23 passed, 0 failed |
| RLS, 001 only (evidence) | 42 passed, 44 failed |

### Push status
Pushed directly to `origin/feature/admin-command-centre` (fast-forward from `d694056`, including round 2's
`f5b5ef1`, `1aa0549`, `8b362a7`). `main` untouched.

## 0b. Round 2: deployment preparation against the live schema (cloud)

Live schema supplied by the administrator: `profiles`, `thesis_requests`, `admin_users` (RLS on);
`handle_new_user()` + `on_auth_user_created`; `is_ocued_admin()`; `rls_auto_enable()` + event trigger `ensure_rls`;
student/admin policies; excessive privileges on profiles and thesis_requests; 001 objects absent.

### Done
- Test baseline now mirrors that live schema (`tests/rls/supabase_stub.sql`).
- Found: a student can very likely create a request already `accepted` with any quotation on the live site today;
  002's original guard would have broken submissions if the live status default is not `submitted`. Guard fixed.
- Migration 004: least privilege on profiles / thesis_requests / admin_users; profile email = login email;
  no FORCE RLS on OcuEd tables.
- `deploy/`: read-only preflight, one-transaction deploy file (001–004), read-only verify, builders,
  single-file Edge Function for the dashboard.
- Edge Function: works with new publishable keys, CORS fails closed, 140 s timeout, no retries, effort medium.
  Tested in real Deno with real SDKs against mock servers.
- `docs/DEPLOY_TERMUX.md`: step-by-step deployment for Android/Termux.

### Test results (exact, round 2)
| Suite | Result |
|---|---|
| RLS, all migrations (live-like baseline) | 155 passed, 0 failed |
| RLS, deploy file (preflight + deploy ×2 + verify) | 155 passed, 0 failed |
| RLS, 001 only (evidence) | 42 passed, 44 failed |
| Phase 2 (mock) | 174 passed, 0 failed |
| Sidebar draft (mock) | 106 passed, 0 failed |
| Production core | 65 passed, 0 failed |
| Edge Function e2e in Deno (source / single-file build) | 23 / 23 passed, 0 failed |
| `deno check`, `tsc --strict` | no errors |

## 0. Session: Command Centre hardening and Thesis Production Engine (cloud)

### Done
- **Security review of 001** with a real PostgreSQL RLS harness (`tests/rls/`). 001 alone: 42 passed, 43 failed — confirmed weaknesses F1–F11 (quiz answer keys public, anon EXECUTE, message impersonation/back-dating, deletable payments, cascade deletes, broad grants, `search_path=public`). Details: `docs/SECURITY.md`.
- **Migration 002** (`20261213_002_security_hardening.sql`): fixes F1–F11. 001 left unchanged (may be live).
- **Frontend**: quiz via RPCs; quotation acceptance confirms the amount; payments voided instead of deleted; SRI-pinned supabase-js (F12); CSP (F13); shared-device data clearing and session-end handling, profile row creation (F14).
- **Migration 003** (`20261213_003_thesis_production.sql`): admin-only production projects, 8 stages, immutable versions/reviews, references with verification, approval only via `prod_review_version()` with attestation; placeholders block approval on the server.
- **Edge Function `thesis-ai-draft`** + provider-neutral `AIProvider` with a Claude adapter (official SDK). Admin check before any AI call; caller's JWT (no service key); no student personal data in prompts; drafts saved unapproved.
- **Admin workspace** (`#admin-production`): projects, 8 stage cards, brief, AI draft, manual versions, history with checks, review/approval, references.
- **Docs**: `README.md`, `docs/*.md`, `docs/sql/inspect_live_schema.sql`.

### Test results (exact)
| Suite | Result |
|---|---|
| `tests/rls/run_rls_tests.sh` (001+002+003, PostgreSQL 16.15, applied twice) | 128 passed, 0 failed |
| `tests/rls/run_rls_tests.sh --only-001` | 42 passed, 43 failed (evidence) |
| `node tests/phase2/phase2.test.js` (mock) | 172 passed, 0 failed |
| `tests/admin-sidebar` draft mode (mock) | 106 passed, 0 failed |
| `node tests/production/production_core.test.mjs` | 47 passed, 0 failed |
| `tsc --strict` over Edge Function code with real SDK types | no errors |

Not run: live Supabase tests; real AI call; sidebar `baseline` mode (needs the Termux-only `index_before_admin_sidebar.html`); jsDelivr SRI check in a real browser (CDN not reachable from the sandbox).

### Needs administrator decision
1. Run `docs/sql/inspect_live_schema.sql` and review `is_ocued_admin()`.
2. Apply 002 then 003 on staging, then production (`docs/MIGRATIONS.md`). The new `index.html` needs 002.
3. Approve the paid AI API (cost estimate in `docs/AI_ENGINE.md`), set secrets, deploy `thesis-ai-draft`.
4. Delete obsolete `index (8).html`? (left untouched.)

### Push status
GitHub push from the cloud session was refused (403: the Claude GitHub App has no access to the repository). Commits were delivered as a git bundle; see the session report.

---

## 1. What has been completed

### Earlier, already committed
| Commit | Date (IST) | Summary |
|---|---|---|
| `77b32a8` | 2026-12-12 09:10 | Complete Supabase integration and thesis request workflow |
| `2547d4b` | 2026-12-12 15:18 | Checkpoint: working Admin Command Centre |
| `fca4216` | 2026-12-12 16:49 | Phase 1 Step 1: shared helpers, status CSS and Supabase load guard |
| `4b577a3` | 2026-12-12 17:11 | Phase 1 Step 2: admin mobile layout and sidebar backdrop |

Existing working features in `index.html` (from these commits):
- Welcome screen with student login and registration through Supabase Auth.
- Student pages: Home, Profile, Submit Your Thesis, Thesis Update, Conferences, Daily Digest, Journal Updates, Daily Quiz, Telegram, Contact.
- Profile load and save through the `profiles` table.
- Thesis quotation requests through the `thesis_requests` table.
- Admin role check through the Supabase RPC `is_ocued_admin()`.
- **Admin Command Centre** (`#admin`):
  - Stats: total students, total requests, pending (`submitted` and `reviewing`).
  - A request list joined with student profiles, newest first, with HTML-escaped output.
  - A per-request form to update status and quotation (INR), with validation.
  - Refresh button.
- Supabase load guard: if the CDN library fails to load, a service banner is shown and account features are disabled.
- Mobile layout: slide-in sidebar, backdrop tap or Escape to close, and responsive admin cards.

### This session, part 1: admin sidebar expansion (draft, approved, not yet applied)
The approved decisions were made in the order below.

1. "Admin Common Interface" opens the existing Admin Command Centre. Its page heading stays **"Admin Command Centre"**.
2. "Update Thesis" is a separate Coming Soon section for thesis progress, milestones and deliverables.
3. The sidebar contains **only** these seven items, in this order, under an **"Administration"** heading:

| # | Sidebar label | Route / page id | State |
|---|---|---|---|
| 1 | Admin Common Interface | `#admin` | Live (existing Command Centre) |
| 2 | Add Daily Quiz | `#admin-quiz` | Coming Soon |
| 3 | Daily Digest | `#admin-digest` | Coming Soon |
| 4 | Update Thesis | `#admin-thesis` | Coming Soon |
| 5 | Thesis Production — AI / Manual | `#admin-production` | Coming Soon workspace with 8 modules |
| 6 | Payments | `#admin-payments` | Coming Soon |
| 7 | Update Conferences | `#admin-conferences` | Coming Soon |

4. The student sidebar links, the "My account" label and the sidebar tagline ("Ophthalmology research support / One speciality. One simple place.") are removed **from the sidebar only**. No student pages, accounts, requests, records or features were deleted.
5. The sidebar scrolls on mobile (`overflow-y:auto`, plus extra bottom padding at ≤650px).
6. The top-bar **"Submit request"** button (now `id="topSubmitBtn"`) is hidden on all seven admin pages and shown on every student page.
7. **Thesis Production — AI / Manual** is an admin-only workspace with eight internal modules, each marked "Coming soon":

| # | Module | Description |
|---|---|---|
| 01 | Production Dashboard | Overview of every active thesis project, its stage and upcoming deadlines. |
| 02 | Thesis Projects | Project files for each accepted request: scope, timeline and assigned work. |
| 03 | AI Production Studio | AI-assisted drafting of thesis sections, always checked by an admin before use. |
| 04 | Manual Production | Write and edit thesis sections by hand, with version history. |
| 05 | Student Messages | Questions, clarifications and updates exchanged with each student. |
| 06 | Review & Approval | Quality checks and admin sign-off before work is shared with a student. |
| 07 | Ophthalmology Knowledge Base | Reference notes, guidelines and trusted sources for ophthalmology topics. |
| 08 | Publication Studio | Turn completed theses into manuscripts, posters and journal submissions. |

8. The user reviewed the mobile preview and **approved the visual layout**.

### Technical design of the draft
- **Sidebar:** the admin group is a `<div class="admin-nav-group" id="adminNav" style="display:none">` inside `<nav class="menu">`. It keeps `id="adminNav"`, so the existing show/hide code works unchanged:
  - `refreshAdminStatus()` sets `display:flex` for admins.
  - Logout and `onAuthStateChange` set `display:none`.
- **Admin-only routes:** a new `const ADMIN_PAGES = ['admin','admin-quiz','admin-digest','admin-thesis','admin-production','admin-payments','admin-conferences']`.
  - `showPage()` now blocks **every** admin page unless `currentUser && isOcuEdAdmin`; otherwise it sends the user to `home` with "Administrator access required."
  - `showPage()` also hides or shows `#topSubmitBtn` with `ADMIN_PAGES.includes(id)`.
- **Direct links:** after the session is restored, a link to any admin page (for example `#admin-production`) opens that page for admins. `loadAdminDashboard()` is called only for `#admin`.
- **Page titles in the top bar:** the `labels` map has new entries `Administration / …` for each admin page.
- **New CSS:** `.admin-nav-group`, `.nav-text`, `.soon-tag`, `.soon-list`, `.module-grid`, `.module-card`, `.module-num`, a sidebar scroll rule, and a mobile media query for single-column module cards.
- **Unchanged:** no Supabase calls were added or changed. `loadAdminDashboard()`, the request update form, authentication, profile and request code are all unchanged.

### This session, part 2: tools and backups
1. **`OcuEd_PROJECT_LOG.md`** (this file): the development checkpoint.
2. **`copy_report.html`**: a phone-friendly page for moving this report to ChatGPT.
   - It now loads this file **live** every time it opens or refreshes, when it comes back into view, and when 🔄 Reload is tapped. Requests use `fetch('OcuEd_PROJECT_LOG.md?t=<now>', {cache:'no-store'})`.
   - It keeps **no embedded copy**. The first version had one, which went stale; it was removed.
   - Buttons: **📋 COPY ALL** copies the entire latest report, and **⬇️ Download .TXT** saves it as `OcuEd_report_YYYY-MM-DD_HHMM.txt`.
   - Timestamps: **"Report last updated"** comes from the file's `Last-Modified` header; **"Loaded on this page"** is when the page last loaded it.
   - Clipboard fallback: it tries `navigator.clipboard.writeText` first, then `document.execCommand('copy')`. If both are blocked, it shows the full report in a text box, already selected, with "tap and hold → Copy" instructions.
   - Errors: if the page is opened as a file, the log is missing or the server is down, it shows a clear error with the server command and disables the buttons. It never shows an old report.
   - It reads the log only and never touches `index.html`, Supabase or app data.
3. **Local server on port 8081**, serving `/workspace/OcuEd` at `http://127.0.0.1:8081/copy_report.html`.
4. **Scratchpad work backed up** to `tests/admin-sidebar/`: 9 files, each verified by SHA-256 against its original (details in Section 2).

---

## 2. Files created, modified or deleted

### In the project directory (`/workspace/OcuEd`)
| File | Action | Notes |
|---|---|---|
| `OcuEd_PROJECT_LOG.md` | **Created**, then updated | This file |
| `copy_report.html` | **Created**, then rewritten (live-loading version) | SHA-256 `4a115e5260db5c393b885e7421da0e97114fa2be0e4a33b160f84c17f726ea07` |
| `tests/admin-sidebar/` | **Created** (folder with 9 copied files) | See the table below |
| `index.html` | **Not modified** | SHA-256 `924c5e6108217a62c3de76c5967f034779fee5f555b3d80031a995446a26c281`, identical to `HEAD` (`4b577a3`), 729 lines |
| everything else | Not modified, nothing deleted | — |

`tests/admin-sidebar/` (copied with `cp -p -n`; originals kept in the scratchpad):
| File | Bytes | SHA-256 (first 16) | What it is |
|---|---|---|---|
| `index.draft.html` | 53,646 | `d70dd361a5e9ed56` | **The approved draft** of the new `index.html` |
| `preview.html` | 54,279 | `ba11aa4a3244bcd2` | The approved preview: the draft plus a fake admin login and a "PREVIEW" badge. **Never use it as `index.html`.** |
| `admin-sidebar.diff` | 18,483 | `f3ca8c7e84975d61` | Unified diff `index.html` → draft |
| `build_draft.py` | 8,146 | `588fe00f0675809e` | Rebuilds the draft from `index.html` |
| `regression.test.js` | 13,705 | `4c9d29b4c01568e7` | jsdom regression suite (fake Supabase) |
| `draft.log` | 3,886 | `3b2149396f83af91` | Draft results: 83 passed |
| `baseline.log` | 1,640 | `3581fcbce7604227` | Baseline results: 37 passed |
| `package.json` | 255 | `c93f0fbe3a7f4f53` | Declares jsdom@26 |
| `package-lock.json` | 17,842 | `cf9f5822435b3824` | Exact dependency versions, for `npm ci` |

`node_modules/` was **not** copied; run `npm ci` in `tests/admin-sidebar/` to recreate it.

Untracked files that already existed before this session (left untouched):
- `index_before_admin_dashboard.html`, `index_before_admin_ui.html`, `index_before_phase1.html` and `index_before_request_fix.html`: backups of earlier versions of `index.html`.
- `ocued_check.js`: an extracted copy of the page JavaScript from an earlier version.
- `patch_admin.py`: an earlier patch script.

Tracked files: `index.html` and `index (8).html`.

### Still only in the Claude Code scratchpad (temporary; may be cleared on reboot)
Scratchpad root: `/tmp/claude-1001/s/785685139159/scratchpad/`
| File | Purpose |
|---|---|
| `admin-sidebar/*` | Originals of the backed-up files |
| `testenv/node_modules/` | Installed jsdom@26 |
| `testenv/copy_report_live.test.js` | Tests for the live-loading `copy_report.html` (19 checks, against the real port 8081 server) |
| `testenv/copy_report.test.js` | Tests for the first (embedded) version of `copy_report.html`; out of date |
| `copy_report/template.html`, `copy_report/build.py` | Template and build script for the first version; no longer needed |

---

## 3. Git status and recent commits

```
## feature/supabase-integration...origin/feature/supabase-integration [ahead 3]
?? OcuEd_PROJECT_LOG.md
?? copy_report.html
?? index_before_admin_dashboard.html
?? index_before_admin_ui.html
?? index_before_phase1.html
?? index_before_request_fix.html
?? ocued_check.js
?? patch_admin.py
?? tests/
```
- The local branch is **3 commits ahead of `origin`**: `2547d4b`, `fca4216` and `4b577a3` are not pushed.
- No commits or pushes were made this session.
- Branches: `feature/supabase-integration` (current) and `main`; remotes `origin/main` and `origin/feature/supabase-integration`.

Recent commits:
```
4b577a3 2026-12-12 17:11 Phase 1 Step 2: admin mobile layout and sidebar backdrop
fca4216 2026-12-12 16:49 Phase 1 Step 1: shared helpers, status CSS and Supabase load guard
2547d4b 2026-12-12 15:18 Checkpoint: working admin command centre
77b32a8 2026-12-12 09:10 Complete Supabase integration and thesis request workflow
0049f4d 2026-12-11 19:46 Add files via upload
95b1b30 2026-12-11 19:43 Delete index.html
4f8a0bc 2026-12-11 19:41 Add files via upload
1c93181 2026-12-11 19:06 Add files via upload
```

---

## 4. Regression test results and errors

### A. Admin sidebar draft (`regression.test.js`)
**Method:**
- jsdom@26 on Node v24.23.0 runs the real page JavaScript.
- The Supabase CDN `<script>` tag is replaced with a **fake client**. Nothing connects to the network or the real database.
- The fake provides:
  - `auth.getSession`, `onAuthStateChange`, `signOut`, `signInWithPassword` and `signUp`.
  - `rpc('is_ocued_admin')`, which returns true only for the admin role.
  - `from(table)` with `select`, `order`, `eq`, `update` and `maybeSingle` over in-memory data: 2 profiles and 3 requests (statuses `submitted`, `reviewing`, `quoted`).
- Three roles were tested: logged out, student (not admin) and admin.

| Target | Passed | Failed |
|---|---|---|
| Draft (`index.draft.html`) | **83** | **0** |
| Baseline (current `index.html`, the tests that apply to it) | **37** | **0** |

| Area | Checks | Result |
|---|---|---|
| Sidebar structure | Seven items in the exact order and labels; no student links; tagline removed; Administration heading; a page for each item; Soon tags on the six unfinished items; "Coming soon" text; the eight Thesis Production modules, each Coming soon; Command Centre heading unchanged; sidebar scroll; all 10 student pages still present | 13/13 |
| Logged-out visitor | Admin group hidden; all 7 admin routes send the visitor to home with "Administrator access required."; no admin data requested | 9/9 |
| Student | Admin check runs; admin group hidden; all 10 student pages open; Submit request visible; profile loads; all 7 admin routes blocked; `loadAdminDashboard()` refuses; a direct link to an admin page sends the student home | 23/23 |
| Admin: the seven sidebar routes | Each item opens the right page, title, highlight and address; Submit request hidden on each; restored on student pages; sidebar closes after a tap; admin can open student pages; direct links to all 7 admin pages work | 25/25 |
| Admin Command Centre | Stats 2/3/2; "3 request(s) found."; 3 cards; names joined from profiles; HTML escaped; ordered by `created_at`; Save sends `update({status:'quoted', quotation:12000}).eq('id','r1')`; reloads (pending → 1); success message; a negative quotation is rejected with no database call; Refresh reloads; logout hides the admin group and blocks `#admin` | 13/13 |

**Other checks:**
- `node --check`: `index.draft.html` (1 inline script) OK; `preview.html` (2 inline scripts) OK.
- `git diff --no-index --check index.html index.draft.html`: no whitespace errors. Exit code 1 only means the files differ.
- `git diff --check` (working tree): clean, exit 0.

### B. Live-loading `copy_report.html` (`copy_report_live.test.js`): **19 passed, 0 failed**
- Loads the real log from the running port 8081 server, with a cache-busting query and `no-store`. The page holds no embedded copy.
- Shows the exact text of the log, the "Live" status, the "Report last updated" time (from `Last-Modified`) and the "Loaded on this page" time.
- COPY ALL and Download TXT both contain the entire latest report.
- After the log changes, 🔄 Reload shows the new text and COPY ALL and Download use it. Returning to the tab also reloads it.
- If the clipboard API is rejected, `execCommand` copies the report. If both are blocked, the full text is shown and selected (selection 0 → end).
- Opened as a file, log missing (404) or server down: a clear error, buttons disabled, and no old report shown.
- `node --check` on the page script: OK.

### Errors met (all fixed; none were in the application)
1. `regression.test.js` first run: `TypeError: Cannot read properties of undefined (reading 'some')` at line 240. A **test-harness bug** (recorded RPC calls have no `ops`). Fixed with `c.ops && c.ops.some(...)`.
2. First `copy_report.html` test: `w.__blob.text is not a function`. jsdom's `Blob` has no `.text()`, so the test now reads it with `FileReader`.
3. First `copy_report.html`: **real page bug**. The "Show plain text" button checked the wrong condition and did nothing on the first tap. Fixed, and kept in the rewrite.
4. First `copy_report.html` showed an **out-of-date report**. It did load the live log, but the log had not been updated, and the page also kept a stale embedded copy. Fixed: the embedded copy was removed, timestamps and Reload were added, and this log was updated.

### Not covered by the tests
- The real Supabase `is_ocued_admin()` function and the RLS policies (the client was fake).
- Visual rendering. jsdom doesn't draw anything; the sidebar layout was checked manually on the phone preview and approved.
- Clipboard behaviour in your actual phone browser (simulated in jsdom).

---

## 5. Supabase / database status
- **No changes this session** to the Supabase project, tables, RPC functions, RLS policies, authentication settings or keys.
- Nothing run by Claude Code this session connected to Supabase. Tests used a fake client. The phone preview runs the real page code, so on load it may make read-only Supabase calls (for example `auth.getSession`). It writes nothing.
- The Supabase project URL and publishable key are set at the top of the `index.html` script (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`). They are unchanged.
- Objects the app depends on, as used in code:
  - Tables `profiles` (`id, full_name, email, mobile, college, course, university, …`) and `thesis_requests` (`id, student_id, service_type, thesis_topic, requirements, deadline, status, quotation, created_at`).
  - The RPC `is_ocued_admin()`.
  - Request statuses: `submitted, reviewing, quoted, accepted, in_progress, completed, rejected`.
- The new admin sections are UI only. None of them read or write data yet.

---

## 6. Current application and server status
- **Production code:** `index.html` at commit `4b577a3`, the working Admin Command Centre with the Phase 1 mobile layout. Unchanged.
- **Admin sidebar draft:** approved visually, passing all tests and backed up in `tests/admin-sidebar/`; waiting for approval to apply.
- **Servers running at checkpoint time** (both bound to `127.0.0.1`, so only this phone can reach them):

| Port | Serves | Background task | URL |
|---|---|---|---|
| 8080 | `/tmp/claude-1001/s/785685139159/scratchpad/admin-sidebar` (preview) | `boc0xd52y` (started by the user) | `http://127.0.0.1:8080/preview.html#admin-production` |
| 8081 | `/workspace/OcuEd` (project folder) | `bizflzjjw` (started by Claude Code) | `http://127.0.0.1:8081/copy_report.html` |

  - The 8080 server was started with `--bind 0.0.0.0`, so other devices on the same Wi-Fi may be able to reach it.
  - The 8081 server makes every file in the project folder readable by this phone's browser while it runs.
  - Both stop when the Claude Code session ends, or by asking Claude Code to stop the task.
- **Environment:** Termux on Android, with a PRoot-Distro Linux and Node v24.23.0. `/tmp` lives inside the proot filesystem. The phone's shared storage is visible at `/sdcard` (`/storage/emulated/0`).

---

## 7. Pending tasks
1. **Decide on student navigation.** The sidebar is shared, so non-admin students would see an empty sidebar (only the OcuEd logo, which links to Home). Their pages still work through Home, the top Submit request button and direct links. Options:
   - (a) Keep it as is.
   - (b) Show student links to non-admins and only the seven admin items to admins.
2. **Apply the draft to `index.html`** once approved (commands below), then rerun the tests against `index.html`.
3. **Commit** on `feature/supabase-integration`, for example "Phase 1 Step 3: admin sidebar with seven sections and Thesis Production workspace". Also decide whether to commit `tests/`, `copy_report.html` and this log.
4. **Push** the branch. It is already 3 commits ahead of `origin`, plus any new ones.
5. **Live test with the real Supabase:**
   - Log in as the real admin and as a real student.
   - Confirm `is_ocued_admin()` and RLS behave as the fake did.
   - Confirm the seven routes work and the Command Centre save still works.
6. **Optionally copy `copy_report_live.test.js` into the repo** (for example `tests/copy-report/`). It is still only in the scratchpad.
7. **Tidy the untracked backup files** (`index_before_*.html`, `ocued_check.js`, `patch_admin.py`): commit them, move them out of the repo or add them to `.gitignore`. This is your decision; nothing was deleted.
8. **Build the Coming Soon sections**, one per phase: Add Daily Quiz, Daily Digest, Update Thesis, Thesis Production (8 modules), Payments, Update Conferences. Each will need its own Supabase tables and RLS policies, designed and approved separately.
9. Stop the preview servers when they're no longer needed.

---

## 8. Exact commands to continue development

Run these inside the PRoot Linux shell. From Claude Code, prefix a command with `!`.

```bash
# Go to the project and check state
cd /workspace/OcuEd
git status --short --branch
git log --oneline -5
sha256sum index.html        # expect 924c5e61...6a26c281 until the draft is applied

# Report page for ChatGPT (always shows the latest OcuEd_PROJECT_LOG.md)
cd /workspace/OcuEd && python3 -m http.server 8081 --bind 127.0.0.1
#   open http://127.0.0.1:8081/copy_report.html on the phone (Ctrl+C to stop)

# Preview the admin sidebar draft from the durable backup (port 8082 avoids clashes)
cd /workspace/OcuEd/tests/admin-sidebar && python3 -m http.server 8082 --bind 127.0.0.1
#   open http://127.0.0.1:8082/preview.html#admin-production

# Run the regression tests from the durable backup
cd /workspace/OcuEd/tests/admin-sidebar
npm ci --no-audit --no-fund          # first time only: installs jsdom@26 from package-lock.json
node regression.test.js index.draft.html draft
node regression.test.js /workspace/OcuEd/index.html baseline

# Regenerate the draft and diff from the current index.html (if needed)
cd /workspace/OcuEd/tests/admin-sidebar
python3 -I build_draft.py /workspace/OcuEd/index.html index.draft.html
diff -u /workspace/OcuEd/index.html index.draft.html > admin-sidebar.diff

# Syntax-check the draft's JavaScript
cd /workspace/OcuEd/tests/admin-sidebar
python3 -c "import re;s=open('index.draft.html').read();open('/tmp/_chk.js','w').write(re.findall(r'<script>(.*?)</script>',s,re.S)[0])" && node --check /tmp/_chk.js && echo OK; rm -f /tmp/_chk.js

# --- ONLY AFTER APPROVAL: apply, verify, commit, push ---
cd /workspace/OcuEd
cp index.html index_before_admin_sidebar.html            # backup
cp tests/admin-sidebar/index.draft.html index.html
git diff --check && git diff --stat
(cd tests/admin-sidebar && node regression.test.js /workspace/OcuEd/index.html draft)
git add index.html
git commit -m "Phase 1 Step 3: admin sidebar with seven sections and Thesis Production workspace"
git push origin feature/supabase-integration

# Roll back the working copy before committing, if needed
git checkout -- index.html
```

---

## 9. Updated checkpoint — 2026-12-12 (local Termux verification)

**Current branch:** `feature/supabase-integration`
**Local HEAD:** `4b577a3`
**Remote feature branch:** `77b32a8`
**Commits ahead of origin:** 3

### Current implementation
- The approved seven-item admin sidebar is implemented in the current working `index.html`.
- Admin and student navigation are separated by role.
- Admin routes are protected from logged-out users and students.
- Thesis Update includes progress tracking, student messaging and quotation responses.
- Admin Payments and content-management pages are implemented.
- Conference, quiz and digest features are implemented.
- Supabase migration file exists at `supabase/migrations/20261212_001_command_centre.sql`.

### Local test results
- Phase 2 functional tests: 115 passed, 0 failed.
- Admin sidebar regression tests: 104 passed, 0 failed.
- Sidebar regression tests produced mock-client JavaScript errors because some newer Supabase query methods are not implemented in that test mock. Navigation and stated assertions passed.
- These are simulated tests, not live Supabase or PostgreSQL security verification.

### Database verification
- Migration file is present locally.
- Whether the migration has been applied to the live Supabase project is unverified.
- No PostgreSQL RLS test files were found under `tests/`.
- Real admin/student authentication and RLS behaviour still require live testing.

### Git working state
- `index.html` has uncommitted changes.
- `supabase/` and `tests/` contain untracked project files.
- `.gitignore` now excludes `node_modules/`.
- Local backup HTML files, helper scripts and preview artifacts remain untracked.
- No files have been staged, committed or pushed during this synchronization review.

### Next actions
1. Review the complete `index.html` changes and supporting files.
2. Decide which source files and tests belong in GitHub.
3. Keep backups and temporary artifacts out of the production repository.
4. Review the migration and verify it against the actual Supabase schema before applying it.
5. Add and run real PostgreSQL RLS tests.
6. Stage, commit and push only after reviewing the final Git diff.
7. Recheck the GitHub branch and have the cloud coding session audit the synchronized version.

**Important:** The earlier sections of this log describe historical checkpoints. This section records the newer local state and supersedes conflicting statements about the sidebar still being a draft.

## 2026-12-13 — Public homepage, login gate, admin decisions (branch `claude/ocued-project-audit-njaek5`)

Problem: the live site opened straight into the student dashboard without a login (no data was exposed; RLS held).

- New public homepage (mobile first) with Student login, Registration and Admin login on the first screen;
  services, benefits, free learning resources, how it works, academic integrity.
- Dashboard only with a Supabase session; deep links wait for login; admin pages only after `is_ocued_admin()`;
  Admin Login refuses non-admins and signs them out. Registration with email confirmation and resend; forgot
  password and reset-link form; friendly error messages; Logout in the top bar; session restore on reload.
- Command Centre: one-click review decisions (start review, request clarification, reject with reason, approve &
  start work, mark completed) and an activity / audit trail panel. No database migration.
- Removed the obsolete `index (8).html` (localStorage demo, unreferenced; still in git history).
- Docs: `docs/AUTHENTICATION.md` (Supabase settings), `docs/RESEARCH_ENGINE.md` (future engine, off by default).
- Tests: RLS 155/155 (×2), browser 22 + 63, Phase 2 239, sidebar 116, production 65, Edge Function 23/23 ×2;
  all passed. 001-only evidence run 42/44 as expected.

## 2026-12-13 — Brand Assets v1.0 and opening intro (branch `claude/ocued-project-audit-njaek5`)

- Added the supplied OcuEd Brand Assets v1.0 (PNG logos, icons, favicon, manifest) unchanged; derived 22 KB web
  copies of the horizontal logos. Header, sidebar and footer logos; favicon, app icons and manifest linked.
- Brand colours Navy #0B2D4D, Teal #00A79D, Blue #08A0E9; teal buttons with navy text (Option A); teal/blue no
  longer used as text colour; blue for step numbers and progress bars.
- 2-second opening intro, once per browser session, skipped with reduced motion; tap to skip.
- Fixed: the dashboard opened 98 px down (Chrome scrolled to the #page anchor at load completion).
- Tests: new asset suite 32/32; browser 22 + 80; all other suites unchanged and passing.
- Artwork issues for the designer listed in docs/BRAND.md.

## 2026-12-13 — Approved visual-review corrections (branch `claude/ocued-project-audit-njaek5`)

- Logo divider repaired (one continuous line) in the horizontal and reversed masters; web copies regenerated.
- Reversed logo tagline recoloured to brand teal for readability on navy.
- Student dashboard hero: emoji eye replaced by the OcuEd symbol (light version extracted from the reversed logo).
- iPhone and maskable app icons rebuilt from the light symbol on navy.
- Tests: assets 40/40 (new divider, tagline colour and hero checks); browser 22 + 81; all suites pass.
- Remaining: tagline bottom clipped in the supplied artwork (needs the uncropped original).

## 2026-12-13 — Final approved logo reference applied (branch `claude/ocued-project-audit-njaek5`)

- The user's final reference image is now the only logo source (`assets/brand/source/ocued-logo-reference.png`,
  unchanged). All website logo, symbol and icon files rebuilt from it by `tools/brand/build_from_reference.py`
  (crop and transparent background only; reversed version shows navy parts in white; nothing redrawn).
- Applied to the homepage header and footer, the admin and student sidebar, the dashboard hero and the intro;
  favicon and app icons now show the final symbol on white. Earlier primary (stacked) samples removed.
- Header logo 60 px (48 px on phones). Tagline complete; divider is the reference's own straight line.
- Tests: assets 45/45 (new reference-match, completeness, divider and reversed-colour checks); all suites pass.

## 2026-12-13 — PR #2 review corrections (branch `claude/ocued-project-audit-njaek5`)

- Audit trail: reads the database's lower-case actions (`insert`, `update`, `delete`, `void`); request topic taken
  from the requests already loaded (the audit record stores only status and quotation). Mock audit data corrected.
- New real-database browser tests for all five Command Centre decisions (status, admin messages, student can read
  them, audit log record, audit trail wording) plus two forgery checks. Run on the local disposable test database.
- A late profile answer can no longer refill the form after a refused Admin Login or sign-out (no change to sign-in).
- Retired `README.txt` (v1.0 package notes) and `tools/brand/build_assets.mjs`; `build_from_reference.py` is the only
  brand generator. Logo files unchanged.
- Tests: phase2 242/242, browser 22 + 94; all suites pass.

## 2026-12-13 — Approved UI redesign (branch `claude/ocued-ui-redesign`)

Implemented the approved four-screen design on the existing page (same Supabase calls, auth, RLS, roles, IDs and
data flows; no database change):
- **Homepage**: one screen with the stacked approved logo (arranged from the approved files by
  `tools/brand/build_stacked.py`, nothing redrawn), Student Login, Student Registration and Admin Login, five
  offerings and the trust line. The sign-in card opens as a dialog (close button, Escape, backdrop). The long
  services/learning/how-it-works sections and the footer were removed from the homepage.
- **Students**: navy header (reversed logo, bell to Thesis Update, account menu with email, Profile, Telegram,
  Contact Us, Logout) and top tabs Home, Thesis, Daily Digest, Journals, Quiz, Conferences, Profile; Thesis has
  sub-tabs Submit Thesis / Thesis Update. Home: welcome card with the student's name and course, Quick Access
  tiles, Today's Digest, quotation link. The sidebar and the "Submit request" header button are gone for students.
- **Admins**: navy sidebar (Admin Home, Thesis Requests, Thesis Production submenu with Production Dashboard,
  Thesis Projects, AI Production Studio, Manual Production, Student Messages, Review & Approval, Knowledge Base;
  Payments, Daily Quiz, Daily Digest, Conferences, Students), white top bar with bell (unread student messages) and
  account menu. Command Centre tabs Overview / Requests / Production / Payments / Content; Overview shows Total
  Requests, In Progress, Completed, Payments, Recent Thesis Requests, Quick Actions and the audit trail.
- **Thesis Production**: tabs Production Dashboard (Active / In Production / Under Review / Ready for Delivery,
  Ongoing Projects with progress, Production Tools, modules), Thesis Projects, AI Production, Manual Production,
  Review & Approval (and Knowledge Base from the sidebar). One workspace; each tab shows the parts it needs.
- Not implemented from the mockup: the eye photograph (no approved image asset), "Users & Roles" and "Settings"
  (no such features; the sidebar has Students instead). Student Registration keeps navy text on teal (Option A,
  contrast) instead of the mockup's white text.
- Fixed while testing: a supabase-js load failure no longer opens the sign-in dialog (the service banner reports
  it); production project rows show on one line. Test harness: the Edge Function bundle test runs Deno with
  `--node-modules-dir=none` (the root `package.json` added for Cloudflare had broken it on `main`).
- Tests: navigation 136/136, phase2 242/242, assets 51/51, browser 22 + 113 (new real-browser layout and
  production-tab checks), RLS 155 + 155, production 65, Edge Function 23 + 23; `npm run build` verified.

## 2026-12-13 — ORIE Conference Intelligence, Phase 1 (branch `feature/orie-conference-intelligence`)

Inspection and design only; nothing deployed, no migration added, no scanning code.
- Design: `docs/ORIE_CONFERENCE_INTELLIGENCE.md` (findings, assessment of the existing conferences feature,
  architecture, discovery methodology, verification and approval workflow, RLS, testing, Phase 2 roadmap).
- Draft schema `docs/orie/orie_conference_intelligence.draft.sql`: five `orie_*` tables, admin-only RLS, workflow
  RPCs; `public.conferences` stays the single published calendar (additive nullable columns only). Kept out of
  `supabase/migrations/` because `deploy/build_deploy.sh` bundles that folder into the production deploy.
- Tests: `tests/orie/run_orie_schema_tests.sh` (existing RLS suites 155/155 with the draft applied, ORIE 63/63);
  added to `tests/run_all.sh`. All existing suites unchanged and passing.

## 2026-12-13 — ORIE Research Intelligence Engine (branch `feature/orie-engine`, uncommitted, awaiting review)

Built on `origin/main` 79e9c45; nothing applied to Supabase, nothing deployed or published.
- Migrations 007 (research core) and 008 (conference intelligence, from the Phase 1 draft); own deploy module
  `deploy/orie/`; core rollbacks refuse while ORIE is installed.
- Edge Functions `orie-literature` and `orie-conference-scan` (admin JWT, no service-role key, SSRF-safe fetch, no AI).
- Admin workspace `#admin-orie` (`assets/js/orie.js`, 8 sections), linked from the sidebar and the Command Centre.
- Thesis AI cites only ORIE-eligible references (fails closed); Publication Studio approval and submission need them.
- Docs: `docs/orie/ARCHITECTURE.md`, `ORIE-RVP-001.md`, `DEPLOY_ORIE.md`, `IMPLEMENTATION_REPORT.md`.
- Tests (PostgreSQL 17.12 and 16.15, identical): RLS 217 + 217, upgrade 25 + 19, assets 53, phase2 328, navigation 165,
  production 75, Edge Function 26 + 26, ORIE DB 178, ORIE deploy 31, ORIE lib 98, ORIE UI 61, browser 22 + 139,
  ORIE end to end 51; `npm run build` verified. `tests/orie/run_orie_schema_tests.sh` was replaced by `run_orie_tests.sh`.
