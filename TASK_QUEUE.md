# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [x] Read-only staging catalog/function audit (2026-12-18): three lifecycle RPCs exist; admin checks and EXECUTE grants verified; five control-plane tables have RLS; task retry cap is five; claim uses singleton config lock and SKIP LOCKED; stale leases and idempotency are handled. Migration-source parity and two-session concurrency race remain open.
- [x] Existing staging lifecycle semantics verified in live RPC bodies: queued/in_progress/completed/blocked/failed/cancelled, idempotent claim replay, bounded retries, stale-lease recovery and event history. Do not recreate these functions.
- [x] Verify PR #96's existing deterministic disposable-PostgreSQL two-session claim-race harness passes exact-head CI; exact-head safe checks #353 and ORIE PostgreSQL #1468 both passed on commit `161afa71c4901d4525ab7cb113eecef9560893e`. This validates the committed disposable test suite, not a live staging race.
- [ ] Verify PR #146 exact-head CI after the source-line fix and the follow-up assertion wording correction in 68cb21ab296b03d94b410e2ad9bb8a6cc74bb3f9. Run #381 had a syntax error; the final-head safe check then exposed a stale expected phrase.
- [ ] Reconcile verified SECURITY DEFINER search_path drift: migrations 025/026 specify an empty path; live claim/heartbeat/finish report `public, pg_temp`. Establish deployment history and prepare a reviewed staging-only correction proposal; do not apply automatically.
- [ ] Define a strict task allowlist. Initial worker may run repository tests, static checks, documentation updates and non-production health checks only.
- [x] Existing staging runtime kill switch and concurrency limit verified: enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. Keep disabled.
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [ ] Correct existing Intelligence `master_agent_status` to read actual runtime configuration and report truthful heartbeat/last-run metadata (aggregate only); current v8 handler hardcodes disabled and omits heartbeat timestamps. Reuse the existing panel/gateway.
- [ ] Remove the live Intelligence handler's stale setup checklist directing administrators to create an OpenAI API project and choose a spending limit; keep provider setup optional, provider-neutral and disabled unless a genuinely zero-cost authorised route is verified.
- [ ] Add tests for unauthorized access, replay/idempotency, simultaneous duplicate claims, stale-run recovery, retry caps, approval enforcement, kill switch and data minimization.

## Priority 1 — dependable development workflow

- [ ] Add a single documented development workflow: task intake → scope/allowlist check → implementation → tests → checkpoint → PR.
- [x] Add a provider-free CI workflow for stable application suites on pull requests, main pushes, manual dispatch and daily schedule; it has no deploy job and no secrets.
- [ ] Add the separate Supabase staging task-queue worker after the atomic claim/lease RPC and least-privilege credential path are implemented.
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

- The active GitHub Actions runner executes tests only; it is not yet a Supabase task processor or AI coding agent. Atomic lifecycle RPCs exist on staging, but a least-privilege worker identity that satisfies the RPC's authenticated-admin checks has not been proven. AI code generation needs a separately authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.
