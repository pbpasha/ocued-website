import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const operations = readFileSync('docs/MASTER_AGENT_OPERATIONS.md', 'utf8');
const queue = readFileSync('TASK_QUEUE.md', 'utf8');
const state = readFileSync('PROJECT_STATE.md', 'utf8');

for (const rpc of ['ocued_agent_claim_next', 'ocued_agent_heartbeat', 'ocued_agent_finish']) {
  assert.ok(operations.includes(rpc), `operations guide must document existing RPC ${rpc}`);
}
assert.match(operations, /auth\.uid\(\).*is_ocued_admin\(\)/s);
assert.match(operations, /enabled=false.*kill_switch=true.*max_concurrent_runs=1.*lease_seconds=300/s);
assert.match(operations, /read-only caller-JWT\/admin-gated status gateway, not a queue worker/);
assert.match(operations, /independent worker credential path.*unproven/i);
assert.doesNotMatch(operations, /no atomic claim RPC/i, 'must not claim that the existing claim RPC is absent');
assert.match(queue, /multi-session.*claim race/i);
assert.match(state, /Authoritative OADE correction/);
console.log('OADE operating-model consistency checks passed.');
