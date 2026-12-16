import test from 'node:test';
import assert from 'node:assert/strict';
import { getTaskCommands, runTask, TASK_COMMANDS } from '../../scripts/master-agent/run-task.mjs';

test('exposes only the four fixed task types', () => {
  assert.deepEqual(Object.keys(TASK_COMMANDS).sort(), ['documentation', 'orie_regression', 'repository_health', 'student_regression']);
});

test('rejects unknown task types without executing a command', async () => {
  let called = false;
  await assert.rejects(runTask('arbitrary_shell', () => { called = true; }), /unsupported_task_type/);
  assert.equal(called, false);
});

test('returns independent command arrays and never enables a shell', async () => {
  const first = getTaskCommands('documentation');
  first[0][0] = 'malicious';
  assert.equal(getTaskCommands('documentation')[0][0], 'git');
  const seen = [];
  await runTask('documentation', (command, args, options) => {
    seen.push({ command, args, shell: options.shell });
    return { once(event, callback) { if (event === 'close') queueMicrotask(() => callback(0)); return this; } };
  });
  assert.ok(seen.length >= 2);
  assert.ok(seen.every(x => x.shell === false));
});

test('fails closed when an allowlisted command fails', async () => {
  await assert.rejects(runTask('orie_regression', (command, args, options) => ({
    once(event, callback) { if (event === 'close') queueMicrotask(() => callback(7)); return this; },
  })), /allowlisted_check_failed/);
});
