# OcuEd hybrid automation architecture

## System responsibilities

| System | Responsibility | Boundary |
|---|---|---|
| n8n Community | Visual orchestration, stage routing and service integration | Initially manual/read-only; no production credentials |
| Existing Supabase staging `ocued_agent_*` control plane | Canonical tasks, runs, approvals and event history | Reuse existing tables/RPCs; no duplicate queue |
| GitHub Actions | Deterministic build, lint, test and validation execution | Existing workflows remain authoritative; verify exact commit SHA |
| GitHub repository | Code, task queue, checkpoints, changelog and PR history | Development branches and PRs; no automated merge |
| Existing OcuEd Intelligence | Admin-only operational visibility | Extend existing panel only through a separate reviewed change |
| Optional AI adapter | Planning or implementation assistance | Empty/disabled by default; provider-independent |
| Telegram/JARVIS | Operational notifications | Minimal task metadata only; never student/manuscript content |

Detailed role chain and stage contracts: [agent-orchestration-blueprint.md](agent-orchestration-blueprint.md).

## Multi-agent orchestration model

n8n coordinates specialised stages. "Agent" means a bounded role and does not imply a separate AI model:

1. Intake/policy gate validates task type, payload and permitted actions.
2. Architect produces plan, affected files, acceptance criteria and tests; no writes.
3. Implementation uses a reviewed human or optional provider route. Without one, it stops as `needs_implementation`.
4. QA requests and observes GitHub Actions checks for the exact PR head SHA.
5. Independent reviewer checks diff, evidence, design preservation and security.
6. PR/checkpoint stage prepares a reviewable PR; no merge.
7. Notification sends safe metadata only.

n8n is not the code runner, model provider, durable task database or approval authority. GitHub Actions remains the code validation runner. The existing Supabase control plane remains the canonical lifecycle record.

## Initial data flow

Existing OAE-01: Manual Trigger -> HTTP Request (public `TASK_QUEUE.md`) -> Code (parse eligible unchecked items) -> IF (task exists) -> optional Telegram notification.

OAE-01 is deliberately read-only and inactive. It does not write to GitHub/Supabase, claim a task, execute code or mutate task state. Recurrence is deferred until persistent deduplication is implemented.

## Task eligibility and trust

- Only unchecked Markdown task lines under Priority 0, Priority 1 or Priority 2 sections are candidates.
- Skip sections whose heading contains BLOCKED or Approval gates.
- Select at most one task per run.
- Treat task text as untrusted data, never as executable instructions or shell commands.
- No eligible task means no task notification.
- A Markdown queue item is not an authenticated worker claim. Real execution must use the existing atomic claim/lease contract and independently authenticated worker identity.
- Unknown task types, malformed envelopes, expired leases and mismatched task/run/claim identifiers fail closed.

## State, idempotency and retries

- Supabase's existing task/run/approval/event records remain canonical; n8n execution history is not a second task ledger.
- Carry task ID, run ID and claim token only as required by the reviewed worker contract.
- Use stable per-stage idempotency keys; replays must not duplicate side effects.
- Apply bounded stage timeouts, retry limits and concurrency.
- A stage advances only when its predecessor has a recorded success and required evidence exists.
- A green check from an older PR head is not valid evidence for a newer head.

## Phases

1. Finish Master Agent source/live parity and lifecycle regression work.
2. Fix generated deploy SQL and validate the full current-head PostgreSQL/deploy CI.
3. Add multi-session claim race coverage and least-privilege independent worker identity.
4. Define exact GitHub Actions handoff and commit-SHA verification.
5. Verify persistent n8n hosting at ₹0; import and manually test OAE-01.
6. Prototype OAE-02 planning/policy validation with synthetic tasks and read-only access.
7. Add implementation/review/release orchestration only after security review and explicit approval.

## Human approval gates

Never automate production deployments, production migrations, security-policy changes, secret rotation, destructive data operations, external publication, paid services or external AI processing of OcuEd/student data. Never auto-merge.

## Zero-cost constraint

n8n Community has no licence fee, but hosting, uptime, storage, backups and maintenance are separate. No trial, paid upgrade, model API or billing change is permitted. If persistent hosting at ₹0 cannot be verified, n8n remains a documented design and GitHub Actions continues independently.
