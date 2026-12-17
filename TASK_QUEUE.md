## Current OADE review priorities — 2026-12-16

- [ ] **P0 — PR #114 security/integration blockers:** add the missing executor entrypoint, retarget/consolidate the stacked branch against current `main`, pin the OIDC token destination to the exact HTTPS Supabase function origin and reject redirects, implement bounded periodic heartbeats (or prove/enforce task duration below the lease), and complete PostgreSQL authorization + real multi-session claim-race tests. PR conversation contains the detailed review. Do not deploy or enable.
- [ ] **P0 — migration reconciliation:** reconcile the proposed OIDC migration with current main migration history (which already includes Manual Thesis migration 027) and the live staging function bodies/grants/search_path. Prepare a reviewed migration only; do not apply it.
- [ ] **P1 — worker validation:** add tests that execute the actual worker workflow path, including no-task, claim, heartbeat, timeout, finish failure and OIDC negative cases. The current PR #114 run #190 only proves the separate provider-free application regression job.
- [ ] **P1 — worker remains disabled:** no staging worker endpoint/secret/variable is configured by this run. Preserve staging `enabled=false`, `kill_switch=true` until owner-reviewed staging deployment and explicit enablement.

# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [ ] Review the staging `ocued_agent_*` RLS policies, grants, constraints and RPC surface against the migration source and live catalog. Confirm admin-only access and append-only event behavior.
- [x] Existing staging claim/heartbeat/finish RPC lifecycle exists; audit and harden its source/live parity, authorization, idempotency, lease recovery and retry behavior before worker activation.
- [x] A source-controlled fixed task allowlist is proposed in PR #114; validate its executable entrypoint and workflow integration before activation.
- [x] Existing staging runtime config has `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`; preserve disabled state until reviewed deployment and explicit staging enablement.
- [ ] Consolidate the provider-free fixed-command executor from PRs #94/#112/#114 against current main; keep all model providers absent/disabled.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [ ] Connect the existing Intelligence panel to truthful worker/task health, last heartbeat, last successful run, queued/blocked counts and recent safe operational events.
- [ ] Add tests for unauthorized access, replay/idempotency, duplicate claims, stale-run recovery, retry caps, approval enforcement, kill switch and data minimization.

## Priority 1 — dependable development workflow

- [ ] Add a single documented development workflow: task intake → scope/allowlist check → implementation → tests → checkpoint → PR.
- [x] Add a provider-free CI workflow for stable application suites on pull requests, main pushes, manual dispatch and daily schedule; it has no deploy job and no secrets.
- [ ] Complete and review the GitHub OIDC gateway proposal in PR #114; do not deploy until URL pinning, periodic lease renewal, worker workflow execution and migration/security tests pass.
- [ ] Add a concise machine-readable task/result format with schema versioning and payload size limits.
- [ ] Add a recovery guide for a new ChatGPT conversation: read `PROJECT_STATE.md`, then `TASK_QUEUE.md`, then inspect the active PR.
- [ ] Ensure each completed batch updates `PROJECT_STATE.md`, `TASK_QUEUE.md` and `CHANGELOG.md`.

## Priority 2 — future integrations

- [ ] Optional Telegram/JARVIS notification bridge for task status and approval requests. Notifications must not expose student/manuscript data.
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

- The scheduled safe-check runner executes tests only. Staging already has atomic claim/heartbeat/finish RPCs. PR #114 proposes a GitHub OIDC-to-Supabase gateway, but it is source-only, stacked, has unresolved security/integration blockers and is not deployed. AI code generation still requires a separately authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.
