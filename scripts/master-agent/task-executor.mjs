// Provider-free, fixed-command adapter for the OcuEd Master Agent task allowlist.
// This is an execution primitive, not a queue poller. It accepts task_type only;
// titles, descriptions, metadata and caller-supplied command strings are never executed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NODE = process.execPath;
const COMMAND_TIMEOUT_MS = 120_000;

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function resolveTaskCommands(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    throw new TypeError('task must be an object');
  }
  const allowedFields = new Set(['task_type', 'task_id', 'run_id', 'claim_token', 'title', 'attempt', 'lease_expires_at']);
  if (Object.keys(task).some(key => !allowedFields.has(key))) {
    throw new TypeError('task envelope contains unsupported fields');
  }
  if (typeof task.task_type !== 'string') throw new TypeError('task_type is required');
  if (task.task_id !== undefined && (typeof task.task_id !== 'string' || !UUID.test(task.task_id))) throw new TypeError('invalid task_id');
  if (task.run_id !== undefined && (typeof task.run_id !== 'string' || !UUID.test(task.run_id))) throw new TypeError('invalid run_id');
  if (task.claim_token !== undefined && (typeof task.claim_token !== 'string' || !UUID.test(task.claim_token))) throw new TypeError('invalid claim_token');
  if (task.title !== undefined && (typeof task.title !== 'string' || task.title.length > 180)) throw new TypeError('invalid title');
  if (task.attempt !== undefined && (!Number.isInteger(task.attempt) || task.attempt < 1 || task.attempt > 5)) throw new TypeError('invalid attempt');
  if (task.lease_expires_at !== undefined && (typeof task.lease_expires_at !== 'string' || !ISO_TIMESTAMP.test(task.lease_expires_at) || !Number.isFinite(Date.parse(task.lease_expires_at)))) throw new TypeError('invalid lease_expires_at');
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
      timeout: COMMAND_TIMEOUT_MS,
      killSignal: 'SIGTERM',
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
