# OcuEd — Database migrations

Migrations live in `supabase/migrations/` and must be applied **in filename order**. Production remains untouched by this staging work. The core deploy (`deploy/02_ocued_deploy.sql`) covers 001–006; ORIE has its separate deploy pack for 007–008. Thesis intake and workbench migrations 009–016 are applied separately in order. Do not assume the 001–006 or 007–008 deploy bundles include 009–016.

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
| `20261219_009_thesis_intake.sql` | Student thesis intake details and private document submission support; no student-facing production workspace. | 008 |
| `20261219_010_thesis_document_path_guard.sql` | Validates student document paths against the authenticated owner and request. | 009 |
| `20261219_011_atomic_thesis_intake.sql` | Creates thesis request and detail records atomically through the intake RPC. | 010 |
| `20261219_012_university_guidelines_library.sql` | Versioned university guideline library and private document bucket; administrator management with published student read access in the original migration. | 011 |
| `20261219_013_project_guideline_link.sql` | Pins a university guideline version to a thesis request; trigger enforces allowed selection. | 012 |
| `20261219_014_production_orie_reference_link.sql` | Links production references to ORIE verification records. | 013 |
| `20261219_015_attach_thesis_orie_reference.sql` | Audited administrator RPC for attaching verified ORIE records to project references. | 014 |
| `20261220_016_admin_only_thesis_workbench.sql` | Removes student read access to the internal guideline library and its Storage documents; only admins can assign/change a pinned guideline version. Student intake and own-document upload remain available. Applied to **OcuEd-Staging only**. | 015 |
| `20261220_017_admin_dataset_management.sql` | Creates the admin-only `production_datasets` registry and private `production-data` CSV bucket, with RLS and administrator-only Storage access. Applied to **OcuEd-Staging only**. | 016 |

## Deploy files

Migrations 009–016 are not part of the core 001–006 deploy bundle or the ORIE 007–008 bundle. Apply them in filename order through the Supabase migration workflow after the corresponding prerequisites are present. Migration 016 is currently staged only; production must not receive it until the full release is approved.


| File | Changes the database? | Purpose |
|---|---|---|
| `deploy/00_backup_snapshot.sql` | Adds a private schema `ocued_backup` only | Copies profiles / thesis_requests / admin_users and records their permissions, policies, triggers and functions. Run before 02. Refuses after a deploy or if a snapshot exists. |
| `deploy/01_preflight_check.sql` | No (read-only) | Checks the live schema is compatible; prints PASS/INFO/WARN/STOP, no personal data. |
| `deploy/02_ocued_deploy.sql` | **Yes** | 001 + 002 + 003 + 004 + 005 + 006 in ONE transaction (all or nothing). Generated by `deploy/build_deploy.sh`; safe to re-run. |
| `deploy/03_verify_deploy.sql` | No (read-only) | Confirms the result (25 PASS/FAIL checks; rows 21–23 cover migration 005, rows 24–25 migration 006; including `ensure_rls`, `is_ocued_admin`, `handle_new_user` and the website's own permissions). |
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
