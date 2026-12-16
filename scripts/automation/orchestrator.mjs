#!/usr/bin/env node
/**
 * OcuEd Automation Orchestrator v1.
 * Deterministic, provider-free task dispatcher. Never accepts shell commands,
 * URLs, SQL, tokens, or arbitrary executable paths from task input.
 */
import { spawnSync } from 'node:child_process';

export const TASKS = Object.freeze({
  repository_health: {
    description: 'Validate JavaScript syntax and repository assets',
    steps: [
      ['node', ['--check', 'assets/js/orie.js']],
      ['node', ['--check', 'assets/js/thesis-selection.js']],
      ['node', ['--check', 'assets/js/thesis-statistics.js']],
    ],
  },
  student_regression: {
    description: 'Run the student/admin navigation regression suite',
    steps: [
      ['npm', ['ci', '--prefix', 'tests/admin-sidebar']],
      ['node', ['tests/admin-sidebar/regression.test.js', 'index.html', 'draft']],
    ],
  },
  orie_regression: {
    description: 'Run provider-free ORIE parser, UI and scheduler tests',
    steps: [
      ['node', ['--no-warnings', 'tests/orie/orie_lib.test.mjs']],
      ['node', ['tests/orie/orie_ui.test.js']],
      ['deno', ['test', 'tests/orie/orie_scheduler_handler.test.ts']],
    ],
  },
});

export function scheduledTaskForDate(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError('A valid Date is required');
  }
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - yearStart) / 86400000) + 1;
  const rotation = ['repository_health', 'student_regression', 'orie_regression'];
  return rotation[(dayOfYear - 1) % rotation.length];
}

export function resolveTask(name) {
  if (typeof name !== 'string' || !Object.hasOwn(TASKS, name)) {
    throw new Error('Task is not in the orchestrator allowlist');
  }
  return TASKS[name];
}

export function runTask(name, run = spawnSync) {
  const task = resolveTask(name);
  const results = [];
  for (const [command, args] of task.steps) {
    const result = run(command, args, { stdio: 'inherit', shell: false, env: process.env });
    results.push({ command, args, status: result.status ?? 1 });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const error = new Error(`Step failed: ${command} ${args.join(' ')}`);
      error.results = results;
      throw error;
    }
  }
  return { task: name, status: 'succeeded', steps: results };
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const name = process.argv[2] || '';
  try {
    const result = runTask(name);
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
  } catch (error) {
    process.stderr.write(JSON.stringify({
      task: name, status: 'failed', error: String(error.message),
      steps: error.results || [],
    }, null, 2) + '\\n');
    process.exitCode = 1;
  }
}
