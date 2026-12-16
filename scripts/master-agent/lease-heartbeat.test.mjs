import test from 'node:test';
import assert from 'node:assert/strict';
import { startLeaseHeartbeat } from './lease-heartbeat.mjs';

test('renews leases repeatedly without overlapping calls', async () => {
  let active = 0, maximum = 0, calls = 0;
  const stop = startLeaseHeartbeat(async () => {
    active++; maximum = Math.max(maximum, active); calls++;
    await new Promise(resolve => setTimeout(resolve, 8));
    active--;
  }, error => { throw error; }, 1000);
  await new Promise(resolve => setTimeout(resolve, 2150));
  stop();
  assert.ok(calls >= 2);
  assert.equal(maximum, 1);
});

test('stops the loop and reports a failed heartbeat', async () => {
  let failures = 0;
  const stop = startLeaseHeartbeat(async () => { throw new Error('lease rejected'); }, error => {
    assert.match(error.message, /lease rejected/); failures++;
  }, 1000);
  await new Promise(resolve => setTimeout(resolve, 1100));
  stop();
  assert.equal(failures, 1);
});

test('rejects unsafe intervals', () => {
  assert.throws(() => startLeaseHeartbeat(async () => {}, () => {}, 0), /at least 1000ms/);
});
