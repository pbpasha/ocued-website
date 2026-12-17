import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, resolveTask, runTask, scheduledTaskForDate } from '../../scripts/automation/orchestrator.mjs';

test('only explicitly allowlisted deterministic tasks can be resolved', () => {
  assert.deepEqual(Object.keys(TASKS).sort(), ['orie_regression', 'repository_health', 'student_regression']);
  assert.throws(() => resolveTask('arbitrary_shell'), /allowlist/);
  assert.throws(() => resolveTask(''), /allowlist/);
  assert.throws(() => resolveTask({ command: 'rm -rf /' }), /allowlist/);
});

test('runner executes only fixed argv steps with shell disabled', () => {
  const calls = [];
  const result = runTask('repository_health', (command, args, options) => {
    calls.push({ command, args, options });
    return { status: 0 };
  });
  assert.equal(result.status, 'succeeded');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.options.shell === false));
  assert.ok(calls.every(call => call.command === 'node'));
});

test('runner stops immediately when a step fails', () => {
  let calls = 0;
  assert.throws(() => runTask('student_regression', () => {
    calls += 1;
    return { status: 1 };
  }), /Step failed/);
  assert.equal(calls, 1);
});

test('runner rejects injected command strings before execution', () => {
  let calls = 0;
  assert.throws(() => runTask('repository_health; touch /tmp/pwned', () => {
    calls += 1;
    return { status: 0 };
  }), /allowlist/);
  assert.equal(calls, 0);
});

test('scheduled rotation covers every allowlisted task over three UTC days', () => {
  assert.equal(scheduledTaskForDate(new Date('2026-12-16T00:00:00Z')), 'student_regression');
  assert.equal(scheduledTaskForDate(new Date('2026-12-17T00:00:00Z')), 'orie_regression');
  assert.equal(scheduledTaskForDate(new Date('2026-12-18T00:00:00Z')), 'repository_health');
  assert.equal(scheduledTaskForDate(new Date('2026-12-19T23:59:00Z')), 'student_regression');
});

test('scheduled rotation rejects invalid dates', () => {
  assert.throws(() => scheduledTaskForDate(new Date('invalid')), /valid Date/);
});
