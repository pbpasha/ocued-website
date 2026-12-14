// ORIE end-to-end, driven by tests/orie/run_orie_e2e.sh. Real database, real PostgREST, real handlers, real page.
// Fake: Supabase Auth (signs real JWTs PostgREST verifies) and the outside websites (FICTIONAL fixtures).
import { createRequire } from 'node:module';
import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { handleLiterature } from '../../supabase/functions/orie-literature/handler.ts';
import { handleConferenceScan } from '../../supabase/functions/orie-conference-scan/handler.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { OCUED_PGRST: PGRST, OCUED_JWT_SECRET: SECRET, OCUED_SUPABASE_JS: SBJS, OCUED_PSQL: PSQL } = process.env;
// The pinned supabase-js browser bundle (a global script), loaded the way a page would load it.
require('node:vm').runInThisContext(readFileSync(SBJS, 'utf8'));
const { createClient } = globalThis.supabase;
const SUPA = 'https://lnmkirecnigsybzbcqeg.supabase.co';
const KEY = 'sb_publishable_eiZmqNcB0rQ-lFw_YWH9KA_U6Sqw0mM';
const SITE = 'https://ocued.test';
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const FIX = resolve(ROOT, 'tests/orie/fixtures');
const MIME = { '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.js': 'text/javascript', '.css': 'text/css' };
const PAGE = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function check(ok, name, detail) { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + String(detail).slice(0, 400) : ''}`); }
const sql = q => execFileSync('bash', ['-c', `${PSQL} -A -t -F '|'`], { input: q, encoding: 'utf8' }).trim();
const lit = s => (s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);

// ---------- auth stub ----------
const b64u = b => Buffer.from(b).toString('base64url');
function jwt(u) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }));
  return `${head}.${body}.${createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}
const ourJwt = t => { const p = (t || '').split('.'); return p.length === 3 && createHmac('sha256', SECRET).update(`${p[0]}.${p[1]}`).digest('base64url') === p[2]; };
const users = {};
function addUser(email, name, admin) {
  const u = { id: randomUUID(), email, password: 'Passw0rd!' };
  sql(`insert into auth.users(id, email, raw_user_meta_data) values (${lit(u.id)}, ${lit(email)}, ${lit(JSON.stringify({ full_name: name }))}::jsonb)`);
  if (admin) sql(`insert into public.admin_users(user_id) values (${lit(u.id)})`);
  users[email] = u; return u;
}
const userJson = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), user_metadata: {}, app_metadata: { provider: 'email' }, created_at: new Date().toISOString() });
const session = u => ({ access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + u.id, user: userJson(u) });
function authRoute(path, search, body) {
  if (path === '/auth/v1/token') {
    const grant = new URLSearchParams(search).get('grant_type');
    if (grant === 'password') { const u = users[body.email]; return u && u.password === body.password ? { status: 200, body: session(u) } : { status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }; }
    if (grant === 'refresh_token') { const u = Object.values(users).find(x => 'r-' + x.id === body.refresh_token); return u ? { status: 200, body: session(u) } : { status: 400, body: { msg: 'Invalid Refresh Token' } }; }
  }
  if (path === '/auth/v1/logout') return { status: 204, body: null };
  return { status: 404, body: { msg: 'not stubbed: ' + path } };
}

// ---------- the outside world (FICTIONAL) ----------
const PUBMED_XML = readFileSync(resolve(FIX, 'pubmed_efetch.xml'), 'utf8');
const CROSSREF_WORK = JSON.parse(readFileSync(resolve(FIX, 'crossref_work.json'), 'utf8'));
const EPMC = JSON.parse(readFileSync(resolve(FIX, 'europepmc_search.json'), 'utf8'));
const CONF_HTML = `<!doctype html><html><head><title>Fictional congress</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Event","name":"Fictional Ophthalmology Congress 2027",
"startDate":"2027-03-10","endDate":"2027-03-12","organizer":{"name":"Fictional Ophthalmic Society"},
"location":{"@type":"Place","name":"Fictional Convention Centre","address":{"addressLocality":"Pune","addressRegion":"Maharashtra","addressCountry":"India"}},
"url":"https://conf.example.org/2027"}</script></head><body>FICTIONAL test page</body></html>`;
const upstreamCalls = [];
const upstream = async (url) => {
  upstreamCalls.push(url);
  const json = b => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  if (/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/esearch/.test(url)) return json({ esearchresult: { idlist: ['12345678'] } });
  if (/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/efetch/.test(url)) return new Response(PUBMED_XML, { status: 200, headers: { 'content-type': 'text/xml' } });
  if (/api\.crossref\.org\/works\?filter=updates/.test(url)) return json({ message: { items: [] } });
  if (/api\.crossref\.org\/works\/10\.1016/.test(url)) return json(CROSSREF_WORK);
  if (/api\.crossref\.org\/works\?/.test(url)) return json({ message: { items: [CROSSREF_WORK.message] } });
  if (/www\.ebi\.ac\.uk\/europepmc/.test(url)) return json(EPMC);
  if (url === 'https://conf.example.org/robots.txt') return new Response('User-agent: *\nAllow: /\n', { status: 200, headers: { 'content-type': 'text/plain' } });
  if (url === 'https://conf.example.org/events') return new Response(CONF_HTML, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
};
// The handlers' database client: the real supabase-js, the publishable key and the CALLER's JWT, sent to PostgREST.
const edgeDeps = {
  env: { get: n => ({ SUPABASE_URL: SUPA, SUPABASE_ANON_KEY: KEY, OCUED_ALLOWED_ORIGINS: SITE })[n] },
  fetch: upstream,
  resolve: async () => ['93.184.216.34'],
  sleep: async () => {},
  log: () => {},
  createUserClient: (authHeader, url, key) => createClient(url, key, {
    global: { headers: { Authorization: authHeader }, fetch: (u, init) => fetch(String(u).replace(SUPA + '/rest/v1', PGRST), init) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
};
const FUNCTIONS = { 'orie-literature': handleLiterature, 'orie-conference-scan': handleConferenceScan };

// ---------- browser ----------
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range, content-profile' };
const browser = await chromium.launch();
const fnLog = [];
async function newPage(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.csp = []; page.errors = []; page.dialogs = [];
  page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) page.csp.push(m.text()); });
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('dialog', d => { page.dialogs.push(d.message()); d.accept(); });
  await ctx.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === SITE) {
      if (url.pathname === '/' || url.pathname === '/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
      const file = resolve(ROOT, '.' + decodeURIComponent(url.pathname));
      if (file.startsWith(ROOT + sep) && MIME[extname(file)] && existsSync(file)) return route.fulfill({ status: 200, contentType: MIME[extname(file)], body: readFileSync(file) });
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) return route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(SBJS) });
    if (url.origin !== SUPA) return route.abort();
    const raw = req.postData();
    if (url.pathname.startsWith('/functions/v1/')) {
      const name = url.pathname.split('/')[3];
      const fn = FUNCTIONS[name];
      if (!fn) return route.fulfill({ status: 404, headers: CORS, body: '{"msg":"not deployed"}' });
      const res = await fn(new Request(SUPA + url.pathname, { method: req.method(), headers: req.headers(), body: req.method() === 'POST' ? raw : undefined }), edgeDeps);
      const body = await res.text();
      fnLog.push({ name, status: res.status, body: req.method() === 'POST' ? JSON.parse(raw || '{}') : null });
      const headers = {}; res.headers.forEach((v, k) => { headers[k] = v; });
      return route.fulfill({ status: res.status, headers: { ...headers, 'access-control-allow-headers': '*' }, body });
    }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.startsWith('/auth/v1/')) {
      const r = authRoute(url.pathname, url.search, raw ? JSON.parse(raw) : {});
      return route.fulfill({ status: r.status, headers: { ...CORS, 'content-type': 'application/json' }, body: r.body === null ? '' : JSON.stringify(r.body) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const h = req.headers(); const fwd = {};
      for (const k of ['content-type', 'accept', 'prefer', 'range', 'accept-profile', 'content-profile']) if (h[k]) fwd[k] = h[k];
      const token = (h.authorization || '').replace(/^Bearer /i, '');
      if (token && ourJwt(token)) fwd.authorization = 'Bearer ' + token;
      const res = await fetch(PGRST + url.pathname.slice('/rest/v1'.length) + url.search, { method: req.method(), headers: fwd, body: raw ?? undefined });
      const headers = { ...CORS }; res.headers.forEach((v, k) => { if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(k)) headers[k] = v; });
      return route.fulfill({ status: res.status, headers, body: await res.text() });
    }
    return route.abort();
  });
  await page.goto(SITE + '/');
  await page.waitForFunction(() => document.documentElement.dataset.authReady === '1', null, { timeout: 15000 });
  return page;
}
async function login(page, email, admin) {
  const overlay = page.locator('#authOverlay');
  if (await overlay.count() && !(await overlay.isVisible())) await page.click(`.lp-hero [data-auth-open="${admin ? 'admin' : 'login'}"]`);
  else await page.click(admin ? '#authAdminTab' : '#authLoginTab');
  await page.fill('#authEmail', email); await page.fill('#authPassword', users[email].password);
  await page.click('#authSubmit');
  await page.waitForFunction(() => document.getElementById('appShell').classList.contains('entered'), null, { timeout: 15000 });
}
const orieTab = async (page, tab) => { await page.click(`#admin-orie .tabbar [data-orie-tab="${tab}"]`); await page.waitForFunction(t => document.getElementById('admin-orie').dataset.orieTab === t && !document.querySelector('#orieBody > .empty'), tab); };
const notice = page => page.textContent('#orieNotice');
const waitNotice = (page, re) => page.waitForFunction(src => new RegExp(src).test(document.getElementById('orieNotice').textContent), re.source, { timeout: 15000 });
// REST as a given user (what the page and the Edge Functions do), against the real PostgREST.
async function rest(user, method, path, body) {
  const res = await fetch(PGRST + path, { method, headers: { 'content-type': 'application/json', ...(user ? { authorization: 'Bearer ' + jwt(user) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (_) { /* empty */ }
  return { status: res.status, json, text };
}

// ---------- seed (as the database owner: the context the workflows start from) ----------
const admin = addUser('admin@ocued.test', 'Admin', true);
const student = addUser('student@ocued.test', 'Student One', false);
const REQ = randomUUID();
sql(`insert into public.thesis_requests(id, student_id, service_type, thesis_topic, status, quotation) values (${lit(REQ)}, ${lit(student.id)}, 'Full Thesis Support', 'Glaucoma drops', 'accepted', 9000)`);
// The thesis project and one approved stage, through the real Thesis Production RPCs as the administrator.
const started = await rest(admin, 'POST', '/rpc/prod_create_project', { p_request_id: REQ });
const PROJ = started.json;
// Publication Studio needs every stage approved: one short manual version per stage, reviewed by the admin.
for (const stageId of sql(`select id from public.production_stages where project_id = ${lit(PROJ)} order by position`).split('\n')) {
  await rest(admin, 'POST', '/production_versions', { stage_id: stageId, source: 'manual', content: 'Approved text for the fictional project.' });
  await rest(admin, 'POST', '/rpc/prod_submit_for_review', { p_stage_id: stageId });
  const versionId = sql(`select id from public.production_versions where stage_id = ${lit(stageId)}`);
  await rest(admin, 'POST', '/rpc/prod_review_version', { p_version_id: versionId, p_decision: 'approved', p_notes: 'Reviewed by a qualified person', p_attest: true });
}
// Both project references pass the Publication Studio's own (legacy, note-based) check, so the ONLY difference
// between them is ORIE-RVP-001 verification.
sql(`insert into public.production_references(project_id, citation, doi, verification_status, verification_notes, verified_at) values (${lit(PROJ)}, 'Example A, Second B. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609.', '10.1016/j.ophtha.2020.01.001', 'verified', 'Publication Studio note (legacy)', now());
     insert into public.production_references(project_id, citation, pmid, verification_status, verification_notes, verified_at) values (${lit(PROJ)}, 'Fourth D. Legacy only paper. Cornea. 2015.', '34567890', 'verified', 'Looked it up once (legacy note)', now());`);
if (sql(`select count(*) from public.production_stages where project_id = ${lit(PROJ)} and status <> 'approved'`) !== '0') throw new Error('seed: stages not approved: ' + started.text);
const FULL = 'Example A, Second B. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001';

try {
  // ================= administrator =================
  console.log('Administrator: ORIE workspace');
  const page = await newPage();
  await login(page, admin.email, true);
  await page.click('#sidebar a[data-page="admin-orie"]');
  await page.waitForFunction(() => document.querySelector('.page.active')?.id === 'admin-orie' && document.querySelector('#orieBody .orie-stats'));
  check(await page.isVisible('#admin-orie') && /Research Intelligence/.test(await page.textContent('#crumb')), 'the admin opens ORIE from the sidebar');
  check(/AI assistance: disabled/.test(await page.textContent('#orieBody')), 'the overview states AI is disabled');

  // 1. literature search
  await orieTab(page, 'literature');
  await page.fill('#orieBody input[name=q]', 'glaucoma drop');
  await page.click('#orieBody form button[type=submit]');
  await page.waitForSelector('#orieBody .orie-card', { timeout: 15000 });
  const card = page.locator('#orieBody .orie-card', { hasText: 'Glaucoma trial of a new drop' }).first();
  check(await card.count() === 1, 'search: the publication from PubMed and Crossref is shown once (deduplicated)', await page.textContent('#orieBody'));
  check(upstreamCalls.some(u => /esearch/.test(u)) && upstreamCalls.some(u => /api\.crossref\.org\/works\?/.test(u)) && upstreamCalls.some(u => /europepmc/.test(u)), 'search: the handler queried PubMed, Crossref and Europe PMC');
  check(fnLog.some(f => f.name === 'orie-literature' && f.status === 200 && f.body.action === 'search'), 'search: the real orie-literature handler answered (admin JWT, is_ocued_admin checked)');
  await card.locator('summary', { hasText: 'Source records' }).click();
  const provRows = await card.locator('table tbody tr').allTextContents();
  check(provRows.some(r => /crossref/.test(r)) && provRows.some(r => /pubmed/.test(r)), 'search: the authoritative source records and their provenance are inspectable', provRows.join(' / '));
  check(sql(`select count(*) from public.orie_source_records`) >= '2' && sql(`select count(*) from public.orie_searches`) === '1', 'search: records and the search are stored with provenance');
  check(sql(`select count(*) from public.orie_verification_attempts`) === '0', 'search: nothing is verified by searching');
  const pubmedFp = sql(`select response_sha256 || '|' || response_bytes || '|' || (metadata_sha256 <> response_sha256) from public.orie_source_records where provider = 'pubmed' limit 1`);
  check(pubmedFp === `${createHash('sha256').update(PUBMED_XML, 'utf8').digest('hex')}|${Buffer.byteLength(PUBMED_XML)}|true`,
    'search: the stored PubMed record keeps the SHA-256 and size of the exact XML response, distinct from its metadata fingerprint', pubmedFp);
  check(/Raw response SHA-256/.test(await card.textContent()) && /Parsed metadata SHA-256/.test(await card.textContent()), 'search: the page shows both fingerprints of each source record');
  await card.locator('button', { hasText: 'Send to verification queue' }).click();
  await card.locator('.status-msg.is-success').waitFor();
  check(sql(`select origin || '|' || coalesce(current_outcome, 'none') from public.orie_references`) === 'search|none', 'search: sending to the queue creates an undecided reference');
  // A second search with the same query is served from the cache.
  const before = upstreamCalls.length;
  await page.click('#orieBody form button[type=submit]');
  await page.locator('#orieBody .status-msg', { hasText: 'cached' }).first().waitFor();
  check(upstreamCalls.length === before, 'search: a repeated search is answered from the cache (no new upstream calls)');

  // 2. verification under ORIE-RVP-001
  console.log('Administrator: reference verification');
  await orieTab(page, 'queue');
  await page.fill('#orieBody textarea[name=citation]', FULL);
  await page.click('#orieBody form button[type=submit]');
  await page.waitForFunction(() => /Run the ORIE-RVP-001 checks below/.test(document.getElementById('orieNotice').textContent));
  await page.waitForSelector('#orieBody button:has-text("Run ORIE-RVP-001 checks")');
  await page.click('#orieBody button:has-text("Run ORIE-RVP-001 checks")');
  await page.waitForSelector('#orieBody form.orie-checks', { timeout: 15000 });
  const rows = await page.locator('#orieBody form.orie-checks tr[data-check]').count();
  const statuses = await page.$$eval('#orieBody form.orie-checks tr[data-check] select', s => s.map(x => x.closest('tr').dataset.check + '=' + x.value));
  check(rows === 10, 'verify: the proposal lists the ten checks', rows);
  check(statuses.every(s => /=(match|clear)$/.test(s)), 'verify: every check matches the authoritative records for the correct citation', statuses.join(', '));
  check(sql(`select count(*) from public.orie_verification_attempts`) === '0', 'verify: a proposal records nothing');
  // First attempt WITHOUT the publisher-record check (step 6): the evidence supports PARTIALLY VERIFIED at most.
  await page.click('#orieBody form.orie-checks button[type=submit]');
  await page.waitForSelector('#orieBody form.orie-decide', { timeout: 15000 });
  check(sql(`select proposed_outcome || '|' || (publisher ->> 'checked') from public.orie_verification_attempts`) === 'PARTIALLY VERIFIED|false', 'verify: without a publisher-record check the attempt is capped at PARTIALLY VERIFIED',
    sql(`select proposed_outcome || '|' || publisher::text from public.orie_verification_attempts`));
  check(/Publisher record: not documented/.test(await page.textContent('#orieBody form.orie-decide')), 'verify: the decision form says the publisher record is not documented');
  const firstAttempt = sql(`select id from public.orie_verification_attempts`);
  const refId0 = sql(`select id from public.orie_references where original_citation = ${lit(FULL)}`);
  const forced = await rest(admin, 'POST', '/rpc/orie_decide', { p_reference_id: refId0, p_attempt_id: firstAttempt, p_outcome: 'VERIFIED', p_notes: 'Direct API call trying to skip the publisher check', p_attest: true, p_publisher_checked: true });
  check(forced.status >= 400 && sql(`select count(*) from public.orie_verification_decisions`) === '0', 'verify: a direct API call cannot record VERIFIED on an attempt without publisher evidence', forced.status);
  // Second attempt with a documented publisher-record check.
  await page.click('#orieBody button:has-text("Run ORIE-RVP-001 checks")');
  await page.waitForSelector('#orieBody form.orie-checks', { timeout: 15000 });
  await page.check('#orieBody form.orie-checks input[name=pub_checked]');
  await page.click('#orieBody form.orie-checks button[type=submit]');
  await page.locator('#orieBody form.orie-checks .status-msg.is-error, #orieBody .status-msg.is-error').first().waitFor();
  check(sql(`select count(*) from public.orie_verification_attempts`) === '1', 'verify: a claimed publisher check without notes is refused');
  await page.fill('#orieBody form.orie-checks input[name=pub_notes]', 'Publisher landing page shows the same title, authors, volume and pages.');
  await page.click('#orieBody form.orie-checks button[type=submit]');
  await page.waitForFunction(() => /Publisher record checked/.test((document.querySelector('#orieBody form.orie-decide') || {}).textContent || ''), null, { timeout: 15000 });
  const att2 = sql(`select proposed_outcome || '|' || integrity_screened || '|' || cardinality(source_record_ids) || '|' || (publisher ->> 'checked') || '|' || (publisher ->> 'url') from public.orie_verification_attempts where attempt_no = 2`);
  check(/^VERIFIED\|true\|2\|true\|https:\/\/doi\.org\/10\./.test(att2), 'verify: the attempt with a documented publisher check is stored with the database-derived outcome and its evidence', att2);
  await page.fill('#orieBody form.orie-decide textarea[name=notes]', 'Compared all ten fields with the Crossref and PubMed records.');
  await page.click('#orieBody form.orie-decide button[type=submit]');
  await page.locator('#orieBody form.orie-decide .status-msg.is-error').waitFor();
  check(sql(`select count(*) from public.orie_verification_decisions`) === '0', 'verify: VERIFIED is refused without the attestation');
  await page.check('#orieBody form.orie-decide input[name=attest]');
  await page.click('#orieBody form.orie-decide button[type=submit]');
  await page.waitForFunction(() => /Confirm that you checked the publisher/.test(document.querySelector('#orieBody form.orie-decide').textContent));
  const secondAttempt = sql(`select id from public.orie_verification_attempts where attempt_no = 2`);
  const noFlag = await rest(admin, 'POST', '/rpc/orie_decide', { p_reference_id: refId0, p_attempt_id: secondAttempt, p_outcome: 'VERIFIED', p_notes: 'Direct API call without the publisher confirmation', p_attest: true, p_publisher_checked: false });
  check(noFlag.status >= 400 && sql(`select count(*) from public.orie_verification_decisions`) === '0', 'verify: VERIFIED is refused without the publisher confirmation (page and direct API call)', noFlag.status);
  await page.check('#orieBody form.orie-decide input[name=publisher]');
  await page.click('#orieBody form.orie-decide button[type=submit]');
  await waitNotice(page, /Decision recorded/);
  const refId = sql(`select id from public.orie_references where original_citation = ${lit(FULL)}`);
  check(sql(`select outcome || '|' || attested || '|' || publisher_checked || '|' || protocol_version || '|' || (reviewer = ${lit(admin.id)}) from public.orie_verification_decisions`) === `VERIFIED|true|true|ORIE-RVP-001 v1.0|true`, 'verify: the human decision is stored with attestation, publisher check, protocol version and reviewer');
  check(page.dialogs.some(d => /cannot be edited or deleted/.test(d)), 'verify: the admin confirmed the decision');
  check(/Eligible now/.test(await page.textContent('#orieBody')), 'verify: the reference is shown as eligible');

  // 3. link to the thesis project; Thesis AI eligibility
  console.log('Administrator: thesis and publication integration');
  await page.click('#orieBody summary:has-text("Link to a thesis project reference")');
  await page.waitForFunction(() => document.querySelector('#orieBody select[name=project]').options.length > 1);
  await page.selectOption('#orieBody select[name=project]', PROJ);
  await page.waitForFunction(() => document.querySelector('#orieBody select[name=pref]').options.length > 2);
  const prefDoi = sql(`select id from public.production_references where doi is not null`);
  const prefLegacy = sql(`select id from public.production_references where pmid = '34567890'`);
  await page.selectOption('#orieBody select[name=pref]', prefDoi);
  await page.click('#orieBody form:has(select[name=pref]) button[type=submit]');
  await page.locator('#orieBody form:has(select[name=pref]) .status-msg.is-success').waitFor();
  const elig = await rest(admin, 'POST', '/rpc/orie_eligible_project_references', { p_project_id: PROJ });
  check(elig.status === 200 && elig.json.length === 1 && elig.json[0].project_reference_id === prefDoi && elig.json[0].orie_reference_id === refId,
    'thesis: only the ORIE-verified, linked reference is eligible for Thesis AI (the legacy note-verified one is not)', elig.text);
  const eligStudent = await rest(student, 'POST', '/rpc/orie_eligible_project_references', { p_project_id: PROJ });
  check(eligStudent.status !== 200, 'thesis: a student cannot read eligibility', eligStudent.status);

  // Publication Studio: approval through the real RPC as the administrator.
  const pkg = (title, refs) => sql(`insert into public.production_publications(project_id, title, journal_name, article_type, manuscript, cover_letter, checklist, requirements)
    values (${lit(PROJ)}, ${lit(title)}, 'Fictional Journal', 'original_article', ${lit('Introduction\nText [1].\n\nReferences\n' + refs)}, 'Dear Editor',
    (select jsonb_object_agg(k, true) from unnest(public.prod_pub_checklist_keys()) k), '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}') returning id`);
  const pubOk = pkg('E2E verified', '1. ' + FULL);
  const pubLegacy = pkg('E2E legacy', '1. Fourth D. Legacy only paper. Cornea. 2015. PMID: 34567890');
  const setStatus = (id, s, notes, attest) => rest(admin, 'POST', '/rpc/prod_pub_set_status', { p_id: id, p_status: s, p_notes: notes ?? null, p_attest: !!attest });
  await setStatus(pubOk, 'ready_for_approval'); await setStatus(pubLegacy, 'ready_for_approval');
  const okApprove = await setStatus(pubOk, 'approved', 'Read the whole package', true);
  const legacyApprove = await setStatus(pubLegacy, 'approved', 'Read the whole package', true);
  check(okApprove.status === 200 || okApprove.status === 204, 'publication: a package citing only the ORIE-verified reference can be approved', okApprove.text);
  check(legacyApprove.status === 400 && /ORIE-RVP-001/.test(legacyApprove.text) && sql(`select status from public.production_publications where id = ${lit(pubLegacy)}`) === 'ready_for_approval',
    'publication: a package citing a legacy note-only reference is refused approval', legacyApprove.text);
  check((await rest(admin, 'PATCH', `/production_publications?id=eq.${pubLegacy}`, { manuscript: 'Draft text edited\n\nReferences\n1. x' })).status < 300, 'publication: draft editing still works');

  // 4. evidence library
  console.log('Administrator: evidence library and workspace');
  await orieTab(page, 'evidence');
  await page.click('#orieBody summary:has-text("Add an evidence entry")');
  const pubId = sql(`select id from public.orie_publications where doi = '10.1016/j.ophtha.2020.01.001'`);
  await page.selectOption('#orieBody form:has(select[name=design]) select[name=publication]', pubId);
  await page.selectOption('#orieBody form:has(select[name=design]) select[name=design]', 'randomised_trial');
  await page.fill('#orieBody form:has(select[name=design]) textarea[name=main_findings]', 'Fictional fixture findings.');
  await page.click('#orieBody form:has(select[name=design]) button[type=submit]');
  await waitNotice(page, /Evidence entry added/);
  const evCard = page.locator('#orieBody .orie-card', { hasText: 'Fictional fixture findings.' });
  check(await evCard.count() === 1 && /VERIFIED/.test(await evCard.textContent()) && /Authenticity \(ORIE-RVP-001\)/.test(await evCard.textContent()), 'evidence: the verified reference is in the evidence library with its authenticity shown separately');

  // 5. research workspace (with the thesis reference library)
  await orieTab(page, 'workspace');
  await page.click('#orieBody summary:has-text("New research project")');
  await page.fill('#orieBody input[name=title]', 'Drop trial protocol');
  await page.click('#orieBody form:has(select[name=qtype]) button[type=submit]');
  await waitNotice(page, /Project created/);
  await page.selectOption('#orieBody select[name=prod]', PROJ);
  await page.fill('#orieBody input[name=pico_P]', 'adults with glaucoma');
  await page.fill('#orieBody input[name=pico_O]', 'intraocular pressure');
  await page.click('#orieBody button:has-text("Build the question from PICO")');
  await page.click('#orieBody form:has(select[name=prod]) button[type=submit]');
  await waitNotice(page, /Saved/);
  const lib = await page.locator('#orieBody .orie-panel', { hasText: 'Thesis reference library' }).textContent();
  check(/Eligible \(ORIE-RVP-001 VERIFIED\)/.test(lib) && /Legacy only paper/.test(lib) && /Not usable/.test(lib), 'workspace: the thesis reference library shows which references Thesis AI may use');
  check(sql(`select question from public.orie_research_projects`) === 'In adults with glaucoma relate to intraocular pressure?', 'workspace: the question built from PICO is saved', sql(`select question from public.orie_research_projects`));

  // 6. retraction after approval blocks submission and thesis use
  await orieTab(page, 'queue');
  await page.selectOption('#orieBody select[name=filter]', 'all');
  await page.waitForFunction(() => !document.querySelector('#orieBody > .empty'));
  await page.locator('#orieBody tr', { hasText: '2020;127(5)' }).locator('button:has-text("Open")').click();
  await page.click('#orieBody summary:has-text("Record a retraction")');
  await page.fill('#orieBody input[name=url]', 'https://journal.example.org/retraction-1');
  await page.fill('#orieBody form:has(input[name=url]) textarea[name=details]', 'Retracted by the journal (fictional)');
  await page.click('#orieBody form:has(input[name=url]) button[type=submit]');
  await waitNotice(page, /Notice recorded/);
  const submitAfter = await setStatus(pubOk, 'submitted', 'Portal ID 1');
  check(submitAfter.status === 400 && /ORIE-RVP-001/.test(submitAfter.text), 'retraction: recording the submission of the approved package is now refused', submitAfter.text);
  check((await rest(admin, 'POST', '/rpc/orie_eligible_project_references', { p_project_id: PROJ })).json.length === 0, 'retraction: the reference is no longer eligible for Thesis AI');
  check(/RETRACTED OR CORRECTED/.test(await page.textContent('#orieBody')), 'retraction: the queue shows RETRACTED OR CORRECTED');

  // 7. audit
  await orieTab(page, 'audit');
  const audit = await page.textContent('#orieBody');
  check(/Compared all ten fields/.test(audit) && /ORIE-RVP-001 v1\.0/.test(audit) && /Retracted by the journal/.test(audit), 'audit: decisions, attempts and notices are listed');
  check((await rest(admin, 'DELETE', `/orie_verification_decisions?reference_id=eq.${refId}`)).status >= 400 || sql(`select count(*) from public.orie_verification_decisions`) === '1', 'audit: the decision cannot be deleted through the API');

  // 8. conference intelligence
  console.log('Administrator: conference intelligence');
  await orieTab(page, 'conferences');
  await page.click('#orieBody button:has-text("Sources")');
  await page.waitForSelector('#orieBody summary:has-text("Add a source")');
  await page.click('#orieBody summary:has-text("Add a source")');
  await page.fill('#orieBody input[name=short_code]', 'FOS');
  await page.fill('#orieBody form:has(input[name=short_code]) input[name=name]', 'Fictional Ophthalmic Society');
  await page.fill('#orieBody input[name=organisation]', 'Fictional Ophthalmic Society');
  await page.fill('#orieBody input[name=base_url]', 'https://conf.example.org/');
  await page.fill('#orieBody input[name=hosts]', 'conf.example.org');
  await page.fill('#orieBody textarea[name=scan_urls]', 'https://conf.example.org/events');
  await page.click('#orieBody form:has(input[name=short_code]) button[type=submit]');
  await waitNotice(page, /Source added/);
  await page.click('#orieBody button:has-text("Enable")');
  await page.locator('#orieBody .orie-card .status-msg.is-error').waitFor();
  check(sql(`select enabled from public.orie_conference_sources`) === 'f', 'sources: an unattested, unreviewed source cannot be enabled');
  await page.click('#orieBody summary:has-text("Attest and review")');
  await page.fill('#orieBody input[name=evidence]', 'Society website linked from its registration record (fictional)');
  await page.click('#orieBody button:has-text("Attest official source")');
  await waitNotice(page, /Attested/);
  await page.click('#orieBody summary:has-text("Attest and review")');
  await page.check('#orieBody input[name=robots]'); await page.fill('#orieBody input[name=robots_notes]', 'robots.txt allows all paths (fictional)');
  await page.check('#orieBody input[name=terms]'); await page.fill('#orieBody input[name=terms_notes]', 'Terms allow reading event listings (fictional)');
  await page.click('#orieBody button:has-text("Record policy review")');
  await waitNotice(page, /Review recorded/);
  await page.click('#orieBody button:has-text("Enable")');
  await waitNotice(page, /Enabled/);
  await page.click('#orieBody button:has-text("Scan now")');
  await waitNotice(page, /Scan succeeded/);
  check(/1 page\(s\), 1 item\(s\)/.test(await notice(page)) && /Nothing was published/.test(await notice(page)), 'scan: the real handler read robots.txt and one page, found one event, published nothing', await notice(page));
  check(upstreamCalls.includes('https://conf.example.org/robots.txt') && sql(`select ai_used || '|' || status from public.orie_conference_scan_logs`) === 'false|succeeded', 'scan: robots.txt checked first; the scan log says no AI');
  check(sql(`select count(*) from public.conferences where name like 'Fictional Ophthalmology Congress%'`) === '0', 'scan: the student calendar is unchanged');
  await page.click('#orieBody button:has-text("Records")');
  await page.locator('#orieBody tr', { hasText: 'Fictional Ophthalmology Congress 2027' }).locator('button:has-text("Open")').click();
  await page.waitForSelector('#orieBody .orie-evidence q');
  check(/"startDate": "2027-03-10"/.test(await page.textContent('#orieBody')), 'record: every value is shown with its evidence from the source page');
  const move = async to => { await page.click(`#orieBody button:has-text("Move to ${to}")`); await waitNotice(page, /Status changed/); };
  await move('verification');
  await page.check('#orieBody input[name=official]'); await page.check('#orieBody input[name=dates]');
  await page.fill('#orieBody input[name=notes]', 'Checked against the society page (fictional)');
  await page.click('#orieBody button:has-text("Record verification")');
  await waitNotice(page, /Verification recorded/);
  await move('pending approval');
  await move('approved');
  await page.click('#orieBody button:has-text("Publish to the student calendar")');
  await waitNotice(page, /Published to the calendar/);
  check(sql(`select name || '|' || city || '|' || start_date from public.conferences where name like 'Fictional Ophthalmology Congress%'`).startsWith('Fictional Ophthalmology Congress 2027|Pune|'), 'publish: after verification and approval the conference is on the calendar',
    sql(`select row_to_json(c) from public.conferences c where name like 'Fictional%'`));
  // The published calendar row is linked to ORIE: its facts cannot be edited directly (API as the admin).
  const calId = sql(`select id from public.conferences where name like 'Fictional Ophthalmology Congress%'`);
  for (const [field, value] of [['name', 'Renamed outside ORIE'], ['start_date', '2027-04-01'], ['fees', 'Free'], ['website', 'https://elsewhere.example.org/']]) {
    const res = await rest(admin, 'PATCH', `/conferences?id=eq.${calId}`, { [field]: value });
    check(res.status >= 400, `calendar guard: a direct API edit of the ${field} of the ORIE-linked conference is refused`, res.status);
  }
  check(sql(`select name || '|' || start_date || '|' || coalesce(fees, '') from public.conferences where id = ${lit(calId)}`).startsWith('Fictional Ophthalmology Congress 2027|2027-03-10|'), 'calendar guard: the calendar still shows the verified values');
  const manual = await rest(admin, 'POST', '/conferences', { name: 'Manual meeting (e2e)', start_date: '2027-05-01', published: false });
  const manualId = sql(`select id from public.conferences where name = 'Manual meeting (e2e)'`);
  const manualEdit = await rest(admin, 'PATCH', `/conferences?id=eq.${manualId}`, { name: 'Manual meeting (e2e, edited)', fees: 'INR 100', website: 'https://manual.example.org/' });
  check(manual.status < 300 && manualEdit.status < 300 && sql(`select name || '|' || fees from public.conferences where id = ${lit(manualId)}`) === 'Manual meeting (e2e, edited)|INR 100',
    'calendar guard: an unlinked manual conference is still created and edited as before', `${manual.status}/${manualEdit.status}`);
  check(page.errors.length === 0 && page.csp.length === 0, 'admin page: no script errors and no Content-Security-Policy violations', page.errors.concat(page.csp).join(' | '));

  // mobile layout
  const phone = await newPage({ width: 390, height: 844 });
  await login(phone, admin.email, true);
  await phone.evaluate(() => { location.hash = ''; });
  await phone.click('#menuToggle');
  await phone.click('#sidebar a[data-page="admin-orie"]');
  await phone.waitForFunction(() => document.querySelector('#orieBody .orie-stats'));
  for (const tab of ['queue', 'evidence', 'conferences', 'sources', 'audit']) {
    await orieTab(phone, tab);
    const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 1, `mobile (390 px): the ${tab} section fits the screen (tables scroll inside their own box)`, over);
  }

  // ================= student =================
  console.log('Student');
  const sp = await newPage();
  await login(sp, student.email, false);
  await sp.evaluate(() => { location.hash = '#admin-orie'; });
  await sp.goto(SITE + '/#admin-orie');
  await sp.waitForFunction(() => document.documentElement.dataset.authReady === '1');
  await sp.waitForTimeout(500);
  check(await sp.evaluate(() => document.querySelector('.page.active')?.id !== 'admin-orie' && !document.querySelector('#orieBody').textContent.trim()), 'student: the ORIE page is refused and shows nothing');
  check((await sp.locator('#sidebar a[data-page="admin-orie"]').isVisible()) === false, 'student: no ORIE link');
  const sRefs = await rest(student, 'GET', '/orie_references?select=id');
  const sSrc = await rest(student, 'GET', '/orie_source_records?select=id');
  check(sRefs.status === 200 && sRefs.json.length === 0 && sSrc.json.length === 0, 'student: ORIE tables return nothing under RLS');
  const aRefs = await rest(null, 'GET', '/orie_references?select=id');
  check(aRefs.status >= 400, 'anonymous: ORIE tables are refused', aRefs.status);
  const sSubmit = await rest(student, 'POST', '/rpc/orie_submit_reference', { p_citation: 'Fake A. Fake paper. 2020.' });
  check(sSubmit.status >= 400 && sql(`select count(*) from public.orie_references where original_citation like 'Fake A%'`) === '0', 'student: cannot add references', sSubmit.status);
  const before2 = upstreamCalls.length;
  const sFn = await handleLiterature(new Request(SUPA + '/functions/v1/orie-literature', { method: 'POST', headers: { authorization: 'Bearer ' + jwt(student), origin: SITE, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'search', query: { kind: 'topic', q: 'glaucoma' } }) }), edgeDeps);
  check(sFn.status === 403 && upstreamCalls.length === before2, 'student: the Edge Function refuses before any external request', sFn.status);
  const sScan = await handleConferenceScan(new Request(SUPA + '/functions/v1/orie-conference-scan', { method: 'POST', headers: { authorization: 'Bearer ' + jwt(student), origin: SITE }, body: JSON.stringify({ action: 'scan', source_id: sql('select id from public.orie_conference_sources') }) }), edgeDeps);
  check(sScan.status === 403 && upstreamCalls.length === before2, 'student: the scanner refuses before any external request', sScan.status);
  await sp.click('#studentNav a[data-page="conferences"]').catch(() => sp.evaluate(() => { location.hash = '#conferences'; }));
  await sp.waitForFunction(() => /Fictional Ophthalmology Congress 2027/.test(document.body.textContent), null, { timeout: 10000 }).catch(() => {});
  check(/Fictional Ophthalmology Congress 2027/.test(await sp.textContent('body')), 'student: the published conference appears on the student conference page');
} catch (e) {
  check(false, 'the end-to-end run completed', e.stack);
} finally {
  await browser.close();
}
console.log(`RESULT orie e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
