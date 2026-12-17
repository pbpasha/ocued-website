// End-to-end test of the REAL thesis-ai-draft Edge Function entry point (index.ts) running in Deno,
// with the real supabase-js, against a LOCAL MOCK Supabase (PostgREST). No AI provider is installed
// (zero-cost policy), so these tests cover everything up to the provider call: CORS, login, admin check,
// AI disabled by default, explicit opt-in, ORIE-only references (fail closed) and the refusal of a
// provider name that is not installed. Generation itself is tested with a fake provider in
// production_core.test.mjs. No network access outside 127.0.0.1; nothing is billed.
//
// Usage: DENO=/path/to/deno node tests/production/edge_function_e2e.mjs            (source files)
//        DENO=/path/to/deno E2E_TARGET=bundle node tests/production/edge_function_e2e.mjs (dashboard single file)
// (Deno 2.x; first run downloads the pinned npm packages from registry.npmjs.org.)
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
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
  // ORIE is the only reference source (ORIE-RVP-001). The legacy table answers with a note-only
  // "verified" row that must never be requested or reach the AI.
  if (p === '/rest/v1/rpc/orie_eligible_project_references') {
    if (sb.orieDown) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"code":"PGRST202","message":"Could not find the function"}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify([{ project_reference_id: 'pr1', citation: 'Verified Ref. Ophthalmology. 2020.', doi: '10.1016/j.ophtha.2020.01.001', pmid: null, url: null, orie_reference_id: 'or1', decided_at: '2026-12-01T00:00:00Z' }]));
  }
  if (p === '/rest/v1/production_references') return send([{ citation: 'Legacy Note Ref. 2019.', doi: '10.1000/legacy.1', pmid: null, url: null }]);
  if (p === '/rest/v1/production_versions' && req.method === 'POST') {
    const row = JSON.parse(body); sb.inserted.push(row);
    res.writeHead(201, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ id: 'new-version', version_no: 3, validation: row.validation }));
  }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"not mocked"}');
});

const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const sbPort = await listen(sbServer);
const FN_PORT = 18000 + Math.floor(Math.random() * 1000);

async function startFunction(extraEnv = {}) {
  const env = {
    ...process.env, DENO_DIR: process.env.DENO_DIR, NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1',
    DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FN_PORT}`,
    SUPABASE_URL: `http://127.0.0.1:${sbPort}`, SUPABASE_ANON_KEY: 'test-anon-key',
    // AI is off by default. These tests name a provider explicitly, as an administrator would, to reach the
    // provider step; no provider is installed, so the function must refuse it after the ORIE checks.
    OCUED_AI_PROVIDER: 'future-provider',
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
async function call({ auth = 'Bearer admin-jwt', origin = ORIGIN, method = 'POST', body = { stage_id: STAGE, instructions: 'Use STROBE headings', ai_opt_in: true } } = {}) {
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

  sb.inserted.length = 0;
  r = await call({ auth: 'Bearer student-jwt' });
  check('student -> 403, nothing saved', r.res.status === 403 && sb.inserted.length === 0);

  sb.requests.length = 0;
  r = await call();
  check('admin, provider named but not installed -> 503 config "Unknown AI provider" (only the free "orie" engine exists), nothing saved',
    r.res.status === 503 && r.json.kind === 'config' && /Unknown AI provider .*Available: orie\./.test(r.json.error) && sb.inserted.length === 0, JSON.stringify(r.json));
  check('every Supabase call uses the caller JWT and the publishable key (no service key)',
    sb.requests.length > 0 && sb.requests.every(q => q.auth === 'Bearer admin-jwt' && q.apikey === 'test-anon-key'));
  check('ORIE: references are requested from orie_eligible_project_references with the project id (caller JWT)',
    sb.requests.some(q => q.path === '/rest/v1/rpc/orie_eligible_project_references' && q.method === 'POST' && JSON.parse(q.body || '{}').p_project_id === 'p1' && q.auth === 'Bearer admin-jwt'));
  check('ORIE: the legacy production_references table is never queried',
    !sb.requests.some(q => q.path === '/rest/v1/production_references'));

  sb.stageStatus = 'approved';
  r = await call();
  check('approved stage without reopen -> 409', r.res.status === 409);
  sb.stageStatus = 'drafting';

  sb.orieDown = true; sb.inserted.length = 0; sb.requests.length = 0;
  r = await call();
  check('ORIE unavailable -> 503 kind orie, nothing saved, no legacy fallback',
    r.res.status === 503 && r.json.kind === 'orie' && sb.inserted.length === 0 && !sb.requests.some(q => q.path === '/rest/v1/production_references'), JSON.stringify(r.json));
  sb.orieDown = false;
  await stop(fn);

  // Default deployment: no OCUED_AI_PROVIDER and no API key. AI is disabled; no project data is read.
  fn = await startFunction({ OCUED_AI_PROVIDER: undefined });
  sb.inserted.length = 0; sb.requests.length = 0;
  r = await call();
  check('default (no OCUED_AI_PROVIDER, no API key) -> 503 kind disabled, only the admin check read',
    r.res.status === 503 && r.json.kind === 'disabled' && sb.inserted.length === 0
    && sb.requests.every(q => q.path === '/rest/v1/rpc/is_ocued_admin'), JSON.stringify(r.json));
  r = await call({ auth: 'Bearer student-jwt' });
  check('default (AI disabled): a student still gets 403', r.res.status === 403);
  await stop(fn);
  fn = await startFunction({ OCUED_AI_PROVIDER: 'disabled' });
  sb.requests.length = 0;
  r = await call();
  check('OCUED_AI_PROVIDER=disabled -> 503 disabled, only the admin check read', r.res.status === 503 && r.json.kind === 'disabled'
    && sb.requests.every(q => q.path === '/rest/v1/rpc/is_ocued_admin'));
  await stop(fn);
  fn = await startFunction();
  sb.inserted.length = 0;
  r = await call({ body: { stage_id: STAGE, instructions: 'x' } });
  check('provider named but the request has no explicit opt-in -> 400 opt_in, nothing saved',
    r.res.status === 400 && r.json.kind === 'opt_in' && sb.inserted.length === 0);
  await stop(fn);

  if (TARGET === 'source') {
    // The provider registry itself has no default provider (run under Deno with the function's import map).
    const code = "import { getProvider, configuredProvider } from '../_shared/providers/index.ts'; const kind = v => { try { getProvider({ get: () => v }); return 'constructed'; } catch (e) { return e.kind; } }; console.log(JSON.stringify({ k: kind(undefined), d: configuredProvider({ get: () => ' Disabled ' }), a: kind('anthropic'), o: kind('openai'), g: kind('gemini') }));";
    const out = spawnSync(DENO, ['eval', '--no-lock', '--config', 'deno.json', code], { cwd: FN_DIR, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1' } });
    check('provider registry: no default provider (unset -> "disabled"); "disabled" means off; no provider installed (anthropic, openai, gemini -> "config")',
      out.status === 0 && out.stdout.trim().split('\n').pop() === '{"k":"disabled","d":null,"a":"config","o":"config","g":"config"}', (out.stdout + out.stderr).slice(-300));
  }

  fn = await startFunction({ SUPABASE_ANON_KEY: undefined, SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_test"}' });
  sb.requests.length = 0;
  r = await call();
  check('works with new-style SUPABASE_PUBLISHABLE_KEYS', r.res.status === 503 && r.json.kind === 'config' && sb.requests.length > 1 && sb.requests.every(q => q.apikey === 'sb_publishable_test'));
  await stop(fn); fn = null;
} catch (e) {
  fail++; console.log('FAIL e2e crashed', e && e.stack || e, fn ? fn.log() : '');
} finally {
  if (fn) await stop(fn);
  sbServer.close();
}
console.log(`RESULT edge_function_e2e (${TARGET}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
