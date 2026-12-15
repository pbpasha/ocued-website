# OcuEd Shared Brain — Current State

**Last reviewed:** 2026-12-15  
**Repository:** `pbpasha/ocued-website`  
**Default branch at inspection:** `main`  
**Shared knowledge / monitoring branch:** `shared-brain/bootstrap`  
**Status:** Evidence-based checkpoint; not a student-launch approval.

## Verified repository and CI state

- Repository is accessible through the connected GitHub integration.
- Default branch commit observed: `37ca91204a8273eee5e5bd1d881399b73cd81d13` (fix staging admin migration transaction wrapper).
- Main contains an existing Cloudflare deploy workflow with verification, staging deployment and production deployment jobs. Production deploy runs after staging and uses a Cloudflare API token stored in GitHub Actions secrets.
- Existing CI includes ORIE regression and ORIE PostgreSQL regression workflows.
- Pull request #44, `shared-brain/bootstrap`, is open as a draft. The ORIE regression workflows for the current PR head completed successfully. This is not evidence of production deployment.
- Repository metadata reports the repository is public and `main` branch protection is disabled. No required status checks are configured. Recommend owner-approved branch protection before enabling more autonomous changes.

## Live Supabase Production inspection — read-only, 2026-12-15

- Project status: `ACTIVE_HEALTHY`.
- Region: `ap-northeast-1`.
- Live migration history returned 19 entries, including core privileges, thesis production, ORIE research/conference/scheduler, thesis-selection workspace and handoff, and university-guidelines production.
- Four Edge Functions reported active:
  - `thesis-ai-draft` — platform JWT verification enabled.
  - `orie-conference-scheduler` — platform JWT verification disabled; its database claim RPC checks an HMAC signature, timestamp window and Vault-held secret.
  - `orie-literature` — platform JWT verification enabled.
  - `orie-conference-scan` — platform JWT verification enabled.
- The presence of an active `thesis-ai-draft` function does not establish that an AI provider is configured or enabled. Runtime provider configuration remains to be verified.
- Supabase advisors returned warning-level findings:
  - Seven anonymous-executable SECURITY DEFINER functions.
  - 44 authenticated-executable SECURITY DEFINER functions.
  - Leaked-password protection disabled.
  - RLS initialization-plan and multiple-permissive-policy performance warnings.
  - Informational unindexed foreign-key, unused-index, no-primary-key and RLS-without-policy findings.
- Read-only function inspection found that `ocued_released_quiz` and `ocued_check_quiz_answer` provide public released-quiz functionality. The five scheduler RPCs use a time-bounded HMAC validation against a Vault secret. These explain some anonymous-execution warnings but do not replace a full function-by-function security review. Remaining authenticated SECURITY DEFINER functions require systematic review.
- Last-24-hour log source counts included Edge, Postgres, PostgREST, Auth, PgBouncer and function logs. Auth events included invalid/expired refresh tokens, expired email links, unconfirmed email attempts and rate limiting; some had a localhost development referer. These need context before incident classification.
- No Supabase database, migration, Auth setting, Edge Function or secret was changed during this inspection.

## Phase 1 monitoring proposal

- Added an hourly GitHub Actions homepage monitor in this PR proposal.
- It checks the production Cloudflare Worker URL for HTTP 200 and the expected OcuEd page title.
- It opens/updates a GitHub incident issue on failure and closes it after a successful check.
- This monitor does not yet check login, student/admin workflows, Supabase database health, Edge Function errors, browser JavaScript errors or Cloudflare runtime metrics.
- Pull request validation for the current workflow commit completed successfully: the live homepage returned HTTP 200 and the expected OcuEd page title.
- The hourly schedule becomes active only after merge to `main`; it is not yet active.

## Important unresolved status conflicts

- Historical handover and project-log documents contain earlier deployment checkpoints and may be stale.
- Current production migration history is more advanced than the original shared-brain checkpoint.
- Current Cloudflare deployment commit and live browser-level student/admin flows still require independent verification.
- Active Edge Function status does not prove the related feature works end-to-end.

## Required next verification

1. Reconcile live migrations against the canonical migration files and deployment bundle.
2. Inspect the complete body and authorization of every authenticated SECURITY DEFINER function.
3. Review and decide whether leaked-password protection can be enabled without disrupting intended user flows.
4. Inspect Auth, Edge Function and Postgres logs by request ID/time window; distinguish expected test events from real errors.
5. Verify Cloudflare production deployment version and staging/production workflow results.
6. Run synthetic student and admin end-to-end tests using test identities only.
7. Add browser-side runtime error monitoring and Supabase/Cloudflare operational checks.
8. Enable main-branch protection and required CI checks after owner approval.

## Access and integration status

- Current ChatGPT account: GitHub, Supabase and Cloudflare read access verified for the connected project.
- Friend's ChatGPT Go account: independent access and integration authorisation not yet verified.
- Each account must connect its own authorised integrations; shared project files do not transfer credentials.

## Launch decision

**This checkpoint is not a go-live approval.** Student publication requires a fresh, successful production and staging audit plus live student/admin smoke tests.
