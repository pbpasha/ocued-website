// Real-browser test of the Thesis AI Generator page, driven by tests/browser/run_browser_tests.sh after
// deploy/02_ocued_deploy.sql AND deploy/thesis_ai/05_deploy.sql have been applied to the test database.
// Chromium loads index.html and assets/js/thesis-ai.js; every https://lnmkirecnigsybzbcqeg.supabase.co request
// is answered locally (/rest/v1 by the REAL PostgREST on the REAL PostgreSQL database with migration 005,
// /auth/v1 by a small stub that signs HS256 JWTs PostgREST verifies). So every RPC name, argument and column
// the page uses is checked by the real database, with its real permissions, triggers and validation.
// Nothing here connects to Supabase. The template used is fictional (code TESTUNI), not a real university's.
import { createRequire } from 'node:module';
import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const { OCUED_PGRST: PGRST, OCUED_JWT_SECRET: SECRET, OCUED_WORK: WORK, OCUED_SUPABASE_JS: SBJS, OCUED_PSQL: PSQL } = process.env;
const SUPA = 'https://lnmkirecnigsybzbcqeg.supabase.co';
const SITE = 'https://ocued.test';
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const MIME = { '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.js': 'application/javascript' };
const PAGE = readFileSync(`${WORK}/new.html`, 'utf8');

let pass = 0, fail = 0;
function check(ok, name, detail) {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} [thesis-ai] ${name}${!ok && detail !== undefined ? ' — ' + String(detail).slice(0, 300) : ''}`);
}
function sql(q) { return execFileSync('bash', ['-c', `${PSQL} -A -t -F '|'`], { input: q, encoding: 'utf8' }).trim(); }
const lit = s => (s === null || s === undefined) ? 'null' : `'${String(s).replace(/'/g, "''")}'`;

// ---------- Auth stub ----------
const users = {};
const b64u = b => Buffer.from(b).toString('base64url');
function jwt(u) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }));
  return `${head}.${body}.${createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}
const ourJwt = t => { const p = (t || '').split('.'); return p.length === 3 && createHmac('sha256', SECRET).update(`${p[0]}.${p[1]}`).digest('base64url') === p[2]; };
const userJson = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), user_metadata: u.meta, app_metadata: { provider: 'email', providers: ['email'] }, created_at: new Date().toISOString() });
const session = u => ({ access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + u.id, user: userJson(u) });
function makeUser(email, name) {
  const u = { id: randomUUID(), email, password: 'correct-horse-9', meta: { full_name: name } };
  sql(`insert into auth.users(id, email, raw_user_meta_data) values (${lit(u.id)}, ${lit(email)}, ${lit(JSON.stringify(u.meta))}::jsonb)`);
  users[email] = u;
  return u;
}
function authRoute(path, search, body) {
  if (path === '/auth/v1/token' && new URLSearchParams(search).get('grant_type') === 'password') {
    const u = users[body.email];
    return u && u.password === body.password ? { status: 200, body: session(u) } : { status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
  }
  if (path === '/auth/v1/logout') return { status: 204, body: null };
  return { status: 404, body: { msg: 'not stubbed: ' + path } };
}
async function rest(method, path, { user, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers.authorization = 'Bearer ' + jwt(user);
  const res = await fetch(PGRST + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* empty */ }
  return { status: res.status, json, text };
}

// ---------- browser ----------
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS', 'access-control-expose-headers': 'content-range, content-profile' };
const browser = await chromium.launch();
const restLog = [];
async function newPage(hash) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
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
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const raw = req.postData();
    if (url.pathname.startsWith('/auth/v1/')) {
      const r = authRoute(url.pathname, url.search, raw ? JSON.parse(raw) : {});
      return route.fulfill({ status: r.status, headers: { ...CORS, 'content-type': 'application/json' }, body: r.body === null ? '' : JSON.stringify(r.body) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const h = req.headers(), fwd = {};
      for (const k of ['content-type', 'accept', 'prefer', 'range', 'accept-profile', 'content-profile']) if (h[k]) fwd[k] = h[k];
      const token = (h.authorization || '').replace(/^Bearer /i, '');
      if (token && ourJwt(token)) fwd.authorization = 'Bearer ' + token;
      const res = await fetch(PGRST + url.pathname.slice('/rest/v1'.length) + url.search, { method: req.method(), headers: fwd, body: raw ?? undefined });
      const text = await res.text();
      restLog.push({ method: req.method(), path: url.pathname, status: res.status, text: res.status >= 400 ? text.slice(0, 200) : '' });
      const headers = { ...CORS };
      res.headers.forEach((v, k) => { if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(k)) headers[k] = v; });
      return route.fulfill({ status: res.status, headers, body: text });
    }
    return route.abort();
  });
  await page.goto(SITE + '/' + (hash || ''));
  await page.waitForFunction(() => document.documentElement.dataset.authReady === '1', null, { timeout: 15000 });
  return page;
}
async function login(page, email, { admin }) {
  if (!(await page.locator('#authOverlay').isVisible())) await page.click(`.lp-hero [data-auth-open="${admin ? 'admin' : 'login'}"]`);
  else await page.click(admin ? '#authAdminTab' : '#authLoginTab');
  await page.fill('#authEmail', email); await page.fill('#authPassword', users[email].password);
  await page.click('#authSubmit');
  await page.waitForFunction(() => document.getElementById('appShell').classList.contains('entered'), null, { timeout: 15000 });
}
const settle = page => page.waitForFunction(() => !window.ThesisAI || !window.ThesisAI.busy(), null, { timeout: 10000 });
const tab = async (page, name) => { await page.click(`#admin-thesis-ai .tabbar a[data-tai-tab="${name}"]`); await page.waitForFunction(n => document.getElementById('admin-thesis-ai').dataset.taiTab === n, name); await settle(page); };
// Waits until a condition on the database holds (the page acts asynchronously).
// Then waits for the page to finish the action (reload and redraw) before the test goes on.
let current = null;
async function until(q, want, ms = 10000) {
  const end = Date.now() + ms; let got;
  while (Date.now() < end) { got = sql(q); if (got === want) break; await new Promise(r => setTimeout(r, 150)); }
  if (current) await current.waitForFunction(() => !window.ThesisAI || !window.ThesisAI.busy(), null, { timeout: ms }).catch(() => {});
  return got;
}
const noticeText = page => page.textContent('#taiNotice');
async function waitNotice(page, re) {
  try { await page.waitForFunction(r => new RegExp(r).test(document.getElementById('taiNotice').textContent), re.source, { timeout: 10000 }); } catch { /* reported by the check */ }
  return noticeText(page);
}

// ---------- data ----------
const admin = makeUser('tai-admin@ocued.test', 'Thesis AI Admin');
sql(`insert into public.admin_users(user_id) values (${lit(admin.id)})`);
const student = makeUser('tai-student@ocued.test', 'Tai Student');
const reqId = randomUUID();
sql(`insert into public.thesis_requests(id, student_id, service_type, thesis_topic, status, quotation) values (${lit(reqId)}, ${lit(student.id)}, 'Full Thesis Support', 'Thesis AI browser topic', 'accepted', 9000)`);
const STRUCTURE = [
  { key: 'introduction', title: 'Introduction', required: true, sections: [{ key: 'background', title: 'Background', required: true, word_target: 300 }] },
  { key: 'review_of_literature', title: 'Review of literature', source_stage_key: 'literature_review', sections: [{ key: 'overview', title: 'Overview' }] }
];
const before = sql(`select count(*) from public.ocued_audit_log where table_name like 'tai\\_%'`);

// ---------- admin flow ----------
{
  const page = await newPage('#admin-thesis-ai');
  check(/administrator/i.test(await page.textContent('#authMessage')), 'signed-out deep link asks for the administrator login');
  current = page;
  await login(page, admin.email, { admin: true });
  await page.waitForSelector('#admin-thesis-ai.page.active');
  check(await page.evaluate(() => !!window.ThesisAI), 'assets/js/thesis-ai.js loads under the site\'s Content Security Policy');
  await page.waitForSelector('[data-tai-empty="no-active-template"]');
  check(true, 'admin deep link opens the Theses tab; no active template yet');
  await tab(page, 'library');
  check((await page.locator('[data-tai-category]').count()) === 6 && /official documents/i.test(await page.textContent('#taiLibrary')), 'library: six categories and the official-documents notice');
  check(sql('select count(*) from public.tai_templates') === '0', 'no template exists until an administrator creates one');

  // Template: draft → check → save → record sources → activate (all through the real functions)
  await tab(page, 'templates');
  await page.click('[data-tai-act="new-template"]');
  await page.fill('#taiTplCode', 'TESTUNI'); await page.fill('#taiTplName', 'Test University MS');
  await page.fill('#taiTplStructure', '[]');
  await page.click('[data-tai-act="check-structure"]');
  await page.waitForFunction(() => /Structure problem/.test(document.getElementById('taiTplCheck').textContent));
  check(/1 to 40 chapters/.test(await page.textContent('#taiTplCheck')), 'Check structure: the real tai_structure_problem() reports the problem');
  await page.fill('#taiTplStructure', JSON.stringify(STRUCTURE, null, 2));
  await page.click('#taiTemplates button[type=submit]');
  check(await until(`select code || ' v' || version || ' ' || status from public.tai_templates`, 'TESTUNI v1 draft') === 'TESTUNI v1 draft', 'Save draft → tai_create_template stored TESTUNI v1 as a draft');
  const t1 = sql(`select id from public.tai_templates where version = 1`);
  await page.waitForSelector(`[data-tai-act="activate-template"][data-id="${t1}"]`);
  await page.click(`[data-tai-act="activate-template"][data-id="${t1}"]`);
  check(/source note/.test(await waitNotice(page, /source note/)) && sql(`select status from public.tai_templates where id = ${lit(t1)}`) === 'draft', 'activation refused in the interface without recorded sources');
  await page.click(`[data-tai-act="edit-template"][data-id="${t1}"]`);
  await page.fill('#taiTplSource', 'Test University handbook, 2026 edition, pages 3-9');
  await page.click('#taiTemplates button[type=submit]');
  check(await until(`select source_note from public.tai_templates where id = ${lit(t1)}`, 'Test University handbook, 2026 edition, pages 3-9') !== '', 'Edit draft → tai_update_template stored the source note');
  await page.waitForSelector(`[data-tai-act="activate-template"][data-id="${t1}"]`);
  await page.click(`[data-tai-act="activate-template"][data-id="${t1}"]`);
  check(await until(`select status from public.tai_templates where id = ${lit(t1)}`, 'active') === 'active', 'Verify and activate → tai_activate_template: v1 active');

  // Thesis
  await tab(page, 'theses');
  await page.waitForSelector(`#taiNewTemplate option[value="${t1}"]`, { state: 'attached' });
  await page.selectOption('#taiNewRequest', reqId);
  await page.selectOption('#taiNewTemplate', t1);
  await page.click('form[data-tai-form="create-thesis"] button[type=submit]');
  check(await until(`select count(*) from public.tai_theses`, '1') === '1', 'Create thesis → tai_create_thesis stored one thesis');
  const th = sql(`select id from public.tai_theses`);
  check(sql(`select template_snapshot->>'code' || ' v' || (template_snapshot->>'version') from public.tai_theses`) === 'TESTUNI v1', 'the thesis holds a frozen TESTUNI v1 snapshot');
  check(sql(`select count(*) from public.production_stages s join public.production_projects p on p.id = s.project_id where p.request_id = ${lit(reqId)}`) === '8', 'it started the Thesis Production project with its eight stages');
  check(sql(`select string_agg(key, ',' order by position) from public.tai_chapters where thesis_id = ${lit(th)}`) === 'introduction,review_of_literature', 'chapters copied from the template');

  // Structure
  await page.waitForSelector(`[data-tai-act="open-thesis"][data-id="${th}"]`);
  await page.click(`[data-tai-act="open-thesis"][data-id="${th}"]`);
  await settle(page);
  await page.waitForFunction(() => document.getElementById('admin-thesis-ai').dataset.taiTab === 'structure');
  await page.waitForSelector('form[data-tai-form="add-chapter"]', { state: 'attached' });
  await page.locator('form[data-tai-form="add-chapter"]').evaluate(f => f.closest('details').open = true);
  await page.fill('form[data-tai-form="add-chapter"] [name=key]', 'annexures');
  await page.fill('form[data-tai-form="add-chapter"] [name=title]', 'Annexures');
  await page.click('form[data-tai-form="add-chapter"] button[type=submit]');
  check(await until(`select position || ':' || origin from public.tai_chapters where key = 'annexures'`, '3:custom') === '3:custom', 'Add chapter → tai_add_chapter: custom chapter 3');
  const ann = sql(`select id from public.tai_chapters where key = 'annexures'`);
  await page.waitForSelector(`[data-tai-act="move"][data-id="${ann}"][data-dir="up"]`);
  await page.click(`[data-tai-act="move"][data-id="${ann}"][data-dir="up"]`);
  check(await until(`select position from public.tai_chapters where key = 'annexures'`, '2') === '2', 'Move up → tai_move_item: now chapter 2');
  await page.waitForFunction(() => /2\. Annexures/.test(document.getElementById('taiStructure').textContent) && !window.ThesisAI.busy());
  await page.waitForSelector(`form[data-tai-form="add-section"][data-id="${ann}"]`, { state: 'attached' });
  await page.locator(`form[data-tai-form="add-section"][data-id="${ann}"]`).evaluate(f => f.closest('details').open = true);
  await page.fill(`form[data-tai-form="add-section"][data-id="${ann}"] [name=key]`, 'consent_form');
  await page.fill(`form[data-tai-form="add-section"][data-id="${ann}"] [name=title]`, 'Consent form');
  await page.fill(`form[data-tai-form="add-section"][data-id="${ann}"] [name=word_target]`, '150');
  await page.click(`form[data-tai-form="add-section"][data-id="${ann}"] button[type=submit]`);
  check(await until(`select title || ':' || word_target from public.tai_sections where key = 'consent_form'`, 'Consent form:150') === 'Consent form:150', 'Add section → tai_add_section with its word target');
  const intro = sql(`select id from public.tai_chapters where key = 'introduction'`);
  check((await page.locator(`[data-tai-act="archive"][data-id="${intro}"]`).count()) === 0, 'the required chapter offers no Archive');

  // Versions and review
  const bg = sql(`select id from public.tai_sections where key = 'background'`);
  await page.click(`[data-tai-act="edit-section"][data-id="${bg}"]`);
  await settle(page);
  await page.waitForSelector('#taiContent');
  await page.fill('#taiContent', 'Glaucoma is a leading cause [citation needed] of blindness.');
  await page.click('form[data-tai-form="save-version"] button[type=submit]');
  check(await until(`select version_no || ':' || (validation->>'placeholders') || ':' || source from public.tai_section_versions where section_id = ${lit(bg)}`, '1:1:manual') === '1:1:manual', 'Save → tai_save_section_version: server-numbered v1 with 1 placeholder found');
  await page.waitForSelector('[data-tai-act="submit-section"]:not([disabled])');
  await page.click('[data-tai-act="submit-section"]');
  check(await until(`select status from public.tai_sections where id = ${lit(bg)}`, 'in_review') === 'in_review', 'Send for review → tai_submit_section: in review');
  await tab(page, 'review');
  await page.click(`[data-tai-act="review-section"][data-id="${bg}"]`);
  await settle(page);
  await page.waitForSelector('form[data-tai-form="review"]');
  check(await page.locator('form[data-tai-form="review"] option[value="approved"]').isDisabled(), 'Approve unavailable while a placeholder remains');
  await page.fill('form[data-tai-form="review"] [name=notes]', 'Add the citation.');
  await page.click('form[data-tai-form="review"] button[type=submit]');
  check(await until(`select decision || ':' || notes from public.tai_reviews where section_id = ${lit(bg)}`, 'changes_requested:Add the citation.') === 'changes_requested:Add the citation.', 'Request changes → tai_review_version stored the decision');
  await tab(page, 'editor');
  await page.waitForSelector('#taiContent');
  await page.fill('#taiContent', 'Glaucoma is a leading cause of irreversible blindness.');
  await page.click('form[data-tai-form="save-version"] button[type=submit]');
  await until(`select max(version_no) from public.tai_section_versions where section_id = ${lit(bg)}`, '2');
  await page.waitForSelector('[data-tai-act="submit-section"]:not([disabled])');
  await page.click('[data-tai-act="submit-section"]');
  await until(`select status from public.tai_sections where id = ${lit(bg)}`, 'in_review');
  await tab(page, 'review');
  await page.click(`[data-tai-act="review-section"][data-id="${bg}"]`);
  await settle(page);
  await page.waitForSelector('form[data-tai-form="review"]');
  await page.selectOption('form[data-tai-form="review"] [name=decision]', 'approved');
  await page.check('form[data-tai-form="review"] [name=attest]');
  await page.click('form[data-tai-form="review"] button[type=submit]');
  const v2 = sql(`select id from public.tai_section_versions where section_id = ${lit(bg)} and version_no = 2`);
  check(await until(`select status || ':' || (approved_version_id = ${lit(v2)}) from public.tai_sections where id = ${lit(bg)}`, 'approved:true') === 'approved:true', 'Approve with attestation → section approved with version 2', sql(`select status from public.tai_sections where id = ${lit(bg)}`) + ' | notice: ' + await noticeText(page) + ' | ' + JSON.stringify(restLog.filter(r => r.status >= 400).slice(-3)));
  check(sql(`select attested from public.tai_reviews where section_id = ${lit(bg)} and decision = 'approved'`) === 't', 'the approval records the attestation');
  const immut = await rest('PATCH', `/tai_section_versions?id=eq.${v2}`, { user: admin, body: { content: 'tampered' } });
  check(immut.status >= 400 && sql(`select content from public.tai_section_versions where id = ${lit(v2)}`) !== 'tampered', 'the approved version cannot be changed, even by an admin over the API', immut.status);

  // New template version: v2 replaces v1, the thesis keeps v1
  await tab(page, 'templates');
  await page.click(`[data-tai-act="version-template"][data-id="${t1}"]`);
  await page.fill('#taiTplName', 'Test University MS (2027)');
  await page.click('#taiTemplates button[type=submit]');
  const t2 = await until(`select count(*) from public.tai_templates where version = 2 and status = 'draft'`, '1') === '1' && sql(`select id from public.tai_templates where version = 2`);
  await page.waitForSelector(`[data-tai-act="activate-template"][data-id="${t2}"]`);
  await page.click(`[data-tai-act="activate-template"][data-id="${t2}"]`);
  check(await until(`select string_agg(version || ':' || status, ',' order by version) from public.tai_templates`, '1:retired,2:active') === '1:retired,2:active', 'activating v2 retires v1');
  check(sql(`select template_id = ${lit(t1)} and template_snapshot->>'version' = '1' from public.tai_theses`) === 't', 'the existing thesis keeps template v1 and its snapshot');
  await tab(page, 'theses');
  await page.waitForSelector(`[data-tai-thesis="${th}"]`);
  await page.waitForSelector(`form[data-tai-form="update-thesis"][data-id="${th}"]`, { state: 'attached' });
  check(/TESTUNI v1/.test(await page.textContent(`[data-tai-thesis="${th}"]`)), 'the interface shows the thesis\'s own v1 snapshot');

  // On hold: read-only, in the interface and on the server
  await page.locator(`form[data-tai-form="update-thesis"][data-id="${th}"]`).evaluate(f => f.closest('details').open = true);
  await page.selectOption(`form[data-tai-form="update-thesis"][data-id="${th}"] [name=status]`, 'on_hold');
  await page.click(`form[data-tai-form="update-thesis"][data-id="${th}"] button[type=submit]`);
  check(await until(`select status from public.tai_theses`, 'on_hold') === 'on_hold', 'tai_update_thesis: thesis on hold');
  await tab(page, 'editor');
  await page.waitForSelector('[data-tai-readonly]');
  check(await page.locator('#taiContent').isDisabled() && await page.locator('form[data-tai-form="save-version"] button[type=submit]').isDisabled(), 'on hold: the editor is read-only');
  const forged = await rest('POST', '/rpc/tai_save_section_version', { user: admin, body: { p_section_id: bg, p_content: 'forged while on hold' } });
  check(forged.status >= 400 && /read-only/.test(forged.text) && sql(`select count(*) from public.tai_section_versions where content = 'forged while on hold'`) === '0', 'on hold: the server refuses a forged version', forged.status + ' ' + forged.text);
  await tab(page, 'theses');
  await page.locator(`form[data-tai-form="update-thesis"][data-id="${th}"]`).evaluate(f => f.closest('details').open = true);
  await page.selectOption(`form[data-tai-form="update-thesis"][data-id="${th}"] [name=status]`, 'active');
  await page.click(`form[data-tai-form="update-thesis"][data-id="${th}"] button[type=submit]`);
  check(await until(`select status from public.tai_theses`, 'active') === 'active', 'set back to active');

  // Reload with the saved session: the page can open before assets/js/thesis-ai.js has arrived.
  await page.goto(SITE + '/#admin-thesis-ai');
  await page.waitForFunction(() => document.documentElement.dataset.authReady === '1');
  await page.waitForFunction(() => /TESTUNI v1/.test(document.getElementById('taiTheses').textContent) || /did not load/.test(document.getElementById('taiNotice').textContent), null, { timeout: 15000 }).catch(() => {});
  check(!/did not load/.test(await noticeText(page)) && /TESTUNI v1/.test(await page.textContent('#taiTheses')), 'reload with a saved session reopens the Thesis AI page and loads it', await noticeText(page));
  check(Number(sql(`select count(*) from public.ocued_audit_log where table_name like 'tai\\_%'`)) > Number(before), 'every change was written to the audit log by the server');
  check(page.csp.length === 0, 'no Content Security Policy violations', page.csp.join(' | '));
  check(page.errors.length === 0, 'no page errors', page.errors.join(' | '));
  await page.context().close();
}

// ---------- student ----------
{
  const page = await newPage('#admin-thesis-ai');
  await login(page, student.email, { admin: false });
  check(await page.evaluate(() => document.querySelector('.page.active')?.id) === 'home', 'a student\'s deep link to #admin-thesis-ai lands on home');
  const read = await rest('GET', '/tai_theses?select=id,working_title', { user: student });
  check(Array.isArray(read.json) && read.json.length === 0, 'a student reads no theses over the API', read.text);
  const readT = await rest('GET', '/tai_templates?select=id', { user: student });
  check(Array.isArray(readT.json) && readT.json.length === 0, 'a student reads no templates over the API', readT.text);
  const mk = await rest('POST', '/rpc/tai_create_template', { user: student, body: { p_code: 'HACK', p_name: 'x', p_structure: STRUCTURE } });
  check(mk.status >= 400 && sql(`select count(*) from public.tai_templates where code = 'HACK'`) === '0', 'a student cannot create a template', mk.status);
  const bg = sql(`select id from public.tai_sections where key = 'background'`);
  const sv = await rest('POST', '/rpc/tai_save_section_version', { user: student, body: { p_section_id: bg, p_content: 'student text' } });
  check(sv.status >= 400 && sql(`select count(*) from public.tai_section_versions where content = 'student text'`) === '0', 'a student cannot create a section version', sv.status);
  const ins = await rest('POST', '/tai_section_versions', { user: student, body: { section_id: bg, source: 'manual', content: 'direct' } });
  const insA = await rest('POST', '/tai_section_versions', { user: admin, body: { section_id: bg, source: 'manual', content: 'direct' } });
  check(ins.status >= 400 && insA.status >= 400 && sql(`select count(*) from public.tai_section_versions where content = 'direct'`) === '0', 'nobody, not even an admin, inserts a version directly', ins.status + '/' + insA.status);
  const anon = await rest('GET', '/tai_templates?select=id');
  check(anon.status >= 400 || (Array.isArray(anon.json) && anon.json.length === 0), 'a signed-out visitor reads nothing', anon.status);
  check(page.errors.length === 0, 'no page errors (student)', page.errors.join(' | '));
  await page.context().close();
}

const errors = restLog.filter(r => r.status >= 500);
check(errors.length === 0, 'no server errors from PostgREST', JSON.stringify(errors));
await browser.close();
console.log(`RESULT browser (thesis-ai, Chromium + PostgREST 12.2.3 + real PostgreSQL with migration 005): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
