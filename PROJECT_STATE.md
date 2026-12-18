## OADE run update — 2026-12-17 15:07 UTC

- Refreshed live GitHub PRs, repository default branch, staging migration inventory and lifecycle RPC definitions. PR #96 remains open and mergeable, stacked on PR #72; its exact head is `762c728225945d99265a98dc688ea3e479d60775`.
- Exact-head ORIE PostgreSQL run #1354 failed after the lifecycle success/heartbeat checks passed. The remaining failed assertion was `failed attempt is re-queued with bounded delayed retry`. Root cause: the concurrency fixture task `...0004` was deliberately left queued after its concurrency-limit assertion, so the later retry claim could select that earlier task instead of synthetic retry task `...0002`.
- Corrected only the disposable PostgreSQL test: cancel fixture `...0004` as the test database owner after the concurrency assertion, then restore the authenticated admin test identity before the retry claim. No RPC, migration or live database code changed. Exact-head rerun is pending.
- Live read-only staging catalog still shows the three lifecycle RPCs as SECURITY DEFINER with `search_path=public, pg_temp`; their bodies require `auth.uid()` and `is_ocued_admin()`. Migrations 024–026 are present; the OIDC worker migration/helper and `ocued-agent-worker` function remain absent. Runtime remains disabled with kill switch engaged (concurrency 1, lease 300s).
- Repository remains public with default branch `main`. Current GitHub Actions documentation confirms standard hosted runners are free on public repositories; larger runners are billed. Account-level billing was not inspected.
- No staging/production writes, migrations, secrets, deployment, worker activation, external model calls or student/manuscript access.

## OADE run update — 2026-12-17 14:05 UTC

- Refreshed live GitHub open-PR inventory and OcuEd-Staging evidence. PR #96 remains open, mergeable, based on `feature/ocued-master-agent-worker-foundation`; current head before this correction: `50ea30906cc88f506ee56f194110503abb2c745a`.
- Exact-head CI: safe checks run #249 passed; ORIE PostgreSQL run #1350 failed in the lifecycle SQL at `ocued_agent_finish` with `claim_expired_or_invalid`. The test cancelled the claimed task before exercising the mismatched-run and successful-finish assertions. The RPC correctly rejected finishing a cancelled task.
- Corrected the disposable test order: test mismatched run while claim is active, finish successfully, then verify terminal idempotency-key reuse is rejected. This removes the unnecessary cancellation and preserves the intended checks. No RPC, migration or live database code changed; new PostgreSQL run is pending.
- Live read-only staging recheck: project ACTIVE_HEALTHY; migrations `master_agent_control_plane_024`, `master_agent_resumable_worker`, and `master_agent_worker_claim_hardening` are present; `ocued-intelligence` is ACTIVE v4 with JWT verification; no `ocued-agent-worker` Edge Function is deployed. Claim/heartbeat/finish remain SECURITY DEFINER with `search_path=public, pg_temp`, anon EXECUTE false, authenticated and service_role EXECUTE true; bodies still require `auth.uid()` and `is_ocued_admin()`. Runtime remains disabled, kill switch true, concurrency 1, lease 300s.
- Source/live search_path discrepancy remains unresolved; no live DDL or migration applied. No task/student/manuscript rows queried. No secrets, deployment, worker activation or external model calls.

## OADE run update — 2026-12-17 13:06 UTC

- Current PR inventory was refreshed. PR #96 remains open, targets `feature/ocued-master-agent-worker-foundation`, and its current head before this correction was `9a409d38381f3213045f0a6fea304b4caf83e250`. PR #124 is open and mergeable; PR #127 is open and mergeable. Recent open inventory also includes PRs #110–#127; avoid adding duplicate audit/checkpoint PRs.
- PR #96 PostgreSQL push run #1343 failed in `tests/rls/rls_tests_master_agent_worker_behavior.sql` at the valid-heartbeat call. The prior terminal-idempotency fixture cancelled the active task before heartbeat. Corrected by moving the valid heartbeat assertion before cancellation, then testing terminal idempotency. Commit `a580102982ac379de16144f620b79111779e4ecf`; new exact-head PostgreSQL validation is pending.
- Run #1343 link: https://github.com/pbpasha/ocued-website/actions/runs/49994080589. The earlier claim that the terminal-idempotency fixture was the only remaining failure was incomplete; this subsequent failure exposed a second test-order defect.
- Fresh read-only staging evidence: project `wkmzwmhwmbzmztktnuhq` is ACTIVE_HEALTHY; migrations 024, 025 and 026 are present, as is separate Manual Thesis migration `manual_thesis_references_quality_027`. Do not confuse that Manual Thesis migration with the proposed OIDC worker migration, which is absent. Existing claim/heartbeat/finish RPCs remain SECURITY DEFINER with `search_path=public, pg_temp`; bodies require `auth.uid()` and `is_ocued_admin()`. Proposed helper `ocued_agent_is_admin_or_service_role()` is absent. Runtime is `enabled=false`, `kill_switch=true`, concurrency 1, lease 300s.
- Source/live search_path discrepancy remains unresolved. No database writes/migrations, function deployment, secret operations, worker activation, production changes or student/manuscript queries occurred.

## OADE exact-head verification — 2026-12-17 11:05 UTC

- PR #127 head `9c1412300d9a4c73478955692ea4007e6564c293` passed all four exact-head workflows: OcuEd safe checks #244, Student Launch #288, ORIE regression #1372, ORIE PostgreSQL #1338.
- PR #96 head `a6117f115f5b63db60a90ba1de67beb49bb09313` has safe checks #239 passed; no PostgreSQL run was returned. Its base is the open PR #72 feature branch, so the PostgreSQL workflow's existing pull_request target filter (`main` only) did not exercise this stacked head.
- This change adds the existing PostgreSQL regression workflow's push trigger for `audit/**`, so future commits on the lifecycle-audit branch run the same disposable PostgreSQL suite without retargeting the stacked PR or enabling a paid runner.
- Live staging read-only check: all three RPCs exist; SECURITY DEFINER; anon EXECUTE false; authenticated and service_role EXECUTE true; live search_path `public, pg_temp`; runtime `enabled=false`, `kill_switch=true`, concurrency 1, lease 300 seconds.
- Source migrations 025 and 026 set empty SECURITY DEFINER search_path, while the live catalog reports `public, pg_temp`. This remains a source/live discrepancy; no DDL or live security change was made.
- No task/student/manuscript rows, secrets, credentials or external model data were accessed. No migration, deployment, worker activation or production operation occurred.

## 2026-12-17 — deterministic claim-race fixture isolation

- Tightened the disposable PostgreSQL two-session claim race in `tests/rls/run_rls_tests.sh`: after resetting any in-progress fixtures, the test cancels pre-existing queued fixtures before inserting its two uniquely identified synthetic race tasks.
- This prevents unrelated seed/earlier tasks from being claimed first and makes the race assertion exercise only the intended pair. The change is confined to the throwaway local PostgreSQL test cluster.
- No live database, task data, student/manuscript records, credentials or secrets were accessed or changed. CI must validate the updated PR head.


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


## Master Agent worker foundation — 2026-12-16

- PR #72 opened: https://github.com/pbpasha/ocued-website/pull/72 (based directly on current main).
- Adds the Phase 1 control-plane migration 024 plus worker migrations 025–026, catalog/RLS regression SQL and `docs/MASTER_AGENT_WORKER.md`.
- Staging migrations 024, 025 and 026 are applied on OcuEd-Staging only. The worker catalog/grant/RLS test passed.
- An authenticated-admin smoke test called `ocued_agent_claim_next`; it returned `runtime_disabled` as expected. No task was claimed or inserted.
- Runtime config is initialized `enabled=false`, `kill_switch=true`; authenticated clients cannot change it. Claim/heartbeat/finish RPCs require `is_ocued_admin()`.
- Task claiming is atomic, idempotent for an active lease, uses bounded leases and heartbeat renewal, recovers expired leases, caps retries and enforces a concurrency ceiling.
- No worker process, scheduler, AI provider, external API, GitHub executor or Telegram integration is connected. The secure staging-only worker credential/deployment path and negative concurrency/replay tests remain pending.
- OcuEd-Production was not changed. No production migration, merge, deployment or secret change occurred.
- The earlier PR #38 branch is stale relative to main and remains separate; PR #72 carries the self-contained schema foundation on a current main-based branch. Do not merge PR #38 or #72 until the active CI and review state are confirmed.


## 2026-12-16 — Master Agent Intelligence panel integration

- PR #72 now includes the existing admin overview's read-only OcuEd Intelligence panel and a JWT-forwarding `ocued-intelligence` Edge Function.
- Master Agent status reads runtime configuration, task/run counts, active leases, last heartbeat, last successful run, pending approvals, and safe event metadata under existing admin RLS.
- No task descriptions, event payloads, student/manuscript data, credentials, or prompts are returned. The UI has no runtime enable/disable or task mutation control.
- Function is source-only; it has not been deployed. Runtime remains disabled with kill switch engaged in staging; production remains untouched.
- Worker RPC search paths were tightened to the empty path after the first CI run exposed a strict security regression; validation for the amended head is pending.


## Master Agent lifecycle regression coverage — 2026-12-16

- Added `tests/rls/rls_tests_master_agent_worker_behavior.sql` to the existing disposable PostgreSQL RLS test harness.
- The synthetic-only test covers default-disabled behavior, student denial, one successful claim, idempotent replay without duplicate runs, heartbeat event recording, successful finish, delayed retry after failure, kill-switch enforcement and expired-lease recovery.
- Tests are wired automatically by the existing `run_rls_tests.sh` wildcard for `rls_tests_*.sql`; no production or staging database is used by this test.
- Commit: `9a3927488b1d73a51636d2dc50526dcb2ddcb0dd` on `feature/ocued-master-agent-worker-foundation`. GitHub Actions result has not yet appeared; do not treat this test as passing until CI confirms it.


## PostgreSQL harness compatibility repair — 2026-12-16

- CI on PR #72 confirmed the student/admin browser regression passed 22/22 before deploy, but the disposable PostgreSQL RLS suite stopped while applying the already-existing thesis-intake storage migration: the local Supabase stub lacked `storage.foldername(text)`, which Supabase Storage supplies in hosted projects.
- Added a test-only `storage.foldername(text)` implementation and execute grants to `tests/rls/supabase_stub.sql`; this does not alter production SQL or hosted databases.
- Commit: `462d1d071fcf7e3cf23257bfc10a9421629df8d4`.
- CI has not yet rerun on this commit. Keep the behavior suite pending until the full PostgreSQL job passes. The separate generated deployment-bundle delimiter defect is tracked in PR #85 and also awaits CI validation.


## Staging Master Agent source-to-live inspection — 2026-12-16

- Re-inspected live OcuEd-Staging using read-only catalog queries. Existing claim/heartbeat/finish RPCs are present; all require a signed-in admin check, are SECURITY DEFINER, deny anon EXECUTE and grant authenticated EXECUTE. Live config remains disabled with kill switch engaged (1 concurrent run, 300-second lease).
- Live RLS policies, grants, constraints and partial unique idempotency indexes match the worker schema intent. Events remain append-only for authenticated users; runtime config is read-only to authenticated users.
- Found one source/live discrepancy: migration source declares an empty function search_path, while live `pg_proc.proconfig` reports `search_path=public, pg_temp`. Public schema CREATE is revoked from anon, authenticated and PUBLIC. Documented for explicit migration-provenance review; no database changes made.
- Added synthetic regression assertions for cross-worker idempotency-key reuse, concurrency ceiling, terminal-key replay, mismatched run IDs and heartbeat after finish. CI pending.
- Independent worker credential path remains unproven; runtime remains disabled. No student/manuscript rows or payloads accessed.


## Current PR-chain checkpoint — 2026-12-16

- PR #72 remains open and mergeable; it contains the existing control-plane migrations 024–026, the read-only Intelligence panel/gateway and synthetic lifecycle tests. It is the base of the current audit PR #96.
- PRs #89, #91 and #94 modify the same provider-free executor and its tests in a stacked progression; PR #94's safe CI run #81 completed successfully, including the Master Agent fixed-command adapter test. These PRs remain open; no merge was performed.
- PR #38 remains open and overlaps the older Intelligence/Master Agent proposal. Consolidation against the current main branch is not complete; PR #72 is the current self-contained implementation candidate, so do not merge the stale duplicate branch.
- PR #96 adds source/live audit documentation and lifecycle edge-case tests; its CI has not appeared yet. It is stacked on PR #72 and remains open.
- PR #95 provides optional PR/CI Telegram notifications only. Delivery remains blocked until the owner configures repository secrets `OCUED_TELEGRAM_BOT_TOKEN` and `OCUED_TELEGRAM_CHAT_ID`; no secrets were created or read.


## OADE automation run — 2026-12-17

- Re-inspected live GitHub PRs and staging catalog. PR #114 remains open/draft and based on `feature/ocued-master-agent-worker-foundation`; its latest inspected head is `3d8a643856060e96351c7b26ba2990590bd68e9b`.
- PR #114 latest observed Actions: OcuEd safe checks #230, ORIE PostgreSQL #1313 and ORIE regression #1347 all completed successfully. This verifies those workflows on that head only; no deployment or worker activation.
- PR #127 latest observed Actions: safe checks #227, Student Launch #280, ORIE PostgreSQL #1305 and ORIE regression #1339 all completed successfully.
- Live staging re-check: project ACTIVE_HEALTHY; migrations 024–026 present; claim/heartbeat/finish functions are SECURITY DEFINER with `search_path=public, pg_temp`; anon EXECUTE false, authenticated and service_role EXECUTE true. Runtime remains disabled, kill switch true, concurrency 1, lease 300 seconds.
- Added a deterministic two-session claim race to the disposable PostgreSQL harness on the existing PR #96 branch. The test serializes two authenticated sessions behind a runtime-row lock barrier and expects one claim plus one `concurrency_limit`; CI has not yet validated this new test.
- No staging writes, migrations, secrets, deployments, production changes, or student/manuscript reads occurred.


## OADE PostgreSQL failure diagnosis — 2026-12-17

- The first exact-head PostgreSQL run for PR #96 (run #1342, commit `b17b0b90846b2fc3a9fa640af34cb7b463ad1fbe`) executed the lifecycle behavior suite and found one failing assertion: terminal idempotency-key reuse.
- Root cause was the test fixture, not the claim RPC: the test cancelled the unrelated concurrency fixture task `...0004`, while the idempotency key belonged to the active claim stored in `test.ma_claim` (task `...0001`). The RPC therefore correctly replayed the still-active claim instead of returning `idempotency_key_already_used`.
- Corrected the test to cancel the task ID from the captured claim envelope before testing terminal-key reuse. No production/staging data or RPC code changed.
- New test commit: `51cc63d517762b0a54ac87700c353306c06fe9b9`. Await exact-head PostgreSQL CI before marking the behavior test green.


## OADE exact-head PostgreSQL evidence — 2026-12-17

- Inspected PR #96 push run #1358 for head `16ec556c34304e82e32798382c45574e17807028`. The core disposable PostgreSQL RLS/deployment suite completed **291 passed, 0 failed**, including the Master Agent lifecycle behavior assertions (claim/replay, cross-worker key rejection, concurrency ceiling, heartbeat, mismatched run rejection, successful finish, terminal-key replay, retry backoff, kill switch and expired-lease recovery). The separate ORIE migration/security suite completed **227 passed, 0 failed**.
- The overall workflow nevertheless failed in its final, separate ORIE deployment-bundle test while applying the combined `deploy/02_ocued_deploy.sql`: PostgreSQL reported a syntax error at `payload jsonb not null default '{}'::jsonb` around generated line 4020. The preceding core RLS and ORIE suites passed. This is a deploy-bundle integration failure, not a failed Master Agent lifecycle assertion; its precise generator/delimiter root cause still requires investigation. Do not mark the entire PostgreSQL workflow green.
- Source migrations 025/026 set SECURITY DEFINER `search_path = ''`; live staging function catalog reports `search_path=public, pg_temp`. This remains a source/live discrepancy for review; no live DDL was run.
- Live catalog inspection found RLS enabled on all five `ocued_agent_*` tables. Authenticated grants are admin-policy constrained; authenticated users have INSERT/SELECT/UPDATE on tasks, runs and approvals, INSERT/SELECT on events, and SELECT only on runtime config. Service-role grants remain broad. No rows were queried.
- Staging migration inventory still contains Master Agent migrations 024–026; no dedicated `ocued-agent-worker` Edge Function is deployed. Runtime remains disabled with kill switch engaged, concurrency 1 and lease 300 seconds.
- No staging/production writes, migrations, secrets, deployment, worker activation, external model calls or student/manuscript access occurred.


## Follow-up: identify the ORIE deploy failure's existing fix PR — 2026-12-17

- Followed the exact PostgreSQL run #1358 failure to the already-open PR #85, **Fix Master Agent generated deploy bundle SQL delimiters**. Its diff identifies five truncated PL/pgSQL function terminators in the generated `deploy/02_ocued_deploy.sql` (`$;` where `$$;` is required). The parser consequently loses the function body boundary and later reports a syntax error at the JSONB `'{}'::jsonb` default; that line is a downstream symptom, not the root cause.
- PR #85 head `f5e42459f3ad39e40c6452327fe95b10116a342b` has OcuEd safe checks run #? (exact observed workflow run ID 49736857779) passed. No PostgreSQL regression run was returned for that exact head. PR #85 is open and GitHub reports it non-mergeable; its base SHA `f39377310d74ff7af21b79da57b2fd3ac51268b6` is behind PR #72's current base/head relationship. Do not claim the fix validated or merge it blindly.
- PR #96 run #1358 still establishes that the lifecycle core suite passed 291/291 and ORIE migration/security suite passed 227/227; the complete workflow remains red solely at the separate deploy-bundle integration step.
- Next safe action: reconcile PR #85's five delimiter repairs against the current PR #72 branch, retain its early regression guard, and obtain exact-head PostgreSQL validation. No deployment or live migration.


## 2026-12-17 — PR #85 deployment-bundle repair reconciled into lifecycle audit

- Latest PR #96 PostgreSQL run 1364 completed with failure in the ORIE deploy/idempotency/rollback step. The core RLS suite passed 291/291 and ORIE migration/security/workflow suite passed 227/227; failure occurred when the test applied the stale generated core bundle, at the payload JSONB declaration following malformed PL/pgSQL dollar-quote terminators.
- Verified PR #85 head `f5e42459f3ad39e40c6452327fe95b10116a342b` contains five corrected `$$;` terminators (zero remaining standalone `$;`) and adds a deterministic generated-bundle reproducibility/terminator guard in `tests/orie/orie_deploy_test.sh`.
- Carried the generated bundle and its ORIE deploy regression guard into this existing PR #96 branch, preserving PR #96's lifecycle tests and durable audit documents. This is a source-level reconciliation only; PR #85 remains open and unmerged.
- Next validation must run the PostgreSQL workflow on the new PR #96 head. No staging/production DDL, migration, deployment, secret operation, or runtime enablement was performed.


## 2026-12-17 — generated core bundle ordering corrected after exact-head CI

- PR #96 PostgreSQL run #1371 confirmed core RLS 291/291 and ORIE migration/security/workflow 227/227 passed, but the ORIE deployment test failed its new reproducibility guard. The copied PR #85 bundle contained Master Agent migrations 024–026 appended after later migrations, with nested per-migration `begin;` markers, instead of the single-transaction filename order generated by `deploy/build_deploy.sh`.
- Reordered the three existing Master Agent migration sections in the PR #96 generated bundle into lexicographic migration order: 024 before 006, then 025 and 026 before 011. Removed the three nested `begin;` markers; the bundle now has 23 migration sections and exactly one outer `begin;` / `commit;` pair.
- The ORIE deploy test's reproducibility assertion and malformed-dollar-quote guard remain in place. Exact generated-bundle equality and the full PostgreSQL suite are still pending the new CI run; no pass is claimed.
- No staging/production DDL, migration, deployment, secret operation, runtime enablement, external model call, or student/manuscript data access.

## OADE run evidence — 2026-12-17 18:02 IST

- Rechecked repository metadata, open PRs, current durable files, exact-head Actions and live OcuEd-Staging. Main's durable state remains stale because PR #103 is still open and currently conflicting; its branch must be reconciled rather than assumed integrated.
- PR #96 head before this repair: b328f2a5069ffdbc43057bf47de93977edf96e0f. Exact-head safe checks #262 passed. PostgreSQL run #1376 failed only in ORIE deploy reproducibility/application after core RLS 291/291 and ORIE migration/security 227/227 passed.
- Inspected run #1376 job log. The checked-in deploy bundle differed from deterministic generator output in six exact places: one Master Agent event_type regex omitted its terminal $ anchor, and five SECURITY DEFINER function openers were as $ rather than as $$. The generator output had the correct forms. This is the verified cause; the later JSONB parse error was downstream.
- Corrected only deploy/02_ocued_deploy.sql on this existing PR #96 branch. Exact guarded replacements: 1 regex anchor and 5 dollar-quote openers. Verified in-memory that all five corrected openers exist and no truncated opener remains. Commit: e164613d05ae6acddd13366c8aedb53fc4098fc0. Full PostgreSQL reproducibility/application CI is pending; no pass claimed.
- Live staging project is ACTIVE_HEALTHY. All five ocued_agent_* tables have RLS enabled (not FORCE RLS); policy counts: approvals 3, events 2, runs 3, runtime_config 1, tasks 3. Claim/heartbeat/finish definitions remain SECURITY DEFINER with search_path=public, pg_temp; anon EXECUTE false and authenticated EXECUTE true. Their bodies require auth.uid() and is_ocued_admin(). Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. Migration history includes Master Agent 024–026; Edge Functions include ocued-intelligence v4 and no ocued-agent-worker.
- Source/live search_path discrepancy remains unresolved and requires a reviewed migration proposal. No live DDL, task rows, student records or manuscript content were accessed. No secret operations, worker activation, external model calls, production changes or paid resources.
- Current GitHub billing documentation reconfirmed: standard hosted runners in public repositories are free; larger runners are billed. Account-level billing was not inspected. Source: https://docs.github.com/en/actions/concepts/billing-and-usage (accessed 2026-12-17).


## Latest OADE verification — 2026-12-17 19:09 IST

- Public repository/default branch main and open PR inventory refreshed: #38, #72, #85, #89, #91, #94, #95, #96, #103, #114, #116, #121, #124 and #127 remain open. #96 is stacked on #72; #89 → #91 → #94 is the provider-free executor chain; #114 is a draft OIDC worker proposal; #127 is the main-based durable-state reconciliation.
- PR #96 head 76ec671dd1a75ae4f132cc66f2bbff8060fe4ed8: safe checks #271 passed. ORIE PostgreSQL run #1383 passed 291 core assertions and 227 ORIE migration/security assertions, then failed the core deployment bundle reproducibility check. The diff showed a truncated Master Agent event_type check and stale duplicated SQL between two commit markers; the prior delimiter-only fix was insufficient.
- Corrected the artifact on the existing PR #96 branch: restored the full anchored event_type expression and removed the stale duplicated fragment, leaving one final transaction commit. Commit: f581003ede87748a50473276576786ef03a70e8d. Exact-head CI must still confirm reproducibility and deployment tests.
- ORIE PostgreSQL run #1389 is in progress for commit f581003ede87748a50473276576786ef03a70e8d. No pass is claimed for this commit yet.
- Staging read-only verification: project ACTIVE_HEALTHY; claim/heartbeat/finish RPCs exist, are SECURITY DEFINER, live search_path=public, pg_temp, anon EXECUTE false, authenticated/service_role EXECUTE true. Bodies require auth.uid() and is_ocued_admin(); service_role EXECUTE alone is not a usable worker identity. Runtime remains enabled=false, kill_switch=true, max_concurrent_runs=1, lease_seconds=300. Migrations 024–026 are present; no ocued-agent-worker Edge Function is deployed.
- Source/live search_path discrepancy remains unresolved and requires a reviewed migration. No staging/production writes, DDL, migrations, secrets, deployments, worker activation, external model calls, student/manuscript data access or paid resources.


## Follow-up on generated bundle diff — 2026-12-17 19:09 IST

- Re-read the exact run #1389 diff for commit f581003. It exposed three remaining byte-level differences after the first repair: the event_type line was still truncated, one extra blank line preceded ocued_agent_finish, and one extra blank line preceded the final commit marker.
- Corrected those exact three differences in deploy/02_ocued_deploy.sql. Latest bundle commit: 4d2f76f12d07d28b2ee2a23a751ea6d01f8361e7. The event_type line is now complete; duplicate tail is removed; spacing matches the generator diff. No local generator execution is claimed.
- GitHub has not returned workflow runs for the latest commit yet. Run #1389 is a failure on the earlier f581003 commit and remains historical; the corrected latest commit is unvalidated until a new PostgreSQL run completes.
- PR #96 currently reports mergeability false against feature/ocued-master-agent-worker-foundation; it remains open and stacked. Do not merge or retarget automatically.


## OADE exact-head deployment regression follow-up — 2026-12-17

- Inspected PostgreSQL run #1397 for PR #96 head `be1db411c1ecbca8f1c5f4590f4308c349eae703`: core RLS/deployment assertions passed 291/291 and ORIE migration/security assertions passed 227/227; the final generated-bundle reproducibility check failed on one remaining truncated `ocued_agent_claim_next` dollar-quote terminator (`$;` versus `$$;`).
- Corrected the one exact remaining line in `deploy/02_ocued_deploy.sql` on this existing audit branch. This is source-only; exact-head PostgreSQL validation must rerun. No local generator pass is claimed.
- Live staging recheck: project ACTIVE_HEALTHY; all five Master Agent tables have RLS enabled (not FORCE RLS); claim/heartbeat/finish remain SECURITY DEFINER with `search_path=public, pg_temp`; EXECUTE is granted to authenticated and service_role, not anon. Function bodies still require `auth.uid()` and `is_ocued_admin()`, so the service_role grant alone does not establish a working worker identity. Runtime remains disabled, kill switch true, concurrency 1, lease 300 seconds. Migration 027 and `ocued-agent-worker` are absent from live staging.
- PR #114 exact head `f57a88bd117ff037b057b1c0c4eb3167160edc40` has successful safe checks #243, ORIE regression #1371 and ORIE PostgreSQL #1337. It remains draft/source-only; those runs do not prove deployment or staging authorization.
- No live writes/migrations, secrets, deployment, worker activation, production change, external model call, student/manuscript data access or paid resource.

- Follow-up after run #1397: a guarded exact-line correction removed the final remaining standalone `$;` in the generated `ocued_agent_claim_next` block. Verified the edited file contains zero lines exactly `$;` and the expected `$$;` terminator. Final source commit: `3b78d1bf7f2fa562b42809558d1d3119dfe1c131`; PostgreSQL run #1403 is pending. The prior intermediate commit `4d2f76f...` did not eliminate the terminator; do not cite it as the final repair.
