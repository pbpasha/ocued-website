# OcuEd hybrid automation (n8n + GitHub Actions)

Status: Phase 1 design and import template. No n8n instance is deployed or activated.

## Purpose

Use n8n as the visual orchestrator for bounded multi-agent workflows while retaining GitHub Actions as the provider-free execution and validation layer.

- GitHub remains the source of truth for code, tasks, checkpoints and pull requests.
- Existing Supabase staging `ocued_agent_*` tables and RPCs remain the durable task/control plane. Do not create duplicate task tables, run ledgers, approval tables or event logs.
- Existing GitHub Actions workflows remain responsible for deterministic build/test validation.
- Existing OcuEd Intelligence remains the admin-only visibility surface. Do not create a second dashboard.
- Telegram/JARVIS is a notification channel only; never send student identifiers, thesis text, private attachments, credentials or secrets.
- No model provider is configured by default. AI remains optional and provider-independent.

## Multi-agent design

See [agent-orchestration-blueprint.md](agent-orchestration-blueprint.md) for the stage-by-stage design.

The proposed chain is: Intake/policy gate -> Architect -> Implementation handoff -> QA -> Independent reviewer -> PR/checkpoint -> Notification.

An "agent" is a bounded role, not necessarily a separate AI model. n8n coordinates stages; it is not itself an LLM or secure code runner. Open-ended planning/copywriting/code generation requires an authorised model or human input. If neither is available at ₹0, implementation must stop for human assistance rather than silently use a paid API.

## Zero-cost rule

n8n Community Edition has no licence fee, but hosting, uptime, storage, backups and maintenance are separate concerns. Do not deploy to a free trial that later bills, enable billing, upgrade a plan, or assume a free host is persistent. Hosting selection is BLOCKED until a continuously available option is verified to cost ₹0.

The workflow export in `workflows/OAE-01-task-queue-dispatcher.json` is an inactive import template. It is not proof that an n8n instance exists or that Telegram credentials have been configured.

## Master Agent lifecycle audit

See [../../docs/MASTER_AGENT_LIFECYCLE_AUDIT.md](../../docs/MASTER_AGENT_LIFECYCLE_AUDIT.md) for the read-only staging audit of the existing `ocued_agent_*` control plane, verified runtime-off state, security boundaries and prerequisites for a real worker. The existing Supabase tables and RPCs are the only task control plane; this project adds no duplicate queue. No database changes were made by the audit.

## GitHub Actions companion

`.github/workflows/ocued-task-queue-companion.yml` adds a read-only queue snapshot job. It runs when `TASK_QUEUE.md` changes on `main`, or by manual dispatch. It writes the eligible Priority 0–2 task count and next task to the GitHub Actions run summary. It has `contents: read` permission, sends no Telegram messages, and does not claim or execute tasks. This deliberately avoids duplicate notifications until durable deduplication is available.

## Current workflow: OAE-01

OAE-01 is a manual-only, read-only task dispatcher:

1. Reads public `TASK_QUEUE.md`.
2. Selects at most one unchecked Priority 0–2 item, excluding blocked/approval sections.
3. Optionally formats a minimal notification for the owner.
4. Does not claim, edit, execute, commit, merge or deploy tasks.

Do not activate recurrence until persistent deduplication and safe task-state semantics exist. Do not configure credentials until a zero-cost host is verified and manual testing is approved.

## OAE-02 — manual GitHub OIDC worker wake-up

`workflows/OAE-02-github-safe-task-handoff.json` is an inactive import template. It uses a Manual Trigger and sends the fixed `ocued-agent-task` repository-dispatch event. It sends only a non-sensitive `source: n8n` marker; the GitHub Actions worker ignores caller-supplied task commands and claims the next eligible task from the existing Supabase control plane.

After the OIDC worker PR #114 is reviewed, merged and deployed, and a verified zero-cost persistent n8n host exists, an owner may configure a narrowly scoped GitHub App credential in n8n's credential manager with permission to dispatch this repository event. Do not use a broad personal access token. Keep the workflow inactive until manually tested. It only wakes the worker; it does not create tasks, bypass the Supabase kill switch, or finish task records itself.

## Future workflow stages

- **OAE-03:** Planning and policy validation using synthetic tasks and read-only repository access.
- **OAE-03:** Implementation handoff; BLOCKED until independent worker identity, bounded GitHub permissions and a reviewed human/optional model route exist.
- **OAE-04:** CI and review coordinator; must verify results against the exact PR head SHA.
- **OAE-05:** Human approval and release gate; no auto-merge or automatic production release.

## Security and approval

- Never put tokens or keys in workflow JSON, source code, task text, logs or Telegram messages.
- Do not use Supabase service-role credentials or an administrator session as unattended worker identity.
- Treat task text and model output as untrusted data.
- Never execute arbitrary shell commands or accept arbitrary command fields.
- Production deployments, migrations, RLS/grant/Auth changes, secret rotation, destructive operations, external publication, paid services and external AI processing of student/manuscript data require explicit owner approval.
- The Master Agent runtime remains disabled with kill switch engaged. This documentation does not authorize enabling it.

See [security.md](security.md) for operational controls.

## Rollback

Disable the relevant n8n workflow and revoke its narrowly scoped credentials. Existing GitHub Actions and OcuEd website workflows continue independently. Removing n8n must not require a website or database migration.
