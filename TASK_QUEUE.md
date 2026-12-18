## Latest OADE run — 2026-12-18 15:08 IST

- [x] Correct the OIDC workflow test's Deno filesystem permission: both safe-check and ORIE regression commands now grant read access only to `.github/workflows/ocued-agent-worker.yml`; broad filesystem permission is not granted.
- [ ] Verify exact-head CI after the permission correction. Previous PR #114 safe-check run 50258402060 and ORIE regression run 50258394290 failed with Deno `NotCapable: Requires read access`; the OIDC assertions themselves passed 6/7. PR #114 PostgreSQL run 50258394519 passed.
- [ ] Keep PR #114 draft and undeployed until a genuinely least-privilege database identity is proven; server-side service-role key remains broad even though it is not sent to GitHub Actions.
- [x] Reconfirm staging 024–026 present, migration 027 absent, no worker function deployed, five RLS control-plane tables/twelve policies, zero task/run/event/approval rows, and runtime disabled/kill switch engaged.

# OcuEd — persistent implementation queue


## Latest OADE run — 2026-12-18

- [x] Recheck PR #146 exact-head CI: all four pull_request workflows passed on `bf74e7343ef73901c18841b398abb6c27a409d14` (safe checks #389, Student Launch #402, ORIE PostgreSQL #1500, ORIE regression #1471). Branch is 31 ahead / 4 behind main; refresh before merge.
- [ ] PR #114: correct the OIDC test fixture workflow_ref to the actual `.github/workflows/ocued-agent-worker.yml` and assert the checked-in workflow requests `id-token: write`; correction committed on the existing PR branch, exact-head CI pending.
- [ ] Review migration 027's internal service-role authorization predicate and server-side service-key boundary. It is not deployed to staging; the `ocued-agent-worker` Edge Function is not present in the live staging inventory. Do not deploy or enable without explicit staging approval.
- [x] Reverify staging lifecycle RPC authorization and disabled runtime row read-only on 2026-12-18.
- [ ] Refresh PR #146 against current main (main is `8ab877e10120a2d9afdef74fd6c90ef34b414d0b`; PR #150 merged after its base checkpoint) before merge consideration.

This is the durable work queue for development sessions. Keep tasks short, ordered and evidence-based. Mark an item complete only after its implementation and stated validation are actually complete.

## Priority 0 — establish reliable continuity and safe execution

- [ ] Review and consolidate existing Master Agent PR #38 with the current main branch; avoid duplicating the control-plane tables or Intelligence panel.
- [ ] Review the staging `ocued_agent_*` RLS policies, grants, constraints and RPC surface against the migration source and live catalog. Confirm admin-only access and append-only event behavior.
- [x] Add durable, resumable task lifecycle semantics: queued → claimed/in_progress → completed/blocked/failed/cancelled, with idempotent claims, bounded retries, stale-run recovery and event history (PR #72; migrations 024–026 applied and verified on staging).
- [x] Define a strict task allowlist for repository health, student regression, ORIE regression and documentation tasks; no arbitrary commands or student/manuscript payloads (PR #72).
- [x] Add a kill switch and concurrency limit. Runtime defaults to disabled with kill switch engaged; concurrency defaults to one (PR #72).
- [ ] Build an execution adapter that can run without any AI provider. Keep model provider registry empty by default.
- [x] Enable provider-free GitHub Actions regression automation on PRs, main pushes, manual dispatch and daily schedule; first PR run passed (run #4). This runner has read-only repository permissions and no production/Supabase secrets.
- [ ] Verify and document ongoing GitHub Actions usage against the account's current free allowance; monitor scheduled runs.
- [ ] Verify whether an independent Cloudflare execution option is available within the user's zero-cost constraint. If pricing or availability is unclear, do not adopt it.
- [x] Add the admin-only read-only Intelligence panel and gateway for truthful worker configuration, task/run counts, active leases, heartbeat, last successful run, pending approvals and safe event metadata (source only; deployment remains pending).
- [ ] Complete behavioral regression coverage for unauthorized access, replay/idempotency, stale-lease recovery, retry backoff, finish semantics and kill-switch enforcement. Initial synthetic PostgreSQL test file added. Latest CI exposed a test-harness gap: Supabase's `storage.foldername(text)` helper was missing from the isolated Storage stub; added the helper on 2026-12-16. Re-run the PostgreSQL suite and complete duplicate-claim concurrency, approval-enforcement and data-minimization assertions before marking complete.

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

## Approval gates — never automate around these

- Production deployments or merges to production.
- Production database migrations, grants, RLS, Auth or security-policy changes.
- Secret or credential creation, rotation or disclosure.
- Destructive data operations or student/manuscript data export.
- Publishing student work or academic content externally.
- Paid services, API usage, subscriptions, billing changes or new paid infrastructure.
- Enabling a model provider or sending OcuEd/student data to an external model.

## Blocked pending evidence

- The active GitHub Actions runner executes tests only; it is not yet a Supabase task processor or AI coding agent. Atomic claim/lease RPCs now exist, but a secure staging-only worker credential path and worker deployment are still required. AI code generation needs an authorised model endpoint or a human/ChatGPT-assisted workflow.
- Cloudflare Sandbox/Containers/Workflows suitability and cost are not verified yet.
- Do not activate any scheduler or worker that can mutate production.

- [x] Provide the worker's referenced source-controlled task dispatcher and its allowlist tests; unknown task types fail closed and commands run without a shell (PR #114 branch; CI pending).


## Current OIDC worker regression follow-up — 2026-12-17

- [ ] Re-run PR #114's full PostgreSQL security/deployment regression after the disposable rollback fixture fix (`8e86115cb721bc21c6aad3acf8814e110c77a692`). The fix preserves the production rollback guard and tests its refusal when the seeded disabled runtime-config singleton exists.
- [ ] Keep PR #114 blocked from deployment until all CI is green, source-to-live migration review is complete, true multi-session claim tests pass, and the least-privilege credential path is reviewed.


## OIDC gateway hardening — 2026-12-17

- [ ] Validate PR #114 current-head CI for exact immutable-subject matching and negative identity tests. The gateway requires `repo:pbpasha@266500118/ocued-website@1492699147:ref:refs/heads/main` and separately checks repository/owner IDs and workflow/ref claims.
- [ ] Keep migration 027 and the worker Edge Function undeployed until the full PR chain, live source parity, least-privilege path, concurrency and rollback tests are reviewed; runtime stays disabled.


## OIDC destination safety — 2026-12-17

- [ ] Verify PR #114 CI for immutable subject validation and staging-only token destination pinning. The workflow must fail before requesting an OIDC token unless the configured URL exactly matches the OcuEd-Staging Edge Function endpoint.
- [ ] Do not configure the worker URL variable or deploy migration 027/function until owner-reviewed staging deployment and explicit enablement.
