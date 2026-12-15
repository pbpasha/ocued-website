# OcuEd Shared Brain — Current State

**Last reviewed:** 2026-12-15  
**Repository inspected:** `pbpasha/ocued-website`, default branch `main`  
**Knowledge bootstrap branch:** `shared-brain/bootstrap`  
**Status of this file:** Initial repository-based checkpoint. It is not a live production audit.

## Verified from repository files during this review

- Repository is accessible through the currently connected GitHub integration.
- `README.md` identifies the single-page Supabase application and links to architecture, security, ORIE, deployment, testing and handover documentation.
- `docs/ARCHITECTURE.md` documents Supabase Auth, PostgreSQL/RLS, admin workflows and the eight-stage Thesis Production model.
- `docs/SECURITY.md` documents security findings and fixes in migrations 002–004, and explicitly distinguishes simulated/test evidence from live database verification.
- `docs/orie/ARCHITECTURE.md` documents ORIE as admin-only, ₹0, rule-based, using free public literature APIs and no AI provider.
- `docs/AUTHENTICATION.md` describes the admin allowlist via `admin_users` and `is_ocued_admin()`.
- `docs/DEPLOYMENT.md` states that AI drafting is disabled without a provider and documents backup, preflight, deploy and verification procedures.
- `docs/MIGRATIONS.md` lists core and ORIE migrations and separate deployment bundles.

## Important unresolved status conflicts

The repository contains documents with different historical checkpoints and differing claims about what has been applied/deployed. For example:
- `PROJECT_HANDOVER.md` and `OcuEd_PROJECT_LOG.md` contain earlier statements that particular migrations or releases were not yet applied.
- Later migration documentation lists additional modules and deployment bundles.
- Some docs include dates later than this checkpoint. Their current validity must be checked against actual Git history and live environments.

Therefore, this initial checkpoint deliberately does **not** claim that all documented modules are live, that all migrations are applied, or that the student launch is production-ready.

## Required next verification

1. Inspect all current branches, open PRs and latest commits; identify the actual release candidate.
2. Reconcile `PROJECT_HANDOVER.md`, `OcuEd_PROJECT_LOG.md`, `docs/MIGRATIONS.md` and deployment scripts.
3. Confirm which migrations exist on each environment using read-only schema/migration checks.
4. Confirm Cloudflare production and staging deployment commit/build.
5. Run the documented test suites and capture current results.
6. Run student and admin end-to-end smoke tests on the live site, without using real student/patient data.
7. Update this file with evidence, commit IDs, migration status, deployment URLs and remaining blockers.

## Access and integration status

- Current ChatGPT account: GitHub repository access verified.
- Friend's ChatGPT Go account: not yet invited to a shared ChatGPT Project; no independent integrations authorised yet.
- Supabase and Cloudflare access from the friend's account: not verified.
- Cross-account control: not supported. Each account must authorise its own integrations. Shared knowledge and repository workflows provide continuity.

## Launch decision

**Do not use this file alone as a go-live approval.** Publishing to students requires a fresh production/staging audit and successful live smoke tests.
