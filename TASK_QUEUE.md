# OcuEd — persistent implementation queue

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Current OADE checkpoint — 2026-12-18 04:00 IST (live evidence supersedes older bullets below)

- Current default branch SHA: `350f18bdb1832401c3295b245472ce7c0f165068`; repository is public and standard GitHub-hosted runners are the zero-billed runner class for public repositories (artifact/storage and larger-runner billing remain separate).
- Open PR #139 head `8949b870a7145ae68c9ed71a79f6fbeb19403da3` has four successful exact-head workflows: OcuEd autonomous safe checks #317, Student Launch #334, ORIE PostgreSQL #1428 and ORIE regression #1406. This supersedes the prior pending status for that exact SHA.
- PR #139's proposed handler is source-only; it is not deployed. Live staging `orie-ai` is ACTIVE v5 with JWT verification. The live source contains a thesis-assistance action, while PR #139's replacement handler only declares `presentation` and `ideas` stages and does not import/dispatch the assist module. **Do not deploy or merge PR #139 until the existing assist capability is explicitly preserved or a reviewed replacement is agreed.**
- PR #139's public-data gate is placed before provider execution for the actions present in that branch, but the request flag is an administrator assertion, not automated content classification. It does not establish that arbitrary instructions/decks/narration are public.
- Staging Master Agent lifecycle RPCs are present. Live definitions require `auth.uid()` and `is_ocued_admin()`; anonymous EXECUTE is absent, authenticated EXECUTE and service_role EXECUTE are granted. All three are SECURITY DEFINER with `search_path=public, pg_temp`.
- Live runtime remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. `ocued-intelligence` is ACTIVE v7; it remains a read-only status gateway, not a worker.
- Staging migration history includes Master Agent migrations 024–026 and ORIE usage/assist migrations 038/040. Proposed OIDC worker migration 027 is not in live history. No worker is deployed; do not activate it.
- Remaining lifecycle audit gaps: source-to-live search_path reconciliation, negative authorization tests using distinct anon/non-admin/admin identities, and a true two-session duplicate-claim/lease-race test. Catalog inspection alone is not a negative authorization test.

### Next ordered work
1. Review/consolidate #38 and the #89 → #91 → #94 execution chain against current main; avoid duplicate Intelligence/control-plane work.
2. Reconcile the PR #139 handler with live v5 functionality before any deployment decision; add tests proving every text-bearing action is blocked before provider fetch when policy/consent is absent.
3. Complete lifecycle negative authorization and two-session concurrency tests in a disposable PostgreSQL harness; resolve source/live search_path drift through a reviewed migration proposal only.
4. Prove a least-privilege OIDC worker identity and exact staging destination before any deployment. Keep runtime disabled.
5. Only after a worker exists, integrate truthful task/run/heartbeat status into the existing Intelligence panel and consider task-level Telegram events.



## Authoritative OADE update — 2026-12-18 06:09 IST

The following current evidence supersedes older bullets below wherever they conflict:

- [x] Confirmed the existing staging claim/heartbeat/finish RPCs and their live admin authorization/grants. Do not recreate them.
- [x] Confirmed current live runtime stays disabled with kill switch engaged (concurrency 1; lease 300 seconds).
- [x] Verified exact-head PR #139 CI at `f49078788df6d089ef63c00393351aec4cf845e5`: safe checks #330, Student Launch #347, ORIE PostgreSQL #1441 and ORIE regression #1419 all passed.
- [ ] Apply the current explicit owner constraint: never send student/manuscript data to external models. Audit `orie-ai` assist/presentation/narration and `thesis-ai-draft` provider paths; add fail-closed tests before any external fetch. Do not assume prior option-B notes override this current instruction.
- [ ] Resolve the source/live SECURITY DEFINER search_path drift: source migrations 025/026 use empty search_path; live functions report `public, pg_temp`. Prepare reviewed migration only after proving the safe intended setting and validating schema-qualified references.
- [ ] Complete disposable PostgreSQL negative authorization tests (anon, authenticated non-admin, admin) and two-session duplicate-claim/lease-recovery tests. Never run mutating tests against live staging.
- [ ] Reconcile #72 with #89 → #91 → #94 against main without duplicate control-plane schema or Intelligence panel. PR #38 remains overlapping work; do not merge protected work.
- [ ] Prove an independent staging worker credential path with least privilege and no service-role exposure or long-lived personal JWT. Keep runtime disabled until explicit staging enablement.
- [ ] Keep provider-neutral execution adapter empty/disabled by default. No model provider is authorized for student/manuscript data.
- [ ] Integrate truthful task/run/heartbeat status only into the existing Intelligence panel after a worker exists.
- [ ] Telegram task notifications remain deferred until a worker exists. PR #95 is PR/CI event notification only; owner must configure `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID` for delivery.

Live staging snapshot: `orie-ai` v6, `orie-literature` v7, `ocued-intelligence` v8, `thesis-ai-draft` v7, conference scan v7, scheduler v6. Migration history includes Master Agent 024–026 and ORIE AI usage/assist 039–040. The Intelligence v8 gateway is read-only caller-JWT/admin-gated, not a worker.

## Priority 0 — establish reliable continuity and safe execution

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


## Priority 0 — external AI data boundary (added 2026-12-18)

- [ ] Review PR #139's complete request-to-provider data flow. The deployed `orie-ai` handler currently accepts PDF-extracted `source_text`, removes only email addresses and phone numbers, then includes the remaining text in external-provider prompts. This is not sufficient protection for thesis/manuscript/student material.
- [ ] Keep external provider calls blocked for uploaded PDF/source text, manuscript content, student content, client-supplied drafts/notes, and any unclassified content until the owner explicitly authorizes the exact data categories and payload. A generic `ai_opt_in` boolean is not an authorization substitute.
- [ ] Add server-side tests proving prohibited/unclassified payloads are rejected before any provider fetch, including synthesis/review inputs and narration text. Do not send test or real student/manuscript content to providers.
- [ ] Reconcile PR #139's stated `orie-ai v1` deployment with live staging, which currently reports `orie-ai` ACTIVE version 4 and `ocued-intelligence` ACTIVE version 7. Verify the AI enable flag without exposing secret values before any provider testing.



## Priority 0 — external AI data boundary (live v5 recheck, 2026-12-18)

- [ ] Keep external AI calls blocked for all unclassified or student/manuscript-derived inputs until the owner authorizes the exact data categories and payload. The live `orie-ai` v5 handler exposes `run` (presentation/ideas/assist) and `speak` paths behind a generic `ai_opt_in` boolean; assist includes chapter drafts, existing thesis text, polish paragraphs, statistical results, reference lists, originality passages and thesis chapter excerpts. Email/phone redaction alone is not de-identification.
- [ ] Add server-side negative tests proving prohibited inputs are rejected before any provider `fetch`, across presentation draft/synthesis/review, ideas synthesis, all assist kinds and narration. Use synthetic markers only; never send student/manuscript content to providers.
- [ ] Reconcile PR #139 deployment claims with live `orie-ai` v5 and migration history entries `orie_ai_usage_038` / `orie_ai_assist_040`. Do not infer provider-disabled runtime state from code defaults; the `ORIE_AI_ENABLED` value and secret presence were not exposed by read-only inspection.
- [ ] Keep PR #141's four passing exact-head checks distinct from PR #139's application validation. PR #141 is documentation-only; its automatic Cloudflare Worker preview is not a production deployment.


## Priority 0 — live Master Agent audit corrections (2026-12-18)

- [ ] Resolve source/live SECURITY DEFINER `search_path` mismatch for claim/heartbeat/finish via reviewed migration and disposable regression; do not alter staging/production in this workflow.
- [ ] Add/verify negative authorization tests in disposable PostgreSQL CI for anon, authenticated non-admin and missing `auth.uid()`; do not attempt live staging impersonation/writes.
- [ ] Run two-session claim/lease race tests in disposable PostgreSQL CI. Live catalog confirms `FORCE ROW LEVEL SECURITY` is off for all five control-plane tables; retain explicit least-privilege and privileged-role review.
- [ ] Preserve distinction: task attempt_count/max_attempts are capped at 5, while run.attempt has a separate database check up to 100; audit finish/claim code and tests to prove effective retry enforcement.
- [ ] Keep OADE runtime disabled/kill switch engaged; no worker deployment or enablement until credential identity and reviewed migration are proven.


## Priority 0 — ORIE deployed handler parity (2026-12-18)

- [ ] Reconcile PR #139 with the deployed `orie-ai` v5 `assist` action before any deployment. Preserve assist behavior and enforce the server public-data policy plus per-request confirmation before every assist kind (`selection_plan`, `chapter_draft`, `text_polish`, `stats_explain`, `stats_recommend`, `references_parse`, `originality_review`, `thesis_review`).
- [ ] Add synthetic-marker tests proving zero provider fetch for every assist kind when server policy or request confirmation is absent; cover chapter text, paragraphs, stats results, references, passages and thesis excerpts. Never send real thesis/manuscript content to a provider.
- [ ] Re-run exact-head PR #139 workflows after the research-ideas fixture correction; run #1403 had 70 passed / 1 failed because the fixture omitted `public_data_only: true`. New head checks #1406, #334, #317 and #1428 were pending/in progress at last inspection.


## Latest implementation checkpoint — 2026-12-18 04:02 IST

- PR #139 was advanced on its existing feature branch to commit `27f08c2771a0cd018ec22ad612e0def718b8f781`.
- The PR's legacy `task: assist` route is now explicitly fail-closed with `503 data_policy` before prompt construction/provider fetch. It no longer silently becomes an unknown task, and no thesis/manuscript input is forwarded to an external provider by this route.
- Added synthetic zero-provider-fetch tests for all eight assist kinds and a generated deployment bundle parity assertion; updated the bundle and AI Council documentation.
- This is source-only. Exact-head CI for the new PR #139 commit has not yet appeared; do not claim these new tests passed.

### Next
1. Verify CI on PR #139 head `27f08c2771a0cd018ec22ad612e0def718b8f781`.
2. Review all other text-bearing paths (presentation synthesis/review, arbitrary instructions, deck notes, narration) for content classification; `public_data_only: true` is only an administrator declaration.
3. Do not deploy PR #139 until exact-head checks pass and a parity plan for live v5 is reviewed.


## OADE live evidence correction — 2026-12-18

The earlier Priority 0 bullets claiming that atomic claim/heartbeat/finish RPCs do not exist are stale. Staging already has all three. Do not recreate them. Current next steps:

1. [ ] Fix PR #139 exact-head regression failure: `handlerSource is not defined` in `tests/orie/orie_ai.test.mjs` (run #1410). Re-run all four workflows on the resulting exact head.
2. [ ] Complete source-migration-to-live comparison for existing lifecycle RPCs and constraints; reconcile the live `public, pg_temp` search path discrepancy only through a reviewed migration proposal.
3. [ ] Add disposable PostgreSQL negative authorization tests (anon, non-admin authenticated, admin) and genuine concurrent-session duplicate-claim / lease-recovery tests. Do not run mutating tests against live staging.
4. [ ] Preserve current runtime disabled + kill switch true. Worker remains blocked until a least-privilege credential path is proven without service-role exposure or a long-lived personal JWT.
5. [ ] Reconcile current open PR dependency chain (#38, #72, #89, #91, #94 and related PRs) against current main; do not duplicate control-plane schema or Intelligence panel, and do not merge protected work.
6. [ ] Apply a complete external-AI data boundary to every live `orie-ai` action, including legacy `assist`, presentation synthesis/review and narration. No student/manuscript data may be sent externally.

Verified staging retry semantics: task-level attempt_count/max_attempts are capped at 5; run.attempt has a separate schema cap of 100 and is not itself the retry policy. Claim/finish function logic enforces the task cap. Negative authorization and two-session race coverage are still incomplete.


### Follow-up — 2026-12-18

- [x] Correct the undefined `handlerSource` reference by explicitly reading the handler source in the test (PR #139 branch commit `57d3535d6e03cf4031f194cf121a9a71aaa69f79`).
- [ ] Await and verify exact-head CI for that commit; GitHub returned no workflow runs for either push or pull_request event at inspection time.
- [ ] Review PR #139's markup/CSS diff against `docs/DESIGN_PRESERVATION_DIRECTIVE.md`; no existing design may change without explicit approval.
