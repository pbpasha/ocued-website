# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Review PR #139 public-data-only external-AI gate. Verify negative tests prove zero provider fetch when the server policy or per-request confirmation is missing, and confirm PDF-extracted text is rejected. Do not enable providers or send student/manuscript data.

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [ ] Review the staging `ocued_agent_*` RLS policies, grants, constraints and RPC surface against the migration source and live catalog. Confirm admin-only access and append-only event behavior.
- [ ] Add durable, resumable task lifecycle semantics: queued → claimed/in_progress → completed/blocked/failed/cancelled, with idempotent claims, bounded retries, stale-run recovery and event history.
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

## ORIE AI Council and Presentation Studio (owner decision 2026-12-17)

Docs: `docs/orie/AI_COUNCIL.md`. Branch: `feature/orie-ai-council-presentations`.

- [x] Shared multi-AI engine (Gemini, Groq, Workers AI, OpenRouter :free), admin-only, off by default, daily ceiling (migration 038).
- [x] Presentation Studio: topic/PDF → council → editor → PPTX; video with captions/narration; drafts in browser.
- [x] AI Council research ideas.
- [x] Staging: migration 038 applied; `orie-ai` deployed (disabled).
- [ ] Owner: create free keys (no billing) and add them as staging secrets; set `ORIE_AI_ENABLED=on`; try one deck.
- [ ] Live check on staging with real keys: model names, JSON quality per provider, Workers AI voice.
- [ ] Owner approval: production (migration 038 via `deploy/orie/02_orie_deploy.sql`, function, secrets, website merge).
- [ ] Next on the same engine: thesis chapter drafts (verified references only), statistics interpretation (numbers from code), conference page reading.
- [ ] Owner decision: allow `microphone=(self)` in `_headers` for recording narration on the page (security header change).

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


## OADE current verified blockers — 2026-12-18

- [ ] Re-run exact-head ORIE AI Council tests after updating the research-ideas fake request to include `public_data_only: true`; previous run had 70/71 AI assertions passing, with all other workflow jobs passing.
- [ ] Keep PR #139 source-only until exact-head CI and security review pass. The public-data flag is an administrator assertion, not automatic content classification; never submit student, patient or manuscript data to external providers.
- [ ] Complete disposable PostgreSQL negative-authorization and two-session concurrency tests, and resolve source/live `SECURITY DEFINER` search-path discrepancy through a reviewed migration proposal only.
- [ ] Preserve staging runtime disabled; no worker deployment/activation until the OIDC trust path, migration and owner staging authorization are reviewed.
