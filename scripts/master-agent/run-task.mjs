import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const TASK_COMMANDS = Object.freeze({
  repository_health: [
    ['node', 'tests/phase2/phase2.test.js'],
    ['node', 'tests/production/production_core.test.mjs'],
    ['node', 'tests/production/edge_function_e2e.mjs'],
    ['node', '--no-warnings', 'tests/orie/orie_lib.test.mjs'],
  ],
  student_regression: [['node', 'tests/phase2/phase2.test.js']],
  orie_regression: [['node', '--no-warnings', 'tests/orie/orie_lib.test.mjs']],
  documentation: [
    ['git', 'diff', '--check'],
    ['node', '--check', 'scripts/master-agent/run-task.mjs'],
    ['node', '--check', 'scripts/master-agent/run-task-with-heartbeat.mjs'],
    ['node', '--check', 'scripts/master-agent/lease-heartbeat.mjs'],
  ],
});

export function getTaskCommands(taskType) {
  const commands = TASK_COMMANDS[taskType];
  if (!commands) throw new Error('unsupported_task_type');
  return commands.map(command => [...command]);
}

export async function runTask(taskType, spawnCommand = spawn) {
  for (const [command, ...args] of getTaskCommands(taskType)) {
    await new Promise((resolve, reject) => {
      const child = spawnCommand(command, args, { stdio: 'inherit', shell: false });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error(`allowlisted_check_failed:${command}:${code ?? 'signal'}`)));
    });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const taskType = process.env.OCUED_TASK_TYPE;
    if (typeof taskType !== 'string') throw new Error('task_type_required');
    await runTask(taskType);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
