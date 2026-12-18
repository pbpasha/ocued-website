## OADE automation run — 2026-12-18 10:07 IST

- Canonical GitHub main is now `676485576e272e1ef3f583c28b1a74d21ab37cd9`; PR #145 (student document upload workflow) is merged on main. This supersedes the historical main SHA `350f18bdb1832401c3295b245472ce7c0f165068` recorded in earlier PR #142 descriptions.
- Current PR inventory re-read: #142 is open/draft at head `58bdfe4e470155239a7aa97d125bde8837684dfd`; #143 is open at `0043da80a4b3c1a3f08d36b4bf1afe5549d6aaf9`; #144 is open and proposes Cloudflare Workers AI for private thesis/manuscript content; #139 remains open. #89 → #91 → #94 remain stacked; #96 remains stacked on #72; #114 remains a draft worker proposal.
- Exact-head PR #142 workflows: Student Launch, ORIE regression and ORIE PostgreSQL passed; OcuEd safe checks failed in `tests/oade/durable-state-consistency.test.mjs:56` because the assertion expected the literal phrase `Cloudflare Workers AI is still an external model endpoint`, which the queue does not contain. The actual queue already states that PR #144's private-data route conflicts with the current external-model prohibition and says `Treat as blocked`. The assertion is corrected in this run to test the actual durable policy wording.
- Exact-head PR #143 has all four workflows successful: safe checks, Student Launch, ORIE regression and ORIE PostgreSQL.
- Correct staging project verified again: `wkmzwmhwmbzmztktnuhq` (OcuEd-Staging, ACTIVE_HEALTHY, ap-south-1). Production is `lnmkirecnigsybzbcqeg`; no production queries were used in this run.
- Staging migration history includes Master Agent migrations `master_agent_control_plane_024`, `master_agent_resumable_worker` and `master_agent_worker_claim_hardening`. Live claim/heartbeat/finish definitions were read. Each is SECURITY DEFINER, checks `auth.uid() IS NOT NULL AND public.is_ocued_admin()`, and uses live `search_path=public, pg_temp`. The runtime row remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Claim uses a locked singleton runtime row, `FOR UPDATE SKIP LOCKED`, same-worker/same-key active-claim replay, consumed-key rejection, expired-lease recovery, task retry cap and 900-second maximum exponential delay. Heartbeat checks active task/run/token/lease and emits an event. Finish validates task/run/token/lease and enforces bounded task retries. No task rows or student/manuscript data were queried.
- Worker identity remains unproven: OIDC subject validation can authenticate a GitHub workflow, but the existing Supabase RPCs require a Supabase authenticated administrator JWT. service_role EXECUTE does not bypass their in-function `auth.uid()`/admin guard. PR #114's broad service-role credential is not least privilege. No worker deployment or activation.
- Current execution policy explicitly prohibits sending student/manuscript data to any external model. PR #144's Cloudflare Workers AI route for private content is therefore blocked under this run's hard gate despite the PR description's earlier owner decision. No provider requests, secrets, deployment or configuration changes.
- GitHub public-repository standard hosted runners are free; larger runners and some storage/usage remain separately billable. GitHub OIDC docs state repositories created after 2026-07-15 use immutable owner/repository IDs in default subject claims. Account-level billing was not inspected.
- No live writes, migrations, secrets, production changes, worker activation, provider calls or paid resources.

## OADE automation verification — 2026-12-17 22:09 IST

- Re-read the canonical open-PR inventory and the current main-based reconciliation branch. PR #127 remains open and unmerged; its branch is 39 commits ahead and 9 behind the current main base reported by GitHub compare. Do not treat the earlier main SHA in historical notes as current.
- Verified all four GitHub Actions workflows completed successfully on PR #127 head `76f6a549d28cda20012fcc3f19c82b267ccf39ce`: OcuEd autonomous safe checks #294 (run ID 50090814130), Student Launch #311 (50090814360), ORIE PostgreSQL #1409 (50090814019), and ORIE regression #1387 (50090814317).
- Live staging read-only query confirms the five Master Agent tables all have RLS enabled (3/3/2/3/1 policies respectively); FORCE ROW LEVEL SECURITY is false on all five. Runtime remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- Live definitions for claim, heartbeat and finish were re-read. All three are SECURITY DEFINER, use live `search_path=public, pg_temp`, deny anon EXECUTE and grant authenticated EXECUTE. Their bodies require a signed-in user and `is_ocued_admin()`; service-role EXECUTE alone does not satisfy that identity guard.
- The migration history includes control-plane/resumable-worker migrations. The proposed OIDC worker function is not deployed; `ocued-intelligence` remains the existing gateway. No worker was activated.
- Public GitHub documentation checked 2026-12-17: standard hosted runners are free for public repositories; larger runners are billed. OIDC immutable default subject claims apply to repositories created after 2026-07-15 and include owner/repository IDs. Account-level billing remains unverified.
- No database writes, migrations, secret operations, production changes, model calls, student/manuscript data access or paid resources. No merge or branch retarget performed.

## Final evidence addendum — 2026-12-17 21:07 IST

- Current PR metadata: #72 remains open and GitHub reports mergeable=false; #96 is open/mergeable=true with current head `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6`; #127 is open/mergeable=true with updated documentation head `f8f5fa0df603dbb4442a29b5dd3b5f4a718b082e`.
- No Actions run is currently associated with the latest documentation-only PR #127 head; do not claim CI validation for these three doc commits. Earlier exact head `9c141230...` passed all four workflows.
- Fresh live index inspection confirms unique partial idempotency indexes for tasks, runs, events and approvals, plus an active-run lease index and queue-claim index. Live task constraints cap attempts/max_attempts at 5, task type is allowlisted, event payloads and metadata are bounded, runtime lease is constrained to 60–900 seconds and concurrency to 1–2.
- Live table grants show no anon table privileges in the inspected control-plane tables. Authenticated grants are limited by the admin RLS policies; events expose INSERT/SELECT only. service_role has broad table privileges and must remain server-side.
- This confirms schema-level idempotency/claim support, but does not substitute for a true multi-session race test or negative JWT authorization tests. Those must be validated in disposable PostgreSQL CI.
- No branch retarget, merge, force push, staging write, migration, deployment, secret operation or paid resource was used.

## PR-chain review — 2026-12-17 21:06 IST

- Compared #89 against current main: its branch is 10 commits ahead and 78 behind, with a seven-file, provider-free executor change (executor, tests, docs, workflow and durable records). The current branch remains mergeable according to PR metadata.
- Compared #91 against #89: #91 is exactly six commits ahead of #89 with no behind commits; it tightens the same executor and tests. Its current head safe-check run #70 passed.
- Compared #94 against #91: #94 is exactly six commits ahead of #91 with no behind commits; it adds bounded execution/operations documentation and tests. Its current head safe-check run #81 passed.
- #89 exact head passed four workflows: safe #66, Student Launch #152, ORIE PostgreSQL #1146, ORIE regression #1162. #91 exact head safe #70 passed. #94 exact head safe #81 passed. This confirms a clean dependency chain but does not replace review of all inherited changes against current main.
- Compared #38 against main: 49 commits ahead and 110 behind, with overlap in `index.html`, `assets/js/intelligence.js`, generated deployment SQL, and Master Agent migrations 024–026 already represented by #72. A comment was posted on #38 documenting that it should not be integrated as a second Intelligence/control-plane implementation. #38 remains a draft; no PR was closed.
- The mainline integration candidate remains #72. The executor chain remains #89 → #91 → #94. PR #96 exact head has safe #291 and PostgreSQL #1406 green; it remains stacked on #72.
- Next safe integration work is a reviewed consolidation plan for #72 + executor chain, not another duplicate implementation. No branch was force-updated, retargeted or merged.

## Fresh automation checkpoint — 2026-12-17 21:05 IST

- Canonical GitHub API reports default branch `main` at `a60a7581412422dd36a637c3dc51df70e857d5ba`. This is newer than the main SHA recorded in the earlier checkpoint text below.
- Current open PR inventory was re-read. The executor chain is still open and correctly stacked: #89 targets `main`, #91 targets #89's branch, and #94 targets #91's branch. Their current heads are respectively `4364e5f2fe1e73deff276e8864cad2e1977b4307`, `e9a35972e434c181fcb521f787dc6fa9b87fd273`, and `250c670d56de431df9217a5fe44a25b4d08e53d1`. Do not retarget or merge the chain until the dependency diffs are reviewed together.
- PR #96's canonical current head is `d94ad0c1c80664ebfc5d2a7ae4c6ace91effd7e6`, based on `feature/ocued-master-agent-worker-foundation`. Exact-head safe checks run #291 and ORIE PostgreSQL run #1406 both completed successfully. This supersedes earlier statements that PostgreSQL validation for this exact SHA was pending. Do not attribute later SHAs mentioned in older chat reports to the current PR head unless GitHub confirms them.
- PR #127 remains the existing main-based documentation reconciliation PR at head `9c1412300d9a4c73478955692ea4007e6564c293`; all four workflows for that exact head passed: safe #244, Student Launch #288, ORIE regression #1372, PostgreSQL #1338. It is still open and unmerged.
- Live OcuEd-Staging project `wkmzwmhwmbzmztktnuhq` is ACTIVE_HEALTHY. All five `ocued_agent_*` tables exist and have RLS enabled; inspected policies are scoped to authenticated administrators. Events have authenticated INSERT/SELECT policies only. FORCE ROW LEVEL SECURITY is false on these tables.
- Live `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` are SECURITY DEFINER with `search_path=public, pg_temp`; anon EXECUTE is false, authenticated and service_role EXECUTE are true. Each function body explicitly rejects requests unless `auth.uid()` is non-null and `public.is_ocued_admin()` is true. Therefore service_role EXECUTE is not, by itself, a usable worker identity. Claim uses a row lock on the singleton runtime config, `FOR UPDATE SKIP LOCKED` for expired-lease recovery and task selection, idempotent active-claim replay, and a concurrency ceiling. Finish checks task/run/token/lease consistency and bounds retry scheduling. Heartbeat requires an active unexpired task/run claim and records an event.
- Live runtime config was read directly: `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. No task rows or student/manuscript data were read.
- Staging migration history contains the Master Agent control-plane and resumable-worker migrations (024–026). The migration named `manual_thesis_references_quality_027` is unrelated to the proposed OIDC worker gateway. No `ocued-agent-worker` Edge Function exists; `ocued-intelligence` v4 remains active with JWT verification.
- PR #114 is still a draft source proposal, not a deployed worker. Its worker authorization migration and gateway are not live. No credentials, secrets, migration, or deployment were changed.
- OcuEd repository was created 2026-12-11, so GitHub's post-2026-07-15 immutable OIDC subject format applies. Its documented shape includes owner ID 266500118 and repository ID 1492699147. Validate the exact audience, immutable subject, workflow/ref/event and numeric claims; reject redirects on token exchange.
- The public repository's standard GitHub-hosted runners are free; larger runners are billed. This does not prove account-wide billing settings or storage are free. No billing settings were changed.
- This run was read-only against staging and GitHub except for documentation commits on the existing PR #127 branch. No database writes/migrations, deployments, secrets, production changes, worker activation, model calls or paid resources.

## Current verified OADE status — 2026-12-17

## 2026-12-17 — fresh live catalog verification (read-only)

- Re-queried OcuEd-Staging project `wkmzwmhwmbzmztktnuhq`; project status is ACTIVE_HEALTHY.
- Live definitions for `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` were inspected. All three are SECURITY DEFINER, explicitly check `auth.uid() IS NOT NULL AND public.is_ocued_admin()`, deny anon EXECUTE, and grant EXECUTE to authenticated and service_role.
- All three live function configurations are `search_path=public, pg_temp`. The proposed worker must not treat service_role EXECUTE alone as sufficient: the current function bodies reject requests without an authenticated administrator identity.
- Live runtime config remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- RLS policies inspected are admin-gated for authenticated users. The events table exposes authenticated INSERT/SELECT policies only; no authenticated UPDATE/DELETE policy was found. Relevant table constraints include task status/type/priority/attempt bounds, run status/attempt bounds, approval status/action checks, event actor/type/payload checks, and singleton/lease/concurrency checks.
- Staging migration history contains the existing control-plane migrations (024–026). The proposed OIDC worker authorization migration/function is not live. The separate Manual Thesis migration named `manual_thesis_references_quality_027` is present; do not confuse that with the proposed worker gateway.
- No task rows, student records, manuscript content, credentials or secrets were queried. No database writes or migrations were performed.
 (supersedes historical snapshot below)

## 2026-12-17 — OADE exact-head CI revalidation

- Re-queried GitHub Actions for PR #127 head `6639063ba2789506e2f4c1ddfe8ef6909b75f3a9` (not the earlier failing head `02d39f1d4beb859a7e2245c695d0136d934f5716`). All four workflows completed successfully: OcuEd autonomous safe checks #236, Student launch #285, ORIE regression #1352, and ORIE PostgreSQL #1318.
- The earlier run #234 failure remains historical; the corrected exact head is green. The durable-state regression correction is therefore CI-validated on this head.
- PR #96 head `ccb653cce9442029173e3632a341ce07ec8a0bbf` has OcuEd safe checks #231 passing, but the retrieved exact-head run list did not include the dedicated ORIE PostgreSQL workflow. Its concurrent PostgreSQL test must not be called passed until that workflow validates the current head.
- Rechecked staging migrations: control-plane migrations 024, 025 and 026 are recorded; proposed worker migration 027 is not recorded. Read-only live function definitions still require signed-in admin identity and use `search_path=public, pg_temp`. The worker's migration/authorization helper remains source-only and undeployed.
- No database writes, migrations, deployments, secret operations, worker activation, production changes or student/manuscript data access.



## 2026-12-17 — safe-check syntax regression corrected

- GitHub Actions run 234 on PR #127 exact head `02d39f1d4beb859a7e2245c695d0136d934f5716` failed before application suites because the new durable-state test contained a literal escaped newline between assertions.
- Corrected the test to use explicit string-inclusion assertions for immutable OIDC subject identity and a content-based changelog heading check (newest entries are prepended).
- The failure was isolated to the new OADE test; no application or database test had run in that job. A new exact-head CI run is required before marking the correction passed.
- No database writes, migrations, deployments, secrets, student/manuscript access or paid resources.

This addendum is authoritative for the current run. Older statements later in this file that say the claim/heartbeat/finish RPCs do not exist, or that atomic task claiming is still missing, are historical and superseded.

### Live staging re-check (read-only)
- Project: OcuEd-Staging `wkmzwmhwmbzmztktnuhq`.
- `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` all exist in `public` and are SECURITY DEFINER.
- Live ACL check: anonymous EXECUTE is false and authenticated EXECUTE is true for all three.
- Live function configuration reports `search_path=public, pg_temp` for all three; the migration-source empty-search-path discrepancy remains a reviewed migration issue, not permission to modify the database.
- Runtime config re-checked live: `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- The RPC bodies' signed-in/admin authorization requirement remains part of the verified staging contract. Do not infer that service-role EXECUTE alone provides an authorized worker path.
- This run did not read task rows, student records, manuscript content, secrets, or credentials; no database writes were performed.

### Current GitHub integration state
- Current `main`: `e7d259adf86caf32916ce3dd8585611b2fdafe3a` (observed 2026-12-17).
- PR #127 is the existing main-based documentation reconciliation branch; this batch extends it rather than opening a duplicate PR.
- PR #96 remains stacked on `feature/ocued-master-agent-worker-foundation`; its concurrent lifecycle regression is not considered passed until Actions validates its exact head.
- PR #114 remains a draft stacked on the same foundation branch. It is not an operational worker. GitHub metadata reports this repository was created 2026-12-11 (after the 2026-07-15 immutable-subject rollout), owner ID `266500118`, repository ID `1492699147`; the expected immutable branch subject shape is `repo:pbpasha@266500118/ocued-website@1492699147:ref:refs/heads/<branch>`. Validate numeric IDs as claims as well as the exact repository name, audience, workflow/ref and event; pin the HTTPS token destination and reject redirects. Do not assume legacy name-only `sub`.
- PRs #89 → #91 → #94 remain an incremental executor chain with overlapping files; consolidate in dependency order and avoid a second executor or Intelligence panel.
- PR #95 is PR/CI Telegram notification only. Delivery requires owner-configured repository secrets `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID`; no task-level notification is active.
- The existing hourly ChatGPT-assisted workflow remains the coding path. No independent free model endpoint or operational autonomous coding worker is established.

### Current truth
- Existing control-plane tables, RPCs and read-only Intelligence gateway are not to be recreated.
- Deterministic provider-free GitHub Actions CI is active; it is not the Supabase task worker.
- Keep external model providers empty/disabled. Never send student/manuscript data to an external model.
- Do not deploy, migrate, enable the staging runtime, alter production, create secrets or incur cost without the required explicit owner action.

---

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

## Latest live OADE run — 2026-12-17 04:36 UTC

- Live staging catalog re-check: `ocued_agent_claim_next`, `ocued_agent_heartbeat`, and `ocued_agent_finish` all exist, are SECURITY DEFINER, have `search_path=public, pg_temp`, deny anon EXECUTE, and grant authenticated EXECUTE. Function bodies require `auth.uid()` and `public.is_ocued_admin()`.
- Live runtime row: `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`.
- PR #127 head `c79b12907487c3aaefc522412f6d48dbf5cc3328`: exact-head safe checks #238, Student Launch #287, ORIE regression #1354, and ORIE PostgreSQL #1320 all completed successfully.
- PR #96 head `a6117f115f5b63db60a90ba1de67beb49bb09313`: safe checks #239 passed; no PostgreSQL workflow run was returned for this exact head, so its database concurrency/lifecycle tests remain unverified.
- PR #114 head `f57a88bd117ff037b057b1c0c4eb3167160edc40`: safe checks #243, ORIE regression #1371, and ORIE PostgreSQL #1337 passed. PR remains draft; this does not prove deployment or live worker authorization.
- PR #89 is a main-based fixed-command execution primitive. PR #91/#94 remain stacked; PR #94's documented safe run #81 is an earlier head, not a substitute for current-head consolidation.
- Source/live `search_path` parity remains a review item: the live catalog is explicit `public, pg_temp`; compare every deployed definition to its exact migration source before proposing any correction.
- No schema or data writes, migrations, deployments, secret operations, worker activation, external model calls, or student/manuscript access occurred.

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

## 2026-12-17 — OADE evidence reconciliation (supersedes stale checkpoint text)

- Current GitHub open-PR inventory was re-read. Relevant open work includes #38, #89, #91, #94, #95, #110, #112, #114, #116, #121 and #124. Do not treat any of these as merged or deployed based on this inventory; inspect each PR's live head and checks before consolidation.
- The older preliminary staging note above stating that no atomic claim/lease RPC exists is stale and superseded: staging has `ocued_agent_claim_next`, `ocued_agent_heartbeat` and `ocued_agent_finish`. Their bodies require `auth.uid()` and `is_ocued_admin()`; anon EXECUTE is false and authenticated EXECUTE is true.
- Last verified staging runtime configuration remains `enabled=false`, `kill_switch=true`, `max_concurrent_runs=1`, `lease_seconds=300`. Do not enable it automatically.
- `ocued-intelligence` v4 is a read-only caller-JWT/admin-gated status gateway, not a queue worker.
- PR #94 contains the provider-free fixed-command executor, strict claim-envelope validation and 120-second child-process timeout; its safe CI run #81 passed. It remains stacked and requires consolidation/review against current `main`.
- PR #95 provides optional PR/CI Telegram notifications only. Delivery was skipped because `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID` are not configured. Do not create or inspect secrets.
- PR #114 is a proposed independent OIDC worker, not an active worker. No independent worker credential or code-execution runtime is configured. Do not claim autonomous coding is active.
- The RPC source/live `search_path` discrepancy and the full concurrency, stale-lease, retry-cap and negative-authorization evidence remain review items. No RPC recreation or security change is authorized by this documentation update.
- This run changed documentation only; no staging query, database write, migration, deployment, secret operation or student/manuscript access was performed.



## OADE automation run — 2026-12-17 23:03 IST

- Re-read canonical repository metadata and all open PRs. Default branch is main. PR #127 remains open at c3c161787c5710dcc5887a3a084d3b979801bfa3. PR #72 is open with merge conflict. #89 targets main, #91 targets #89, and #94 targets #91; #38 remains draft and overlaps the #72 Intelligence/control-plane implementation. No merge or retarget was performed.
- Live staging project wkmzwmhwmbzmztktnuhq is ACTIVE_HEALTHY (PostgreSQL 17.12). Re-read all three lifecycle function definitions. Claim, heartbeat and finish are SECURITY DEFINER with live search_path=public, pg_temp. Each body requires auth.uid() non-null and public.is_ocued_admin(). EXECUTE is granted to authenticated and service_role; no anon EXECUTE grant was returned. Service-role EXECUTE alone does not bypass the function-body administrator check.
- Five ocued_agent_* tables have RLS enabled; FORCE ROW LEVEL SECURITY is false. Authenticated table grants: tasks/runs/approvals INSERT/SELECT/UPDATE; events INSERT/SELECT; runtime config SELECT. service_role retains broad table privileges and must remain server-side. Do not confuse grants with RLS policy outcomes.
- Claim definition uses singleton runtime-config locking, FOR UPDATE SKIP LOCKED, active-claim idempotent replay, expired-lease recovery, priority selection and concurrency enforcement. Heartbeat validates active task/token/lease and updates run/event. Finish validates task/run/token/lease, maps outcomes and bounds retry scheduling. No task/student/manuscript rows were queried.
- Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. ocued-intelligence v4 remains a read-only gateway; no ocued-agent-worker exists. No independent worker identity is proven.
- The main TASK_QUEUE still contains older contradictory claims that atomic claim/lease RPCs do not exist. The current PR #127 branch records later evidence but remains a separate unmerged branch; reconcile its divergence before merge.
- Public GitHub docs checked 2026-12-17: standard hosted runners are free for public repositories; larger runners are billed. Immutable OIDC subject claims apply to repositories created after 2026-07-15 and include numeric owner/repository IDs. Account billing is unverified.
- No staging writes, migrations, secret operations, production changes, model calls, data export, paid resources, merge or branch retarget.

## OADE live checkpoint — 2026-12-18 07:02 IST

### Repository and PR evidence
- Current main commit: 350f18bdb1832401c3295b245472ce7c0f165068. Main's own PROJECT_STATE/TASK_QUEUE still contain older 2026-12-16 statements and must be superseded by this reconciliation PR before future sessions rely on them.
- PR #38 is open/draft and GitHub reports mergeable=false; it overlaps PR #72's control-plane, generated deploy SQL, Intelligence handler/panel and migrations 024–026. Do not create or merge a second control plane/panel.
- PR #72 is open and mergeable=false. It contains migrations 024–026, existing Intelligence integration and the worker foundation.
- Executor chain remains stacked: #89 (base main, old base SHA 2f62074...) → #91 (base #89) → #94 (base #91). Current inspected heads: #89 4364e5f2..., #91 e9a35972..., #94 250c670d.... #89/#91/#94 are individually reported mergeable, but their ancestry is old relative to current main; do not retarget/merge without a combined diff review.
- PR #94's stated exact-head safe check #81 passed. It includes fixed commands, strict claim-envelope validation and a 120-second child-process timeout; it does not poll the queue or provide a worker.
- PR #96 is an open, mergeable lifecycle audit/test PR stacked on #72. PR #114 is an open draft OIDC worker proposal stacked on #72. Its code keeps GitHub's short-lived OIDC token on the caller side and the Supabase service-role key inside the Edge Function, but service_role has broad table privileges; least privilege is not yet proven and no worker is deployed.
- PR #95 is optional PR/CI Telegram notification only. It does not provide task-level notifications or a worker. Owner setup names remain OCUED_TELEGRAM_BOT_TOKEN and OCUED_TELEGRAM_CHAT_ID.
- PR #127 is an earlier main-based evidence PR; PR #141 is the current durable-state reconciliation branch. Both remain open; avoid introducing another duplicate checkpoint branch.

### Live OcuEd-Staging snapshot (read-only)
- Project wkmzwmhwmbzmztktnuhq is ACTIVE_HEALTHY, PostgreSQL 17.12.
- Edge Functions: orie-ai v6, thesis-ai-draft v7, orie-literature v7, ocued-intelligence v8, orie-conference-scan v7, orie-conference-scheduler v6. All are ACTIVE; JWT verification is enabled except the existing conference scheduler.
- Migration history includes Master Agent 024–026 and ORIE AI usage/assist 039–040. The worker gateway proposed in PR #114 is not applied/deployed.
- The three existing RPCs ocued_agent_claim_next, ocued_agent_heartbeat, ocued_agent_finish are SECURITY DEFINER. All bodies require non-null auth.uid() and public.is_ocued_admin(); anon EXECUTE=false, authenticated EXECUTE=true. Live search_path=public, pg_temp.
- Source migrations 025/026 set empty search_path; live functions report public, pg_temp. This source/live drift remains unresolved; do not apply a correction without a reviewed migration and disposable PostgreSQL regression.
- Claim uses singleton runtime-config locking, FOR UPDATE SKIP LOCKED, active idempotent replay for same worker/key, rejects previously consumed keys, recovers expired leases, enforces concurrency and selects eligible queued tasks. Task attempts/max_attempts are capped at 5; run.attempt has a separate schema cap of 100. Retry backoff is capped at 900 seconds. Heartbeat validates the active task/token/lease and updates the run/event; finish validates task/run/token/lease and maps bounded outcomes.
- Five control-plane tables have RLS enabled with policy counts 3/2/3/3/1. FORCE RLS is false on all five. Authenticated grants: tasks/runs/approvals INSERT/SELECT/UPDATE; events INSERT/SELECT; runtime config SELECT. No anon table grants appeared in the inspected results; service_role has broad table privileges and must remain server-side.
- Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300.
- Live ocued-intelligence v8 is a caller-JWT/publishable-key admin-gated read-only gateway. Its handler allows only dashboard summary, conference scan status, publication pipeline status and master-agent status; it exposes no service-role key, arbitrary SQL/RPC, external fetch or write operation. No ocued-agent-worker function exists.

### External-model data policy — current instruction supersedes earlier option B
- Current standing instruction: never send student, thesis, chapter, statistical-result, presentation-draft or manuscript content to an external model. This supersedes the earlier free-tier/option-B consent text on PR #139.
- Live orie-ai v6 still contains the external assist, presentation/ideas and narration provider paths; live thesis-ai-draft v7 still has the orie provider adapter available in source. Provider environment values/secrets were not inspected. No provider requests or student/manuscript data were accessed.
- PR #139 branch now adds a fail-closed server block: orie-ai status reports disabled/no providers; every run/speak returns 503 data_policy_blocked before usage/provider calls. Thesis AI registry is empty and generated bundle updated. Fake-provider negative tests cover eight assist kinds, presentation stages, ideas and narration.
- Latest PR #139 head: 059c88eee1b7fbb68e4398a17f2f45c6fe83aed4. Exact-head workflows currently: safe checks #339 in progress, Student Launch #356 in progress, ORIE PostgreSQL #1450 in progress, ORIE regression #1428 pending. No new-head pass is claimed. This code is NOT deployed to staging; live v6/v7 still predate these guards. Do not add provider secrets or set AI enablement flags.
- PR #139 also changes index.html and assets/css/orie.css; the binding design-preservation directive requires a separate visual/design review before approval. No visual approval is inferred.

### Cost and safety
- GitHub's current billing documentation (checked 2026-12-18) states standard GitHub-hosted runners in public repositories are free; larger runners are billed and artifact/cache storage have separate allowances. Account-level billing settings remain unverified.
- OcuEd repository was created 2026-12-11, after the 2026-07-15 immutable OIDC subject rollout; default subject includes numeric owner and repository IDs. This does not by itself prove a Supabase trust policy or least-privilege worker credential.
- No staging writes, migrations, deployments, provider calls, secret reads/changes, production changes, student/manuscript data access, worker activation or paid resources occurred in this run.

## OADE follow-up — 2026-12-18 07:02 IST

- PR #139 latest code head is 4b350c55e74a3bd0d7d12f920a1a13bd0ff2ac08 (30 commits; GitHub reports mergeable=true). The earlier 059c88e head is superseded.
- Exact-head workflows on 4b350c5: safe checks #342 in progress, ORIE PostgreSQL #1453 in progress, Student Launch #359 queued, ORIE regression #1431 queued. No passing result is claimed for this head.
- Design-preservation correction: restored original main sidebar group labels, existing item labels and original ORIE/Thesis Production group order. Only AI Council and Presentation Studio entries are appended to the existing ORIE group. Removed CSS that changed existing checkbox alignment; remaining CSS additions target the new preview and new AI-help controls. Logo, brand colours and typography tokens were not changed. Screenshot-based visual regression remains unrun.
- Thesis AI UI prompt now states external AI is disabled by data policy and returns before attempting the request. Server-side ORIE run/speak block and empty Thesis AI provider registry remain the authoritative safeguards.
- PR #141 was closed as a duplicate documentation-only checkpoint; its latest durable evidence is preserved in PR #127. PR #127 remains the single active OADE evidence checkpoint.

## OADE follow-up — 2026-12-18 (latest PR #139 source)

- PR #139 latest head is f9ae23d92cf58bcc4c607266aec1d7faf95e91ed. The preceding head 4b350c5 failed safe checks #342, Student Launch #359 and ORIE regression #1431 due to stale UI-test expectations after the external-AI block and a missing preserved Thesis Management link. ORIE PostgreSQL #1453 passed.
- Corrections on PR #139: restored the original Thesis Management links (Thesis Projects and Manual Thesis Production), original ORIE/Thesis Production sidebar labels/order, and added only AI Council/Presentation Studio links. Updated sidebar tests to match the original approved navigation plus the two new links.
- Updated Phase 2 regression to assert the Thesis AI action displays a data-policy notice and makes zero thesis-ai-draft calls or AI-version writes. This replaces the obsolete expectation that an external model should receive a thesis stage brief.
- Latest head f9ae23d has exact-head workflows #1435 ORIE regression, #1457 ORIE PostgreSQL and #363 Student Launch queued; safe checks has not yet appeared. No new-head result is claimed.
- No screenshot-based visual regression has run. The main sidebar labels/order, logo, brand colours and typography tokens remain unchanged; CSS changes are limited to the new preview and AI-help controls.


## OADE validation update — 2026-12-18

- PR #139 exact head f9ae23d92cf58bcc4c607266aec1d7faf95e91ed passed all four workflows: OcuEd safe checks #346, Student Launch #363, ORIE PostgreSQL #1457 and ORIE regression #1435. This validates the source/test branch only; staging remains on orie-ai v6 and thesis-ai-draft v7 without the new guards.
- PR #114 review comment 7827353902 records that GitHub OIDC is short-lived and claim-pinned, but the gateway still holds broad Supabase service_role privileges. A dedicated least-privilege worker identity is not proven. Keep migration 027 and the worker undeployed.
- PR #127 and duplicate PR #141 are closed without merge. PR #142 is the replacement branch created directly from current main and contains the five-file reconciliation plus current evidence.


## Lifecycle test status — 2026-12-18

- PR #96 now contains six disposable PostgreSQL negative authorization assertions: anon cannot execute claim/heartbeat/finish, and authenticated non-admin cannot invoke each of the three RPCs. The test commit is db98b18ea746a459c0c68ccc8051ea48a478b6d9.
- These assertions are committed but not yet validated by PostgreSQL CI. The ORIE PostgreSQL workflow pull_request filter targets main only, while PR #96 is stacked on PR #72's feature branch; no SQL workflow run is associated with the current PR #96 head. Safe checks #350 is in progress and does not validate SQL behavior.
- PR #96's existing suite also covers duplicate/active idempotency, cross-worker key rejection, concurrency, stale-lease recovery, retry/backoff, heartbeat token validation and finish semantics. Genuine two-session PostgreSQL execution still needs a completed workflow run.

## PR #96 SQL validation blocker — 2026-12-18

- Latest PR #96 head is 161afa71c4901d4525ab7cb113eecef9560893e1. Safe checks #350 is from prior head db98b18; no exact-head PostgreSQL workflow run has been returned.
- The ORIE PostgreSQL workflow has workflow_dispatch, but the connected GitHub actions interface in this run exposes no dispatch action. Updating the PR #72 base branch filter did not schedule a run.
- Exact owner action to validate: GitHub Actions → ORIE PostgreSQL regression → Run workflow → branch audit/master-agent-rpc-source-live-parity. This uses disposable local PostgreSQL; do not use live staging or production.

## Latest live staging refresh — 2026-12-18

- Fresh Edge Function inventory supersedes earlier version numbers: orie-ai v7, thesis-ai-draft v7, orie-literature v7, ocued-intelligence v8, orie-conference-scan v7, orie-conference-scheduler v6. All ACTIVE; JWT verification is enabled except the existing conference scheduler.
- Read-only source inspection of live orie-ai v7 confirms the old status response and external run/speak/provider path are still present; the new PR #139 data-policy block is NOT deployed.
- Read-only source inspection of live thesis-ai-draft v7 confirms its shared provider registry still registers the external orie provider. No provider environment values or secrets were inspected; no request was sent.
- Runtime SQL recheck: enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. No ocued-agent-worker exists.


## PR #96 lifecycle regression result — 2026-12-18

- Exact PR #96 head 161afa71c4901d4525ab7cb113eecef9560893e1 passed OcuEd safe checks #353 and ORIE PostgreSQL regression #1468. The disposable PostgreSQL suite executed the six new negative authorization assertions: anon denied on claim/heartbeat/finish and authenticated non-admin rejected by all three function bodies.
- The same suite validates active-claim idempotent replay, different-worker idempotency-key rejection, concurrency ceiling, stale-lease recovery, retry/backoff cap, heartbeat validation, mismatched finish rejection and successful finish.
- The concurrency ceiling test is sequential in one database session; a genuine simultaneous two-session race remains untested. Source/live search_path drift (source 025/026 empty, live public/pg_temp) remains unresolved and review-gated.

## PR #139 scope cleanup — 2026-12-18

- PR #139 reset PROJECT_STATE.md and TASK_QUEUE.md to current main so it no longer carries OADE state/queue changes; CHANGELOG.md retains only the ORIE feature-specific data-policy entry. PR #142 remains the dedicated OADE state reconciliation.
- Latest PR #139 head 99a931656969e04fb4334499a46ce5af53442860 has safe checks #358 in progress, Student Launch #372 queued, ORIE PostgreSQL #1473 queued and ORIE regression #1444 queued. The prior code head f9ae23d passed all four workflows, but the new scope-cleanup head still needs validation.


## OADE scheduled verification — 2026-12-18 02:02 UTC

- Current main remains `350f18bdb1832401c3295b245472ce7c0f165068` at this inspection.
- PR #139 exact head `99a931656969e04fb4334499a46ce5af53442860`: all four workflows passed — safe #358, Student Launch #372, ORIE PostgreSQL #1473, ORIE regression #1444. This validates source/tests only; no staging deployment is implied.
- PR #142 exact head `d16cad0ad7cacb4bf95619bce38bece4f78823c2`: all four workflows passed — safe #359, Student Launch #373, ORIE PostgreSQL #1474, ORIE regression #1445.
- PR #143 adds an all-base-branch pull_request trigger to the ORIE PostgreSQL workflow plus a safe-CI guard test. Exact-head run lookup returned PostgreSQL #1475 and Student Launch #374 queued; safe-check and ORIE unit run results were not returned at this lookup.
- Live staging Edge Function inventory: orie-ai v7, thesis-ai-draft v7, orie-literature v7, ocued-intelligence v8, orie-conference-scan v7, orie-conference-scheduler v6. All are ACTIVE; JWT verification is false only for the existing conference scheduler.
- Live lifecycle RPC definitions remain SECURITY DEFINER, require auth.uid() and is_ocued_admin(), deny anon EXECUTE and grant authenticated EXECUTE. Live search_path remains public, pg_temp. Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300.
- The five existing Master Agent tables retain RLS and twelve administrator-scoped policies; FORCE RLS is false. PR #96's disposable PostgreSQL exact-head suite passed #1468, including six anon/non-admin authorization denials and lifecycle semantics. Simultaneous two-session race testing remains open.
- PR #114 remains a draft: the proposed gateway's broad service_role credential is not least privilege. No worker credential path is proven and no worker is deployed.
- No staging writes, migrations, provider requests, secrets, production changes, student/manuscript access, worker activation or paid resources occurred.


## OADE scheduled live reconciliation — 2026-12-18 08:10 IST

- Repository remains public; default branch is main. The current OADE checkpoint PR is #142; PostgreSQL trigger improvement is #143; ORIE policy/feature work is #139 with the newer owner-authored provider proposal #144 stacked on #139. Do not treat the older checkpoint below as current without this addendum.
- **Supabase project identity correction:** live project listing confirms `wkmzwmhwmbzmztktnuhq` is **OcuEd-Staging** (ap-south-1) and `lnmkirecnigsybzbcqeg` is **OcuEd-Production** (ap-northeast-1). A prior scheduled inspection in this sequence queried the production project while describing it as staging. Disregard that run's purported live staging function/migration evidence. This run's lifecycle and runtime SQL inspection was performed against the correct staging project only; no production SQL was run in this run.
- Correct staging Edge Function inventory: `ocued-intelligence` v8, `orie-ai` v7, `thesis-ai-draft` v7, `orie-literature` v7, `orie-conference-scan` v7, `orie-conference-scheduler` v6. All ACTIVE; JWT verification is enabled except the existing conference scheduler.
- Correct staging migration history includes `master_agent_control_plane_024`, `master_agent_resumable_worker`, `master_agent_worker_claim_hardening`, `orie_ai_usage_038`, and `orie_ai_assist_040`. This confirms the earlier main-branch checkpoint's statement that no lifecycle RPC existed is obsolete.
- Direct read-only catalog inspection of correct staging confirms all three existing `ocued_agent_claim_next`, `ocued_agent_heartbeat`, `ocued_agent_finish` functions are SECURITY DEFINER; each body requires `auth.uid() IS NOT NULL` and `public.is_ocued_admin()`; anon EXECUTE=false; authenticated EXECUTE=true; live `search_path=public, pg_temp`.
- Correct staging runtime config was read directly: enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. No task/run rows were queried or modified; no worker was activated.
- Correct staging catalog: all five `ocued_agent_*` tables have RLS enabled; FORCE RLS=false; 12 admin-scoped policies. Unique partial idempotency indexes exist on tasks, runs, events and approvals. Task attempt_count is constrained 0..5 and max_attempts 1..5; run attempt has separate 1..100 constraint. Runtime lease is constrained 60..900 seconds and concurrency 1..2. Task metadata and event/approval payload sizes are bounded. Event table has only admin INSERT/SELECT policies; no UPDATE/DELETE policy.
- Live claim function confirms runtime singleton row locking, active idempotent replay for same worker/key, consumed-key rejection, stale-lease recovery, `FOR UPDATE SKIP LOCKED`, retry eligibility against task max_attempts, and backoff capped at 900 seconds. Heartbeat and finish validate active identifiers/token/lease. PR #96's disposable PostgreSQL CI #1468 is recorded as passing six anon/non-admin denial assertions plus lifecycle semantics. A genuine simultaneous two-session race remains untested.
- Source migration 025/026 versus live SECURITY DEFINER search_path discrepancy remains: source sets empty search_path; correct staging catalog reports public, pg_temp. No DDL or migration was applied. Keep any correction as a reviewed migration proposal.
- PR #144 is a new owner-authored proposal (head c26df289, base PR #139) assigning Gemini to public material and Cloudflare Workers AI to private thesis/manuscript material. This conflicts with the current OADE run's explicit hard gate prohibiting student/manuscript data from being sent to any external model. Cloudflare Workers AI is still an external model endpoint. Do not merge, deploy, configure secrets or enable that private-data route under this run's policy. Record the conflict for explicit resolution; this run made no provider request. Cloudflare's bot reports a preview deployment for PR #144 on the existing ocued-staging Worker at commit c26df289; that is a preview deployment, not evidence of a Supabase Edge Function deployment or production deployment.
- PR #143 PostgreSQL workflow improvement is open and mergeable; exact-head PostgreSQL run #1475 passed. Its change only removes the main-only PR base filter and adds a deterministic trigger regression test; it does not automatically alter existing stacked base branches until they incorporate the workflow revision.
- GitHub Actions cost check (2026-12-18): standard GitHub-hosted runners are free for public repositories; larger runners are billed and storage has separate limits. Account billing settings remain unverified. OcuEd's repository was created 2026-12-11; current GitHub OIDC docs say repositories created after 2026-07-15 use immutable owner/repository IDs in default subject claims. No paid resource was created.
- No database writes, migrations, secret reads/changes, production operations, student/manuscript data access, external provider requests or worker activation occurred in this run.


## PR #143 exact-head CI result — 2026-12-18 08:10 IST

- PR #143 head `0043da80a4b3c1a3f08d36b4bf1afe5549d6aaf9` passed all four exact-head workflows: OcuEd autonomous safe checks #360, Student Launch #374, ORIE regression #1446 and ORIE PostgreSQL regression #1475. All four completed successfully.
- PR #142 was subsequently extended with the project-identity/provider-policy regression assertions (test commit `3a1bcf6268121776c8c8b7f161b87a2c9e318251`) and final changelog commit `c0693f2db5d6d184cff90f00e0a2b0fbd4a5515b`. GitHub returned zero workflow runs for that exact final head at inspection; no CI pass is claimed for the final PR #142 head.
- PR #142 compare against main: 34 commits ahead, 0 behind, merge base equals main SHA `350f18bdb1832401c3295b245472ce7c0f165068`. GitHub PR metadata reported mergeable=false at the latest query despite the zero-behind compare; treat mergeability as unresolved and do not merge automatically.


## OADE run 11 — exact-head CI diagnosis and policy review (2026-12-18 09:10 IST)

- Verified repository is public and default branch is `main`; current open PR inventory includes #142, #143, #144, #139, #96 and the stacked Master Agent executor/foundation work.
- Correct staging project is `wkmzwmhwmbzmztktnuhq` (OcuEd-Staging, ap-south-1, ACTIVE_HEALTHY). Production project is `lnmkirecnigsybzbcqeg`; all live staging inspection in this run used only the staging ID.
- Staging migration history includes Master Agent migrations 024–026 and ORIE migrations 038/040. Live Edge Function inventory: ocued-intelligence v8, orie-ai v7, thesis-ai-draft v7, orie-literature v7, orie-conference-scan v7, orie-conference-scheduler v6.
- Reconfirmed the three lifecycle RPC grants/configuration: SECURITY DEFINER, `search_path=public, pg_temp`, anon EXECUTE false, authenticated EXECUTE true. Their body-level auth.uid()+is_ocued_admin() guard remains documented. Runtime remains enabled=false, kill_switch=true, concurrency=1, lease=300 seconds.
- PR #142 exact head `406b548cdd9d1cbbbeec13823bd57f205ba167b6`: PostgreSQL #1480, Student Launch #379 and ORIE regression #1451 passed; safe checks #366 failed. Failure is a stale test expectation: it expected a bold inline project-name phrase, while the canonical checkpoint records project IDs in the header fields. The test is corrected in commit `7313c47c4bd29dcd44b5ee188e1d55e45d26062f` to assert the actual canonical header format. Exact-head CI for this correction is pending.
- PR #144 owner-authored proposal routes private thesis/manuscript data to Cloudflare Workers AI. This conflicts with the current automation hard gate prohibiting student/manuscript data transmission to any external model. A policy-block comment was posted (comment 7829379155). Do not merge/deploy/enable private-data provider routes under the current gate.
- No provider requests, secret reads/changes, database writes, migrations, deployments, production operations, student/manuscript access or paid resources occurred.
