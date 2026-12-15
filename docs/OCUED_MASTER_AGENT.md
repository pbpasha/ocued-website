# OcuEd Master Agent — extension of OcuEd Intelligence

Status: Architecture approved; implementation must extend the existing OcuEd Intelligence work.
Date: 2026-12-15

## Non-duplication decision

OcuEd already has an admin-only **OcuEd Intelligence** panel embedded in the existing Admin Dashboard and an open implementation in PR #38 (`work/ocued-intelligence-zero-cost`). Extend that panel and gateway. Do not create:
- a second Admin Command Centre or a second admin sidebar destination;
- a second login, role system, project tracker, notification system, or audit log;
- a replacement ORIE research engine;
- a second Thesis Production AI engine.

The existing Intelligence gateway is intentionally read-only v1. Its three allowlisted actions are `dashboard_summary`, `conference_scan_status`, and `publication_pipeline_status`. Preserve these contracts and security properties.

## Existing components to reuse

| Existing component | Reuse |
|---|---|
| Admin Dashboard / OcuEd Intelligence panel in `index.html` | The single user-facing Master supervision area |
| `assets/js/intelligence.js` | Extend the existing panel client; do not create another dashboard client |
| `supabase/functions/ocued-intelligence` | Keep as the read-only status gateway; add only narrowly scoped status reads after review |
| Existing Supabase Auth + `is_ocued_admin()` + RLS | Authoritative administrator authorization |
| Existing GitHub repository and CI | Branches, commits, PRs, test results and deployment checks |
| Existing audit/event patterns | Record agent activity and approval decisions without duplicating logs |
| `docs/AI_ENGINE.md` and provider-neutral architecture | Preserve provider independence for Thesis Production |

The Thesis Production AI provider registry remains empty and AI drafting remains disabled unless separately approved. The Master Agent is a distinct technical-operations capability; it must not silently enable or reuse thesis-drafting permissions.

## Intended role

The OcuEd Master Agent is a private, persistent technical director that:
1. reads the approved roadmap and current repository state;
2. identifies incomplete work and technical failures;
3. proposes and executes allowlisted development tasks;
4. creates isolated Git branches and pull requests;
5. runs tests and reviews CI results;
6. checks staging deployment and operational health;
7. records durable progress and resumes unfinished work;
8. reports completed work, blockers, failures and approvals required.

It must not claim a task is complete until the relevant test/deployment evidence exists. It must never fabricate references, clinical facts, test results, deployment status or monitoring data.

## Recommended runtime

Use the OpenAI **Agents API** as the managed long-running agent runtime, with persistent sessions and scheduled automations where appropriate. Use the OpenAI API key only from server-side infrastructure. The application owns the tool permissions, audit trail, approvals and task state.

Official references:
- Agents API overview: https://developers.openai.com/api/docs/guides/agents-api/overview
- Sessions: https://developers.openai.com/api/docs/guides/agents-api/sessions
- Scheduled automations: https://developers.openai.com/api/docs/guides/agents-api/sessions/automations
- Function calling: https://developers.openai.com/api/docs/guides/function-calling
- Webhooks: https://developers.openai.com/api/docs/guides/webhooks

Do not assume the user's ChatGPT subscription includes API usage. API billing is separate and must be budgeted.

## Logical architecture

- **Existing OcuEd Intelligence UI:** one admin-only place for agent status, work queue, activity, reports, errors and approvals.
- **Master orchestration runtime:** durable agent session(s), roadmap context, bounded execution loops and scheduled follow-ups.
- **OcuEd control plane:** server-side allowlisted tools for reading project health, creating tasks, recording events, and requesting approvals.
- **Execution adapters:** GitHub branch/PR operations first; staging checks next; Cloudflare/Supabase operations only through narrowly scoped adapters.
- **Persistent state:** OcuEd-owned task/run/event/approval records with RLS and immutable audit history. Reuse existing tables where suitable; do not add tables until schema inventory confirms no equivalent exists.
- **Notifications:** extend existing notification channels where configured; avoid a parallel notification subsystem.

## Permissions and release gates

### Allowed without production approval
- Read repository metadata, CI status, staging health and aggregate operational status.
- Inspect logs that have been explicitly sanitized for secrets and personal data.
- Create a task, propose a change, create a feature branch, commit code to that branch and open/update a PR.
- Run tests and report results.
- Deploy to an isolated staging environment only after staging credentials and guardrails are verified.

### Always require explicit owner approval
- Merge to the production branch.
- Deploy to production or change production routing.
- Run database migrations against production.
- Modify RLS, grants, authentication, secrets, or security policy.
- Delete or bulk-modify data, change billing, or incur spend beyond the configured budget.
- Enable an AI provider for Thesis Production or send student/manuscript data to an external provider.

The model must never receive service-role keys, raw API secrets, passwords, or unrestricted SQL access. Keep secrets in the hosting provider's secret store. Use narrowly scoped GitHub and Cloudflare credentials, separate staging from production, and log every privileged action.

## API key and cost controls

- The OpenAI API key is not committed to Git, browser JavaScript, HTML, logs or this document.
- Store it as a server-side secret (for example, a Supabase Edge Function secret) only after the owner creates an API project/key and confirms the budget.
- Apply per-run token limits, task limits, timeouts, retry ceilings, daily/monthly budget alerts and a kill switch.
- Routine checks should use deterministic health checks before invoking a model. Call the model only when analysis or a decision is needed.
- No paid API calls occur until the key is configured and the owner explicitly enables the agent.

## Phased implementation

### Phase 0 — inventory and reuse (current)
- [x] Locate existing OcuEd Intelligence panel and read-only gateway in PR #38.
- [x] Confirm the existing Admin Dashboard is the single intended UI location.
- [x] Confirm the thesis AI provider remains disabled and provider-independent.
- [x] Inventory existing public tables in both OcuEd-Staging (50 tables) and OcuEd-Production (49 tables). No dedicated Master Agent task, run, event, approval, notification or automation table exists. Existing `ocued_audit_log` is present in both projects; `orie_scheduler_ticks` is ORIE-specific and must not be repurposed as the Master scheduler.

### Phase 1 — secure control-plane foundation
- [x] Define task, run, event and approval contracts; add a dedicated control-plane migration. Existing `ocued_audit_log` is retained for its current application audit purpose because it stores full old/new row JSON and is not suitable as a generic agent event stream.
- [x] Add RLS policies and least-privilege grants: admin-only task/run/approval reads and writes; event records are append-only; anon has no access; authenticated users cannot delete.
- [x] Add a staging SQL regression test for RLS and table privileges.
- [x] Apply and verify the migration on staging; add the `master_agent_status` read-only action to the existing Intelligence gateway.
- [x] Add an explicit disabled runtime state and owner-visible setup checklist in the existing Intelligence panel.
- [x] Keep all model execution disabled; no API key, runtime, scheduler, or external action is enabled.

### Phase 2 — OpenAI runtime connection
- [ ] Create an OpenAI API project and a restricted API key with only required Agents API/Responses permissions.
- [ ] Store the key server-side; never paste it into chat or commit it.
- [ ] Create the persistent Master Agent session and controlled tool definitions.
- [ ] Verify webhook signatures and deduplicate webhook deliveries.
- [ ] Add budget limits, kill switch, retries and failure reporting.

### Phase 3 — supervised development
- [ ] Enable read-only repository and CI inspection.
- [ ] Enable isolated branch/PR creation through a least-privilege GitHub integration.
- [ ] Require CI pass and review before any merge.
- [ ] Enable staging-only deployment checks after separate staging credentials are verified.
- [ ] Keep production operations approval-gated.

### Phase 4 — scheduled supervision and reporting
- [ ] Schedule bounded roadmap/health checks in the selected timezone.
- [ ] Resume unfinished tasks from persisted task state, not from an assumed conversation memory.
- [ ] Report daily progress and alert on critical failures.
- [ ] Add monitoring for missed schedules, stale tasks, failed runs and exhausted budgets.

## Acceptance criteria

The system is not considered operational until:
1. an administrator can see the Master Agent's configured/disabled state in the existing Intelligence panel;
2. a scheduled run is recorded and can be resumed after a new session;
3. the agent can inspect the repository and CI without production secrets;
4. a code change is isolated to a branch and PR;
5. tests and deployment evidence are attached to the task record;
6. approval gates cannot be bypassed by a model-generated tool call;
7. a kill switch stops new runs and external actions;
8. the owner receives an accurate report of success, failure or blocker;
9. student data and thesis manuscript contents are not exposed to the technical agent by default.

## Schema inventory (2026-12-15)

The connected staging and production projects were inspected read-only. Both contain `ocued_audit_log` and `orie_scheduler_ticks`; neither contains a dedicated Master Agent task/run/event/approval/notification/automation table. Do not reuse ORIE's scheduler tick table for a different workload. Before adding new tables, inspect the audit-log policies/trigger semantics and decide whether agent events can be represented safely there; add only the minimal task/run/approval state that cannot be represented by existing structures. No database schema was changed during the initial inventory. The Phase 1 migration is committed in the feature branch and applied to OcuEd-Staging only; production remains untouched.

## Current limitation

PR #38 supplies a read-only operational dashboard and gateway; it is not yet a connected ChatGPT/OpenAI Master Agent. The OpenAI runtime, persistent agent sessions, execution tools, scheduler/webhooks, and API key configuration are not implemented by that read-only gateway. Do not describe OcuEd as autonomously managed until the acceptance criteria above are verified.


### Phase 1 implementation note (2026-12-15)

The staging control-plane schema is applied and its RLS/privilege regression SQL check passed. The existing gateway now has a read-only `master_agent_status` action, and the existing dashboard panel shows the disabled runtime state, task/run/pending-approval counts, pending approval action types, and setup checklist. This is status visibility only: no OpenAI request, agent run, webhook, scheduler, or write action is enabled. CI is still required before treating the branch as verified.


### Staging deployment verification (2026-12-15)

- The complete static site from the Phase 1 branch was deployed to the dedicated Cloudflare Worker `ocued-staging` only; the production Worker was not changed.
- Staging Worker deployment version: `474ff59c-c70e-40c4-b9c9-4a462a27c71d` (100% traffic on staging Worker).
- Preview URL: https://474ff59c-ocued-staging.eeyeboizz.workers.dev
- The staging hostname is configured in `index.html` to use the isolated OcuEd-Staging Supabase project.
- The updated `ocued-intelligence` Edge Function is active on staging with JWT verification enabled.
- Remaining manual verification: sign in with an authorized OcuEd administrator account on the preview URL and use **Refresh Intelligence** to confirm all four status panels load. No production action is part of this test.
