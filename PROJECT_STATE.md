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
- The earlier catalog query did not find worker RPCs. A fresh live read-only inspection on 2026-12-16 supersedes that result: `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` are present in staging. Their definitions and grants were inspected; a complete source-to-live and negative authorization audit remains pending.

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


## OADE live verification update — 2026-12-16

### Staging control plane

- Staging project `wkmzwmhwmbzmztktnuhq` is `ACTIVE_HEALTHY` (PostgreSQL 17.12).
- Five Master Agent tables are present with RLS enabled: `ocued_agent_tasks`, `ocued_agent_runs`, `ocued_agent_events`, `ocued_agent_approvals`, and `ocued_agent_runtime_config`. The four task/run/event/approval tables were empty at inspection; the singleton runtime config contains one row.
- Live RPCs present: `ocued_agent_claim_next(text,text)`, `ocued_agent_heartbeat(uuid,uuid,uuid)`, and `ocued_agent_finish(uuid,uuid,uuid,text,text,text)`. The functions are SECURITY DEFINER with `search_path` set to `public, pg_temp`; each checks `auth.uid()` and `is_ocued_admin()` before work. `anon` EXECUTE is false; `authenticated` and `service_role` EXECUTE are true.
- Runtime config is safely disabled: `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- The corresponding migration source files `20261216_025_master_agent_resumable_worker.sql` and `20261216_026_master_agent_worker_claim_hardening.sql` exist on the open PR #38 branch `work/ocued-intelligence-zero-cost`. Full source-to-live parity, constraint/grant/RLS review and negative authorization/replay tests remain required before enabling any worker.
- `ocued-intelligence` is ACTIVE v4 and remains a read-only, caller-JWT/admin-gated status gateway. It does not poll the task queue or execute code. No independent worker is deployed or active.

### OcuEd Autonomous Development Engine

- The existing hourly ChatGPT automation has been retitled and its instructions updated to prioritize the OADE, inspect the durable queue and open PRs, implement safe development tasks, and report only verified evidence. It remains enabled hourly in Asia/Kolkata.
- PR #94 contains the provider-free fixed-command adapter, strict claim-envelope validation and 120-second process timeout in a stacked PR chain. Its head commit `250c670d56de431df9217a5fe44a25b4d08e53d1` passed OcuEd autonomous safe checks (run #81, GitHub Actions run `49766225319`). The PR chain still needs consolidation/review; no merge was performed.
- PR #95 adds an optional GitHub Actions Telegram bridge for PR-opened and safe-CI-completed events. The notification workflow passed (run #1), but its log confirms delivery was skipped because the two repository secrets are not configured. Task-level completed/blocked notifications are not yet connected.
- On PR #95 head `bca3f368dc2d5cdfced11ae593e512764d18b144`, OcuEd autonomous safe checks passed (run #89). The Student Launch UI/browser job passed, but its PostgreSQL RLS job failed because the isolated local PostgreSQL fixture lacks Supabase `storage.foldername(text)`. The ORIE PostgreSQL job failed during `apt-get update` because the runner's Microsoft package source returned HTTP 403. These failures are recorded, not treated as passing.
- No external model provider or API key is configured for an independent worker. The hourly ChatGPT automation is the current AI coding path; the ChatGPT subscription does not provide a general website API credential. No new paid service, VPS, licence, Supabase project or production resource was created.

### Remaining activation blockers

1. Finish the source-to-live security and migration parity audit for the staging RPCs.
2. Implement a secure worker runtime and least-privilege credential path that can authenticate to staging without exposing a service-role key or depending on a long-lived personal JWT.
3. Decide and verify a genuinely zero-additional-cost execution/model path. No free model endpoint or independent runtime is currently configured.
4. Configure the two Telegram Actions secrets to enable PR/CI notifications; task-level worker events require the worker integration.
5. Keep the runtime disabled until the above checks and an explicit staging enablement decision are complete. Production remains protected.
