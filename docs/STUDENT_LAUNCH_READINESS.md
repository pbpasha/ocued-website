# OcuEd — Student Dashboard Completion & Public Launch

**Workstream:** Student-first public launch  
**Owner:** OcuEd project team  
**Status:** In progress  
**Baseline reviewed:** 2026-12-15  
**Repository:** `pbpasha/ocued-website`  
**Branch:** `feature/student-dashboard-launch`

This checklist is the source of truth for the student-facing launch. It is deliberately separate from Manual Thesis Production and admin-only ORIE work. Those workstreams may continue in parallel, but must not block the minimum student service unless they introduce a shared security or deployment risk.

## Launch principle

Publish a useful, honest student service as soon as the critical gates pass. Do not advertise unfinished features as available. No production database migration, destructive action, production merge, or launch announcement is authorised by this checklist alone; each requires explicit owner approval.

## Phase 0 — Baseline and environment safety

- [x] Confirm repository and current production/staging Supabase projects.
- [x] Confirm production and staging projects report healthy.
- [x] Confirm production core student tables have RLS enabled.
- [x] Confirm no critical Supabase advisor findings were returned in the current audit.
- [ ] Reconcile production/staging migration history and the five core-column definition differences before any database deployment.
- [x] Review exposed SECURITY DEFINER functions: admin/ORIE operations enforce `is_ocued_admin()` / `orie_require_admin()`; student RPCs scope access to `auth.uid()` / owned requests; public quiz RPCs expose only released questions and answer-check results; scheduled ORIE wrappers require a recently HMAC-claimed tick. Keep this review in the release audit.
- [ ] Record the leaked-password protection limitation: Supabase documents this feature as Pro-plan-and-above; do not upgrade or incur cost solely for it under the ₹0 budget. Keep this as a documented residual risk unless an existing eligible plan already provides it.
- [ ] Confirm production backup/export and rollback path.
- [ ] Confirm exact live Cloudflare URL, current deployment commit, and HTTPS.
- [ ] Preserve existing student data; no test data in production.

### Hosting baseline observed on 2026-12-15

The Cloudflare Worker `ocued-site` has a latest deployment using Worker version 31 with 100% traffic allocation (deployment recorded at 2026-12-15 09:17 UTC). This is the currently deployed production version; the student-launch branch/PR has not been deployed. Keep it that way until review, tests, and owner approval are complete.

## Environment drift observed on 2026-12-15

Production and staging are both healthy, but their migration histories and some tables are not identical. Production includes migration 020 (university guidelines production) and does not show staging-only 019/021; staging includes 019/021 and does not show production 020. Both environments have the `admin_users.role` / `active` columns, equivalent active-admin checks, and deny `anon` execution of `is_ocued_admin()`. `thesis_request_details` exists in staging but not production; the student request form uses `thesis_requests` directly and does not call it. The eight core student tables have the same 85 columns across environments, but five definitions differ: `profiles.course` default, `profiles.created_at` nullability, `thesis_requests.student_id` default, `thesis_requests.service_type` nullability, and `thesis_requests.created_at` nullability. The student form explicitly supplies `student_id` and `service_type`, so these differences do not currently block that insert path, but they must be reconciled deliberately before future database deployments. Do not blindly replay or merge migrations.

Production currently has existing profile, thesis-request, update, and message rows (read-only aggregate count: 4 profiles, 6 requests, 2 updates, 6 messages). Treat them as real data and do not use production for dummy student workflow tests. Staging currently has one profile and no student requests, updates, messages, or published learning/conference content; use a dedicated test student account for the end-to-end acceptance test.

## Phase 1 — Student account and access

- [ ] Student registration with name, email, and password validation.
- [ ] Confirm-email flow works with the real Supabase Auth service.
- [ ] Student login, logout, session restore, and expired-session handling.
- [ ] Forgot-password and password-reset email flow works on the live domain.
- [ ] Direct dashboard URLs redirect signed-out visitors to login.
- [ ] Student accounts cannot enter admin pages or invoke admin-only functions.
- [ ] Admin login remains separate in the user experience and server-authorised.
- [ ] Verify Supabase Site URL, allowed Redirect URLs, email templates, password minimum, rate limits, and SMTP/email delivery.
- [ ] Confirm whether the current Supabase plan includes leaked-password protection. Supabase documentation says it is available on Pro and above; do not purchase an upgrade for this under the ₹0 budget. If unavailable, retain the current minimum 8-character UI validation, enforce matching server-side password policy and rate limits, and document the residual risk.

## Phase 2 — Student dashboard experience

- [ ] Home dashboard greets the signed-in student by name.
- [x] Show profile completion / missing profile fields on the student home dashboard.
- [x] Show the student's own active thesis requests and current statuses (home overview; full details in Thesis Update).
- [x] Show quotation awaiting response, if any (home overview).
- [x] Show latest student-visible progress update (home overview).
- [x] Show the latest OcuEd reply on the student's own request, with a clear Thesis Update shortcut (unread tracking is not currently available).
- [x] Provide quick links to Submit Thesis, Thesis Update, Conferences, Digest, Quiz, Journals, and Profile (existing student navigation).
- [ ] All pages and navigation work on Android mobile, tablet, and desktop.
- [ ] Empty states, loading states, and recoverable errors are clear and helpful.

## Phase 3 — Profile and thesis intake

- [ ] Load the signed-in student's own profile.
- [ ] Save and reload name, mobile, course, college, and university.
- [ ] Validate required fields and input formats.
- [ ] Submit a thesis/support request with service, topic, requirements, and optional deadline.
- [ ] Prevent duplicate accidental submissions (busy state and clear confirmation).
- [ ] Confirm the request is associated with the authenticated user, regardless of client-supplied values.
- [ ] Confirm the request appears in the admin queue.
- [ ] Show the request reference and submitted details to the student.
- [x] Implement private thesis-intake upload in PR #105: authenticated student/request folder, private Storage bucket, 20 MiB limit, extension/MIME allowlist, RLS-protected metadata, and admin-only 60-second signed access. [ ] Live staging upload and admin-download acceptance remains outstanding. No malware scanning is provided; students must not upload patient-identifiable records or executable files.
- [ ] Never request patient-identifiable data through the current text form.

## Phase 4 — Thesis tracking and communication

- [ ] Student sees only their own requests.
- [ ] Student sees current status and quotation.
- [ ] Student can accept or decline/request revision of a quotation.
- [ ] Quotation acceptance uses the server-side checked RPC and expected amount.
- [ ] Student sees only progress updates marked visible to students.
- [ ] Student sees payment records belonging to their own requests only.
- [ ] Student can message the OcuEd team on their own request.
- [ ] Student sees the correct conversation history and timestamps.
- [ ] Admin reply appears to the correct student.
- [ ] Verify unread/read behaviour and errors.
- [ ] Verify no production drafts, internal notes, reviewer comments, or ORIE/admin workspaces are exposed to students.

## Phase 5 — Learning and public content

- [ ] Conferences page loads only published, current events with safe official links.
- [ ] Daily Digest page loads only published/released posts.
- [x] Daily Quiz retrieves released questions without exposing answer keys before submission; an honest empty state is shown when no quiz is published (no demo question).
- [ ] Quiz answer checking and explanation work through the server RPC.
- [x] Journal Updates is connected to the existing published `Journal Highlights` category in Daily Digest; only published, released posts are shown. Admins must verify each source and summary before publication.
- [x] Removed the inactive placeholder Telegram link; the official Telegram channel remains a separate launch detail.
- [x] Added the verified official WhatsApp contact to the Contact Us page and a persistent floating WhatsApp shortcut; no unconfigured email or Telegram links are shown.
- [ ] Remove or clearly label demonstration content so students cannot mistake it for live service content.
- [ ] Seed a small set of accurate, reviewed public content before promoting those sections.

## Phase 6 — End-to-end student acceptance test

Use a dedicated test account on staging (never a real student's account and never production test rows).

- [ ] Register a new test student and complete email confirmation.
- [ ] Log in and complete profile.
- [ ] Submit one test thesis request.
- [ ] Verify admin receives the correct request.
- [ ] Admin issues a test quotation.
- [ ] Student sees and accepts the exact quotation.
- [ ] Admin updates progress and sends a message.
- [ ] Student sees the progress and replies.
- [ ] Admin marks the test request completed.
- [ ] Student sees the final status.
- [ ] Sign in as a second student and verify the first student's profile, requests, messages, updates, and payments are inaccessible.
- [ ] Test direct URL access to every admin page as a student.
- [ ] Delete or archive test data using an approved, auditable cleanup method.

## Phase 7 — Security, accessibility, and device QA

- [ ] Review RLS policies and grants for every student-readable table and RPC.
- [ ] Test cross-student ID substitution and forged status/quotation updates.
- [ ] Confirm all SECURITY DEFINER functions enforce the intended caller role and ownership.
- [ ] Confirm no service-role key or private provider key exists in browser assets.
- [ ] Confirm safe escaping of user-generated content and HTTPS-only external links.
- [ ] Confirm keyboard navigation, visible focus, labels, contrast, and screen-reader status messages.
- [ ] Test Android Chrome on narrow screens, slow network, reload, and interrupted requests.
- [ ] Test desktop Chrome/Firefox and tablet layout.
- [ ] Confirm CSP, asset loading, manifest, favicon, and no console errors.
- [x] Reviewed current Supabase security/performance/health findings: no critical findings in either environment; warning-level findings include leaked-password protection disabled, public quiz/scheduler SECURITY DEFINER RPCs (code-reviewed safeguards), authenticated admin/student SECURITY DEFINER RPCs (role/ownership guards reviewed), and performance-only RLS/index/policy warnings.
- [ ] Confirm the plan's leaked-password protection availability; Supabase documents it as Pro and above. Do not upgrade solely for this under the ₹0 budget; if unavailable, document the residual risk and rely on server-enforced password strength/rate limits.

## Phase 8 — Production release gate

- [ ] Staging acceptance tests pass, including real email verification and password reset with a dedicated test mailbox.
- [ ] Production/staging schema and migration histories reconciled.
- [ ] Production preflight and backup verified.
- [ ] Production migration plan reviewed and approved by owner.
- [ ] Pull request reviewed; all relevant tests pass.
- [ ] Owner approves merge to main.
- [ ] Cloudflare production deployment is Ready and serves the intended commit.
- [ ] Supabase Auth real-email checks pass on the production domain.
- [ ] Production smoke test with a designated test account passes without creating persistent dummy data.
- [ ] Confirm production data and admin access remain intact.
- [ ] Owner gives explicit public-launch approval.

## Phase 9 — Student publicity and onboarding

- [ ] Prepare concise OcuEd introduction and service list.
- [ ] Prepare student registration/how-to-use guide.
- [ ] Prepare launch announcement for PG/DNB ophthalmology students.
- [ ] Publish clear service scope, quotation-before-commitment policy, and academic-integrity statement.
- [x] Publish verified WhatsApp support channel.\n- [ ] Publish the official Telegram community link (optional; only when verified).
- [ ] Onboard a small pilot group and collect feedback.
- [ ] Fix launch-blocking feedback before wider promotion.
- [ ] Begin wider student publicity.

## Work completed on the student-launch branch

- [x] Created branch `feature/student-dashboard-launch` from `main`.
- [x] Added the phased launch checklist and documented production/staging migration drift.
- [x] Added a private home dashboard overview for the signed-in student's own request totals, active requests, pending quotations, latest request, latest student-visible progress update, and latest OcuEd reply.
- [x] Added a dedicated **Manual Thesis Production** entry under the admin Thesis Production Studio sidebar, opening the manual stage editor.
- [x] Added regression assertions for ownership filtering, no cross-student leakage, visible-update filtering, and tracking shortcuts.
- [x] Added student intake regression checks for the private document picker, 20 MiB/type restrictions, private Storage upload path, metadata link and admin-only short-lived signed access. Added a failure-path regression to ensure a committed request is not resubmitted when attachment upload fails.
- [x] Connected the student Journal Updates page to published Journal Highlights posts without a database migration.
- [x] Removed the public landing-page claim “AI Assisted Production” while AI drafting is disabled.
- [x] Added GitHub Actions workflow `.github/workflows/student-launch-regression.yml` for Phase 2 student/admin browser tests, navigation/access regression, real PostgreSQL RLS tests, and deploy/rollback verification.
- [x] GitHub Actions student-launch regression passed on commit `5d3dcdd39dc3226755aba5af51b902207f8f3f0a`: Phase 2 student/admin tests 341 passed, 0 failed (including disabled-upload and patient-data warning checks); draft navigation/access suite 210 passed, 0 failed; PostgreSQL RLS and deploy/rollback safety passed.

## Post-merge verification — 2026-12-16

- [x] PR #50 merged to `main` as merge commit `b3549b22798827c4053c4f3da04cef69d5c66ac5`.
- [x] All three pre-merge CI regression workflows passed on PR head `b41f7dd1c7ed7b48f1bad57dc581e95177018c97`: student launch, ORIE regression, and ORIE PostgreSQL regression.
- [x] Post-merge deployment workflow verified the build and deployed the merged main commit to the isolated `ocued-staging` Worker.
- [x] Staging HTTP smoke test passed for the secure-upload-disabled intake warning and Thesis Selection approval marker.
- [ ] Production deployment was skipped because the merge-triggered push workflow intentionally deploys staging only. Production requires a separate approved manual workflow dispatch.
- [ ] Staging Auth email delivery and full live student journey remain unverified. Supabase's built-in hosted SMTP only sends to project-team addresses; use configured custom SMTP for student addresses and test against a real staging inbox.
- [ ] No production deployment, schema change, or production data mutation was performed by this merge workflow.

## Conference calendar release verification — 2026-12-16

- [x] PR #62 merged to `main` as commit `7b953e4aef20938b559cd58d2949e3ae81efca65`; the student conference page now provides a responsive calendar, search by conference/location/notes, and Upcoming / Registration deadlines / Past events filters.
- [x] Conference data remains restricted to admin-published `conferences` rows. No demonstration or invented events were added, and no database migration or production data mutation was performed.
- [x] Post-merge student-launch regression passed: student/admin browser regression and navigation/access suites completed successfully; navigation/access reported 218 passed, 0 failed.
- [x] Isolated PostgreSQL RLS and deployment/rollback regression passed: 274 passed, 0 failed.
- [x] Build and isolated staging deployment passed. Cloudflare staging Worker version: `b4dc6df7-b3f2-4bfe-b9c9-4609608281f8` (100% traffic); staging HTTP smoke test passed for the disabled-upload warning and Thesis Selection approval marker.
- [ ] These automated tests do not replace real-device visual QA or the real Auth email/student E2E journey. Those remain open launch gates.

## Baseline gaps to close

The current student UI already contains registration/login, profile, thesis request submission, request tracking, quotation response, progress, messages, payment display, conferences, digest, and server-checked quiz pathways. Automated CI is green (341 Phase 2 tests and 210 navigation/access tests; PostgreSQL RLS and rollback checks passed). Both Supabase environments are healthy and have no critical linter findings. However, the following need attention before promotion:

- Journal Updates now has a working feed backed by the existing `digest_posts` / `Journal Highlights` category; production still needs verified posts to populate it.
- WhatsApp support is configured. The official Telegram community link remains optional and unpublished until verified.
- Production currently has no published conference, digest, or quiz records, so those live content paths need real reviewed content and validation.
- The quiz page now displays a neutral empty state until a real quiz is published.
- PR #105 implements private thesis document upload on its development branch. It is not yet on the deployed production site; merge/deploy and real staging acceptance remain release gates.
- No student email notifications are currently available; provide clear in-dashboard status/message visibility.
- Real Auth email verification/password-reset delivery is not yet tested. Supabase's built-in hosted SMTP is restricted to project-team addresses and is not suitable for general student delivery; configure custom SMTP in the Supabase Dashboard, keep credentials out of chat/repository files, and verify confirmation plus password-reset messages in a real staging inbox.
- Supabase leaked-password protection is disabled in both environments. Supabase documents this feature as Pro and above; do not incur an upgrade under the ₹0 budget. Confirm server-side minimum password length and rate limits, then record this as a residual risk if the feature is unavailable.
- The home page now includes a private activity overview; continue mobile/device QA and live staging validation.

## Definition of student-launch ready

A student can register, verify email, log in, complete their profile, submit a request, receive and respond to a quotation, track progress, exchange messages, and access all sections that OcuEd advertises as live. They can never access another student's records or admin-only work. The live domain and real email flow are verified, and the owner has approved the release.


## Latest checkpoint — 2026-12-16 19:30 IST

The current implementation baseline is main commit 761a7711ed477992469455856486e791c3da11ee. The previous upload PR #92 is open but 52 commits behind main; do not merge it. Its changes have been re-applied on a fresh branch, fix/student-dashboard-e2e-current, with current-main ancestry.

### Implemented in the current development branch (CI pending)
- Enabled private thesis-intake file selection for PDF, Word, Excel, PowerPoint and CSV, capped at 20 MB and with an explicit warning not to upload patient-identifiable records.
- Added authenticated request-folder upload to the private thesis-intake bucket and RLS-protected thesis_request_details metadata.
- Added an admin-only action to generate a 60-second signed link for an attached document. No public object URL is created.
- Fixed Auth confirmation/reset redirects to the fixed production or staging OcuEd origin rather than the browser's current hostname.
- Updated student browser regression expectations and Auth setup documentation.
- Existing dashboard capabilities remain in place: profile, request submission, quote accept/decline, visible progress, messages, payments, and published educational pages.

### Live staging backend verification (read-only)
Supabase project wkmzwmhwmbzmztktnuhq is healthy. Read-only catalog checks confirmed:
- All five core student tables exist: profiles, thesis_requests, thesis_updates, thesis_messages and payments.
- thesis_request_details exists with request_id, student_id and document_path.
- The thesis-intake bucket is private and configured for 20 MiB.
- Four metadata-table policies and four Storage object policies exist.
No student records or file contents were inspected; no database writes were performed.

### Still required before calling the student workflow complete
- GitHub Actions must pass on the fresh branch; do not claim success until checks report green.
- Add/run a real staging acceptance test with a dedicated test account: registration and email confirmation, profile save, request with a harmless test attachment, admin review and quotation, student acceptance, progress update, two-way messages, completion, and second-student isolation.
- Confirm real Supabase Auth Site URL and Redirect URLs in the dashboard and test real confirmation/reset email delivery.
- Complete Android Chrome, tablet and desktop checks, including slow network/reload and accessible error states.
- Review published conference/digest/journal/quiz content; empty states are acceptable, fabricated demo content is not.
- Production merge/deploy and any production Auth configuration remain explicit owner approval gates.

This checkpoint supersedes any older launch-readiness wording that says the private intake bucket or metadata table is absent. It does not mean the public launch or live end-to-end acceptance test is complete.


## Student dashboard update — 2026-12-16 (PR #105)

- Current implementation branch: `fix/student-dashboard-e2e-current`; current head: `f60f05393b5cca190120c378cdd1fd84dd19697a`.
- Private thesis-intake uploads are implemented for PDF, Word, Excel, PowerPoint and CSV up to 20 MiB. Files are stored in the private `thesis-intake` bucket under the authenticated student's request folder; metadata is stored in `thesis_request_details`; administrators generate 60-second signed links.
- A failed attachment upload after request creation now preserves and displays the request reference, resets the form, refreshes the dashboard and explicitly tells the student not to submit a duplicate. Functional tests cover the success and failure paths.
- The staging schema, policy predicates and private bucket configuration were inspected read-only. No student records or file contents were read or changed.
- CI on the current head is still running; the previous PR head passed the four reported workflows. Do not claim the new test batch passes until CI completes.
- The PR is 14 commits ahead and 5 commits behind current `main`. Refresh/rebase and rerun checks before merge.
- Remaining launch blockers: real staging account/email confirmation, full student→admin→student workflow including second-student isolation, real Auth URL/email verification, and Android/tablet/desktop visual QA. Production merge/deployment remains owner-approved only.
