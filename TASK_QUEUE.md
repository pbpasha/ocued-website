# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [ ] Review the staging `ocued_agent_*` RLS policies, grants, constraints and RPC surface against the migration source and live catalog. Confirm admin-only access and append-only event behavior.
- [x] Staging has atomic ocued_agent_claim_next, ocued_agent_heartbeat and ocued_agent_finish RPCs with idempotent claims, bounded retries, lease recovery and event history (live-verified 2026-12-16); full source-to-live and negative authorization audit remains open.
- [ ] Define a strict task allowlist. Initial worker may run repository tests, static checks, documentation updates and non-production health checks only.
- [ ] Add a kill switch and concurrency limit. Default worker state remains disabled until a reviewed deployment and explicit enablement.
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [ ] Connect the existing Intelligence panel to truthful worker/task health, last heartbeat, last successful run, queued/blocked counts and recent safe operational events.
- [ ] Add tests for unauthorized access, replay/idempotency, duplicate claims, stale-run recovery, retry caps, approval enforcement, kill switch and data minimization.

## Priority 1 — dependable development workflow

- [ ] Add a single documented development workflow: task intake → scope/allowlist check → implementation → tests → checkpoint → PR.
- [x] Add a provider-free CI workflow for stable application suites on pull requests, main pushes, manual dispatch and daily schedule; it has no deploy job and no secrets.
- [ ] Add the independent staging task-queue worker after the existing RPCs pass full audit and a secure least-privilege worker credential path/runtime is available.
- [ ] Add a concise machine-readable task/result format with schema versioning and payload size limits.
- [ ] Add a recovery guide for a new ChatGPT conversation: read `PROJECT_STATE.md`, then `TASK_QUEUE.md`, then inspect the active PR.
- [ ] Ensure each completed batch updates `PROJECT_STATE.md`, `TASK_QUEUE.md` and `CHANGELOG.md`.

## Priority 2 — future integrations

- [ ] Configure the optional Telegram bridge from PR #95 with repository Actions secrets; its PR/CI notification workflow is implemented and CI passed, but delivery was skipped because secrets are not configured. Extend to task-level completed/blocked events only after the worker exists; never include student/manuscript data.
- [ ] Optional provider adapter for model-assisted drafting/coding, disabled by default and never required for deterministic tasks.
- [ ] Admin-only task creation and approval UI in the existing Intelligence panel; no duplicate dashboard.
- [ ] Read-only GitHub PR/CI status in the admin panel.

## Manual Thesis Production + Statistical Analysis (master blueprint)

Status per item: `docs/BLUEPRINT_STATUS.md`; full report: `IMPLEMENTATION_REPORT.md`. Work branch: `work/blueprint-implementation`.

- [x] FOT caption double-numbering; RLS CI for migration 023; Word export formatting, style order and table grid.
- [x] Migration 027: references with verification, chapter archiving, append-only QC reviews (staging applied and live-tested).
- [x] Citations, Vancouver numbering, bibliography, figure placeholders, ORIE local quality checks and approval gate.
- [x] Send approved Statistical Analysis tables/results into a Manual Thesis chapter (exact values, provenance kept).
- [x] FOT direct editing, undo/redo, version comparison, autosave, conflict protection (`assets/js/manual-thesis-fot-editor.js`).
- [ ] Statistics: .xlsx upload, McNemar, Spearman, ANOVA, Kruskal–Wallis, kappa, ICC, ROC, method recommendation, downloadable report.
- [ ] Cross-check thesis numbers against approved statistics outputs.

### BLOCKED — needs the owner
- [x] Production: migrations 021, 022, 027 and the 023 privilege fix applied 2026-12-16 on the owner's instruction; verified against staging.
- Merge `work/blueprint-implementation` to `main` (this deploys the website), then production smoke tests.
- Design directive: whether to keep the second "Manual Thesis Production" sidebar link under Thesis Production Studio (opens the older editor).
- Zero cost: external plagiarism comparison (no free licensed database); Supabase leaked-password protection (paid plan).

## Approval gates — never automate around these

- Production deployments or merges to production.
- Production database migrations, grants, RLS, Auth or security-policy changes.
- Secret or credential creation, rotation or disclosure.
- Destructive data operations or student/manuscript data export.
- Publishing student work or academic content externally.
- Paid services, API usage, subscriptions, billing changes or new paid infrastructure.
- Enabling a model provider or sending OcuEd/student data to an external model.

## Blocked pending evidence

- The active GitHub Actions runner executes tests only; staging claim/heartbeat/finish RPCs now exist, but there is no independent queue poller/execution worker or authorised worker credential path. AI code generation is currently performed by the hourly ChatGPT development automation; no separate free model endpoint is configured.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.


## Verified implementation update — 2026-12-16

- Live staging catalog confirms `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` exist. Their function bodies require `auth.uid()` and `is_ocued_admin()`; `anon` has no EXECUTE privilege and `authenticated` does. Runtime config is `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- PR #95 adds an optional GitHub Actions Telegram bridge for PR/CI events. The workflow itself passed, but delivery is not enabled until `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID` are added as repository Actions secrets.
- The hourly ChatGPT automation has been retargeted to the OcuEd Autonomous Development Engine and remains enabled. It must not claim that the independent worker or Telegram delivery is live until verified.
