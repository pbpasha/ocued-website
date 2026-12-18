// OcuEd Master Agent worker gateway.
// This endpoint accepts only GitHub Actions OIDC tokens for one configured workflow.
// It keeps the Supabase service-role key inside the Edge Function; never return or log it.
export type Env = { get(name: string): string | undefined };
export type RpcResult = { data: unknown; error: { message?: string } | null };
export interface WorkerDb { rpc(name: string, args: Record<string, unknown>): PromiseLike<RpcResult> }
export type OidcClaims = Record<string, unknown>;
export type VerifyOidc = (token: string, audience: string) => Promise<OidcClaims>;
export interface WorkerDeps {
  env: Env;
  verifyOidc: VerifyOidc;
  createServiceClient: (url: string, serviceKey: string) => WorkerDb;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORKER_ID = 'github-actions-ocued-worker';
const AUDIENCE = 'ocued-agent-worker';
const MAX_BODY = 4096;

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
function exactKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}
function configuredClaimsMatch(claims: OidcClaims, env: Env): boolean {
  const repository = env.get('OCUED_AGENT_GITHUB_REPOSITORY');
  const workflowRef = env.get('OCUED_AGENT_GITHUB_WORKFLOW_REF');
  const ref = env.get('OCUED_AGENT_GITHUB_REF');
  const repositoryId = env.get('OCUED_AGENT_GITHUB_REPOSITORY_ID');
  const ownerId = env.get('OCUED_AGENT_GITHUB_OWNER_ID');
  const events = (env.get('OCUED_AGENT_GITHUB_EVENTS') || 'workflow_dispatch,repository_dispatch')
    .split(',').map(x => x.trim()).filter(Boolean);
  const [owner, repositoryName, ...extra] = (repository || '').split('/');
  if (!owner || !repositoryName || extra.length || !workflowRef || !ref || !repositoryId || !ownerId) return false;
  // GitHub's default immutable subject binds the token to both numeric repository identities.
  const expectedSubject = `repo:${owner}@${ownerId}/${repositoryName}@${repositoryId}:ref:${ref}`;
  return claims.sub === expectedSubject
    && claims.repository === repository
    && String(claims.repository_id) === repositoryId
    && String(claims.repository_owner_id) === ownerId
    && claims.workflow_ref === workflowRef
    && claims.ref === ref
    && typeof claims.event_name === 'string'
    && events.includes(claims.event_name)
    && typeof claims.run_id === 'string' && /^\d{1,30}$/.test(claims.run_id)
    && typeof claims.run_attempt === 'string' && /^\d{1,3}$/.test(claims.run_attempt);
}
async function parseBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}
function validRunArgs(body: Record<string, unknown>): boolean {
  return typeof body.task_id === 'string' && UUID.test(body.task_id)
    && typeof body.run_id === 'string' && UUID.test(body.run_id)
    && typeof body.claim_token === 'string' && UUID.test(body.claim_token);
}

export async function handleAgentWorker(req: Request, deps: WorkerDeps): Promise<Response> {
  if (req.method !== 'POST') return response(405, { error: 'method_not_allowed' });
  const auth = req.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+([^\s]+)$/i);
  if (!match || match[1].length > 16_384) return response(401, { error: 'github_oidc_token_required' });

  const url = deps.env.get('SUPABASE_URL');
  const serviceKey = deps.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey || !deps.env.get('OCUED_AGENT_GITHUB_REPOSITORY')
      || !deps.env.get('OCUED_AGENT_GITHUB_WORKFLOW_REF') || !deps.env.get('OCUED_AGENT_GITHUB_REF')
      || !deps.env.get('OCUED_AGENT_GITHUB_REPOSITORY_ID') || !deps.env.get('OCUED_AGENT_GITHUB_OWNER_ID')) {
    return response(503, { error: 'worker_gateway_not_configured' });
  }

  let claims: OidcClaims;
  try { claims = await deps.verifyOidc(match[1], AUDIENCE); }
  catch { return response(401, { error: 'github_oidc_token_invalid' }); }
  if (!configuredClaimsMatch(claims, deps.env)) return response(403, { error: 'github_workflow_not_authorized' });

  const body = await parseBody(req);
  if (!body || typeof body.action !== 'string') return response(400, { error: 'invalid_request' });

  const db = deps.createServiceClient(url, serviceKey);
  let result: RpcResult;
  if (body.action === 'claim') {
    if (!exactKeys(body, ['action'])) return response(400, { error: 'unsupported_request_fields' });
    const idempotency = `github-actions:${claims.run_id}:${claims.run_attempt}`;
    result = await db.rpc('ocued_agent_claim_next', {
      p_worker_id: WORKER_ID,
      p_idempotency_key: idempotency,
    });
  } else if (body.action === 'heartbeat') {
    if (!exactKeys(body, ['action', 'task_id', 'run_id', 'claim_token']) || !validRunArgs(body)) {
      return response(400, { error: 'invalid_heartbeat_request' });
    }
    result = await db.rpc('ocued_agent_heartbeat', {
      p_task_id: body.task_id, p_run_id: body.run_id, p_claim_token: body.claim_token,
    });
  } else if (body.action === 'finish') {
    if (!exactKeys(body, ['action', 'task_id', 'run_id', 'claim_token', 'outcome', 'summary', 'error_code'])
        || !validRunArgs(body)
        || !['succeeded', 'failed', 'blocked', 'cancelled'].includes(String(body.outcome))
        || (body.summary !== undefined && (typeof body.summary !== 'string' || body.summary.length > 1000))
        || (body.error_code !== undefined && (typeof body.error_code !== 'string' || !/^[a-z0-9_.-]{1,80}$/.test(body.error_code)))) {
      return response(400, { error: 'invalid_finish_request' });
    }
    result = await db.rpc('ocued_agent_finish', {
      p_task_id: body.task_id, p_run_id: body.run_id, p_claim_token: body.claim_token,
      p_outcome: body.outcome, p_summary: body.summary ?? null, p_error_code: body.error_code ?? null,
    });
  } else {
    return response(400, { error: 'unsupported_action' });
  }
  if (result.error) return response(503, { error: 'worker_rpc_failed' });
  return response(200, { ok: true, action: body.action, data: result.data });
}
