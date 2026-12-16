import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const state = readFileSync(new URL('../../PROJECT_STATE.md', import.meta.url), 'utf8');
const queue = readFileSync(new URL('../../TASK_QUEUE.md', import.meta.url), 'utf8');
const changelog = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');

test('project state records the existing Master Agent RPCs', () => {
  for (const rpc of ['ocued_agent_claim_next', 'ocued_agent_heartbeat', 'ocued_agent_finish']) {
    assert.match(state, new RegExp(rpc));
  }
  assert.doesNotMatch(state, /no atomic task-claim\/lease RPC currently exists/);
});

test('worker remains gated on least-privilege credentials and explicit enablement', () => {
  assert.match(state, /enabled=false/);
  assert.match(state, /kill_switch=true/);
  assert.match(queue, /least-privilege staging credential path/i);
  assert.match(queue, /existing atomic claim\/heartbeat\/finish RPCs/i);
});

test('source/live search_path discrepancy remains visible and unmodified', () => {
  assert.match(state, /search_path=public, pg_temp/);
  assert.match(state, /reviewed migration proposal/);
  assert.match(changelog, /no database changes were made/i);
});
