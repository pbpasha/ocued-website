import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const state = readFileSync(new URL('../../PROJECT_STATE.md', import.meta.url), 'utf8');
const queue = readFileSync(new URL('../../TASK_QUEUE.md', import.meta.url), 'utf8');
const changelog = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');

assert.match(state, /Staging Supabase project:\*\* `wkmzwmhwmbzmztktnuhq`/);
assert.match(state, /Production Supabase project:\*\* `lnmkirecnigsybzbcqeg`/);
assert.match(state, /Verified live checkpoint — 2026-12-18/);
assert.match(state, /ocued_agent_claim_next/);
assert.match(state, /enabled=false.*kill_switch=true.*max_concurrent_runs=1.*lease_seconds=300/s);
assert.match(state, /20261216_026_master_agent_worker_claim_hardening\.sql/);\nassert.match(state, /migrations 025\/026 declare empty `search_path`/);\nassert.doesNotMatch(state, /no atomic task-claim\/lease RPC currently exists/);
assert.match(queue, /Read-only staging catalog\/function audit/);
assert.match(queue, /PR #96's existing deterministic disposable-PostgreSQL two-session claim-race harness/);
assert.match(queue, /live Intelligence handler's stale setup checklist/);
assert.match(changelog, /2026-12-18 — staging Master Agent live evidence reconciled/);
console.log('OADE staging live-evidence documentation checks passed.');
