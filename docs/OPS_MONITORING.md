# OcuEd Operations Monitoring — Phase 1

**Status:** Proposed in pull request; not active until merged into the default branch.  
**Budget target:** ₹0 additional spend.

## Phase 1 scope

The GitHub Actions workflow `.github/workflows/ocued-health-monitor.yml` performs an hourly production homepage check:

- Requests the public Cloudflare Workers production URL.
- Requires HTTP 200.
- Confirms the returned document contains the expected OcuEd page title.
- On failure, opens one GitHub issue or adds a comment to the existing open incident.
- On recovery, comments and closes the incident.
- Supports manual execution with `workflow_dispatch`.

The workflow has read-only website access. Its only write permission is GitHub issue creation/comment/closure for incident tracking. It does not access student data, call privileged database functions, change Cloudflare settings, or deploy code.

Because this repository is public, standard GitHub-hosted Actions runners are eligible for free usage. Monitor Actions usage if the repository's visibility or GitHub billing arrangement changes.

## What Phase 1 does not monitor

This first heartbeat does **not** prove that login, student submissions, admin workflows, database queries, Edge Functions, or browser-side JavaScript are working. A page can return HTTP 200 while an internal feature is broken.

It also does not yet query Supabase health from the scheduled workflow. Supabase Auth health checks require a project API key. Do not place a secret/service-role key in the workflow. A future enhancement can use a dedicated GitHub Actions repository variable containing only the public publishable/legacy anon key, or a narrowly scoped signed health endpoint, after explicit owner review.

## Read-only live inspection snapshot — 2026-12-15

- Supabase Production project reported `ACTIVE_HEALTHY`.
- Production migration history returned 19 entries, including core, ORIE, scheduler, thesis-selection handoff, and university-guidelines migrations. The exact environment history should be reconciled with the repository's migration files before any future migration is applied.
- Four Supabase Edge Functions were reported active: `thesis-ai-draft`, `orie-conference-scheduler`, `orie-literature`, and `orie-conference-scan`. The scheduler reports platform JWT verification disabled; its database scheduler-claim RPC validates a time-bounded HMAC signature against a secret held in Supabase Vault. This design needs periodic code review and secret-rotation controls.
- Supabase advisors reported warning-level findings, including seven anonymous-executable SECURITY DEFINER functions and 44 authenticated-executable SECURITY DEFINER functions. Read-only inspection confirmed that two public quiz RPCs serve released quiz content/answer feedback, while the five scheduler RPCs require a valid HMAC signature and a short timestamp window. These linter findings are not, by themselves, proof of a data exposure. The remaining authenticated functions still require a systematic authorization review.
- Additional advisor findings include leaked-password protection disabled, RLS policy initialization-plan warnings, multiple permissive policy warnings, unindexed foreign keys, and unused indexes. No security or database setting was changed during this inspection.
- The last 24-hour log summary contained Auth warnings such as invalid/expired refresh tokens, expired email links, unconfirmed email attempts, and rate limiting. Some events showed a local development referer. These entries need correlation with expected testing before being classified as incidents; they are not proof of compromise.
- The GitHub `main` branch currently reports branch protection disabled and no required status checks. Enabling protection and requiring successful CI before merge is recommended, but requires owner approval.
- The shared-brain PR's ORIE regression workflows completed successfully for the documentation branch. This is CI evidence for that PR, not a production runtime test.

## Planned phases

### Phase 2 — Application and backend health
- Browser smoke tests for signed-out landing page and authentication entry points.
- Synthetic student/admin workflow tests using dedicated test identities and non-production data only.
- Supabase function failure-rate and database error monitoring.
- Cloudflare Worker error/latency monitoring.
- Redacted incident summaries; never send student/patient data to an AI service.

### Phase 3 — AI-assisted diagnosis
- Optional OpenAI API integration, only after the owner chooses a budget and creates a dedicated API project/key.
- AI receives redacted diagnostics and repository context, not raw student/patient records.
- AI may explain errors and prepare a proposed fix/PR; it cannot directly deploy production changes.

### Phase 4 — Controlled remediation
- Automated tests and preview/staging deployment.
- Human approval for production deployment, migrations, RLS/grants, secrets, billing, and destructive actions.
- Audit log of every action and rollback path.

## Activation

The hourly monitor becomes active only after this workflow is merged into `main`. No merge or production deployment is performed by this PR.
