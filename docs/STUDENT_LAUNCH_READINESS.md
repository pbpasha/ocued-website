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
- [ ] Reconcile production/staging migration history before any further database deployment.
- [ ] Review all warning-level security findings; distinguish intentional admin-only SECURITY DEFINER RPCs from unintended exposure.
- [ ] Confirm production backup/export and rollback path.
- [ ] Confirm exact live Cloudflare URL, current deployment commit, and HTTPS.
- [ ] Preserve existing student data; no test data in production.

### Hosting baseline observed on 2026-12-15

The Cloudflare Worker `ocued-site` has a latest deployment using Worker version 31 with 100% traffic allocation (deployment recorded at 2026-12-15 09:17 UTC). This is the currently deployed production version; the student-launch branch/PR has not been deployed. Keep it that way until review, tests, and owner approval are complete.

## Environment drift observed on 2026-12-15

Production and staging are both healthy, but their migration histories and some tables are not identical. Production includes migration 020 (university guidelines production) and does not show staging-only 019/021; staging includes 019/021 and does not show production 020. Live read-only checks show that both environments already have the `admin_users.role` / `active` columns, the same active-admin check logic, and deny `anon` execution of `is_ocued_admin()`. However, `thesis_request_details` exists in staging and not production. The current student request form uses `thesis_requests` directly and does not call `thesis_request_details`. Do not blindly replay or merge migrations. Inspect their SQL, dependencies, and live schema, then prepare a reviewed reconciliation plan.

Production currently has existing profile, thesis-request, update, and message rows. Treat them as real data and do not use production for dummy student workflow tests.

## Phase 1 — Student account and access

- [ ] Student registration with name, email, and password validation.
- [ ] Confirm-email flow works with the real Supabase Auth service.
- [ ] Student login, logout, session restore, and expired-session handling.
- [ ] Forgot-password and password-reset email flow works on the live domain.
- [ ] Direct dashboard URLs redirect signed-out visitors to login.
- [ ] Student accounts cannot enter admin pages or invoke admin-only functions.
- [ ] Admin login remains separate in the user experience and server-authorised.
- [ ] Verify Supabase Site URL, allowed Redirect URLs, email templates, password minimum, rate limits, and SMTP/email delivery.

## Phase 2 — Student dashboard experience

- [ ] Home dashboard greets the signed-in student by name.
- [ ] Show profile completion / missing profile fields.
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
- [ ] Keep document upload explicitly unavailable until private storage, file limits, malware/content handling, and RLS are implemented and tested.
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
- [x] Removed the inactive placeholder Telegram link; official channel link remains a launch detail to supply.
- [x] Removed unconfigured email/WhatsApp support claims; contact page clearly states that official details are pending.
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
- [ ] Review current Supabase security/performance/health findings and document accepted warnings.

## Phase 8 — Production release gate

- [ ] Staging acceptance tests pass.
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
- [ ] Publish verified support/contact channel.
- [ ] Onboard a small pilot group and collect feedback.
- [ ] Fix launch-blocking feedback before wider promotion.
- [ ] Begin wider student publicity.

## Work completed on the student-launch branch

- [x] Created branch `feature/student-dashboard-launch` from `main`.
- [x] Added the phased launch checklist and documented production/staging migration drift.
- [x] Added a private home dashboard overview for the signed-in student's own request totals, active requests, pending quotations, latest request, latest student-visible progress update, and latest OcuEd reply.
- [x] Added a dedicated **Manual Thesis Production** entry under the admin Thesis Production Studio sidebar, opening the manual stage editor.
- [x] Added regression assertions for ownership filtering, no cross-student leakage, visible-update filtering, and tracking shortcuts.
- [x] Connected the student Journal Updates page to published Journal Highlights posts without a database migration.\n- [x] Removed the public landing-page claim “AI Assisted Production” while AI drafting is disabled.
- [x] Add GitHub Actions workflow `.github/workflows/student-launch-regression.yml` for Phase 2 student/admin browser tests, navigation/access regression, real PostgreSQL RLS tests, and deploy/rollback verification.\n- [ ] Confirm the new GitHub Actions workflow completes successfully on this branch (latest browser run: 337 passed, 2 stale sidebar-label assertions corrected; rerun pending).

## Baseline gaps to close

The current student UI already contains registration/login, profile, thesis request submission, request tracking, quotation response, progress, messages, payment display, conferences, digest, and server-checked quiz pathways. However, the following need attention before promotion:

- Journal Updates now has a working feed backed by the existing `digest_posts` / `Journal Highlights` category; production still needs verified posts to populate it.
- Official Telegram and support contact details still need to be supplied before onboarding.
- Production currently has no published conference, digest, or quiz records, so those live content paths need real reviewed content and validation.
- The quiz page now displays a neutral empty state until a real quiz is published.
- Thesis document upload is disabled; keep it disabled until secure upload is implemented.
- No student email notifications are currently available; provide clear in-dashboard status/message visibility.
- The home page now includes a private activity overview; continue mobile/device QA and live staging validation.

## Definition of student-launch ready

A student can register, verify email, log in, complete their profile, submit a request, receive and respond to a quotation, track progress, exchange messages, and access all sections that OcuEd advertises as live. They can never access another student's records or admin-only work. The live domain and real email flow are verified, and the owner has approved the release.
