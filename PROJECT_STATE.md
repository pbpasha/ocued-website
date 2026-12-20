## Latest exact-head CI finding — 2026-12-18

- Final documentation head 3297e3e9d4d14e46f159ba41d2c8ca1fdbecd9a9 started four checks. Provider-free application regression failed at staging-live-audit.test.mjs:14 with an assertion mismatch, not a syntax error.
- The assertion expected the phrase 'migrations 025/026 declare empty search_path', while the canonical checkpoint says 'migration sources specify an empty path'. Updated the assertion to match the actual evidence wording; no policy or implementation was relaxed.
- Correction commit: 68cb21ab296b03d94b410e2ad9bb8a6cc74bb3f9. Exact-head CI must complete before validation is marked green.
## Latest run — 2026-12-18 13:05 IST

- PR #146 safe-check run #381 failed at tests/oade/staging-live-audit.test.mjs:14 because two assertions were joined by literal backslash-n text, causing a JavaScript SyntaxError before tests ran.
- Replaced the literal separator with an actual line break and re-fetched the branch file to verify separate JavaScript statements. Correction commit: 8dd8dac25c71deffc2f9d6c6da9a897fb6d1a2bc. Exact-head CI remains to be verified; no pass is claimed.
- Reconfirmed project mapping: staging wkmzwmhwmbzmztktnuhq (ap-south-1); production lnmkirecnigsybzbcqeg (ap-northeast-1). SQL in this run targeted staging only.
- Re-read all three live lifecycle functions: SECURITY DEFINER, auth.uid() plus is_ocued_admin() checks, search_path public, pg_temp, anon EXECUTE denied, authenticated EXECUTE granted.
- Migration source/live search-path discrepancy remains open; no DDL was applied.
- PR #144 proposes external Cloudflare Workers AI for private thesis/manuscript material, conflicting with the active OADE hard gate. PR #139 blocks external AI for these routes. No provider request was made.
- No database writes, migrations, deployments, secret operations, external provider calls, student/manuscript access or worker activation.
# OcuEd — durable project state

**Checkpoint:** 2026-12-18  
**Repository:** https://github.com/pbpasha/ocued-website  
**Default branch:** `main`  
**Current documentation branch:** `automation/oade-20261218-staging-live-audit` (proposed checkpoint PR #146)  
**Production Supabase project:** `lnmkirecnigsybzbcqeg`  
**Staging Supabase project:** `wkmzwmhwmbzmztktnuhq`



## Verified live checkpoint — 2026-12-18 12:10 IST

- Current main inspected at `676485576e272e1ef3f583c28b1a74d21ab37cd9` (latest commit observed during this run).
- PR #146 exact-head safe-check run failed because `staging-live-audit.test.mjs` contained literal `\\n` characters between two assertions, causing a JavaScript SyntaxError before the suite ran. Corrected the source in commits `26143fe7014efa3cc6becc442ea6bc86e28445d8` and `b4ec431d828852e308d74c1a56706bbac490a741`; the second correction removed a remaining escaped separator. The new exact-head CI result is pending.
- Supabase project identity was checked before database inspection: staging is `wkmzwmhwmbzmztktnuhq` (ap-south-1); production is `lnmkirecnigsybzbcqeg`. All SQL in this checkpoint targeted staging only.
- Staging Edge Functions observed ACTIVE: `ocued-intelligence` v8, `orie-ai` v7, `thesis-ai-draft` v7, `orie-literature` v7, `orie-conference-scan` v7, `orie-conference-scheduler` v6 (scheduler JWT verification false; others true).
- Staging migration history includes `master_agent_control_plane_024`, `master_agent_resumable_worker`, and `master_agent_worker_claim_hardening`. Exact sources were located on PR #72 branch `feature/ocued-master-agent-worker-foundation`: `20261215_024_master_agent_control_plane.sql`, `20261216_025_master_agent_resumable_worker.sql`, `20261216_026_master_agent_worker_claim_hardening.sql`. Reviewed table constraints, policies, grants and lifecycle logic match the live catalog; the material source/live discrepancy is SECURITY DEFINER `search_path`: migrations 025/026 declare an empty path, while live RPCs report `public, pg_temp`. Do not silently change staging; retain this as a reviewed migration/deployment reconciliation item.
- Live `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` are SECURITY DEFINER, require `auth.uid()` and `public.is_ocued_admin()`, deny anon EXECUTE and grant authenticated EXECUTE. All three currently use `search_path=public, pg_temp`.
- All five `ocued_agent_*` tables inspected have RLS enabled and FORCE RLS disabled. Twelve policies target authenticated admins. Events have SELECT/INSERT policies; no UPDATE/DELETE policy was observed.
- Live constraints: task attempts 0–5; max_attempts 1–5; task descriptions <=8000 chars; task/run metadata and event payload <=16384 bytes; event payload must be a JSON object; run attempt 1–100; runtime lease 60–900 seconds; max concurrency 1–2. The task retry cap is five, not the separate run-attempt cap.
- Claim implementation uses singleton runtime-row locking, `FOR UPDATE SKIP LOCKED`, active-claim idempotent replay for matching worker/key, consumed-key rejection, expired-lease recovery and exponential backoff capped at 900 seconds. Finish enforces the task retry cap. PR #96 already contains a deterministic two-session disposable-PostgreSQL race harness; its exact-head CI result must be verified before this behavior is considered proven.
- Runtime row remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Live `ocued-intelligence` v8 is a caller-JWT/publishable-key, admin-gated read-only gateway. Its `master_agent_status` implementation currently hardcodes runtime disabled and does not query the live runtime row or expose heartbeat timestamps. It returns aggregate counts only; no task descriptions or manuscript text.
- No worker credential path was proven. Do not infer GitHub OIDC is accepted by Supabase Auth, and do not use a service-role key or long-lived personal JWT as a substitute.
- Repository search connector returned issue results rather than a complete open-PR inventory; PR state must be rechecked through GitHub's Pull Requests view/API before consolidation decisions. Do not rely on stale PR lists in this file.
- This checkpoint was read-only against Supabase. No migration, deployment, secret operation, provider call or worker activation occurred.

This file is the first stop for every new development session. Update it at the end of each meaningful batch. Never infer live state from an old handover document when a current API or deployment check is available.

## Operating rules

- Owner's standing instruction: proceed with routine implementation without repeatedly asking for permission or sending progress chatter.
- Use a development branch and staging for changes. Do not commit routine work directly to `main`.
- Never deploy to production, apply production migrations, alter production security policies, rotate/change secrets, delete data, publish sensitive student/manuscript material, or incur paid costs without explicit owner approval.
- No paid AI API, subscription, third-party licence or new Supabase project. Current owner-approved AI routing (2026-12-18): Gemini free tier for public material only; Cloudflare Workers AI free allocation for private thesis material only; Groq/OpenRouter prohibited. This supersedes the earlier provider-neutral/empty-registry default for ORIE AI. AI remains optional when providers are unavailable.
- Never claim tests, live access, deployments, references or data verification that did not actually happen.
- Do not expose student identifiers, contact information, manuscript text, credentials or secret values in logs, tasks, Git or chat.
- Preserve the existing OcuEd Intelligence panel and `ocued_agent_*` control plane. Do not build a duplicate Command Centre or duplicate tables.
- **Owner's standing instruction (2026-12-16): EVERYTHING MUST BE ZERO COST.** No paid API, subscription, licence, paid plan upgrade, paid Supabase feature (for example database branching, compute add-ons, PITR, extra projects), paid Cloudflare feature or paid CI minutes. Use only free tiers already in place, browser-native features and free open-source code. If a task can only be done with something that costs money, record it as BLOCKED in TASK_QUEUE.md and ask the owner instead of doing it.
- **Owner's design directive (2026-12-16): `docs/DESIGN_PRESERVATION_DIRECTIVE.md` is binding and takes precedence over any UI preference** (brand colours Navy #0B2D4D, Teal #00A79D, Blue #08A0E9; logo, typography, sidebar, dashboards, components, icons and navigation locked).
- **Owner's standing instruction (2026-12-16): do not change the existing design.** Keep every existing colour, font, spacing, layout, icon, component style and page pattern exactly as it is. New screens and features must reuse the styles and components already in `index.html`, `assets/css/` and `docs/BRAND.md`; do not introduce new colours, themes or visual patterns. Any visual change needs the owner's explicit approval first. Run `node tests/assets/assets.test.mjs` before every change to confirm brand colours are unchanged.

## Verified current state

### GitHub

- Repository exists and is public: `pbpasha/ocued-website`.
- Default branch is `main`; latest inspected main commit: `676485576e272e1ef3f583c28b1a74d21ab37cd9`.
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
- `ocued-intelligence` Edge Function was ACTIVE v8 at the 2026-12-18 live inspection with JWT verification enabled.
- `thesis-ai-draft` was ACTIVE v7 at the 2026-12-18 live inspection with JWT verification enabled.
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
- Superseded by the verified live checkpoint above: `ocued_agent_claim_next`, `ocued_agent_heartbeat` and `ocued_agent_finish` exist in staging. Do not use this preliminary 2026-12-16 observation as current evidence.
- This was a preliminary catalog inspection only. Constraints, function definitions, migration parity and negative authorization tests still need a full source-to-live audit. No writes were performed.

## Architecture decision

Separate the system into three responsibilities:

1. **ChatGPT:** human-facing planning, implementation support, code review and approval interface. A chat is not a persistent background process.
2. **OcuEd durable control plane:** Supabase task/run/event/approval records, visible in the existing admin Intelligence panel. It records work and approvals; it does not itself execute code.
3. **Independent worker:** a separately deployed, bounded runner that claims approved tasks, performs permitted work, records results and can resume after a chat closes. This is not yet implemented or enabled.

**First stage is now active:** GitHub Actions workflow `.github/workflows/ocued-safe-checks.yml` runs provider-free application regression tests on pull requests, manual dispatch, pushes to `main`, and daily at 02:17 UTC. Its successful PR run #4 completed on 2026-12-16 (run ID `49700127446`). It has read-only repository permissions, no Supabase credentials, no production access and no AI provider. Dedicated Student Launch and ORIE PostgreSQL workflows also passed on the same PR head.

This is a real scheduled CI runner, not yet the Supabase task-queue worker or an autonomous coding agent. It validates the repository but does not claim/complete `ocued_agent_tasks`, edit source code by itself, or generate code. A true task worker still needs a proven least-privilege staging credential path compatible with the existing authenticated-admin lifecycle RPCs; model-driven coding additionally needs an explicitly authorised model endpoint. Atomic lifecycle RPCs already exist in staging. Do not imply that a ChatGPT subscription is a website API credential.

ORIE AI provider policy is now owner-approved as recorded below: Gemini for public material; Cloudflare Workers AI for private material; Groq/OpenRouter refused. This policy does not itself mean provider secrets are configured or that staging/production has been deployed. Do not add paid providers or billing.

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

## Owner decision 2026-12-18 07:35 IST — ORIE AI: Gemini for public material, Cloudflare for private

Two free AIs only. Gemini (free tier) receives public material only (typed topics, published records, research ideas).
Cloudflare Workers AI receives everything private (thesis text, statistics, reference lists, similarity checks, final review,
Thesis AI drafts, uploaded PDFs, thesis-defence and case presentations). Groq and OpenRouter are not used. Supersedes the
earlier 2026-12-18 block and option-B entries. Details: docs/orie/AI_COUNCIL.md. Changing this needs a new owner decision.
