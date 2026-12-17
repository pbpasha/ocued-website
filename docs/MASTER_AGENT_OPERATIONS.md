# OcuEd Master Agent — operating model

## Purpose

Make OcuEd development and operations resilient to long or interrupted ChatGPT conversations. The project repository and durable task records—not the chat transcript—must preserve the current plan, work queue, decisions and evidence.

The first deterministic GitHub Actions runner is active. It executes a validated set of provider-free application tests and reports results even when ChatGPT is closed. It is not the Supabase task-queue processor and does not autonomously write code.

## Components

| Component | Responsibility | Current status |
|---|---|---|
| ChatGPT | Planning, code assistance, review, human approval | Available as an interactive assistant; not a background worker |
| GitHub repository | Source of truth for code, plans, checkpoints, tests and PRs | Active |
| Supabase staging control plane | Durable task, run, event and approval records | Existing `ocued_agent_*` tables and claim/heartbeat/finish RPCs; runtime disabled |
| OcuEd Intelligence panel | Existing admin-only operational interface | Read-only status panel exists in the staged Master Agent work |
| GitHub Actions safe runner | Executes provider-free regression suites on PRs, main pushes and daily schedule | Active; successful PR run #4. Read-only repository scope, no Supabase credentials, no production access. |
| Supabase task worker | Claims and completes `ocued_agent_tasks` with leases and events | Independent worker not implemented; atomic claim/heartbeat/finish RPCs exist; secure independent credential path unproven |
| Model provider | Optional reasoning/code generation | None installed by default; disabled |
| Production environment | Live student/admin service | Protected; no autonomous writes |

## Task lifecycle

A task must have a stable ID and idempotency key. The existing `ocued_agent_claim_next` RPC provides the atomic claim entry point; `ocued_agent_heartbeat` renews a lease and `ocued_agent_finish` records the terminal/retry outcome. The independent worker must call these only with a separately authenticated least-privilege identity. Do not replace these RPCs or create parallel queue tables.

Recommended lifecycle:

- `queued`: accepted and awaiting a worker.
- `in_progress`: claimed by one worker with a lease/heartbeat.
- `completed`: all required steps and validation passed.
- `blocked`: requires owner approval, missing capability or external input.
- `failed`: retry limit reached or non-recoverable error.
- `cancelled`: owner/system cancelled the task.

Each attempt gets a run record. State transitions and meaningful actions append events. Retries must be bounded and idempotent. Stale leases must be recoverable without duplicating side effects.

## Initial worker allowlist

Permitted once the worker has been reviewed and enabled:

- Run existing repository tests and static checks.
- Read repository files and produce a bounded report.
- Update project-state/task/checkpoint documentation.
- Open or update a development-branch PR.
- Perform read-only health checks against approved public endpoints.
- Retry transient failures within a fixed cap.

Not permitted:

- Merge to `main` or deploy production.
- Execute arbitrary SQL or arbitrary shell commands from task text.
- Apply migrations or change RLS, grants, Auth or security settings.
- Read or export student identifiers, contact details, thesis content or private attachments.
- Read or print secrets, tokens or environment variables.
- Install paid services, enable paid AI, or transfer project/student data to an external model.
- Run untrusted repository code with privileged secrets.

## Approval design

An approval is a record of an explicit human decision, not a capability token by itself. The worker must independently re-check the action type, approver identity, expiry, task/run association and current kill-switch state immediately before any protected action.

The initial worker should not implement protected actions at all. Approval-gated production capabilities can be designed separately after the safe runner is proven.

## Reliability and security requirements

- Worker identity must be separate from the browser client; never expose service-role credentials to the website.
- Prefer narrow, short-lived credentials and repository-scoped permissions.
- Use an atomic database function for task claiming; enforce one active lease per task.
- Add heartbeat, lease expiry, bounded retry count, exponential backoff and idempotency.
- Validate task schema, size, type and allowlisted parameters server-side. Treat task descriptions as untrusted data, never as executable instructions.
- Log operational metadata only. Do not log prompts, student data, manuscript content, credentials or raw file contents.
- Use an independent kill switch, disabled by default.
- Ensure the worker cannot deploy production even if a task is malformed or malicious.
- Test negative authorization paths and duplicate/replay scenarios before activation.

## Zero-cost implementation strategy

1. The active GitHub Actions workflow runs provider-free regression suites on PRs, main pushes, manual dispatch and a daily UTC schedule. It has read-only repository permissions and no Supabase worker credential. Continue using GitHub Actions for deterministic CI where the current free/public-repository terms permit.
2. Use the existing Supabase staging tables as the task ledger; do not create a second database.
3. Do not use a Supabase paid branch; development must target the already existing staging project.
4. Do not assume Cloudflare Sandbox, Containers or Workflows are free or enabled. Verify product availability and account billing before selecting them.
5. Keep model-assisted work optional. The user's ChatGPT subscription does not automatically provide an API key for a website worker. No provider is installed or enabled by default.
6. If no zero-cost independent coding runtime is available, deliver deterministic automation and durable checkpoints honestly; use ChatGPT as a human-supervised code author rather than falsely claiming full autonomy.

## Current runner boundary

The active workflow does not read or mutate the Supabase task queue, does not claim tasks, does not call a model, does not edit code, and cannot deploy. This boundary is intentional. The next safe implementation stage is proving a staging-only worker identity restricted to allowlisted task types, then reviewing an isolated worker that calls the existing RPCs. Never use a service-role key or long-lived personal JWT as the worker identity. Runtime config remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`; do not activate it automatically. The full legacy aggregate test script currently has stale failures; the workflow runs the independently validated suites while those are repaired.

## Recovery after an interrupted chat

1. Open the repository and read `PROJECT_STATE.md`.
2. Read `TASK_QUEUE.md` and `CHANGELOG.md`.
3. Check open PRs and CI status live.
4. Resume the first incomplete priority item without asking the owner to restate the blueprint.
5. Update the checkpoint before ending the batch.


## Verified staging Master Agent boundary — 2026-12-16

- Existing RPCs: `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish`. Their implementations require a signed-in caller (`auth.uid()`) and `is_ocued_admin()`; anon EXECUTE is denied and authenticated EXECUTE is granted.
- Staging runtime config is `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. Keep it disabled until a reviewed worker and explicit staging enablement.
- `ocued-intelligence` v4 is a read-only caller-JWT/admin-gated status gateway, not a queue worker.
- PR #96 records a read-only source/live audit and synthetic lifecycle edge cases. Its audit documents a SECURITY DEFINER `search_path` discrepancy between migration source and live catalog; do not silently alter the live database. The multi-session simultaneous-claim race, approval enforcement and gateway data-minimization assertions remain outstanding.
- PR #94 contains the provider-free fixed-command executor, strict claim-envelope validation and 120-second child-process timeout; safe CI run #81 passed. It is stacked with PRs #89 and #91 and is not merged.
- PR #95 sends optional PR/CI Telegram notifications only. Delivery is skipped until the owner configures repository secrets `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID`. Do not create or read these secrets.
- No independent worker credential, free model endpoint or autonomous code-execution runtime is configured. The hourly ChatGPT-assisted coding workflow remains the current coding path.
