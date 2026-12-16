import { spawn } from 'node:child_process';
import { startLeaseHeartbeat } from './lease-heartbeat.mjs';

const required = ['WORKER_URL','TASK_ID','DB_RUN_ID','CLAIM_TOKEN','ACTIONS_ID_TOKEN_REQUEST_TOKEN','ACTIONS_ID_TOKEN_REQUEST_URL'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required worker environment: ${key}`);

async function heartbeat() {
  const tokenUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  tokenUrl.searchParams.set('audience', 'ocued-agent-worker');
  const tokenResponse = await fetch(tokenUrl, { headers: { authorization: `Bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, signal: AbortSignal.timeout(10000) });
  if (!tokenResponse.ok) throw new Error('OIDC token refresh failed');
  const tokenBody = await tokenResponse.json();
  if (typeof tokenBody.value !== 'string' || !tokenBody.value) throw new Error('OIDC token response invalid');
  const response = await fetch(process.env.WORKER_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokenBody.value}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'heartbeat', task_id: process.env.TASK_ID, run_id: process.env.DB_RUN_ID, claim_token: process.env.CLAIM_TOKEN }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Worker lease heartbeat rejected');
  const body = await response.json();
  if (body.ok !== true) throw new Error('Worker lease heartbeat was not acknowledged');
}

const child = spawn(process.execPath, ['scripts/master-agent/run-task.mjs'], { stdio: 'inherit', env: process.env });
let heartbeatFailure = null;
const stopHeartbeat = startLeaseHeartbeat(heartbeat, error => {
  heartbeatFailure = error;
  child.kill('SIGTERM');
}, 60_000);
const result = await new Promise((resolve, reject) => {
  child.once('error', reject);
  child.once('close', (code, signal) => resolve({ code, signal }));
});
stopHeartbeat();
if (heartbeatFailure) {
  console.error('Task stopped because lease renewal failed.');
  process.exitCode = 1;
} else if (result.code !== 0) {
  process.exitCode = result.code ?? 1;
}
