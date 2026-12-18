import { createGitHubOidcVerifier } from './oidc.ts';
import { handleAgentWorker, type WorkerDb } from './handler.ts';

const encoder = new TextEncoder();
function b64url(bytes: Uint8Array): string {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function jsonPart(value: unknown): string { return b64url(encoder.encode(JSON.stringify(value))); }
async function signedToken(privateKey: CryptoKey, kid: string, claims: Record<string, unknown>): Promise<string> {
  const header = jsonPart({ alg: 'RS256', typ: 'JWT', kid });
  const payload = jsonPart(claims);
  const input = encoder.encode(header + '.' + payload);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, input));
  return header + '.' + payload + '.' + b64url(signature);
}
Deno.test('GitHub OIDC verifier validates signature, issuer, audience and expiry', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['sign','verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  Object.assign(jwk, { kid: 'test-key', alg: 'RS256', use: 'sig' });
  const now = 1_800_000_000_000;
  let fetches = 0;
  const verify = createGitHubOidcVerifier(async () => {
    fetches++;
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  }, () => now);
  const claims = { iss: 'https://token.actions.githubusercontent.com', aud: 'ocued-agent-worker', exp: now/1000+300, nbf: now/1000-5, iat: now/1000-5 };
  const token = await signedToken(pair.privateKey, 'test-key', claims);
  const verified = await verify(token, 'ocued-agent-worker');
  if (verified.iss !== claims.iss) throw new Error('issuer mismatch');
  await verify(token, 'ocued-agent-worker');
  if (fetches !== 1) throw new Error('JWKS cache not used');
  let rejected = false;
  try { await verify(token, 'wrong-audience'); } catch { rejected = true; }
  if (!rejected) throw new Error('wrong audience accepted');
});
Deno.test('GitHub OIDC verifier rejects a modified signature and expired token', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['sign','verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  Object.assign(jwk, { kid: 'test-key', alg: 'RS256', use: 'sig' });
  const now = 1_800_000_000_000;
  const verify = createGitHubOidcVerifier(async () => new Response(JSON.stringify({ keys: [jwk] })), () => now);
  const expired = await signedToken(pair.privateKey, 'test-key', { iss: 'https://token.actions.githubusercontent.com', aud: 'ocued-agent-worker', exp: now/1000-1 });
  let rejected = false;
  try { await verify(expired, 'ocued-agent-worker'); } catch { rejected = true; }
  if (!rejected) throw new Error('expired token accepted');
  const valid = await signedToken(pair.privateKey, 'test-key', { iss: 'https://token.actions.githubusercontent.com', aud: 'ocued-agent-worker', exp: now/1000+60 });
  const pieces = valid.split('.');
  pieces[1] = jsonPart({ iss: 'https://token.actions.githubusercontent.com', aud: 'ocued-agent-worker', exp: now/1000+60, sub: 'tampered' });
  rejected = false;
  try { await verify(pieces.join('.'), 'ocued-agent-worker'); } catch { rejected = true; }
  if (!rejected) throw new Error('modified token accepted');
});

const UUID = '12345678-1234-1234-1234-123456789abc';
function setup() {
  const values: Record<string,string> = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'server-only-secret',
    OCUED_AGENT_GITHUB_REPOSITORY: 'pbpasha/ocued-website',
    OCUED_AGENT_GITHUB_WORKFLOW_REF: 'pbpasha/ocued-website/.github/workflows/ocued-agent-worker.yml@refs/heads/main',
    OCUED_AGENT_GITHUB_REF: 'refs/heads/main',
    OCUED_AGENT_GITHUB_REPOSITORY_ID: '1492699147',
    OCUED_AGENT_GITHUB_OWNER_ID: '266500118',
  };
  const calls: Array<{name:string,args:Record<string,unknown>}> = [];
  const db: WorkerDb = { rpc: async (name,args) => { calls.push({name,args}); return { data: { claimed:false, reason:'runtime_disabled' }, error:null }; } };
  const claims = { sub:'repo:pbpasha@266500118/ocued-website@1492699147:ref:refs/heads/main', repository:'pbpasha/ocued-website', repository_id:'1492699147', repository_owner_id:'266500118', workflow_ref:values.OCUED_AGENT_GITHUB_WORKFLOW_REF, ref:'refs/heads/main', event_name:'workflow_dispatch', run_id:'12345', run_attempt:'2' };
  const deps = {
    env: { get: (key:string) => values[key] },
    verifyOidc: async (token:string,aud:string) => token === 'signed-test-token' && aud === 'ocued-agent-worker' ? claims : Promise.reject(new Error('bad token')),
    createServiceClient: (_url:string,_key:string) => db,
  };
  return { deps, calls, values, claims };
}
function request(body: unknown, token = 'signed-test-token') {
  return new Request('https://worker.example/functions/v1/ocued-agent-worker', {
    method:'POST', headers:{ authorization:'Bearer '+token, 'content-type':'application/json' }, body:JSON.stringify(body),
  });
}
Deno.test('worker gateway derives a stable idempotency key from verified GitHub run claims', async () => {
  const {deps,calls}=setup();
  const response=await handleAgentWorker(request({action:'claim'}),deps);
  const body=await response.json();
  if(response.status!==200 || body.data.reason!=='runtime_disabled') throw new Error('claim response mismatch');
  if(calls.length!==1 || calls[0].name!=='ocued_agent_claim_next') throw new Error('claim RPC not called');
  if(calls[0].args.p_worker_id!=='github-actions-ocued-worker' || calls[0].args.p_idempotency_key!=='github-actions:12345:2') throw new Error('claim identity mismatch');
});
Deno.test('worker gateway rejects missing token, wrong workflow and arbitrary fields before RPC', async () => {
  const {deps,calls,values}=setup();
  const noToken=await handleAgentWorker(new Request('https://worker.example',{method:'POST'}),deps);
  if(noToken.status!==401) throw new Error('missing token accepted');
  const wrong={...deps,verifyOidc:async()=>({...((await deps.verifyOidc('signed-test-token','ocued-agent-worker'))),workflow_ref:'attacker/workflow'})};
  const forbidden=await handleAgentWorker(request({action:'claim'}),wrong);
  if(forbidden.status!==403) throw new Error('wrong workflow accepted');
  const extra=await handleAgentWorker(request({action:'claim',command:'rm -rf /'}),deps);
  if(extra.status!==400 || calls.length!==0) throw new Error('arbitrary fields accepted');
  values.OCUED_AGENT_GITHUB_REF='refs/heads/feature';
});
Deno.test('worker gateway rejects mismatched immutable OIDC subject and repository identities before RPC', async () => {
  const {deps,calls,claims}=setup();
  const invalidClaims = [
    {...claims, repository_id:'0000000000'},
    {...claims, repository_owner_id:'0000000000'},
    {...claims, sub:'repo:pbpasha@0000000000/ocued-website@1492699147:ref:refs/heads/main'},
    {...claims, sub:'repo:pbpasha/ocued-website:ref:refs/heads/main'},
  ];
  for (const invalid of invalidClaims) {
    const altered = {...deps, verifyOidc:async()=>invalid};
    const response = await handleAgentWorker(request({action:'claim'}), altered);
    if (response.status !== 403) throw new Error('mismatched immutable identity accepted');
  }
  if (calls.length !== 0) throw new Error('RPC called for mismatched immutable identity');
});

Deno.test('worker gateway validates heartbeat and finish envelopes', async () => {
  const {deps,calls}=setup();
  const bad=await handleAgentWorker(request({action:'heartbeat',task_id:'bad',run_id:UUID,claim_token:UUID}),deps);
  if(bad.status!==400) throw new Error('bad heartbeat accepted');
  const good=await handleAgentWorker(request({action:'finish',task_id:UUID,run_id:UUID,claim_token:UUID,outcome:'succeeded',summary:'checks passed'}),deps);
  if(good.status!==200 || calls[0]?.name!=='ocued_agent_finish') throw new Error('finish not routed');
  const invalid=await handleAgentWorker(request({action:'finish',task_id:UUID,run_id:UUID,claim_token:UUID,outcome:'run-shell'}),deps);
  if(invalid.status!==400) throw new Error('invalid finish outcome accepted');
});

Deno.test('OIDC fixture is pinned to the checked-in worker workflow path', async () => {
  const workflow = await Deno.readTextFile('.github/workflows/ocued-agent-worker.yml');
  if (!workflow.includes('id-token: write')) throw new Error('worker workflow must request GitHub OIDC permission');
  const { deps, claims } = setup();
  const expected = 'pbpasha/ocued-website/.github/workflows/ocued-agent-worker.yml@refs/heads/main';
  if (deps.env.get('OCUED_AGENT_GITHUB_WORKFLOW_REF') !== expected || claims.workflow_ref !== expected) {
    throw new Error('OIDC test fixture workflow_ref does not match the checked-in worker workflow');
  }
});
