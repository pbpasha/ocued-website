import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTask, resolveTaskCommands } from '../../scripts/master-agent/task-executor.mjs';

test('only the four declared task types resolve to fixed commands', () => {
  const expected = {
    repository_health: 2,
    student_regression: 1,
    orie_regression: 2,
    documentation: 1
  };
  for (const [task_type, count] of Object.entries(expected)) {
    const commands = resolveTaskCommands({ task_type });
    assert.equal(commands.length, count);
    for (const command of commands) {
      assert.ok(Array.isArray(command.args));
      assert.ok(command.file.length > 0);
      assert.equal(command.args.includes(';'), false);
    }
  }
});

test('accepts the documented claim envelope but ignores metadata and title for execution', () => {
  const envelope = { task_id: '12345678-1234-1234-1234-123456789abc', run_id: '22345678-1234-1234-1234-123456789abc', claim_token: '32345678-1234-1234-1234-123456789abc', task_type: 'repository_health', title: 'Health check', attempt: 1, lease_expires_at: '2026-12-16T08:00:00Z' };
  assert.equal(resolveTaskCommands(envelope).length, 2);
});

test('rejects arbitrary command fields and unsupported task types', () => {
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', command: 'rm -rf /' }), /unsupported fields/);
  assert.throws(() => resolveTaskCommands({ task_type: 'shell' }), /allowlist/);
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', attempt: 999 }), /attempt/);
  assert.throws(() => resolveTaskCommands(null), /object/);
});

test('does not invoke a command when the envelope is invalid', () => {
  let calls = 0;
  assert.throws(() => executeTask({ task_type: 'unknown' }, () => { calls++; }));
  assert.equal(calls, 0);
});

test('executes fixed commands sequentially without a shell and stops on failure', () => {
  const calls = [];
  const result = executeTask({ task_type: 'orie_regression' }, (file, args, options) => {
    calls.push({ file, args, options });
    return { status: calls.length === 1 ? 0 : 7 };
  });
  assert.deepEqual(result, { ok: false, results: [{ exit_code: 0 }, { exit_code: 7 }] });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.options.shell === false));
  assert.ok(calls.every(call => call.options.env.CI === '1'));
  assert.ok(calls.every(call => !('SUPABASE_SERVICE_ROLE_KEY' in call.options.env)));
});

test('successful fixed task reports only exit codes', () => {
  const result = executeTask({ task_type: 'repository_health' }, () => ({ status: 0 }));
  assert.deepEqual(result, { ok: true, results: [{ exit_code: 0 }, { exit_code: 0 }] });
});

test('rejects malformed UUID claim identifiers instead of coercing arbitrary strings', () => {
  for (const field of ['task_id', 'run_id', 'claim_token']) {
    assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', [field]: '-'.repeat(36) }), new RegExp('invalid ' + field));
    assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', [field]: 123 }), new RegExp('invalid ' + field));
  }
});

test('requires an explicit ISO-8601 lease timestamp with a timezone', () => {
  for (const lease_expires_at of ['tomorrow', '2026-12-16', '2026-12-16T08:00:00', 'not-a-date']) {
    assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', lease_expires_at }), /invalid lease_expires_at/);
  }
  assert.equal(resolveTaskCommands({ task_type: 'repository_health', lease_expires_at: '2026-12-16T08:00:00Z' }).length, 2);
  assert.equal(resolveTaskCommands({ task_type: 'repository_health', lease_expires_at: '2026-12-16T13:30:00+05:30' }).length, 2);
});


test('bounds every child process and propagates timeout errors', () => {
  let options;
  const result = executeTask({ task_type: 'repository_health' }, (_file, _args, received) => {
    options = received;
    return { status: 0 };
  });
  assert.equal(result.ok, true);
  assert.equal(options.timeout, 120_000);
  assert.equal(options.killSignal, 'SIGTERM');

  const timeout = Object.assign(new Error('spawnSync timed out'), { code: 'ETIMEDOUT' });
  assert.throws(() => executeTask({ task_type: 'repository_health' }, () => ({ error: timeout })), /timed out/);
});
