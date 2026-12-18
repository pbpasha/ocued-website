import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const state = await readFile(new URL("../../PROJECT_STATE.md", import.meta.url), "utf8");
const queue = await readFile(new URL("../../TASK_QUEUE.md", import.meta.url), "utf8");
const changelog = await readFile(new URL("../../CHANGELOG.md", import.meta.url), "utf8");

const stateCurrent = state.indexOf("## Current verified OADE status — 2026-12-17");
const stateHistorical = state.indexOf("## Verified current state");
assert.notEqual(stateCurrent, -1, "current live-state addendum must exist");
assert.ok(stateHistorical === -1 || stateCurrent < stateHistorical,
  "current evidence must precede and supersede the historical checkpoint");
for (const rpc of [
  "ocued_agent_claim_next",
  "ocued_agent_heartbeat",
  "ocued_agent_finish",
]) {
  assert.ok(state.slice(stateCurrent, stateHistorical === -1 ? undefined : stateHistorical).includes(rpc),
    `current state must record existing RPC: ${rpc}`);
}
assert.match(state, /enabled=false/);
assert.match(state, /kill_switch=true/);
assert.match(state, /max_concurrent_runs=1/);
assert.match(state, /lease_seconds=300/);
assert.ok(state.includes("No independent free model endpoint or operational autonomous coding worker is established"));
assert.ok(state.includes("repo:pbpasha@266500118/ocued-website@1492699147"));

const queueCurrent = queue.indexOf("## Current OADE priority order — 2026-12-17");
assert.notEqual(queueCurrent, -1, "current queue order must be explicit");
const queueTop = queue.slice(queueCurrent, queue.indexOf("---", queueCurrent));
assert.match(queueTop, /existing claim\/heartbeat\/finish RPCs are present/);
assert.match(queueTop, /PR #114 is a draft proposal/);
assert.match(queueTop, /OCUED_TELEGRAM_BOT_TOKEN/);
assert.match(queueTop, /OCUED_TELEGRAM_CHAT_ID/);

assert.ok(changelog.includes("## 2026-12-17 — OADE live-state and queue reconciliation"));
assert.ok(state.includes("Latest live OADE run — 2026-12-17 04:36 UTC"));
assert.ok(state.includes("safe checks #239"));
assert.ok(state.includes("ORIE PostgreSQL #1337"));
assert.ok(queue.includes("no PostgreSQL workflow result for that SHA was returned"));
assert.ok(changelog.includes("## 2026-12-17 — OADE exact-head CI and staging verification"));


assert.ok(state.includes("search_path=public, pg_temp"));
assert.ok(state.includes("service_role EXECUTE alone"));
assert.ok(state.includes("manual_thesis_references_quality_027"));
assert.ok(queue.includes("service-role grant does not bypass"));

console.log("OADE durable-state consistency: passed");

// Guard the staging/production project mapping so a future audit cannot silently
// query production while describing the result as staging.
assert.ok(state.includes("**Staging Supabase project:** `wkmzwmhwmbzmztktnuhq`"));
assert.ok(state.includes("**Production Supabase project:** `lnmkirecnigsybzbcqeg`"));
assert.ok(state.includes("A prior scheduled inspection in this sequence queried the production project"));
assert.ok(queue.includes("PR #144 proposes Cloudflare Workers AI for private thesis/manuscript material"));
assert.ok(queue.includes("Treat as blocked"));
assert.ok(queue.includes("Treat as blocked"));

console.log("OADE project-target and provider-policy guard: passed");
