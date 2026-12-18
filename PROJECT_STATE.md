# OcuEd — durable project state

**Checkpoint:** 2026-12-16  
**Repository:** https://github.com/pbpasha/ocued-website  
**Default branch:** `main`  
**Current documentation branch:** `ops/master-agent-live-checkpoint`  
**Production Supabase project:** `lnmkirecnigsybzbcqeg`  
**Staging Supabase project:** `wkmzwmhwmbzmztktnuhq`

This file is the first stop for every new development session. Update it at the end of each meaningful batch. Never infer live state from an old handover document when a current API or deployment check is available.

## Operating rules

- Owner's standing instruction: proceed with routine implementation without repeatedly asking for permission or sending progress chatter.
- Use a development branch and staging for changes. Do not commit routine work directly to `main`.
- Never deploy to production, apply production migrations, alter production security policies, rotate/change secrets, delete data, publish sensitive student/manuscript material, or incur paid costs without explicit owner approval.
- No paid AI API, subscription, third-party licence or new Supabase project by default. Keep AI optional and provider-independent.
- Never claim tests, live access, deployments, references or data verification that did not actually happen.
- Do not expose student identifiers, contact information, manuscript text, credentials or secret values in logs, tasks, Git or chat.
- Preserve the existing OcuEd Intelligence panel and `ocued_agent_*` control plane. Do not build a duplicate Command Centre or duplicate tables.
- **Owner's standing instruction (2026-12-16): EVERYTHING MUST BE ZERO COST.** No paid API, subscription, licence, paid plan upgrade, paid Supabase feature (for example database branching, compute add-ons, PITR, extra projects), paid Cloudflare feature or paid CI minutes. Use only free tiers already in place, browser-native features and free open-source code. If a task can only be done with something that costs money, record it as BLOCKED in TASK_QUEUE.md and ask the owner instead of doing it.
- **Owner's design directive (2026-12-16): `docs/DESIGN_PRESERVATION_DIRECTIVE.md` is binding and takes precedence over any UI preference** (brand colours Navy #0B2D4D, Teal #00A79D, Blue #08A0E9; logo, typography, sidebar, dashboards, components, icons and navigation locked).
- **Owner's standing instruction (2026-12-16): do not change the existing design.** Keep every existing colour, font, spacing, layout, icon, component style and page pattern exactly as it is. New screens and features must reuse the styles and components already in `index.html`, `assets/css/` and `docs/BRAND.md`; do not introduce new colours, themes or visual patterns. Any visual change needs the owner's explicit approval first. Run `node tests/assets/assets.test.mjs` before every change to confirm brand colours are unchanged.

## Verified current state

### GitHub

- Repository exists and is public: `pbpasha/ocued-website`.
- Default branch is `main`; latest inspected main commit before this checkpoint update: `4f0cdb83372cd6e4de6247e84845bd56376d648a`.
- PR #68 merged successfully as `4f0cdb83372cd6e4de6247e84845bd56376d648a`; it adds durable project checkpoints and the first safe CI runner.
- Main branch protection was reported disabled by the existing Shared Brain PR; re-check before relying on required reviews.
- Existing open work must be reviewed before starting overlapping work. In particular:
  - PR #38: extends existing OcuEd Intelligence toward Master Agent; staging control-plane foundation and read-only status panel are described in its deployment notes. It remains open/unmerged.
  - PR #43: admin-only, read-only OcuEd Intelligence gateway.
  - PR #44: Shared Brain documentation/monitoring proposal; merged.
  - PR #64: Bland–Altman persistence fix; open at last inspection.
  - PR #66: master-chart participant/eye-level integrity audit; open at last inspection.
  - PR #67: guarded DOCX export for approved thesis; open at last inspection.
- There are many historical feature/fix branches. Do not assume a branch is current merely because its name sounds relevant. Compare commit ancestry and PR state before reusing it.

### Supabase

**Staging** (`wkmzwmhwmbzmztktnuhq`):
- 30 migration-history entries were reported by the prior live inspection.
- RLS was enabled on the inspected public tables.
- Four existing Master Agent control-plane tables exist: `ocued_agent_tasks`, `ocued_agent_runs`, `ocued_agent_events`, `ocued_agent_approvals`.
- Their inspected schemas include bounded metadata, status/action allowlists, idempotency fields and approval records.
- All four tables were empty at the last count.
- `ocued-intelligence` Edge Function is ACTIVE v4 with JWT verification enabled.
- `thesis-ai-draft` is ACTIVE v2 with JWT verification enabled.
- Master Agent runtime is explicitly disabled. The status endpoint reports no external model calls and no execution runtime.
- Staging is the only permitted database target for future non-destructive development work.

**Production** (`lnmkirecnigsybzbcqeg`):
- 19 migration-history entries were reported by the earlier live inspection.
- RLS was enabled on the inspected public tables.
- The four `ocued_agent_*` control-plane tables were absent at the last inspection.
- Four existing Edge Functions were reported active.
- 2026-12-16 (owner instruction to implement and publish Manual Thesis + FOT): applied `manual_thesis_production_021`, `manual_thesis_chapter_editor_022`, `manual_thesis_references_quality_027` and `thesis_request_details_privileges_023_fix`. Additive only. Six `manual_thesis_*` tables with admin-only RLS; private bucket `ocued-manual-thesis`; anon has no access. Verified to match staging.
- Do not apply staging control-plane migrations or deploy staging functions to production without explicit approval and a separately reviewed release plan.

### Cloudflare

- Existing Workers include `ocued`, `ocued-site`, `ocued-staging` and supporting site workers.
- Inspected workers were asset-based fetch handlers; this does not establish a durable code-execution runtime.
- No Cloudflare worker or deployment was changed in this checkpoint.
- Cloudflare product documentation lookup did not return usable results in the current inspection. Do not claim Sandbox/Containers/Workflows are available at zero cost until verified against current product documentation and account billing.

### Latest staging security inspection (read-only, 2026-12-16)

- All four `ocued_agent_*` tables have RLS policies scoped to the `authenticated` role and guarded by `is_ocued_admin()` for the inspected SELECT/INSERT/UPDATE operations.
- No `anon` policy or table grant appeared in the inspected policy/grant catalog results.
- `ocued_agent_events` grants authenticated users INSERT and SELECT only; no authenticated UPDATE or DELETE grant appeared, consistent with append-only intent.
- Tasks, runs and approvals grant authenticated INSERT/SELECT/UPDATE, with RLS admin predicates. Approval UPDATE is therefore an admin-controlled database capability and must not be confused with an independent execution permission.
- Service-role grants are broad, as expected for Supabase's service role; any future worker using privileged credentials must be server-side, narrowly scoped by application logic, and never exposed to the browser.
- No public-schema function with a name matching `%agent%` or `%task%` was found in the catalog query. In particular, no atomic task-claim/lease RPC currently exists.
- This was a preliminary catalog inspection only. Constraints, function definitions, migration parity and negative authorization tests still need a full source-to-live audit. No writes were performed.

## Architecture decision

Separate the system into three responsibilities:

1. **ChatGPT:** human-facing planning, implementation support, code review and approval interface. A chat is not a persistent background process.
2. **OcuEd durable control plane:** Supabase task/run/event/approval records, visible in the existing admin Intelligence panel. It records work and approvals; it does not itself execute code.
3. **Independent worker:** a separately deployed, bounded runner that claims approved tasks, performs permitted work, records results and can resume after a chat closes. This is not yet implemented or enabled.

**First stage is now active:** GitHub Actions workflow `.github/workflows/ocued-safe-checks.yml` runs provider-free application regression tests on pull requests, manual dispatch, pushes to `main`, and daily at 02:17 UTC. Its successful PR run #4 completed on 2026-12-16 (run ID `49700127446`). It has read-only repository permissions, no Supabase credentials, no production access and no AI provider. Dedicated Student Launch and ORIE PostgreSQL workflows also passed on the same PR head.

This is a real scheduled CI runner, not yet the Supabase task-queue worker or an autonomous coding agent. It validates the repository but does not claim/complete `ocued_agent_tasks`, edit source code by itself, or generate code. A true task worker still needs a secure staging-only credential path and atomic claim/lease RPC; model-driven coding additionally needs an authorised model endpoint. Do not imply that a ChatGPT subscription is a website API credential.

A provider-neutral AI adapter may be added later, but the default registry must remain empty and disabled. Do not add a paid provider or require an API key.

## Known limitations / truthfulness

- The scheduled provider-free CI runner is active. The independent Supabase task processor and model-driven coding agent are not yet running.
- GitHub Actions can provide durable deterministic automation; model-driven coding needs a separately authorised model endpoint or a human/ChatGPT-assisted patch workflow.
- The chat may still stall. Durable repository checkpoints and task records reduce context loss but cannot prevent the ChatGPT app itself from hanging.
- No production migration or Cloudflare Worker change was performed as part of this checkpoint. PR #68 did not change website assets or deployment configuration.
- A full legacy `tests/run_all.sh` attempt was not green: it exposed stale RLS/upgrade assertions, an asset image-dimension assertion, and a browser-test history dependency. These were not hidden; the new scheduled runner deliberately uses stable application suites while dedicated PostgreSQL workflows cover the current security/deployment regression.

## Session start protocol

1. Read this file and `TASK_QUEUE.md`.
2. Check current open PRs and branch heads; never rely solely on this checkpoint for mutable GitHub state.
3. Inspect only the files and live schema relevant to the next task.
4. Work in a development branch, batch related changes, run the narrowest meaningful tests, then the broader relevant suite.
5. Update `PROJECT_STATE.md`, `TASK_QUEUE.md` and `CHANGELOG.md` in the same development batch.
6. Open/update a PR; do not merge or deploy to production without approval.


## OADE live checkpoint — 2026-12-18

- Inspected current default branch at `350f18bdb1832401c3295b245472ce7c0f165068`; latest main commit includes the student-document upload change (#140). This increases the importance of keeping uploaded thesis/manuscript documents out of external model requests.
- Current open PR #139 proposes ORIE AI Council/Presentation Studio and states that staging migration 038 and an `orie-ai` Edge Function were deployed. Live staging independently confirms migration `orie_ai_usage_038` and an ACTIVE `orie-ai` Edge Function with JWT verification, currently version 4. The same live inventory reports `ocued-intelligence` ACTIVE version 7 (not the earlier v4 checkpoint).
- Read-only inspection of the deployed `orie-ai` handler found that presentation input accepts up to 30,000 characters of `source_text`, applies email/phone redaction, and places the resulting text into prompts sent to configured external providers. The generic per-request `ai_opt_in: true` does not classify or prove authorization for the exact content. Email/phone removal is not manuscript/student-data de-identification.
- No uploaded PDF, student record, manuscript record, provider secret value, or provider request was accessed or sent. The live function's provider-enabled environment value and configured secret presence were not exposed by the read-only metadata checks; do not infer that providers are disabled solely from the PR description.
- Added a security finding to PR #139: block PDF/source-text and any student/manuscript content from external providers unless a separate explicit owner-approved data policy is implemented and the exact payload is authorized. The review API rejected a formal REQUEST_CHANGES because the connected GitHub identity is the PR author; a normal PR conversation comment was successfully posted instead.
- Live staging runtime remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. Existing lifecycle RPCs remain present; no worker activation or database writes occurred.
- GitHub Actions billing documentation confirms standard GitHub-hosted runners are free for public repositories; larger runners are billed. Account-level billing settings remain unverified. OIDC documentation confirms immutable owner/repository IDs in default subject claims for repositories created after 2026-07-15.

- Follow-up read-only catalog query for `public.orie_ai_usage`: RLS is enabled, FORCE RLS is false; anonymous SELECT is denied, authenticated SELECT is granted but guarded by the single `authenticated` SELECT policy `is_ocued_admin()`; service_role SELECT is not granted in the inspected table privilege check. No usage rows were queried.


## OADE live verification update — 2026-12-18 01:07 IST

- GitHub confirms PR #141 head `06d636cd980bfbf355037eb5d000836302be9754` passed all four exact-head workflows: OcuEd autonomous safe checks #308, Student launch regression #325, ORIE PostgreSQL regression #1419, and ORIE regression tests #1397. These results validate this documentation-only PR head; they do not validate PR #139's application code.
- GitHub's Cloudflare integration reported an automatic PR preview deployment for commit `06d636c` to the `ocued-staging` Worker preview URL. This is a preview deployment only; no production deployment was performed.
- Fresh Supabase staging inventory now reports `orie-ai` ACTIVE v5 (not v4), `orie-literature` v6, `ocued-intelligence` v7 and `thesis-ai-draft` v5. Migration history includes `orie_ai_usage_038` and `orie_ai_assist_040`.
- Re-read the live `orie-ai` v5 handler and shared AI/assist source. The handler still accepts `run` for presentation/ideas/assist and `speak`; `ai_opt_in: true` is the general gate. Assist inputs include thesis titles, requirements, chapter text, existing text, paragraphs, results, reference lists, originality passages and thesis chapter excerpts. Those fields are cleaned/redacted but not categorically blocked from provider prompts. Presentation and narration paths likewise accept user-supplied text. Therefore the external-data boundary remains a live risk whenever `ORIE_AI_ENABLED=on` and a provider is configured; actual environment flag and secret presence were not exposed by this inspection.
- The live handler uses caller-JWT database access via the publishable key, not the service-role key. No prompt text, student records, uploaded documents, provider secrets or usage rows were queried or sent. No provider request was made.
- Open PR inventory rechecked: #141 remains draft/open; #139 remains open/non-draft; #127, #124, #121, #116, #114, #112, #111, #103, #98, #96, #95, #94, #91, #89, #85, #72 and #38 remain open. The older Master Agent queue statements on main are stale relative to live staging; this PR's evidence must be reconciled before main is considered authoritative.
- GitHub Actions billing docs rechecked 2026-12-18: standard GitHub-hosted runners are free for public repositories; larger runners are billed. OIDC docs confirm repositories created after 2026-07-15 use immutable owner/repository IDs in default `sub` claims. Account-level billing settings remain unverified.


## OADE staging catalog audit — 2026-12-18 01:07 IST (supersedes earlier stale summary)

- Current staging project `wkmzwmhwmbzmztktnuhq` is `ACTIVE_HEALTHY`, PostgreSQL 17.12. Migration history currently includes `master_agent_control_plane_024`, `master_agent_resumable_worker`, `master_agent_worker_claim_hardening`, `orie_ai_usage_038` and `orie_ai_assist_040`.
- Current Edge Function inventory: `orie-ai` ACTIVE v5 (JWT verification on), `orie-literature` ACTIVE v6 (JWT verification on), `ocued-intelligence` ACTIVE v7 (JWT verification on), `thesis-ai-draft` ACTIVE v5 (JWT verification on). This supersedes earlier version references.
- Live catalog query confirms the three existing lifecycle RPCs are SECURITY DEFINER; each has `search_path=public, pg_temp`; `anon` EXECUTE false; `authenticated` EXECUTE true; each body contains both `auth.uid()` and `is_ocued_admin()` checks. Signatures: claim `(p_worker_id text, p_idempotency_key text)`, heartbeat `(p_task_id uuid, p_run_id uuid, p_claim_token uuid)`, finish `(p_task_id uuid, p_run_id uuid, p_claim_token uuid, p_outcome text, p_summary text, p_error_code text)`.
- All five `ocued_agent_*` tables have RLS enabled and FORCE RLS disabled. Policy counts: approvals 3, events 2, runs 3, runtime_config 1, tasks 3. Runtime config remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Live constraints include task attempt_count/max_attempts each 0..5 / 1..5; task status allowlist queued/in_progress/blocked/completed/failed/cancelled; task type allowlist repository_health/student_regression/orie_regression/documentation; task description <=8000 chars; object metadata <=16 KiB; event payload <=16 KiB and event_type regex; run attempt 1..100 and valid status/finished_at pairing; runtime concurrency 1..2 and lease 60..900 seconds. The run attempt 1..100 constraint is wider than the task retry cap; do not treat it as the retry policy.
- Unique partial idempotency indexes exist on tasks, runs, events and approvals. Claim/status/lease indexes exist on tasks and active runs. This is catalog evidence only; true race behavior still needs disposable two-session tests.
- Source/live SECURITY DEFINER search-path discrepancy remains open: migration source previously reviewed uses an empty search path, while all three live RPCs currently report `public, pg_temp`. No DDL or grants were changed. Negative authorization tests were not executed against live staging (no impersonation or writes); keep them as disposable CI tests.
- No task rows, student records, uploaded files, manuscript text, usage rows or secret values were read. The runtime config row only was read.


## 2026-12-18 — latest exact-head CI and deployed ORIE handler reconciliation

- PR #139 exact-head workflow run #1403 had 70/71 ORIE AI Council assertions passing; the sole failure was the research-ideas fake request missing the newly required `public_data_only: true`. The fixture was corrected on PR #139; latest exact-head workflows #1406, #334, #317 and #1428 were observed pending/in progress at inspection.
- Direct read-only retrieval of deployed staging `orie-ai` v5 source shows it has an `assist` action path and does not contain `ORIE_AI_PUBLIC_DATA_ONLY` or the `public_data_only` request guard. This is a confirmed deployed-code gap, not a claim about provider runtime enablement (environment values and secrets were not read).
- PR #139's current handler branch has the public-data guard for presentation/ideas/narration but does not include the deployed v5 `assist` route. A deployment based on that branch as-is risks removing assist functionality while still not proving an all-route privacy boundary. Reconcile/preserve the assist route and apply the same fail-closed gate to every text-bearing assist kind before any provider fetch.
- Updated the research-ideas fake-provider fixture to include `public_data_only: true`; exact-head rerun remains pending. No external provider calls or staging changes.


## Latest live checkpoint — 2026-12-18 04:00 IST

- Repository main: `350f18bdb1832401c3295b245472ce7c0f165068`; open PR #139 exact head `8949b870a7145ae68c9ed71a79f6fbeb19403da3` has four successful exact-head workflows (#317, #334, #1428, #1406).
- PR #139 is not ready for deployment: its new handler covers only presentation/ideas and omits the deployed staging v5 thesis-assistance route. Live v5 source was retrieved read-only. Preserve that capability or explicitly replace it before merge/deploy.
- Staging `orie-ai` v5 and `ocued-intelligence` v7 are ACTIVE; both report JWT verification enabled. The actual ORIE provider environment values were not exposed and remain unverified.
- Staging Master Agent claim/heartbeat/finish RPC definitions were retrieved directly. All require `auth.uid()` plus `is_ocued_admin()`; all are SECURITY DEFINER with live `search_path=public, pg_temp`. EXECUTE is granted to authenticated and service_role; no anon grant appeared.
- Staging runtime remains disabled with kill switch engaged (concurrency 1, lease 300 seconds). No OIDC worker function or migration 027 is present in live migration history.
- Lifecycle security review is incomplete until negative identity tests, two-session claim/lease tests and source/live search_path reconciliation are completed.
- No student/manuscript rows or documents were queried; no provider calls, writes, migrations, secrets, deployments or worker activation occurred.


## Latest implementation checkpoint — 2026-12-18 04:02 IST

- PR #139 latest head: `27f08c2771a0cd018ec22ad612e0def718b8f781`. Added explicit fail-closed handling for legacy thesis `task: assist` (503 data_policy before prompt construction/provider fetch), eight synthetic zero-fetch tests and generated-bundle parity coverage. Updated the ORIE deployment bundle and AI Council documentation.
- Previous PR #139 head `8949b870a7145ae68c9ed71a79f6fbeb19403da3` passed safe checks #317, Student Launch #334, ORIE PostgreSQL #1428 and ORIE regression #1406. Those results do not validate the newer code commit.
- New exact-head workflows for `27f08c2` were not yet returned at checkpoint time.
- Live staging remains `orie-ai` v5 and `ocued-intelligence` v7; no deployment was performed. Live Master Agent runtime remains disabled with kill switch engaged.
- No external provider calls, student/manuscript data access, database writes, migrations, secret operations or worker activation.


## OADE live checkpoint — 2026-12-18 05:08 IST (read-only)

This checkpoint supersedes stale 2026-12-16 claims below wherever they conflict with current live evidence.

- Staging project `wkmzwmhwmbzmztktnuhq` reports ACTIVE_HEALTHY. Edge Functions: `orie-ai` v5, `thesis-ai-draft` v6, `orie-literature` v6, `ocued-intelligence` v7, `orie-conference-scan` v6, `orie-conference-scheduler` v5; JWT verification is enabled for these except the scheduler (verify_jwt=false, function has its own scheduled-trigger path).
- Existing lifecycle RPCs are present: `ocued_agent_claim_next`, `ocued_agent_heartbeat`, `ocued_agent_finish`. Direct catalog inspection confirms all are SECURITY DEFINER, require non-null `auth.uid()` and `public.is_ocued_admin()`, use live `search_path=public, pg_temp`, deny anon EXECUTE and grant authenticated EXECUTE.
- Runtime row is `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. Do not enable it.
- All five control-plane tables have RLS enabled; FORCE RLS is false. Authenticated grants observed: tasks/runs/approvals SELECT+INSERT+UPDATE; events SELECT+INSERT only; runtime config SELECT only. No anon table grants appeared in the inspected grant query.
- Live constraints include task attempts 0–5 and max_attempts 1–5; run attempt 1–100 (not the effective retry ceiling); event type regex and object/16KB payload; task description 8KB; run summary 4KB; lease 60–900 seconds; concurrency 1–2. Claim implementation uses config-row locking, SKIP LOCKED, active idempotent replay for same worker/key, rejects reused keys, recovers expired leases, and only claims while attempt_count < max_attempts. Finish requeues failures only below max_attempts and otherwise marks failed. Heartbeat validates active task/run/token and lease.
- This is direct live definition/constraint/grant evidence, not a complete source-to-live migration parity proof. Negative authorization tests and real two-session concurrency tests remain outstanding. Search-path source migration discrepancy also remains unresolved; do not change live functions without reviewed migration.
- Current deployed `orie-ai` v5 contains both Presentation Studio and legacy `assist` paths. Its source requires admin, AI enablement, opt-in and usage tracking, but the separate public-data guard in the newer PR source is not present in deployed v5. No provider env values/secrets were inspected. No provider calls or document access occurred.
- PR #139 head commit `27f08c2771a0cd018ec22ad612e0def718b8f781`: safe checks and Student Launch passed; PostgreSQL regression passed; ORIE regression run #1410 failed in `tests/orie/orie_ai.test.mjs` at the new source/bundle assertion with `ReferenceError: handlerSource is not defined`. The failing test needs a scoped source read or an assertion that uses an actually defined binding before the PR can be considered green.
- PR #139 must preserve the deployed v5 assist API while keeping all student/manuscript content out of external provider calls. Its fail-closed assist response is source-only and is not deployed.
- No independent worker, worker credential, model-driven coding endpoint or task-level Telegram worker exists. `ocued-intelligence` v7 remains a read-only status gateway. No database writes, migrations, deployment, secrets operations or paid resources were used.



### Follow-up — 2026-12-18 05:08 IST

- The failing PR #139 ORIE regression assertion was traced to `handlerSource` being referenced without declaration in the merged PR test file. Added an explicit `readFileSync` binding for `supabase/functions/orie-ai/handler.ts` in the ORIE feature branch test, commit `57d3535d6e03cf4031f194cf121a9a71aaa69f79`.
- The exact PR #139 workflow lookup for this new commit returned no runs yet (neither `push` nor `pull_request`). Do not call this test fixed/green until a workflow actually executes.
- The PR #139 branch comparison against `main` reports 5 commits ahead, 0 behind; the 5-commit diff includes the Presentation Studio, the assist fail-closed response, deployment bundle, tests and associated UI/docs. Review the visible `index.html` and ORIE CSS changes against the binding design-preservation directive before merge.


## OADE live checkpoint — 2026-12-18 06:09 IST (current evidence supersedes older entries)

- GitHub main is `350f18bdb1832401c3295b245472ce7c0f165068`. Open PR #139 is at `f49078788df6d089ef63c00393351aec4cf845e5`, open and mergeable. Its exact-head workflows all passed: OcuEd safe checks #330, Student Launch #347, ORIE PostgreSQL #1441 and ORIE regression #1419. Links: https://github.com/pbpasha/ocued-website/actions/runs/50193307319, https://github.com/pbpasha/ocued-website/actions/runs/50193307332, https://github.com/pbpasha/ocued-website/actions/runs/50193307336, https://github.com/pbpasha/ocued-website/actions/runs/50193307396.
- Current staging inventory (read-only): `orie-ai` ACTIVE v6 (JWT verification true), `orie-literature` ACTIVE v7, `ocued-intelligence` ACTIVE v8 (JWT verification true), `thesis-ai-draft` ACTIVE v7, `orie-conference-scan` ACTIVE v7, and `orie-conference-scheduler` ACTIVE v6 (JWT verification false). Migration history includes Master Agent 024–026 and ORIE AI usage/assist migrations 039–040.
- The owner’s current instruction for this development run is explicit: **do not send student or manuscript data to an external model**. This restriction supersedes the older option-B note on the PR #139 branch for any student/manuscript payload. No provider request or student/manuscript data access occurred in this run. Do not infer provider enablement from function ACTIVE status; the actual provider environment values were not read.
- Live `ocued-intelligence` v8 source remains a read-only caller-JWT/admin-gated gateway: caller JWT is forwarded with the publishable key; no service-role key, AI provider, arbitrary RPC/SQL or write action is exposed. It is not a queue worker.
- Staging lifecycle RPCs are present. Live definitions for claim/heartbeat/finish are SECURITY DEFINER, require `auth.uid()` and `is_ocued_admin()`, deny anon EXECUTE and grant authenticated EXECUTE. Live function config is `search_path=public, pg_temp`. Runtime remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Source migrations 024–026 are on the PR #72 foundation branch, not current main. Migration 025/026 set SECURITY DEFINER `search_path=''`; live catalog reports `public, pg_temp`. This is a verified source/live configuration drift requiring a reviewed migration decision; no live change was made. Five control-plane tables have RLS enabled, FORCE RLS disabled, and policy counts 3/2/3/1/3. Task attempt_count/max_attempts are capped at five; run.attempt has a separate schema cap of 100. Claim/finish logic enforces the task cap, expired-lease recovery and exponential backoff capped at 900 seconds.
- PR dependency chain remains #89 → #91 → #94; PR #72 supplies the control-plane foundation and PR #38 overlaps the existing Intelligence work. Do not create duplicate tables or a second Intelligence panel. PR #141 is the current documentation checkpoint; #127/#124/#96 contain related evidence. PR #95 is optional PR/CI Telegram only; no task-level worker notifications exist.
- The source-to-live audit is not complete: negative authorization tests for anon/non-admin and genuine two-session concurrency/duplicate-claim tests still need to be executed in disposable PostgreSQL. No live mutating tests are permitted.
- Zero-cost note: GitHub confirms standard hosted runners are free for public repositories; larger runners are billed and storage has separate limits. Account-level billing controls remain unverified. See https://docs.github.com/en/actions/concepts/billing-and-usage (checked 2026-12-18).
