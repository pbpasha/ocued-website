# OcuEd multi-agent orchestration blueprint

**Status:** design only; not deployed, imported or activated.  
**Target:** extend the existing OcuEd automation system without replacing its control plane or adding a second dashboard.

## 1. Architecture decision

n8n is the visual workflow orchestrator. It coordinates bounded stages, passes minimal task metadata, records workflow outcomes through approved existing interfaces and waits for validation gates.

It is not itself an AI model, a secure code runner, a durable task database or a substitute for GitHub Actions.

| Component | Single responsibility |
|---|---|
| Existing Supabase `ocued_agent_*` control plane | Canonical task, run, approval and event state |
| n8n Community | Visual orchestration, routing, stage sequencing and notifications |
| GitHub repository | Source code, project state, task queue, checkpoints and pull requests |
| GitHub Actions | Deterministic build, lint, test and security validation |
| Existing OcuEd Intelligence | Admin-only visibility; extend the existing panel, never create a duplicate |
| Optional AI adapter | Planning or code suggestions only when explicitly configured; disabled by default |
| Telegram/JARVIS | Minimal operational notifications only |

No second task queue, run ledger, approval table, event log, admin dashboard or provider registry may be created.

## 2. Proposed agent chain

Each agent is a bounded role/stage, not necessarily a separate AI model. A stage may use deterministic code, a human, or an optional provider adapter.

1. **Intake and policy gate** — read the existing task record; validate task type, payload size, allowed actions, priority and approval requirements. Reject unknown task types.
2. **Architect** — produce a concise implementation plan, affected-file list, acceptance criteria, risk classification and test plan. No repository writes.
3. **Implementation** — prepare changes only through an approved development-branch mechanism. Without an explicitly configured model or human implementation step, this stage must stop as `needs_implementation`; n8n must not pretend to generate code.
4. **QA** — request the existing GitHub Actions validation workflow and collect its result. Do not interpret an uncompleted or missing check as a pass.
5. **Independent reviewer** — inspect the diff, test evidence, design preservation, security boundaries and task acceptance criteria. A reviewer must not approve its own implementation.
6. **PR and checkpoint** — create/update a pull request and update project checkpoint/queue only through the approved repository workflow. Never merge automatically.
7. **Notification** — send only task title, status, PR/check URL and safe error category. No student identifiers, thesis content, private attachments or credentials.

## 3. Workflow boundaries

### OAE-01 — read-only task dispatcher (existing template)
Manual-only queue snapshot. It reads public `TASK_QUEUE.md`, selects one eligible item and can notify the owner. It does not claim or execute a task.

### OAE-02 — task planning and policy validation (design)
Trigger only from a trusted, authenticated task event or manual owner action. Read the existing task record; validate it against the existing task-type allowlist. Produce a plan artifact on a development branch or as a PR comment only after a secure GitHub write mechanism is reviewed. Until then, keep the output as a local n8n execution result and do not write.

### OAE-03 — implementation handoff (blocked)
Requires an independently authenticated worker identity, bounded repository write permissions, a reviewed model/human implementation provider and strict file/action allowlists. No service-role key, administrator session, unrestricted GitHub token or arbitrary shell command may be used. This workflow remains disabled until those prerequisites exist.

### OAE-04 — CI and review coordinator (design)
Request or observe existing GitHub Actions checks, verify they correspond to the exact PR head SHA, collect all required check conclusions, and route failures back for bounded correction. A green result for an old commit is not evidence for a newer commit.

### OAE-05 — approval and release gate (design)
Display proposed changes and evidence for human review. Production deploys, migrations, RLS/grant/Auth changes, destructive operations, secret changes, external publication and paid services always require explicit owner approval. No auto-merge.

## 4. State and idempotency

- Supabase's existing task/run/approval/event records remain canonical; n8n execution history is operational trace, not a second source of task truth.
- Every stage must carry the existing task ID, run ID and claim token where the approved worker contract requires them. Never invent identifiers or bypass the claim/lease RPC.
- Use a stable idempotency key per task-stage-attempt. Replays must not create duplicate PRs, comments, notifications or task runs.
- A stage may advance only after its predecessor has a recorded successful outcome and its required evidence is available.
- Use bounded retries, per-stage timeouts and a global concurrency cap. A retry must not repeat a non-idempotent side effect blindly.
- Unknown, malformed, expired or mismatched task/run/claim envelopes fail closed.
- The current live runtime gate is disabled with kill switch engaged. This design does not authorize changing it.

## 5. Zero-cost and provider policy

- n8n Community software has no licence fee; hosting, uptime, storage, backups and maintenance are separate costs.
- Do not deploy to a trial or assume a sleeping free tier is reliable. Hosting remains blocked until persistent operation and ongoing cost of ₹0 are verified.
- No AI provider, model API, subscription or paid feature is enabled by default.
- n8n can coordinate deterministic stages without an LLM. It cannot independently perform open-ended brainstorming, copywriting or code generation without a model or human input.
- If no free and authorised model route is available, use human/ChatGPT-assisted implementation and let GitHub Actions validate it. Do not silently incur API charges.
- Never send student data, thesis/manuscript content, private attachments or clinical information to an external model or Telegram.

## 6. Implementation sequence

1. Finish source/live parity and lifecycle regression work in the existing Master Agent PR chain.
2. Fix and validate the generated deploy SQL failure before consolidating worker changes.
3. Add a true multi-session claim race test and verify all CI on the final current head.
4. Design and test a least-privilege worker identity that is not an administrator and does not expose Supabase service-role credentials.
5. Add a deterministic GitHub Actions handoff contract with exact commit/PR SHA verification.
6. Import and manually test OAE-01 only after a verified zero-cost n8n host is available.
7. Prototype OAE-02 using synthetic tasks and read-only access.
8. Enable implementation, correction and approval workflows only after security review and explicit owner approval.

## 7. Rollback

Disable the relevant n8n workflow and revoke its narrowly scoped credentials. GitHub Actions, the website and the existing Supabase control plane must continue independently. Removing n8n must not require a website or database migration.
