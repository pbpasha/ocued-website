# OcuEd — Database migrations

Migrations live in `supabase/migrations/` and must be applied **in filename order**. None has been applied to the
live project from this branch. **Use the deploy files** (`deploy/`), which apply core migrations 001–006 and 011–022 in one transaction;
step-by-step browser instructions are in `docs/DEPLOY_BROWSER.md`.

| File | Purpose | Requires |
|---|---|---|
| `20261212_001_command_centre.sql` | Messages, progress updates, payments, conferences, quiz, digest, `respond_to_quotation`. Unchanged; has the weaknesses in `docs/SECURITY.md` and must never be applied without 002. | `profiles`, `thesis_requests`, `is_ocued_admin()` |
| `20261213_002_security_hardening.sql` | Fixes F1–F11 (quiz keys, guard trigger, quotation v2, append-only payments, audit log, least privilege). | 001 |
| `20261213_003_thesis_production.sql` | Thesis Production Engine (admin-only). | 002 |
| `20261214_004_live_core_privileges.sql` | Least privilege on the live `profiles`, `thesis_requests`, `admin_users`; profile email locked to the login email; no FORCE RLS on OcuEd tables. | 003 |
| `20261215_005_knowledge_publication.sql` | Knowledge Base entries (`production_knowledge`) and Publication Studio packages (`production_publications`), both admin-only. Verification only through `prod_kb_verify`; a package moves draft → ready for approval → approved → submitted only through `prod_pub_set_status`, which refuses approval while placeholders or unverified DOIs / PMIDs remain or no thesis stage is approved. A submitted package is frozen; no deletes through the API. | 004 |
| `20261216_006_publication_approval_rules.sql` | Server-side approval rules for publication packages: every stage the article type is built from approved, a reference list whose entries all match verified project references, all 12 checklist items saved, journal requirements confirmed by an admin with the author-instructions address; re-checked on submission; a checklist change returns an approved package to draft. Verifying or rejecting a project reference needs a note. Adds 7 functions and 2 triggers only. Details: `docs/MIGRATION_006.md`. | 005 |
| `20261217_007_orie_research_core.sql` | **ORIE** (separate module, own deploy files in `deploy/orie/`): literature records with provenance, reference verification under ORIE-RVP-001, eligibility, evidence library, research workspace, and the Publication Studio gate trigger. Not in `deploy/02_ocued_deploy.sql`. Details: `docs/orie/ARCHITECTURE.md`. | 006 |
| `20261218_008_orie_conference_intelligence.sql` | **ORIE** conference intelligence: attested sources, scans, evidence, change detection, human approval and publication to `public.conferences` (no new core columns). Not in `deploy/02_ocued_deploy.sql`. | 007 |
| `20261221_011_thesis_selection_workspace.sql` | Admin-only thesis topic assessment: PICO, objectives, design, feasibility, statistical planning notes and human recommendation. Students and anonymous users have no table access. Included in the core deploy bundle. | 004; `thesis_requests` |
| `20261221_012_thesis_illustrations.sql` | Admin-only figures and tables: private storage bucket, immutable file versions, automatic figure/table numbering, source and licensing records, patient de-identification/consent gates, audit snapshots and human approval. Students and anonymous users have no access. Included in the core deploy bundle. | 003; `production_projects`; Supabase Storage |
| `20261221_013_thesis_statistics.sql` | Admin-only de-identified CSV dataset intake (20 MB / 100,000 rows / 250 variables), private storage, SHA-256 provenance, metadata-only data dictionary and quality counts, descriptive and selected inferential tests, six sample-size methods, aggregate-only outputs and human review. Raw observations are not stored in database tables. | 003; 002 audit; Supabase Storage |
| `20261221_014_thesis_research_tables.sql` | Admin-only thesis table builder for aggregate results: paste tab-separated tables, automatic table numbering, captions/purpose, footnotes/source notes, persisted aggregate-only attestation, audit snapshots, human approval and RLS. Editing resets approval. No patient-level data should be entered. | 003; 002 audit; `production_projects` |
| `20261226_021_manual_thesis_production.sql` | Independent admin-only Manual Thesis Production projects, private source-document metadata, figure provenance/consent fields and private Supabase Storage bucket. Does not modify existing Thesis Production projects or student records. | 004; Supabase Storage |
| `20261227_022_manual_thesis_chapter_editor.sql` | Admin-only chapter-wise manual editor, inline figure/table content, atomic save function and append-only chapter revision history. No AI drafting. | 021; `manual_thesis_projects`; `manual_thesis_documents` |
| `20261228_027_manual_thesis_references_quality.sql` | Admin-only Manual Thesis reference library (verified / partially verified / unverified / rejected, with a required verification note; editing a verified reference makes it unverified), chapter archiving (`archived_at`, revisions kept) and append-only FOT quality-control reviews (approval refused while blocking issues remain). No existing rows changed. | 021, 022 |


## Deploy files

| File | Changes the database? | Purpose |
|---|---|---|
| `deploy/00_backup_snapshot.sql` | Adds a private schema `ocued_backup` only | Copies profiles / thesis_requests / admin_users and records their permissions, policies, triggers and functions. Run before 02. Refuses after a deploy or if a snapshot exists. |
| `deploy/01_preflight_check.sql` | No (read-only) | Checks the live schema is compatible; prints PASS/INFO/WARN/STOP, no personal data. |
| `deploy/02_ocued_deploy.sql` | **Yes** | 001–006 and 011–022 in ONE transaction (including the intervening core migrations) (all or nothing). Generated by `deploy/build_deploy.sh`; safe to re-run. |
| `deploy/03_verify_deploy.sql` | No (read-only) | Confirms the result (46 PASS/FAIL checks; rows 21–23 cover migration 005, rows 24–25 migration 006, rows 26–34 cover migrations 012–014, rows 35–37 cover migrations 015–017, rows 38–40 cover migration 021 and rows 41–43 cover migration 022). |
| `deploy/97_rollback_006.sql` | **Yes**, only if needed | Removes migration 006 only (its two triggers and seven functions; no data involved). Needs a typed confirmation. Tested: `tests/rls/upgrade_006_test.sh`. |
| `deploy/98_rollback_005.sql` | **Yes**, only if needed | Removes migration 005 only (its two tables and five functions), after copying any of their rows into `ocued_backup`. Needs a typed confirmation; refuses while 006 is applied. Everything else stays. Tested: `tests/rls/upgrade_005_test.sh`. |
| `deploy/99_rollback.sql` | **Yes**, emergency only | Undoes 02 and restores the snapshot's permissions, policies, triggers and RLS settings. Needs a typed confirmation; refuses without a snapshot or when new OcuEd tables hold data. |
| `deploy/fresh_project/00_base_schema.sql` | **Yes**, new projects only | The live base schema (reconstruction) for a staging copy or a rebuild. Refuses if `profiles` exists. Also the test baseline. |

`tests/rls/run_rls_tests.sh --deploy-file` tests exactly these files on a live-like PostgreSQL with existing data:
it fails if `02_ocued_deploy.sql` is out of date, if the preflight shows STOP, if existing rows change, if the
rollback does not restore the catalogue exactly (164 items), if a rollback refusal does not hold, or if verify shows FAIL.

## Review against the live schema (2026-12-12)

The administrator reported: tables `profiles`, `thesis_requests`, `admin_users` (RLS on); functions
`handle_new_user()` (trigger `on_auth_user_created`), `is_ocued_admin()`, `rls_auto_enable()` (event trigger
`ensure_rls`); student/admin policies on profiles and requests; excessive table and column privileges on
profiles and thesis_requests; 001 objects absent.

| Item | Finding | Resolution |
|---|---|---|
| Dependencies | 001–003 need `is_ocued_admin()`, `profiles`, `thesis_requests` with uuid ids and the app's columns. | Preflight checks each (STOP if missing). |
| Name conflicts | None: all new objects are prefixed `ocued_` / `prod_` or are new tables; 001's extra select policy on `thesis_requests` duplicates the live "view own" policy harmlessly. | — |
| Partial 001 window | Applying 001 alone would briefly expose quiz keys and anon grants. | One transaction for 001–004: the weak state is never visible. |
| Status default | 002's original guard rejected student inserts whose status was not `submitted`; a different live default would have broken submissions. | Guard now overwrites status/quotation for student inserts (tested with default `pending`). |
| Student can forge a request | With 001 alone (and so, very likely, on the live site today) a student can insert a request already `accepted` with any quotation. | 002 guard + 004 column grants. |
| Excessive privileges | anon/authenticated had ALL on profiles and thesis_requests (incl. TRUNCATE, which ignores RLS). | 004: exact column grants for what the app uses; nothing for anon. |
| Profile email | Students could set any email on their profile. | 004 trigger: always the login email. |
| `admin_users` | Must not be writable by API roles. | 004 revokes writes; SELECT revoked only if `is_ocued_admin()` is SECURITY DEFINER. |
| `ensure_rls` | Enables RLS on new tables (fine); if it also FORCEs RLS, OcuEd's definer functions would be blocked. | 004 sets NO FORCE on OcuEd tables; preflight/verify check it. |
| Sign-up | `handle_new_user()` runs as its owner and is not affected by the new grants or the profile trigger. | Tested: sign-up still creates the profile. |
| Existing functionality | Student profile edit, request submission and viewing; admin viewing profiles and updating status/quotation. | All covered by tests after 004. |

Not verifiable from here: the real bodies of `is_ocued_admin()`, `handle_new_user()` and `rls_auto_enable()`, and the
exact live column lists. The preflight checks the parts the migrations depend on.

## The app needs the migrations

**Compatibility with the live website (tested in Chromium against real PostgREST + PostgreSQL,
`tests/browser/run_browser_tests.sh`).** The page currently on `main` (commit `4b577a3`) uses only `profiles`,
`thesis_requests` and `is_ocued_admin()`; its quiz is a built-in demo. After the deploy it still registers, logs in,
saves profiles, submits requests and lets the admin set status and quotation. The new page also works on the
database before the deploy (its extra features show a setup notice). So: apply the database first, then publish
the new page; there is no window in which the live site is broken. An earlier note in this file said the old page
would break; that applied only to the unreleased page at `37281f7`, which the live site never used.

## ORIE deploy files

ORIE (007 + 008) is deployed and rolled back on its own, after the core deploy: `deploy/orie/01_orie_preflight.sql`,
`02_orie_deploy.sql`, `03_orie_verify.sql`, `97_orie_rollback.sql`. The core rollbacks (`97`, `98`, `99`) refuse while
ORIE is installed. Steps: `docs/orie/DEPLOY_ORIE.md`. Tested by `tests/orie/orie_deploy_test.sh`.

## Rollback

Take the snapshot (`deploy/00_backup_snapshot.sql`) and a copy outside the database before deploying.
`deploy/99_rollback.sql` returns the database to the snapshot state (tested: identical catalogue and data); it
refuses rather than delete OcuEd data. Beyond that, restore from the backup (`docs/INDEPENDENT_SETUP.md` §8).
Never re-run 001 on its own after 002: it re-creates its weak policies (re-running `02_ocued_deploy.sql` is safe).

## Emergency payment deletion

Payments cannot be deleted from the app. A database owner can, from the SQL Editor only:

```sql
begin;
set local ocued.allow_payment_delete = 'on';
delete from public.payments where id = '<uuid>';
commit;
```

Voiding (`ocued_void_payment`) is the normal way to cancel a payment entry.

- `20261229_028_manual_thesis_student_requests.sql` — accepted Full Thesis Support requests get a Manual Thesis project automatically; Thesis Production Studio text is copied once. Additive; trigger on `thesis_requests` never blocks the update.
