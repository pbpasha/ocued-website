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

test('rejects arbitrary command fields and unsupported task types', () => {
  assert.throws(() => resolveTaskCommands({ task_type: 'repository_health', command: 'rm -rf /' }), /task envelope/);
  assert.throws(() => resolveTaskCommands({ task_type: 'shell' }), /allowlist/);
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
