# OcuEd Technical Takeover Audit
**Audit date:** 2026-12-15  
**Repository:** `pbpasha/ocued-website`  
**Baseline branch:** `main` (`8e0461dcac952fed2c6b12a70900e4df65f7f034`)  
**Operating constraint:** ₹0 additional recurring or usage-based spend.

## Operating authority and safety boundaries
The administrator authorized GitHub branch/PR operations, staging implementation and migrations, Cloudflare deployment management, and routine production deployments/migrations with backup, preflight, verification and rollback safeguards. Sensitive operations remain individually approval-gated: student-data changes, payment actions, deletion, publication approval, external communications, and other irreversible or consequential actions.

No production data, schema, Edge Function, Worker, or student-facing content was changed during this audit.

## Verified platform baseline

### GitHub
- Eight pull requests are open: #38, #36, #35, #27, #24, #22, #12 and #8.
- Several branches are stale, stacked, or target another feature branch rather than `main`; do not bulk-merge.
- PR #38 is a draft for the OcuEd Intelligence read-only gateway. Its seven reported checks are green, but authenticated staging-browser verification and frontend staging deployment are still outstanding per its PR description.
- PR #36 is a draft UI reliability fix for the Thesis Selection → ORIE handoff; reported checks are green. Live end-to-end verification remains outstanding.
- PR #35 is documentation/architecture work for provider-independent AI; its PR description says CI has not yet been run.
- PR #24 adds guarded final thesis assembly export. It is open and its reported checks are green; the export is not present in the current `main` source.
- PR #27 is non-mergeable and appears superseded in part: the current `main` already contains the initial selection-case import flow. Review its remaining diff before closing it.
- PR #22 is non-mergeable; the current `main` already contains the corrected newline join in Thesis Selection. Treat as likely redundant after diff verification.
- PR #12 targets `work/thesis-selection-workspace`, not `main`; it must be reconciled before any promotion. The current `main` already contains the Verified Publications page and asset.
- PR #8 is non-mergeable and based on an older main state. Preserve as audit evidence; do not merge without reviewing the remaining diff.

### Cloudflare
- Five Workers exist, including `ocued-site` and `ocued-staging`; no Pages projects were returned.
- `ocued-site` has a 100% active deployment on its workers.dev hostname. Its latest deployment metadata does not identify a source Git commit.
- Worker logs and traces are disabled. Establish deployment-to-commit traceability and decide whether safe operational logging can be enabled within the zero-cost budget.
- Keep staging and production Worker targets separate. Do not deploy a feature branch to the production Worker.

### Supabase databases
- Both connected projects report healthy status.
- All inspected public tables have RLS enabled.
- Staging has 50 public tables; production has 48. `thesis_request_details` and `university_guidelines` exist in staging but not production.
- Staging has a private `university-guidelines` Storage bucket; production does not. The current website's University Guidelines workspace queries `public.university_guidelines` and expects that private bucket, so this production module is not ready.
- Staging `is_ocued_admin()` checks only for a matching `admin_users.user_id` and uses `search_path=public`. Production uses an empty search path and checks `active=true` and `role='admin'`. Harden staging to match the production authorization model; do not weaken production.
- Migration ledgers differ in naming and sequence because staging has additional historical feature migrations. Reconcile actual objects and data dependencies; never replay a staging migration list blindly onto production.
- Production contains existing student and thesis-production records. Back up and fingerprint before any production migration.

### Conference Automator
- Both projects have an active six-hour cron job and recent successful scheduler tick claims.
- Both have eight registered candidate sources, but all eight are disabled, none has official-source attestation, robots/terms decisions are null, and there are no scan logs or discoveries.
- The scheduler is alive; the conference ingestion workflow is not operational.
- A prior source review explicitly left all sources disabled because robots.txt and terms permission were not established. Keep them disabled until each source is reviewed and attested. Then test one source in staging, inspect evidence and duplicates, and retain human approval before publication.
- Staging and production scheduler handler/shared extractor/network files match; the entrypoint import differs. Review the deployed `thesis-ai-draft` CORS differences separately.

### OcuEd Intelligence / ChatGPT integration
- Staging has `ocued-intelligence` Edge Function v2 with JWT verification; production does not yet have this function.
- PR #38 exposes three allowlisted, read-only actions: dashboard summary, conference scan status and publication pipeline status. It forwards the caller JWT and checks `is_ocued_admin()`; it does not expose arbitrary SQL/RPC, writes, student contact details, manuscript text, service-role credentials or an AI provider.
- This is a staging gateway, not yet a complete ChatGPT/MCP connection. A supported connector path and authenticated end-to-end test are still required. A ChatGPT subscription does not provide free OpenAI API credits; do not introduce a paid API dependency.

### Product and workflow findings
- The current `main` contains student login/profile/request pages and admin workspaces for Thesis Selection, Thesis Production, ORIE, tables/statistics, illustrations, Verified Publications, Publication Studio, payments, guidelines and conferences.
- Student thesis-request form includes a file picker but explicitly says secure file upload is not enabled. Do not advertise synopsis/document upload as available until a private upload path, size/type checks, ownership rules and download authorization are implemented and tested.
- Thesis Selection → ORIE import code and the production RPC exist. Both databases currently have zero selection cases; the current ORIE workspace silently catches some selection lookup errors. PR #36 addresses this. Test with an admin-created assessment in staging.
- Thesis Production has existing production projects, stages, versions and reviews. The final eight-stage assembly export is not in current `main`; PR #24 adds a guarded Markdown export. DOCX/PDF university formatting remains a separate requirement.
- Independent admin-initiated Publication Studio projects are present in current `main`; production has `prod_create_research_project(text,text,text)` and `project_origin`. Production currently has three student-thesis projects, zero independent admin-research projects and zero publication packages. Verify the full create → ORIE research → references → manuscript → human review → journal submission workflow in staging.
- ORIE unit and database tests use controlled fixtures/mocks for upstream services. Live provider smoke tests and source-by-source reference verification remain necessary; never invent citations or research claims.
- Payment UI is an admin recordkeeping workflow, not proof of an online payment gateway. Keep manual recording/reconciliation unless separately approved.

### Documentation and test evidence
- Some repository documents are stale relative to the current multi-function, multi-module system. README/architecture/deployment and conference status documents need a synchronized update.
- Existing tests are extensive but many use mocks, fixtures or disposable PostgreSQL. The documented browser suite stubs Supabase Auth; it does not prove real email delivery, live sign-up, password reset or a real student/admin browser journey.
- Production launch requires a real test-student flow, real admin flow, direct-route authorization checks, upload-path validation, and a final mobile-browser smoke test.

## Priority execution plan

1. **Protect and baseline:** create a fresh production backup/snapshot; capture schema, policies, grants, functions, triggers, Storage buckets, Edge Function versions and Worker deployment IDs; record non-sensitive row-count fingerprints.
2. **Reconcile source control:** compare all eight open PRs against current `main`; identify already-merged/redundant changes, stacked dependencies, conflicts and missing tests. Keep one integration branch and a clean PR queue.
3. **Staging security and schema parity:** harden staging admin authorization; resolve the staging-only guideline/intake objects and production guideline table/bucket gap with explicit migrations, RLS/Storage policies and regression tests.
4. **Complete core student flow:** test registration, confirmation, login, profile, thesis request, quotation acceptance, updates and messages with real staging Auth. Implement secure student document upload before enabling the file picker.
5. **Complete Thesis Selection and Production:** fix ORIE handoff errors, test the approval/acceptance gate, finish final thesis assembly export, and verify version immutability and human approval.
6. **Complete ORIE and Publication Studio:** test live literature providers, source provenance and reference verification; validate admin-initiated publication projects and all human approval gates.
7. **Activate Conference Automator safely:** verify robots.txt and terms for each official source; attest and enable only permitted sources; run a single-source staging scan; validate evidence, duplicates, failures and pending-change handling; retain human approval before publishing.
8. **Finish OcuEd Intelligence:** stage the read-only dashboard, test anonymous/student/admin denial and CORS from the actual staging origin, then design separately permissioned tools. Add write actions only after strict schemas, audit events, rate limits, confirmation gates and tests.
9. **Release readiness:** run the complete CI suite, live browser smoke tests, security review, deployment diff, backup verification and rollback rehearsal. Deploy to production only when the relevant release gate passes.

## Production release gates
- No unresolved critical/high security findings.
- No unreviewed schema or migration drift.
- RLS, grants, Storage policies and admin checks verified against live projects.
- Student and admin flows pass with real Supabase Auth.
- Every visible action works or is clearly labelled unavailable; no misleading file-upload control.
- Conference sources have documented permission and are not auto-published.
- References are verifiable and human approval is enforced.
- Production backup, deployment artifact and rollback path are confirmed.
- No new paid service or usage-based API is introduced.

## Immediate next engineering tasks
1. Complete the PR and branch dependency map; do not merge the open PR queue wholesale.
2. Prepare a staging-only security/schema reconciliation patch for `is_ocued_admin()` and University Guidelines.
3. Prepare the student file-upload implementation design and test plan.
4. Complete staging browser verification for PR #38 and PR #36.
5. Run the conference source policy review before enabling any scanner source.

**Audit limitation:** this is a connected-account, source-code and live-metadata audit. It is not yet a full authenticated browser test of every workflow, and no production write/deployment was performed during the audit.
