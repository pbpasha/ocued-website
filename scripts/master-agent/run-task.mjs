import { executeTask } from './task-executor.mjs';

const taskType = process.env.OCUED_TASK_TYPE;
try {
  const result = executeTask({ task_type: taskType });
  process.stdout.write(JSON.stringify({ task_type: taskType, ...result }) + '\n');
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  // Do not echo task payloads, environment values, or command text into logs.
  process.stderr.write(JSON.stringify({ error: 'task_rejected_or_failed', reason: error?.message || 'unknown_error' }) + '\n');
  process.exitCode = 1;
}
