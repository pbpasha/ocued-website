// End-to-end test of the REAL thesis-ai-draft Edge Function entry point (index.ts) running in Deno,
// with the real supabase-js and the real Anthropic SDK, against LOCAL MOCK servers for Supabase
// (PostgREST) and the Claude API. No network access to Supabase or Anthropic; nothing is billed.
//
// Usage: DENO=/path/to/deno node tests/production/edge_function_e2e.mjs            (source files)
//        DENO=/path/to/deno E2E_TARGET=bundle node tests/production/edge_function_e2e.mjs (dashboard single file)
// (Deno 2.x; first run downloads the pinned npm packages from registry.npmjs.org.)
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DENO = process.env.DENO;
if (!DENO) { console.log('SKIP edge_function_e2e: set DENO to a Deno 2.x binary'); process.exit(0); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// E2E_TARGET=bundle tests the single-file build pasted into the Supabase dashboard.
const TARGET = process.env.E2E_TARGET === 'bundle' ? 'bundle' : 'source';
const FN_DIR = path.join(ROOT, TARGET === 'bundle' ? 'deploy/edge-function/thesis-ai-draft' : 'supabase/functions/thesis-ai-draft');
const STAGE = '11111111-1111-4111-8111-111111111111';
const ORIGIN = 'https://ocued.example';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail); } };

// ---------- mock Supabase (PostgREST) ----------
const sb = { requests: [], inserted: [], stageStatus: 'drafting' };
const readBody = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b)); });
const sbServer = http.createServer(async (req, res) => {
  const body = await readBody(req);
  const url = new URL(req.url, 'http://x');
  sb.requests.push({ method: req.method, path: url.pathname, query: url.search, auth: req.headers.authorization, apikey: req.headers.apikey, body });
  const send = (data, single) => {
    const wantsObject = (req.headers.accept || '').includes('vnd.pgrst.object');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(wantsObject || single ? (Array.isArray(data) ? data[0] : data) : (Array.isArray(data) ? data : [data])));
  };
  const p = url.pathname;
  if (p === '/rest/v1/rpc/is_ocued_admin') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(req.headers.authorization === 'Bearer admin-jwt')); }
  if (p === '/rest/v1/production_stages' && url.searchParams.get('id')) return send([{ id: STAGE, stage_key: 'methodology', project_id: 'p1', inputs: { brief: 'Prospective study at a tertiary eye centre' }, status: sb.stageStatus }]);
  if (p === '/rest/v1/production_stages') return send([{ stage_key: 'setup_protocol', position: 1, approved_version_id: 'v1' }]);
  if (p === '/rest/v1/production_projects') return send([{ id: 'p1', title: 'Outcomes of SICS', request_id: 'r1' }]);
  if (p === '/rest/v1/thesis_requests') return send([{ service_type: 'Full Thesis Support', thesis_topic: 'SICS', requirements: 'Vancouver style' }]);
  if (p === '/rest/v1/production_versions' && req.method === 'GET') return send([{ id: 'v1', content: 'Approved protocol text' }]);
  if (p === '/rest/v1/production_references') return send([{ citation: 'Verified Ref. Ophthalmology. 2020.', doi: '10.1016/j.ophtha.2020.01.001', pmid: null, url: null }]);
  if (p === '/rest/v1/production_versions' && req.method === 'POST') {
    const row = JSON.parse(body); sb.inserted.push(row);
    res.writeHead(201, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ id: 'new-version', version_no: 3, validation: row.validation }));
  }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"not mocked"}');
});

// ---------- mock Claude API ----------
const ai = { requests: [], mode: 'ok' };
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const [e, d] of events) res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`); res.end(); };
const aiServer = http.createServer(async (req, res) => {
  const body = await readBody(req);
  ai.requests.push({ path: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
  if (ai.mode === 'auth') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'); }
  if (ai.mode === 'slow') { setTimeout(() => { try { res.end(); } catch {} }, 5000); return; }
  const stop = ai.mode === 'refusal' ? 'refusal' : ai.mode === 'max_tokens' ? 'max_tokens' : 'end_turn';
  const text = ai.mode === 'refusal' ? '' : 'Methodology draft [citation needed]. See 10.9999/invented.123.\n## For the reviewer\n- check all';
  sse(res, [
    ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 345 } }],
    ['message_stop', { type: 'message_stop' }],
  ]);
});

const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const sbPort = await listen(sbServer), aiPort = await listen(aiServer);
const FN_PORT = 18000 + Math.floor(Math.random() * 1000);

async function startFunction(extraEnv = {}) {
  const env = {
    ...process.env, DENO_DIR: process.env.DENO_DIR, NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1',
    DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FN_PORT}`,
    SUPABASE_URL: `http://127.0.0.1:${sbPort}`, SUPABASE_ANON_KEY: 'test-anon-key',
    ANTHROPIC_API_KEY: 'test-key-not-real', ANTHROPIC_BASE_URL: `http://127.0.0.1:${aiPort}`,
    OCUED_ALLOWED_ORIGINS: ORIGIN, ...extraEnv,
  };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  // The bundle is pasted into the Supabase dashboard, where no package.json sits beside it. The website's
  // package.json (Cloudflare build) would otherwise make Deno look for npm packages in a local node_modules.
  const nm = TARGET === 'bundle' ? ['--node-modules-dir=none'] : [];
  const child = spawn(DENO, ['run', '--no-lock', ...nm, '--allow-net', '--allow-env', '--allow-read', 'index.ts'], { cwd: FN_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', d => log += d); child.stderr.on('data', d => log += d);
  for (let i = 0; i < 600; i++) {
    try { await fetch(`http://127.0.0.1:${FN_PORT}/`, { method: 'OPTIONS' }); return { child, log: () => log }; } catch { await new Promise(r => setTimeout(r, 200)); }
    if (child.exitCode !== null) break;
  }
  throw new Error('function did not start:\n' + log);
}
const stop = f => new Promise(r => { f.child.on('exit', r); f.child.kill('SIGTERM'); });
async function call({ auth = 'Bearer admin-jwt', origin = ORIGIN, method = 'POST', body = { stage_id: STAGE, instructions: 'Use STROBE headings' } } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth;
  if (origin) headers.origin = origin;
  const res = await fetch(`http://127.0.0.1:${FN_PORT}/`, { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.clone().json(); } catch {}
  return { res, json };
}

let fn;
try {
  fn = await startFunction();

  let r = await call({ method: 'OPTIONS' });
  check('CORS preflight allowed for the configured site', r.res.status === 204 && r.res.headers.get('access-control-allow-origin') === ORIGIN);
  r = await call({ origin: 'https://evil.example' });
  check('other sites refused', r.res.status === 403 && !r.res.headers.get('access-control-allow-origin'));
  r = await call({ auth: null });
  check('no login -> 401', r.res.status === 401);

  ai.requests.length = 0; sb.inserted.length = 0;
  r = await call({ auth: 'Bearer student-jwt' });
  check('student -> 403, AI never called, nothing saved', r.res.status === 403 && ai.requests.length === 0 && sb.inserted.length === 0);

  sb.requests.length = 0;
  r = await call();
  check('admin -> 200 with unapproved version', r.res.status === 200 && r.json.version_id === 'new-version' && /unapproved/i.test(r.json.note), JSON.stringify(r.json));
  check('every Supabase call uses the caller JWT and the publishable key (no service key)',
    sb.requests.length > 0 && sb.requests.every(q => q.auth === 'Bearer admin-jwt' && q.apikey === 'test-anon-key'));
  const a = ai.requests[0];
  check('Claude request: model claude-opus-5-5, streaming, adaptive thinking, effort medium',
    a && a.body.model === 'claude-opus-5-5' && a.body.stream === true && a.body.thinking?.type === 'adaptive' && a.body.output_config?.effort === 'medium', JSON.stringify(a && a.body).slice(0, 300));
  check('Claude request: server-side fallbacks enabled (beta header + fallbacks:"default")',
    a && String(a.headers['anthropic-beta'] || '').includes('server-side-fallback-2026-07-01') && a.body.fallbacks === 'default');
  check('Claude request: API key sent only to the AI host, in a header (never in the body or to Supabase)',
    a && (a.headers['x-api-key'] === 'test-key-not-real' || a.headers.authorization === 'Bearer test-key-not-real')
    && !JSON.stringify(a.body).includes('test-key-not-real') && sb.requests.every(q => !JSON.stringify(q).includes('test-key-not-real')));
  check('Claude request: max_tokens 64000', a && a.body.max_tokens === 64000);
  const prompt = JSON.stringify(a && a.body.messages);
  check('prompt contains brief, instructions, approved stage and verified reference', /tertiary eye centre/.test(prompt) && /STROBE/.test(prompt) && /Approved protocol text/.test(prompt) && /10\.1016\/j\.ophtha/.test(prompt));
  check('system prompt carries the integrity rules', /citation needed/.test(JSON.stringify(a && a.body.system)));
  const ins = sb.inserted[0];
  check('saved as source ai with provider and served model', ins && ins.source === 'ai' && ins.ai_provider === 'anthropic' && ins.ai_model === 'claude-opus-5-5' && ins.stage_id === STAGE);
  check('saved validation flags the invented DOI as blocking, validated=false',
    ins && ins.validation.checks_blocking === true && ins.validation.unlisted_dois.includes('10.9999/invented.123') && ins.validation.validated === false && ins.validation.usage?.outputTokens === 345);
  check('insert sends no approval or created_by fields', ins && !('status' in ins) && !('created_by' in ins) && !('approved_version_id' in ins));

  sb.stageStatus = 'approved';
  r = await call();
  check('approved stage without reopen -> 409, AI not called again', r.res.status === 409 && ai.requests.length === 1);
  sb.stageStatus = 'drafting';

  ai.mode = 'refusal'; sb.inserted.length = 0;
  r = await call();
  check('model refusal -> 422, nothing saved', r.res.status === 422 && r.json.kind === 'refused' && sb.inserted.length === 0);
  ai.mode = 'max_tokens';
  r = await call();
  check('cut off at output limit -> 422 truncated, nothing saved', r.res.status === 422 && r.json.kind === 'truncated' && sb.inserted.length === 0);
  ai.mode = 'auth';
  r = await call();
  check('rejected API key -> 503 config, key not echoed', r.res.status === 503 && r.json.kind === 'config' && !JSON.stringify(r.json).includes('test-key'));
  ai.mode = 'ok';
  await stop(fn);

  fn = await startFunction({ ANTHROPIC_API_KEY: undefined });
  r = await call();
  check('no ANTHROPIC_API_KEY -> 503 config', r.res.status === 503 && r.json.kind === 'config');
  r = await call({ auth: 'Bearer student-jwt' });
  check('student still 403 when AI is not configured', r.res.status === 403);
  await stop(fn);

  fn = await startFunction({ OCUED_AI_TIMEOUT_MS: '1500' });
  ai.mode = 'slow'; sb.inserted.length = 0;
  r = await call();
  check('slow AI -> clean 502 "took too long" before the platform limit, nothing saved', r.res.status === 502 && /too long/.test(r.json.error) && sb.inserted.length === 0, JSON.stringify(r.json));
  ai.mode = 'ok';
  await stop(fn);

  fn = await startFunction({ SUPABASE_ANON_KEY: undefined, SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}' });
  sb.requests.length = 0;
  r = await call();
  check('works with new-style SUPABASE_PUBLISHABLE_KEYS', r.res.status === 200 && sb.requests.every(q => q.apikey === 'sb_publishable_test'));
  await stop(fn); fn = null;
} catch (e) {
  fail++; console.log('FAIL e2e crashed', e && e.stack || e, fn ? fn.log() : '');
} finally {
  if (fn) await stop(fn);
  sbServer.close(); aiServer.close();
}
console.log(`RESULT edge_function_e2e (${TARGET}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
