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

## 2026-12-20 — Guardian / Intelligence integration work in progress

- Created development branch `feature/guardian-intelligence-integration` from current `main`; production was not touched.
- Added an admin-only Intelligence overview panel to the existing Admin Command Centre. It uses the current signed-in Supabase client and aggregate exact-count queries under existing RLS for thesis requests, profiles, manual thesis projects and payment records. It does not fetch student-level fields or perform writes.
- Added `assets/js/intelligence.js` and `tests/production/intelligence_ui.test.mjs`; wired syntax and safety checks into the existing provider-free CI workflow.
- Guardian uptime/Telegram delivery is deliberately labelled as not yet connected in the UI. No authenticated status-feed endpoint has been verified, so the panel does not claim live Guardian health.
- Not yet validated: local asset regression suite, CI run, staging browser session, or end-to-end administrator access. Do not mark the feature complete or merge/deploy until those checks pass.
- No database migrations, Edge Function deployments, Worker changes, secret changes, production actions or paid services were performed in this batch.

- **Guardian status feed connected (2026-12-20):** Cloudflare Worker `ocued-autopublisher` now exposes a read-only `GET /guardian/status` endpoint. It returns only the two latest health states, timestamps and short HTTP details from D1; it exposes no Telegram credentials, student data, thesis content or publishing records. CORS is read-only GET and responses are `no-store`.
- The existing Intelligence panel fetches that endpoint with `credentials: 'omit'` and renders Website and Supabase Auth status. Supabase HTTP 401/403 responses count as reachable/UP (service is responding but requires authentication); other non-2xx responses remain DOWN.
- Cloudflare deployment API confirmed Worker versions were uploaded successfully at 2026-12-20 13:47:33Z and 13:48:26Z. This verifies deployment acceptance, not a successful live HTTP read of the new endpoint or a verified cron execution.
- Latest recorded Guardian check before the endpoint was connected: website returned HTTP 404 and Supabase Auth returned HTTP 401. The 401 mapping has been corrected; the website 404 remains a real unresolved availability/path issue and must not be shown as UP.


## 2026-12-20 — Guardian AI and health-probe reliability update

- Updated production Cloudflare Worker `ocued-autopublisher` (deployment/version 27, accepted 2026-12-20 16:06:35 UTC). Existing AI and D1 bindings and both Telegram secret bindings remain present; both cron schedules remain configured (`*/15 * * * *` and `30 2 * * *`).
- Confirmed the prior AI failure cause with a direct Workers AI inference test: `@cf/zai-org/glm-4.7-flash` returned `choices[0].message.content = null`, only reasoning text, and `finish_reason=length`. This is why the old extractor returned an empty draft.
- Replaced that model call with tested, non-reasoning Workers AI models: primary `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, fallback `@cf/meta/llama-3.2-3b-instruct`. Both returned non-empty chat-completion content in direct inference tests (0.91 and 0.55 neurons respectively). The Worker now tries the fallback and refuses to save a post if no usable content (at least 80 characters) is returned. Admin approval remains required; Instagram publishing remains OFF.
- Improved Guardian website probe to send an HTML Accept header and try `/index.html` only when root returns 404; status detail identifies the fallback path. This avoids marking a reachable static site DOWN solely because the root probe differs from browser navigation.
- Verified after deployment that AI and D1 bindings, both Telegram secret bindings, and both existing cron schedules remain configured. Deployment acceptance is confirmed; next scheduled Guardian run and Telegram AI-draft end-to-end interaction still require live verification.
- PR #158 branch checks passed on commit `40ccca49f4c6d34e5953e8152478f8478bfb0669`: provider-free safe checks, Student Launch browser regression, ORIE regression tests, and ORIE PostgreSQL regression. The new Intelligence UI still needs a staging-specific administrator smoke test.
- No Supabase database/schema/RLS changes, no production OcuEd website deployment, no Instagram publishing, and no paid services.
