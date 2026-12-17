import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTask, resolveTaskCommands } from '../../scripts/master-agent/task-executor.mjs';

test('only the four declared task types resolve to fixed command vectors', () => {
  const expected = { repository_health: 2, student_regression: 1, orie_regression: 2, documentation: 1 };
  for (const [task_type, count] of Object.entries(expected)) {
    const commands = resolveTaskCommands({ task_type });
    assert.equal(commands.length, count);
    assert.ok(commands.every(command => Array.isArray(command.args) && command.file.length > 0));
  }
});

test('validates the optional claim envelope without using metadata as executable input', () => {
  const task = {
    task_id: '12345678-1234-1234-1234-123456789abc',
    run_id: '22345678-1234-1234-1234-123456789abc',
    claim_token: '32345678-1234-1234-1234-123456789abc',
    task_type: 'repository_health', title: 'Safe check', attempt: 1,
    lease_expires_at: '2026-12-16T08:00:00Z'
  };
  assert.equal(resolveTaskCommands(task).length, 2);
});

test('rejects arbitrary command fields, unknown task types and malformed claim fields', () => {
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', command: 'rm -rf /' }), /unsupported fields/);
  assert.throws(() => resolveTaskCommands({ task_type: 'shell' }), /allowlist/);
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', attempt: 999 }), /attempt/);
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', task_id: 'not-a-uuid' }), /task_id/);
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', lease_expires_at: 'tomorrow' }), /lease_expires_at/);
  assert.throws(() => resolveTaskCommands(null), /object/);
});

test('invalid envelopes never invoke a process', () => {
  let calls = 0;
  assert.throws(() => executeTask({ task_type: 'unknown' }, () => { calls++; }));
  assert.equal(calls, 0);
});

test('runs fixed commands sequentially without a shell and stops on failure', () => {
  const calls = [];
  const result = executeTask({ task_type: 'orie_regression' }, (file, args, options) => {
    calls.push({ file, args, options });
    return { status: calls.length === 1 ? 0 : 7 };
  });
  assert.deepEqual(result, { ok: false, results: [{ exit_code: 0 }, { exit_code: 7 }] });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.options.shell === false));
  assert.ok(calls.every(call => call.options.timeout === 120_000));
  assert.ok(calls.every(call => call.options.env.CI === '1'));
  assert.ok(calls.every(call => !('SUPABASE_SERVICE_ROLE_KEY' in call.options.env)));
});

test('successful execution reports only exit codes', () => {
  assert.deepEqual(executeTask({ task_type: 'repository_health' }, () => ({ status: 0 })),
    { ok: true, results: [{ exit_code: 0 }, { exit_code: 0 }] });
});

