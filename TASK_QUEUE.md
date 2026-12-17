# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Consolidate the Master Agent PR chain against current main. PR #38 is an older overlapping Intelligence proposal; PR #72 is the existing control-plane + Intelligence implementation candidate; PRs #89/#91/#94 are stacked executor increments; PR #96 is stacked on #72; PR #103 has a mergeability conflict. Review ancestry and CI, then consolidate without merging protected work.
- [ ] Complete the staging `ocued_agent_*` source-to-live audit: RLS/grants/constraints and RPC authorization were inspected in PR #96; unresolved `SECURITY DEFINER search_path` mismatch (`''` in source vs `public, pg_temp` live) and CI validation still require review.
- [x] Staging task lifecycle foundation exists: atomic claim, heartbeat, finish, idempotency, bounded retry and stale-lease recovery RPCs (PR #72; read-only live catalog reconfirmed 2026-12-16). Repository consolidation and complete race/approval tests remain open.
- [ ] Define a strict task allowlist. Initial worker may run repository tests, static checks, documentation updates and non-production health checks only.
- [ ] Add a kill switch and concurrency limit. Default worker state remains disabled until a reviewed deployment and explicit enablement.
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; add `tests/oade/ci-safety.test.mjs` to guard read-only permissions, no secrets/providers/deployments/artifacts, standard Ubuntu runner, bounded timeout and daily schedule (this PR).
- [ ] Verify account-level Actions billing/usage in owner settings. Repository-level guardrails and public standard-runner cost policy are documented in `docs/OADE_ZERO_COST_CI.md`; account billing settings are not accessible to this repository audit.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [ ] Connect the existing Intelligence panel to truthful worker/task health, last heartbeat, last successful run, queued/blocked counts and recent safe operational events.
- [ ] Add tests for unauthorized access, replay/idempotency, duplicate claims, stale-run recovery, retry caps, approval enforcement, kill switch and data minimization.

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

- The active GitHub Actions runner executes tests only; it is not yet a Supabase task processor or AI coding agent. A task processor needs a secure staging credential path and atomic task-claim RPC. AI code generation needs an authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.


## 2026-12-16 OADE cost guardrail batch

- Added `tests/oade/ci-safety.test.mjs` to enforce the existing safe workflow's no-secrets/no-provider/no-deploy/read-only/standard-runner/timeout/concurrency/daily-schedule boundaries.
- Wired the guard test into `.github/workflows/ocued-safe-checks.yml`; no dependency or new service added.
- Documented public standard-runner billing policy and the remaining owner-only account billing check in `docs/OADE_ZERO_COST_CI.md`.
- The repository is public; standard GitHub-hosted runners for public repositories are documented as free. Account billing settings were not inspected. See [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
- GitHub Actions run #151 (run ID `49822073216`) completed the new OADE cost-boundary test step successfully; the broader application regression step was still running at checkpoint. No local repository test execution is claimed.
