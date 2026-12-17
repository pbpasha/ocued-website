import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const state = readFileSync(new URL('../../PROJECT_STATE.md', import.meta.url), 'utf8');
const queue = readFileSync(new URL('../../TASK_QUEUE.md', import.meta.url), 'utf8');

test('project state recognises existing staging task lifecycle RPCs', () => {
  for (const rpc of ['ocued_agent_claim_next', 'ocued_agent_heartbeat', 'ocued_agent_finish']) assert.match(state, new RegExp(rpc));
  assert.doesNotMatch(state, /no atomic task-claim\/lease RPC currently exists/i);
});

test('worker proposal is not described as deployed or enabled', () => {
  assert.match(state, /PR #114 is a proposed independent staging worker/i);
  assert.match(state, /not deployed or active/i);
  assert.match(queue, /Keep disabled/i);
});

test('bounded GitHub task handoff is not conflated with queue processing', () => {
  assert.match(state, /PR #112 is a bounded test-execution handoff/i);
  assert.match(state, /does not claim or finish Supabase queue tasks/i);
});
