// Provider-free, fixed-command adapter for the OcuEd Master Agent task allowlist.
// This is an execution primitive, not a queue poller. It accepts task_type only;
// titles, descriptions, metadata and caller-supplied command strings are never executed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NODE = process.execPath;

const COMMANDS = Object.freeze({
  repository_health: Object.freeze([
    [NODE, ['--check', 'assets/js/intelligence.js']],
    [NODE, ['--check', 'assets/js/verified-publications.js']]
  ]),
  student_regression: Object.freeze([
    [NODE, ['tests/phase2/phase2.test.js']]
  ]),
  orie_regression: Object.freeze([
    [NODE, ['--no-warnings', 'tests/orie/orie_lib.test.mjs']],
    [NODE, ['tests/orie/orie_ui.test.js']]
  ]),
  documentation: Object.freeze([
    ['git', ['diff', '--check']]
  ])
});

export function resolveTaskCommands(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    throw new TypeError('task must be an object');
  }
  const keys = Object.keys(task);
  if (keys.some(key => !['task_type'].includes(key))) {
    throw new TypeError('task envelope may contain task_type only');
  }
  const commands = COMMANDS[task.task_type];
  if (!commands) throw new TypeError('task_type is not in the execution allowlist');
  return commands.map(([file, args]) => Object.freeze({ file, args: [...args] }));
}

export function executeTask(task, runner = spawnSync) {
  const commands = resolveTaskCommands(task);
  const results = [];
  for (const command of commands) {
    const result = runner(command.file, command.args, {
      cwd: ROOT,
      shell: false,
      windowsHide: true,
      encoding: 'utf8',
      env: { PATH: process.env.PATH || '', CI: '1' },
      stdio: 'inherit'
    });
    if (result.error) throw result.error;
    const code = Number.isInteger(result.status) ? result.status : 1;
    results.push({ exit_code: code });
    if (code !== 0) return { ok: false, results };
  }
  return { ok: true, results };
}
