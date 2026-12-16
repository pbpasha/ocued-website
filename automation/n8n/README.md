# OcuEd hybrid automation (n8n + GitHub Actions)

Status: Phase 1 design and import template. No n8n instance is deployed or activated.

## Purpose

Use n8n as the visual orchestration layer while retaining GitHub Actions as the dependable, provider-free execution layer already present in this repository.

- GitHub remains the source of truth for code, tasks, checkpoints and pull requests.
- Existing Supabase staging `ocued_agent_*` tables remain the durable task/control plane. Do not create duplicate task tables.
- Existing GitHub Actions workflows remain responsible for validated CI.
- Telegram is a notification channel only; never send student identifiers, thesis text, private attachments, credentials or secrets.
- No model provider is configured by default.

## Zero-cost rule

n8n Community Edition has no licence fee, but its hosting, uptime, storage, backups and maintenance are separate concerns. Do not deploy to a free trial that later bills, enable billing, upgrade a plan, or assume a free host is persistent. Hosting selection is BLOCKED until a continuously available option is verified to cost ₹0.

The workflow export in `workflows/OAE-01-task-queue-dispatcher.json` is an inactive import template. It is not proof that an n8n instance exists or that Telegram credentials have been configured.

## Master Agent lifecycle audit

See `docs/MASTER_AGENT_LIFECYCLE_AUDIT.md` for the read-only staging audit of the existing `ocued_agent_*` control plane, verified runtime-off state, security boundaries and prerequisites for a real worker. The existing Supabase tables and RPCs are the only task control plane; this project adds no duplicate queue. No database changes were made by the audit.

## GitHub Actions companion

`.github/workflows/ocued-task-queue-companion.yml` adds a read-only queue snapshot job. It runs when `TASK_QUEUE.md` changes on `main`, or by manual dispatch. It writes the eligible Priority 0–2 task count and next task to the GitHub Actions run summary. It has `contents: read` permission, sends no Telegram messages, and does not claim or execute tasks. This deliberately avoids duplicate notifications until durable deduplication is available.

## Phase 1 scope

1. Prepare and review this architecture on a development branch.
2. Import OAE-01 into a verified zero-cost n8n instance when one is available.
3. Configure GitHub public-read access to `TASK_QUEUE.md` and the existing Telegram bot credential inside n8n.
4. Run manually first. Keep the n8n workflow manual-only until durable notification deduplication and a safe task-state mechanism are implemented and tested.
5. Dispatcher is read-only: it selects and reports the next eligible unchecked task. It does not claim, edit, execute, commit, merge or deploy tasks.
6. Keep GitHub Actions as the authoritative CI runner.

## OAE-01 setup after hosting is approved

- Import the JSON workflow.
- In the HTTP Request node, retain the public raw URL for `TASK_QUEUE.md`.
- In the Telegram node, select the existing bot credential using n8n's credential manager and enter the owner's chat ID.
- Test with Manual Trigger.
- Confirm the Telegram message contains only the task title and queue URL.
- Keep the workflow manual-only for Phase 1. Do not add a recurring schedule until persistent deduplication/notification state is implemented, to prevent repeated messages.
- Do not paste bot tokens, GitHub tokens, Supabase keys or service-role keys into workflow JSON, Git, chat or Code nodes.

## Not included

- AI coding or autonomous code modification.
- Supabase task claiming or task-state mutation.
- Arbitrary shell execution.
- Production access, database migrations, merges or deployments.
- A duplicate OcuEd dashboard or task queue.

## Rollback

Disable the n8n workflow. The existing GitHub Actions workflows and OcuEd website continue independently. Removing n8n must not require a website or database migration.
