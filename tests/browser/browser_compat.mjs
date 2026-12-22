// Regression coverage includes the admin review -> quotation -> student decision sequence.
// Real-browser compatibility checks, driven by tests/browser/run_browser_tests.sh.
//   node browser_compat.mjs before   -> live-like database, before the OcuEd deploy
//   node browser_compat.mjs after    -> the same database after deploy/02_ocued_deploy.sql
// Chromium loads the page; every https://lnmkirecnigsybzbcqeg.supabase.co request is answered
// locally: /rest/v1 goes to the real PostgREST, /auth/v1 to a small Auth stub that issues
// HS256 JWTs PostgREST verifies. Results are printed as PASS/FAIL lines.
import { createRequire } from 'node:module';
import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
// require() also finds a globally installed Playwright (NODE_PATH), which ESM import does not.
const { chromium } = createRequire(import.meta.url)('playwright');

const PHASE = process.argv[2];
const { OCUED_PGRST: PGRST, OCUED_JWT_SECRET: SECRET, OCUED_WORK: WORK, OCUED_SUPABASE_JS: SBJS, OCUED_PSQL: PSQL } = process.env;
const SUPA = 'https://lnmkirecnigsybzbcqeg.supabase.co';
const SITE = 'https://ocued.test';
// Static files of the site (logos, icons, manifest) are served from the repository root.
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const MIME = { '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.js': 'text/javascript', '.css': 'text/css' };
const PAGES = { old: readFileSync(`${WORK}/old_live.html`, 'utf8'), new: readFileSync(`${WORK}/new.html`, 'utf8') };
const USERS_FILE = `${WORK}/auth_users.json`;
const users = existsSync(USERS_FILE) ? JSON.parse(readFileSync(USERS_FILE, 'utf8')) : {};
const saveUsers = () => writeFileSync(USERS_FILE, JSON.stringify(users));

let pass = 0, fail = 0;
function check(ok, name, detail) {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} [${PHASE}] ${name}${!ok && detail !== undefined ? ' — ' + String(detail).slice(0, 300) : ''}`);
}

// ---------- database (as the owner, for setup and for checking what really got stored) ----------
function sql(q) {
  return execFileSync('bash', ['-c', `${PSQL} -A -t -F '|'`], { input: q, encoding: 'utf8' }).trim();
}
const lit = (s) => (s === null || s === undefined) ? 'null' : `'${String(s).replace(/'/g, "''")}'`;

// ---------- Auth stub ----------
const b64u = (b) => Buffer.from(b).toString('base64url');
function jwt(user) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }));
  const sig = createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
function ourJwt(token) {
  const p = (token || '').split('.');
  return p.length === 3 && createHmac('sha256', SECRET).update(`${p[0]}.${p[1]}`).digest('base64url') === p[2];
}
function userJson(u) {
  return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(),
    user_metadata: u.meta || {}, app_metadata: { provider: 'email', providers: ['email'] }, created_at: new Date().toISOString() };
}
function session(u) {
  const now = Math.floor(Date.now() / 1000);
  return { access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r-' + u.id, user: userJson(u) };
}
function signUp(email, password, meta) {
  if (users[email]) return { status: 422, body: { code: 422, error_code: 'user_already_exists', msg: 'User already registered' } };
  const u = { id: randomUUID(), email, password, meta: meta || {} };
  // The real sign-up trigger (on_auth_user_created -> handle_new_user) runs on this insert.
  sql(`insert into auth.users(id, email, raw_user_meta_data) values (${lit(u.id)}, ${lit(email)}, ${lit(JSON.stringify(u.meta))}::jsonb)`);
  users[email] = u; saveUsers();
  return { status: 200, body: session(u) };
}
function userFromToken(auth) {
  const t = (auth || '').replace(/^Bearer /i, '');
  if (!ourJwt(t)) return null;
  const sub = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).sub;
  return Object.values(users).find(u => u.id === sub) || null;
}
const authEvents = [];
function authRoute(path, search, body, method = 'POST', auth = '') {
  if (path === '/auth/v1/signup') return signUp(body.email, body.password, body.data);
  if (path === '/auth/v1/token') {
    const grant = new URLSearchParams(search).get('grant_type');
    if (grant === 'password') {
      const u = users[body.email];
      if (!u || u.password !== body.password) return { status: 400, body: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
      return { status: 200, body: session(u) };
    }
    if (grant === 'refresh_token') {
      const u = Object.values(users).find(x => 'r-' + x.id === body.refresh_token);
      return u ? { status: 200, body: session(u) } : { status: 400, body: { msg: 'Invalid Refresh Token' } };
    }
  }
  if (path === '/auth/v1/logout') return { status: 204, body: null };
  if (path === '/auth/v1/recover') { authEvents.push({ recover: body.email, redirect: new URLSearchParams(search).get('redirect_to') }); return { status: 200, body: {} }; }
  if (path === '/auth/v1/resend') { authEvents.push({ resend: body.email }); return { status: 200, body: {} }; }
  if (path === '/auth/v1/user') {
    // GET: who owns this access token (used when a password-reset link is opened); PUT: change password.
    const u = userFromToken(auth);
    if (!u) return { status: 401, body: { code: 401, msg: 'invalid JWT' } };
    if (method === 'PUT' && body.password) { u.password = body.password; saveUsers(); authEvents.push({ newPassword: u.email }); }
    return { status: 200, body: userJson(u) };
  }
  return { status: 404, body: { msg: 'not stubbed: ' + path } };
}

// ---------- browser ----------
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-credentials': 'true',
  'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'access-control-expose-headers': 'content-range, content-profile' };
const browser = await chromium.launch();
const restLog = [];

// The opening intro is tested separately; elsewhere the browser asks for reduced motion (no intro).
async function newPage(kind, hash = '', { motion = 'reduce', viewport = { width: 1280, height: 900 }, wait = true } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: motion });
  // These checks use the full Thesis Studio screens; the simple page has its own test (thesis_easy.py).
  await ctx.addInitScript(() => { try { localStorage.setItem('ocued-thesis-all-tools', '1'); } catch (_) { /* no storage */ } });
  const page = await ctx.newPage();
  page.startHash = hash;
  page.csp = [];
  page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) page.csp.push(m.text()); else if (m.type() === 'error') (page.consoleErrors ||= []).push(m.text()); });
  page.dialogs = [];
  // Confirmations are accepted; prompts are answered with page.promptAnswer (empty unless a test sets it).
  page.on('dialog', d => { page.dialogs.push(d.message()); d.type() === 'prompt' ? d.accept(page.promptAnswer ?? '') : d.accept(); });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await ctx.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === SITE) {
      if (url.pathname === '/' || url.pathname === '/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: PAGES[kind] });
      const file = resolve(ROOT, '.' + decodeURIComponent(url.pathname));
      if (file.startsWith(ROOT + sep) && MIME[extname(file)] && existsSync(file)) return route.fulfill({ status: 200, contentType: MIME[extname(file)], body: readFileSync(file) });
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(SBJS) });
    }
    if (url.origin !== SUPA) return route.abort();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const raw = req.postData();
    if (url.pathname.startsWith('/auth/v1/')) {
      const r = authRoute(url.pathname, url.search, raw ? JSON.parse(raw) : {}, req.method(), req.headers().authorization);
      return route.fulfill({ status: r.status, headers: { ...CORS, 'content-type': 'application/json' }, body: r.body === null ? '' : JSON.stringify(r.body) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const h = req.headers();
      const fwd = {};
      for (const k of ['content-type', 'accept', 'prefer', 'range', 'accept-profile', 'content-profile']) if (h[k]) fwd[k] = h[k];
      // Like the Supabase gateway: a publishable/anon key in Authorization means "anon".
      const token = (h.authorization || '').replace(/^Bearer /i, '');
      if (token && ourJwt(token)) fwd.authorization = 'Bearer ' + token;
      else if (token && token !== h.apikey) fwd.authorization = 'Bearer ' + token;   // a bad JWT: PostgREST answers 401
      const res = await fetch(PGRST + url.pathname.slice('/rest/v1'.length) + url.search, { method: req.method(), headers: fwd, body: raw ?? undefined });
      const text = await res.text();
      restLog.push({ kind, method: req.method(), path: url.pathname, status: res.status });
      const headers = { ...CORS };
      res.headers.forEach((v, k) => { if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(k)) headers[k] = v; });
      return route.fulfill({ status: res.status, headers, body: text });
    }
    if (url.pathname.startsWith('/functions/v1/')) return route.fulfill({ status: 404, headers: CORS, body: '{"msg":"not deployed in this test"}' });
    return route.abort();
  });
  await page.goto(SITE + '/' + (page.startHash || ''));
  if (!wait) return page;
  // The old page writes a login message when ready; the new page marks <html data-auth-ready>.
  await page.waitForFunction(() => document.documentElement.dataset.authReady === '1' ||
    (document.getElementById('authMessage') && document.getElementById('authMessage').textContent.trim() !== ''), null, { timeout: 15000 });
  return page;
}
const entered = (page) => page.waitForFunction(() => document.getElementById('appShell').classList.contains('entered'), null, { timeout: 15000 });
// Open the sign-in card in a given mode the way a visitor does. New page: the card is a dialog opened by the
// homepage buttons (Student Login / Student Registration / Admin Login); once open, its tabs switch mode.
// Old page: the card is always on the page.
async function openSignIn(page, mode) {
  const tab = { login: '#authLoginTab', register: '#authRegisterTab', admin: '#authAdminTab' }[mode];
  const overlay = page.locator('#authOverlay');
  if (await overlay.count() && !(await overlay.isVisible())) await page.click(`.lp-hero [data-auth-open="${mode}"]`);
  else if (await page.locator(tab).count()) await page.click(tab);
}
async function register(page, name, email, pw) {
  await openSignIn(page, 'register');
  await page.fill('#authName', name); await page.fill('#authEmail', email); await page.fill('#authPassword', pw);
  if (await page.locator('#authConfirm').count()) await page.fill('#authConfirm', pw);   // new page only
  await page.click('#authSubmit');
  await entered(page);
  return page.textContent('#authMessage');
}
async function login(page, email, pw, { admin = false } = {}) {
  // New page: pick the Admin Login or Student Login tab (the old page has one login form).
  if (await page.locator('#authAdminTab').count()) await openSignIn(page, admin ? 'admin' : 'login');
  await page.fill('#authEmail', email); await page.fill('#authPassword', pw);
  await page.click('#authSubmit');
  await entered(page);
}
// Click the link a user can see for a page. Old page: the sidebar. New page: the admin sidebar (the Command
// Centre opens on its Requests tab, Thesis Production on Thesis Projects), or the student top tabs, the
// Thesis sub-tabs and the account menu.
async function nav(page, id) {
  const candidates = [
    `#sidebar nav a[data-page="${id}"][data-admin-tab="requests"]`,
    `#sidebar nav a[data-page="${id}"][data-prod-tab="projects"]`,
    `#sidebar nav a[data-page="${id}"]`,
    `#studentNav a[data-page="${id}"]`,
    `.page.active .subtabs a[data-page="${id}"]`,
  ];
  // Admin links live in collapsible sidebar groups. Expand the containing group
  // before deciding that a valid navigation target is missing.
  for (const sel of candidates) {
    const target = page.locator(sel).first();
    if (await target.count() && !(await target.isVisible().catch(() => false))) {
      const parent = target.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " nav-sub ")]').first();
      const toggle = parent.locator('button.nav-parent').first();
      if (await toggle.count() && await toggle.isVisible().catch(() => false)) {
        await toggle.click();
        await page.waitForTimeout(80);
      }
    }
  }
  if (await page.locator('#prodNavToggle').isVisible().catch(() => false) && await page.locator(`#prodNavChildren a[data-page="${id}"]`).count()
    && !(await page.locator('#prodNavChildren').isVisible())) await page.click('#prodNavToggle');
  for (const sel of candidates) {
    const link = page.locator(sel).first();
    if (await link.count() && await link.isVisible()) { await link.click(); return page.waitForSelector(`#${id}.page.active`); }
  }
  if (id === 'updates' && await page.locator('#studentNav a[data-page="submit"]').isVisible()) { await nav(page, 'submit'); return nav(page, 'updates'); }
  if (await page.locator(`#userDrop a[data-page="${id}"]`).count()) {
    await page.click('#userMenuBtn'); await page.click(`#userDrop a[data-page="${id}"]`); return page.waitForSelector(`#${id}.page.active`);
  }
  throw new Error('no visible link to #' + id);
}
// Logout from the account menu (new page) or the header button (old page).
async function clickLogout(page) {
  if (await page.locator('#userMenuBtn').count()) await page.click('#userMenuBtn');
  await page.click('#appLogout');
}
async function waitText(page, sel, busy) {
  await page.waitForFunction(([s, b]) => { const t = document.querySelector(s)?.textContent.trim() || ''; return t && !b.some(x => t.startsWith(x)); },
    [sel, busy], { timeout: 15000 });
  return (await page.textContent(sel)).trim();
}
// Fill a field the way a user can: read-only fields (the new page locks the email) are left alone.
async function fillIf(page, sel, v) { if (await page.locator(sel).isEditable()) await page.fill(sel, v); }
async function saveProfile(page, p) {
  await nav(page, 'profile');
  await page.fill('#profileForm [name=name]', p.name);
  await fillIf(page, '#profileForm [name=email]', p.email);
  await page.fill('#profileForm [name=phone]', p.phone);
  await page.fill('#profileForm [name=college]', p.college);
  await page.fill('#profileForm [name=university]', p.university);
  await page.evaluate(() => { document.getElementById('profileSuccess').textContent = ''; });
  await page.click('#profileForm button');
  return waitText(page, '#profileSuccess', ['Saving']);
}
async function submitRequest(page, r) {
  await nav(page, 'submit');
  for (const [k, v] of Object.entries({ name: r.name, email: r.email, phone: r.phone, college: r.college, university: r.university, topic: r.topic, message: r.message })) {
    await fillIf(page, `#requestForm [name=${k}]`, v);
  }
  await page.selectOption('#requestForm [name=service]', r.service);
  await page.click('#requestForm button');
  return waitText(page, '#requestSuccess', ['Processing']);
}
async function adminSave(page, topic, status, quotation, kind) {
  await nav(page, 'admin');
  // Thesis Requests is a main item of the admin sidebar.
  const requestNav = page.locator('#adminNav a[data-page="admin"][data-admin-tab="requests"]');
  if (await requestNav.count()) {
    if (!(await requestNav.isVisible())) await page.locator('#moreToolsNav .nav-parent').click();
    await requestNav.click();
  } else {
    const requestTab = page.locator('#admin .tabbar a[data-admin-tab="requests"]');
    if (await requestTab.count()) await requestTab.click();
  }
  const form = page.locator('#adminRequestsList article', { hasText: topic }).locator('form.adminRequestForm');
  await form.waitFor({ timeout: 15000 });
  const before = page.dialogs.length;
  if (kind === 'new') {
    // New workflow: admin first starts review; only then can a quotation be saved.
    const review = page.locator('#adminRequestsList article', { hasText: topic }).locator('[data-req-action="review"]');
    if (await review.count()) await review.click();
    for (let i = 0; i < 75; i++) {
      const current = sql(`select status from public.thesis_requests where thesis_topic = ${lit(topic)}`);
      if (current === 'reviewing') break;
      await page.waitForTimeout(200);
    }
    await page.locator('#adminRequestsList article', { hasText: topic }).locator('input[name=quotation]').fill(String(quotation));
    await page.locator('#adminRequestsList article', { hasText: topic }).locator('button[type=submit]').click();
  } else {
    // Legacy page before deploy retains its old status dropdown.
    await form.locator('select[name=status]').selectOption(status);
    await form.locator('input[name=quotation]').fill(String(quotation));
    await form.locator('button').click();
  }
  const expectedStatus = kind === 'new' ? 'quoted' : status;
  for (let i = 0; i < 75; i++) {
    const row = sql(`select status || '|' || coalesce(quotation::text, '') from public.thesis_requests where thesis_topic = ${lit(topic)}`);
    if (row === `${expectedStatus}|${Number(quotation).toFixed(2)}`) return { ok: true, row };
    if (page.dialogs.length > before) return { ok: false, row, dialog: page.dialogs.at(-1) };
    await page.waitForTimeout(200);
  }
  return { ok: false, row: sql(`select status || '|' || coalesce(quotation::text, '') from public.thesis_requests where thesis_topic = ${lit(topic)}`) };
}
async function adminCounts(page) {
  await nav(page, 'admin');
  await page.waitForFunction(() => /request\(s\) found|No thesis requests/.test(document.getElementById('adminMessage').textContent), null, { timeout: 15000 });
  return { students: Number(await page.textContent('#adminStudentCount')), requests: Number(await page.textContent('#adminRequestCount')) };
}

// ---------- direct HTTP (what a student could forge outside the website) ----------
async function rest(method, path, { user, body, prefer } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers.authorization = 'Bearer ' + jwt(user);
  if (prefer) headers.prefer = prefer;
  const res = await fetch(PGRST + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* empty */ }
  return { status: res.status, json, text };
}

// ---------- flows ----------
const PW = 'correct-horse-9';
function profileFor(tag, email) {
  return { name: `Student ${tag}`, email, phone: '+91000000' + tag.length, college: `College ${tag}`, university: `University ${tag}` };
}
async function studentFlow(kind, tag) {
  const email = `${tag}@example.test`;
  const page = await newPage(kind);
  const msg = await register(page, `Student ${tag}`, email, PW);
  check(/Account created/.test(msg), `${kind} page: register a new student (${tag})`, msg);
  const prow = sql(`select coalesce(full_name, '') || '|' || coalesce(email, '') from public.profiles where email = ${lit(email)}`);
  check(prow === `Student ${tag}|${email}`, `${kind} page: sign-up trigger created the profile (${tag})`, prow);

  const p = profileFor(tag, 'typed-other@example.test');
  const pmsg = await saveProfile(page, p);
  check(/saved securely/.test(pmsg), `${kind} page: save profile (${tag})`, pmsg);
  const saved = sql(`select mobile || '|' || college || '|' || university || '|' || email from public.profiles where email = ${lit(email)}`);
  check(saved === `${p.phone}|${p.college}|${p.university}|${email}`, `${kind} page: profile stored, email kept as the login email (${tag})`, saved);

  const topic = `Topic ${tag}`;
  const rmsg = await submitRequest(page, { ...p, email, topic, message: `notes ${tag}`, service: 'Statistical Analysis' });
  check(/Success!/.test(rmsg), `${kind} page: submit a thesis request (${tag})`, rmsg);
  const rrow = sql(`select status || '|' || coalesce(quotation::text, '-') || '|' || service_type from public.thesis_requests where thesis_topic = ${lit(topic)}`);
  check(rrow === 'submitted|-|Statistical Analysis', `${kind} page: request stored as submitted with no quotation (${tag})`, rrow);
  check(page.errors.length === 0, `${kind} page: no JavaScript errors (${tag})`, page.errors.join(' | '));
  await page.context().close();
  return { email, topic };
}
async function adminFlow(kind, topics, expectCounts) {
  const page = await newPage(kind);
  await login(page, 'admin@ocued.test', PW, { admin: true });
  const c = await adminCounts(page);
  check(c.students === expectCounts.students && c.requests === expectCounts.requests,
    `${kind} page: admin dashboard lists every student and request`, JSON.stringify(c) + ' expected ' + JSON.stringify(expectCounts));
  for (const [topic, status, q] of topics) {
    const r = await adminSave(page, topic, status, q, kind);
    check(r.ok, `${kind} page: admin sets "${topic}" to ${status}, quotation ${q}`, JSON.stringify(r));
  }
  check(page.errors.length === 0, `${kind} page: no JavaScript errors (admin)`, page.errors.join(' | '));
  await page.context().close();
}
async function oldQuizDemo() {
  const page = await newPage('old');
  await page.click('#enterOcuEd');
  await entered(page);
  await nav(page, 'quiz');
  await page.check('#quizForm input[value=C]');
  await page.click('#quizForm button');
  const t = await waitText(page, '#quizResult', []);
  check(/Correct|Endothelium/i.test(t), 'old page: demo quiz button answers', t);
  await page.context().close();
}

// Landing page, login gate and account flows of the new page (real supabase-js, real PostgREST).
async function newPageAuthFlows(studentEmail) {
  const isEntered = (page) => page.evaluate(() => document.getElementById('appShell').classList.contains('entered'));
  const msg = (page) => page.textContent('#authMessage');
  {
    const page = await newPage('new');
    const heroOk = await page.evaluate(() => ['login', 'register', 'admin'].every(m => document.querySelector(`.lp-hero [data-auth-open="${m}"]`)?.offsetParent));
    check(heroOk && !(await isEntered(page)), 'new page: signed-out visitor sees the homepage with Student Login, Registration and Admin Login');
    for (const id of ['profile', 'admin', 'admin-production']) {
      await page.evaluate(id => { location.hash = id; window.showPage(id); }, id);
      await page.waitForTimeout(100);
      check(!(await isEntered(page)), `new page: signed-out visitor cannot open #${id}`);
    }
    const rest401 = restLog.filter(r => r.kind === 'new' && /profiles|thesis_requests/.test(r.path)).length;
    check(page.errors.length === 0, 'new page: no JavaScript errors on the landing page', page.errors.join(' | ') + ' ' + rest401);
    await page.context().close();
  }
  {
    const page = await newPage('new', '#admin-production');
    check(!(await isEntered(page)) && await page.evaluate(() => document.getElementById('authAdminTab').classList.contains('active')),
      'new page: signed-out deep link to an admin page shows Admin Login');
    await login(page, 'admin@ocued.test', PW, { admin: true });
    check(await page.evaluate(() => document.querySelector('.page.active')?.id) === 'admin-production', 'new page: after admin login the deep-linked admin page opens');
    await page.context().close();
  }
  {
    const page = await newPage('new');
    await openSignIn(page, 'admin');
    await page.fill('#authEmail', studentEmail); await page.fill('#authPassword', PW);
    await page.click('#authSubmit');
    await page.waitForFunction(() => /administrator access/.test(document.getElementById('authMessage').textContent), null, { timeout: 15000 });
    const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sb-')).length);
    check(!(await isEntered(page)) && stored === 0, 'new page: Admin Login refuses a student and removes the session', await msg(page));
    await login(page, studentEmail, PW);
    check(await page.evaluate(() => document.getElementById('adminNav').style.display === 'none' && document.getElementById('studentNav').style.display !== 'none'),
      'new page: student login shows the student menu only');
    await page.evaluate(() => { location.hash = 'admin-production'; window.showPage('admin-production'); });
    await page.waitForTimeout(100);
    check(await page.evaluate(() => document.querySelector('.page.active')?.id) === 'home', 'new page: student cannot open admin pages');
    await nav(page, 'profile');
    await page.reload();
    await entered(page);
    check(await page.evaluate(() => document.querySelector('.page.active')?.id) === 'profile', 'new page: session restored after reload, same page');
    await clickLogout(page);
    await page.waitForFunction(() => /logged out/.test(document.getElementById('authMessage').textContent), null, { timeout: 15000 });
    const left = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sb-')).length);
    check(!(await isEntered(page)) && left === 0, 'new page: Logout returns to the homepage and clears the stored session');
    await page.reload();
    await page.waitForTimeout(500);
    check(!(await isEntered(page)), 'new page: after logout a reload stays on the homepage');
    check(page.errors.length === 0, 'new page: no JavaScript errors (login/logout)', page.errors.join(' | '));
    await page.context().close();
  }
  {
    const page = await newPage('new');
    await openSignIn(page, 'login');
    await page.click('#authForgot');
    await page.fill('#authEmail', studentEmail);
    await page.click('#authSubmit');
    await page.waitForFunction(() => /If an account exists/.test(document.getElementById('authMessage').textContent), null, { timeout: 15000 });
    const ev = authEvents.find(e => e.recover === studentEmail);
    check(ev && ev.redirect === SITE + '/', 'new page: forgot password requests a reset email that returns to the site', JSON.stringify(ev));
    await page.context().close();
    // Opening the emailed link: Supabase returns to the site with the recovery tokens in the URL.
    const u = users[studentEmail];
    const s = session(u);
    const link = `#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`;
    const rp = await newPage('new', link);
    await rp.waitForFunction(() => document.getElementById('authConfirmWrap').style.display !== 'none', null, { timeout: 15000 });
    check(!(await isEntered(rp)) && !/access_token/.test(await rp.evaluate(() => location.href)), 'new page: reset link opens the new-password form and removes the tokens from the address bar');
    const NEWPW = 'brand-new-pass-7';
    await rp.fill('#authPassword', NEWPW); await rp.fill('#authConfirm', NEWPW);
    await rp.click('#authSubmit');
    await entered(rp);
    check(users[studentEmail].password === NEWPW, 'new page: new password saved with Supabase Auth');
    await rp.context().close();
    const again = await newPage('new');
    await login(again, studentEmail, NEWPW);
    check(true, 'new page: student logs in with the new password');
    await again.context().close();
    users[studentEmail].password = PW; saveUsers();
  }
}

// The five review decisions of the Command Centre, against the real database (row-level security,
// guard trigger, audit triggers): status changes, messages to the student, and the audit trail text.
async function adminPublicationChecks(studentEmail) {
  const topic = 'Independent publication browser test ' + Date.now();
  const page = await newPage('new');
  await login(page, 'admin@ocued.test', PW, { admin: true });
  await nav(page, 'admin-publication');
  await page.fill('#pubIndependentTitle', topic);
  await page.fill('#pubIndependentSpecialty', 'Cornea');
  await page.fill('#pubIndependentQuestion', 'Does the proposed intervention improve corneal outcomes?');
  await page.click('#pubIndependentCreate');
  await page.waitForFunction(() => /Independent research project created/.test(document.getElementById('pubIndependentStatus')?.textContent || ''), null, { timeout: 15000 });
  const projectId = await page.inputValue('#pubProject');
  const row = sql(`select project_origin || '|' || coalesce(request_id::text, 'null') || '|' || specialty from public.production_projects where id = ${lit(projectId)}`);
  const stages = sql(`select count(*) from public.production_stages where project_id = ${lit(projectId)}`);
  check(!!projectId && row === 'admin_research|null|Cornea', 'Publication Studio: admin creates an independent project without a student request', row);
  check(stages === '8', 'Publication Studio: independent project receives all eight production stages', stages);
  const student = Object.values(users).find(u => u.email === studentEmail);
  const read = await rest('GET', '/production_projects?select=id', { user: student });
  check(Array.isArray(read.json) && read.json.length === 0, 'Publication Studio: student cannot list independent research projects', read.status + ' ' + read.text);
  const create = await rest('POST', '/rpc/prod_create_research_project', { user: student, body: { p_title: 'Student forged publication', p_specialty: 'Ophthalmology', p_research_question: null } });
  check(create.status >= 400 && sql(`select count(*) from public.production_projects where title = 'Student forged publication'`) === '0',
    'Publication Studio: student cannot create an independent research project', create.status + ' ' + create.text);
  await page.context().close();
}

async function adminDecisionChecks(studentEmail) {
  const st = Object.values(users).find(u => u.email === studentEmail);
  const admin = Object.values(users).find(u => u.email === 'admin@ocued.test');
  const T = { review: 'Decision submitted', clarify: 'Decision clarify', start: 'Decision accepted', reject: 'Decision reject' };
  // Seeded as the database owner (as if made earlier); the audit triggers record these inserts.
  sql(`insert into public.thesis_requests(student_id, service_type, thesis_topic, status, quotation) values
       (${lit(st.id)}, 'Statistical Analysis', ${lit(T.review)}, 'submitted', null),
       (${lit(st.id)}, 'Statistical Analysis', ${lit(T.clarify)}, 'submitted', null),
       (${lit(st.id)}, 'Statistical Analysis', ${lit(T.start)}, 'accepted', 4000),
       (${lit(st.id)}, 'Statistical Analysis', ${lit(T.reject)}, 'quoted', 5000)`);
  const status = (topic) => sql(`select status from public.thesis_requests where thesis_topic = ${lit(topic)}`);
  const page = await newPage('new');
  await login(page, 'admin@ocued.test', PW, { admin: true });
  await adminCounts(page);
  const requestNav = page.locator('#adminNav a[data-page="admin"][data-admin-tab="requests"]');
  if (await requestNav.count()) {
    if (!(await requestNav.isVisible())) await page.locator('#moreToolsNav .nav-parent').click();
    await requestNav.click();
  }
  // Wait for the asynchronous request refresh before asserting the status-specific actions.
  await page.waitForFunction(() => document.querySelectorAll('#adminRequestsList article.admin-request [data-req-action]').length >= 6,
    null, { timeout: 15000 });
  const card = (topic) => page.locator('article.admin-request', { hasText: topic });
  async function decide(action, topic, expect, answer) {
    page.promptAnswer = answer;
    const previousStatus = (await page.textContent('#adminSaveStatus') || '').trim();
    await card(topic).locator(`[data-req-action="${action}"]`).click();
    for (let i = 0; i < 75 && status(topic) !== expect; i++) await page.waitForTimeout(200);
    await page.waitForFunction(([sel, previous]) => {
      const current = document.querySelector(sel)?.textContent.trim() || '';
      return current && current !== previous && !current.startsWith('Saving');
    }, ['#adminSaveStatus', previousStatus], { timeout: 15000 });
    const t = (await page.textContent('#adminSaveStatus')).trim();
    page.promptAnswer = undefined;
    return { row: status(topic), text: t };
  }
  const acts = async (topic) => (await card(topic).locator('[data-req-action]').evaluateAll(bs => bs.map(b => b.dataset.reqAction))).join(',');
  check(await acts(T.review) === 'review,clarify,reject' && await acts(T.start) === 'start' && await acts(T.reject) === 'clarify,reject',
    'decisions: each request offers only the decisions valid for its status', [await acts(T.review), await acts(T.start), await acts(T.reject)].join(' / '));

  let r = await decide('review', T.review, 'reviewing');
  check(r.row === 'reviewing' && /Under review|reviewing/.test(r.text), 'decision "Start review": submitted → reviewing', JSON.stringify(r));
  r = await decide('clarify', T.clarify, 'reviewing', 'Please upload the approved protocol.');
  const cm = sql(`select m.sender_role || '|' || (m.sender_id = ${lit(admin.id)}) || '|' || m.kind || '|' || m.body from public.thesis_messages m
                  join public.thesis_requests q on q.id = m.request_id where q.thesis_topic = ${lit(T.clarify)}`);
  check(r.row === 'reviewing' && cm === 'admin|true|message|Clarification needed: Please upload the approved protocol.',
    'decision "Request clarification": status reviewing, question stored as an admin message', JSON.stringify(r) + ' / ' + cm);
  r = await decide('start', T.start, 'in_progress');
  check(r.row === 'in_progress', 'decision "Approve & start work": accepted → in progress', JSON.stringify(r));
  r = await decide('complete', T.start, 'completed');
  check(r.row === 'completed', 'decision "Mark completed": in progress → completed', JSON.stringify(r));
  r = await decide('reject', T.reject, 'rejected', 'Outside the scope of our services.');
  const rm = sql(`select m.sender_role || '|' || m.body from public.thesis_messages m join public.thesis_requests q on q.id = m.request_id where q.thesis_topic = ${lit(T.reject)}`);
  check(r.row === 'rejected' && rm === 'admin|Request rejected: Outside the scope of our services.', 'decision "Reject": quoted → rejected, reason stored as an admin message', JSON.stringify(r) + ' / ' + rm);

  // What the database recorded, and what the Command Centre shows for it.
  const rec = sql(`select string_agg(a.action || ':' || (a.old_row->>'status') || '>' || (a.new_row->>'status') || ':' || (a.actor = ${lit(admin.id)}), ',' order by a.id)
                   from public.ocued_audit_log a join public.thesis_requests q on q.id = a.row_id
                   where a.table_name = 'thesis_requests' and a.action = 'update' and q.thesis_topic like 'Decision %'`);
  check(rec === 'update:submitted>reviewing:true,update:submitted>reviewing:true,update:accepted>in_progress:true,update:in_progress>completed:true,update:quoted>rejected:true',
    'decisions: every status change recorded in the audit log (lower-case action, admin as actor)', rec);
  await page.waitForFunction(() => /rejected \(Decision reject\)/.test(document.getElementById('adminAuditList')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const shown = await page.$$eval('#adminAuditList .item', items => items.map(i => i.querySelector('h3').textContent + ' · ' + i.querySelector('.meta').textContent));
  const has = (text, who) => shown.some(x => x.startsWith(text + ' · ') && (!who || x.endsWith(' · ' + who)));
  const want = [
    ['status submitted → reviewing (Decision submitted)', 'OcuEd Admin'], ['status submitted → reviewing (Decision clarify)', 'OcuEd Admin'],
    ['status accepted → in progress (Decision accepted)', 'OcuEd Admin'], ['status in progress → completed (Decision accepted)', 'OcuEd Admin'],
    ['status quoted → rejected (Decision reject)', 'OcuEd Admin'], ['new request: Decision reject'], ['new request: Decision submitted']
  ];
  const missing = want.filter(([t, w]) => !has(t, w)).map(([t]) => t);
  check(missing.length === 0, 'audit trail shows each decision and new request in plain words', 'missing: ' + missing.join(' | ') + ' — shown: ' + shown.slice(0, 12).join(' | '));
  check(!shown.some(x => /^(insert|update)\b/.test(x)), 'audit trail never falls back to a bare "insert"/"update"', shown.filter(x => /^(insert|update)\b/.test(x)).join(' | '));
  check(page.errors.length === 0 && page.dialogs.length === 6, 'decisions: no JavaScript errors; one confirmation or prompt per decision (reject asks twice)',
    page.errors.join(' | ') + ' dialogs ' + page.dialogs.length);
  await page.context().close();

  // The student sees the clarification and the rejection reason in their own request thread (student RLS).
  const msgs = await rest('GET', '/thesis_messages?select=body&sender_role=eq.admin', { user: st });
  const bodies = Array.isArray(msgs.json) ? msgs.json.map(m => m.body) : [];
  check(bodies.includes('Clarification needed: Please upload the approved protocol.') && bodies.includes('Request rejected: Outside the scope of our services.'),
    'student can read the clarification and rejection messages for own requests', msgs.text);
  // A student cannot use the same decisions (guard trigger and RLS unchanged).
  const forged = await rest('PATCH', `/thesis_requests?thesis_topic=eq.${encodeURIComponent(T.review)}`, { user: st, body: { status: 'completed' } });
  check(status(T.review) === 'reviewing', 'forged: student cannot apply a decision to own request', forged.status + ' ' + forged.text);
  const fakeMsg = await rest('POST', '/thesis_messages', { user: st, body: { request_id: sql(`select id from public.thesis_requests where thesis_topic = ${lit(T.review)}`), sender_role: 'admin', sender_id: admin.id, kind: 'message', body: 'Request rejected: fake' } });
  check(fakeMsg.status >= 400 && sql(`select count(*) from public.thesis_messages where body = 'Request rejected: fake'`) === '0', 'forged: student cannot post a message as the OcuEd team', fakeMsg.status);
}

// Redesigned layout in a real browser: student top tabs and account menu, admin sidebar and Command Centre
// tabs, and the tabbed Thesis Production workspace (real project, real version, real database).
// Wait for a status line to show a message; on timeout, fail with the text it does show.
async function waitStatus(page, id, re) {
  try { await page.waitForFunction(([i, src]) => new RegExp(src).test(document.getElementById(i)?.textContent || ''), [id, re.source], { timeout: 15000 }); }
  catch (e) { throw new Error(`#${id} never matched ${re}: "${await page.evaluate(i => document.getElementById(i)?.textContent || '(missing)', id)}" url=${page.url()} active=${await page.evaluate(() => document.querySelector('.page.active')?.id).catch(() => '?')} errors=${page.errors.concat(page.consoleErrors || []).join(' | ')} notices=${await page.evaluate(() => [...document.querySelectorAll('.page.active .status-msg, .page.active .notice')].filter(n => n.textContent.trim()).map(n => (n.id || n.className) + ': ' + n.textContent.trim().slice(0, 160)).join(' || ')).catch(() => '?')}`); }
}
async function layoutChecks(studentEmail) {
  const vis = (page, sel) => page.locator(sel).first().isVisible();
  {
    const page = await newPage('new');
    await login(page, studentEmail, PW);
    check(await vis(page, '#studentNav') && !(await vis(page, '#sidebar')) && !(await vis(page, '#authOverlay')), 'layout: student sees the top tabs, no sidebar, sign-in dialog closed');
    await nav(page, 'updates');
    check(await page.evaluate(() => document.querySelector('#studentNav a[data-page=submit]').classList.contains('active') && document.querySelector('#updates .subtabs a[data-page=updates]').classList.contains('active')),
      'layout: Thesis tab and Thesis Update sub-tab highlighted');
    await page.click('#userMenuBtn');
    check(await vis(page, '#topUser') && (await page.textContent('#topUser')).includes(studentEmail) && await vis(page, '#appLogout') && await vis(page, '#userDrop a[data-page=telegram]'),
      'layout: account menu shows the email, Telegram, Contact Us and Logout');
    await page.keyboard.press('Escape');
    check(!(await vis(page, '#userDrop')), 'layout: Escape closes the account menu');
    await page.setViewportSize({ width: 390, height: 844 });
    await nav(page, 'home');
    await page.waitForTimeout(200);
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth > innerWidth, h: document.documentElement.scrollHeight, vh: innerHeight }));
    check(!m.over && m.h <= m.vh, 'layout: student home on a phone fits one screen without sideways scrolling', JSON.stringify(m));
    check(page.errors.length === 0 && page.csp.length === 0, 'layout: student pages without JavaScript errors', page.errors.concat(page.csp).join(' | '));
    await page.context().close();
  }
  {
    const page = await newPage('new');
    await login(page, 'admin@ocued.test', PW, { admin: true });
    check(await vis(page, '#sidebar') && !(await vis(page, '#studentNav')) && await page.evaluate(() => document.getElementById('admin').dataset.tab === 'overview'),
      'layout: admin sees the navy sidebar and the Command Centre overview');
    await page.waitForFunction(() => document.querySelectorAll('#adminRecentRequests tr').length > 0 && document.getElementById('adminInProgressCount').textContent !== '—', null, { timeout: 15000 });
    const counts = await page.evaluate(() => ['adminRequestCount', 'adminInProgressCount', 'adminCompletedCount'].map(id => document.getElementById(id).textContent).join('/'));
    const want = sql(`select count(*) || '/' || count(*) filter (where status = 'in_progress') || '/' || count(*) filter (where status = 'completed') from public.thesis_requests`);
    check(counts === want, 'layout: overview counts (total / in progress / completed) match the database', counts + ' vs ' + want);
    const recent = await page.$$eval('#adminRecentRequests tr', r => r.length);
    check(recent === Math.min(5, Number(want.split('/')[0])), 'layout: overview lists the five most recent requests', recent);
    await page.evaluate(() => document.querySelector('#adminNav a[data-page="admin"][data-admin-tab="requests"]').click());
    check(await vis(page, '#adminRequestsList article.admin-request') && !(await vis(page, '#adminRecentRequests')), 'layout: Requests tab shows the request cards, hides the overview');

    // Manual Thesis Production: real browser + real Postgres after migrations 021/022.
    if (PHASE === 'after') {
    await nav(page, 'admin-manual-thesis');
    // The workspace opens on its dashboard by design; switch to Projects before using its form.
    await page.click('#admin-manual-thesis [data-manual-thesis-tab="projects"]');
    await page.waitForFunction(() => {
      const panel = document.getElementById('manualThesisProjectsPanel');
      return panel && !panel.hidden && !!document.getElementById('manualThesisTitle')?.getClientRects().length;
    }, null, { timeout: 10000 });
    await page.fill('#manualThesisTitle', 'Manual editor integration test');
    await page.check('#manualThesisPrivacyAck');
    await page.click('#manualThesisProjectForm button[type=submit]');
    await waitStatus(page, 'manualThesisNotice', /Manual thesis project created/);
    const manualProject = sql(`select id from public.manual_thesis_projects where title = 'Manual editor integration test'`);
    check(!!manualProject, 'manual thesis: project created and persisted in the dedicated project table');
    await page.click('#manualThesisOpenEditor');
    // Thesis Studio (owner request, 18 Dec): opening a new thesis sets up its chapter tabs by itself (RGUHS pattern).
    await page.waitForFunction(() => typeof manualThesisEditorState !== 'undefined' && manualThesisEditorState.chapters.length >= 13, null, { timeout: 15000 });
    check(sql(`select count(*) from public.manual_thesis_chapters where project_id = ${lit(manualProject)}`) === '13'
      && sql(`select count(*) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)}`) === '0',
      'thesis studio: a new thesis opens with its 13 chapter tabs set up, and no false revisions');
    // The checks below test adding chapters one by one, so start them from an empty outline.
    sql(`delete from public.manual_thesis_chapters where project_id = ${lit(manualProject)}`);
    await page.evaluate(() => manualThesisLoadChapters());
    await page.waitForFunction(() => manualThesisEditorState.chapters.length === 0, null, { timeout: 10000 });
    await page.selectOption('#manualThesisNewChapter', 'Introduction');
    await page.click('#manualThesisAddChapter');
    await waitStatus(page, 'manualThesisNotice', /Chapter created/);
    check(sql(`select version_no from public.manual_thesis_chapters where project_id = ${lit(manualProject)}`) === '0',
      'manual thesis: empty chapter placeholder starts at version 0');
    check(sql(`select count(*) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)}`) === '0',
      'manual thesis: empty chapter placeholder does not create a false content revision');
    await page.fill('#manualThesisChapterTitle', 'Introduction');
    await page.locator('#manualThesisChapterBody').fill('This is the first saved chapter paragraph.');
    await page.fill('#manualThesisChangeNote', 'Initial browser integration test');
    await page.evaluate(() => { document.getElementById('manualThesisNotice').textContent = ''; });   // so the wait below is for this save
    await page.click('#manualThesisSaveChapter');
    await waitStatus(page, 'manualThesisNotice', /Chapter saved/);
    check(sql(`select version_no || '|' || title || '|' || content_html from public.manual_thesis_chapters where project_id = ${lit(manualProject)}`) === '1|Introduction|This is the first saved chapter paragraph.',
      'manual thesis: chapter content saved with version 1 in PostgreSQL',
      sql(`select version_no || '|' || title || '|' || content_html from public.manual_thesis_chapters where project_id = ${lit(manualProject)}`));
    check(sql(`select count(*) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)} and v.version_no=1`) === '1',
      'manual thesis: first content save creates exactly one immutable revision');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const manualMobile = await page.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
      editorVisible: !!document.getElementById('manualThesisChapterEditor')?.getClientRects().length,
      toolbarOverflow: (document.querySelector('.manual-thesis-toolbar')?.scrollWidth || 0) > (document.querySelector('.manual-thesis-toolbar')?.clientWidth || 0)
    }));
    check(!manualMobile.horizontalOverflow && manualMobile.editorVisible && !manualMobile.toolbarOverflow,
      'manual thesis editor: 390px mobile viewport has no horizontal or toolbar overflow', JSON.stringify(manualMobile));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('#manualThesisChapterBody').fill('This is the revised chapter paragraph.');
    await page.fill('#manualThesisChangeNote', 'Second revision');
    await page.evaluate(() => { document.getElementById('manualThesisNotice').textContent = ''; });   // so the wait below is for this save
    await page.click('#manualThesisSaveChapter');
    await waitStatus(page, 'manualThesisNotice', /Chapter saved/);
    check(sql(`select string_agg(v.version_no::text, ',' order by v.version_no) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)}`) === '1,2',
      'manual thesis: each save appends a new immutable revision');
    check(sql(`select v.content_html from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)} and v.version_no=1`) === 'This is the first saved chapter paragraph.',
      'manual thesis: earlier revision remains unchanged after a later save');
    await page.locator('.manual-thesis-history summary').click();
    await page.locator('[data-manual-thesis-restore]:visible').last().click();
    await waitStatus(page, 'manualThesisNotice', /Historical revision loaded/);
    check((await page.locator('#manualThesisChapterBody').innerText()).trim() === 'This is the first saved chapter paragraph.',
      'manual thesis: historical revision restoration loads the selected content');
    await page.evaluate(() => { document.getElementById('manualThesisNotice').textContent = ''; });   // so the wait below is for this save
    await page.click('#manualThesisSaveChapter');
    await waitStatus(page, 'manualThesisNotice', /Chapter saved/);
    check(sql(`select version_no || '|' || content_html from public.manual_thesis_chapters where project_id=${lit(manualProject)}`) === '3|This is the first saved chapter paragraph.',
      'manual thesis: saving a restored revision creates a new current version');
    check(sql(`select v.content_html from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)} and v.version_no=2`) === 'This is the revised chapter paragraph.',
      'manual thesis: restoring an older revision never overwrites the later revision');
    await page.selectOption('#manualThesisNewChapter', 'Discussion');
    await page.click('#manualThesisAddChapter');
    await waitStatus(page, 'manualThesisNotice', /Chapter created/);
    const revisionCountBeforeMove = sql(`select count(*) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)}`);
    await page.click('#manualThesisMoveChapterUp');
    await waitStatus(page, 'manualThesisNotice', /Chapter order updated/);
    check(sql(`select title from public.manual_thesis_chapters where project_id=${lit(manualProject)} order by sort_order,created_at,id limit 1`) === 'Discussion',
      'manual thesis: chapter reorder updates the outline position');
    check(sql(`select count(*) from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id=v.chapter_id where c.project_id=${lit(manualProject)}`) === revisionCountBeforeMove,
      'manual thesis: reordering chapters does not create content revisions');
    await page.click('#admin-manual-thesis [data-manual-thesis-tab="fot"]');
    await page.waitForFunction(() => { const panel=document.getElementById('manualThesisFotPanel'); return panel && !panel.hidden && !!panel.getClientRects().length; }, null, { timeout: 5000 });
    await page.click('#manualThesisAssembleFot');
    await waitStatus(page, 'manualThesisFotStatus', /FOT assembled from saved chapter versions/);
    check(await page.locator('#manualThesisFotDocument').innerText().then(t => t.includes('INTRODUCTION') && t.includes('DISCUSSION')),
      'manual thesis FOT: assembles saved chapters in the current reordered outline');
    check(await page.locator('#manualThesisFotDocument').innerText().then(t => t.includes('TABLE OF CONTENTS') && t.includes('LIST OF FIGURES') && t.includes('LIST OF TABLES')),
      'manual thesis FOT: generates contents and figure/table lists');
    check(!(await page.locator('#manualThesisPrintFot').isDisabled()),
      'manual thesis FOT: enables print / Save PDF only after successful assembly');
    const student = users[studentEmail];
    const studentRead = await rest('GET', '/manual_thesis_projects?select=id', { user: student });
    check(studentRead.status === 200 && Array.isArray(studentRead.json) && studentRead.json.length === 0,
      'manual thesis: authenticated student cannot read administrator projects through PostgREST', studentRead.status + ' ' + studentRead.text);
    const anonymousRead = await rest('GET', '/manual_thesis_projects?select=id');
    check(anonymousRead.status >= 400,
      'manual thesis: anonymous access to administrator projects is denied', anonymousRead.status + ' ' + anonymousRead.text);
    check(page.errors.length === 0, 'manual thesis: project and chapter workflow has no browser JavaScript errors', page.errors.join(' | '));
    }

    await nav(page, 'admin-production');
    const reqId = sql(`select id from public.thesis_requests where thesis_topic = 'Decision accepted'`);
    await page.waitForFunction(id => !!document.querySelector(`#prodStartRequest option[value="${id}"]`), reqId, { timeout: 15000 });
    await page.selectOption('#prodStartRequest', reqId);
    await page.click('#prodStartForm button');
    await page.waitForSelector('#prodManualForm', { state: 'visible', timeout: 15000 });
    check(sql('select count(*) from public.production_projects') === '1', 'production: project started from the Thesis Projects tab');
    // Visible parts: start form, brief, AI form, manual editor, references, review | review forms shown
    const parts = () => page.evaluate(() => [document.getElementById('prodStartForm'), document.getElementById('prodBriefForm'), document.getElementById('prodAiForm'),
      document.getElementById('prodManualForm'), document.querySelector('[data-mode-panel=refs]'), document.querySelector('[data-mode-panel=review]')]
      .map(el => (el && el.getClientRects().length ? 1 : 0)).join(''));
    const tab = async t => { await page.click(`#admin-production .tabbar a[data-prod-tab=${t}]`); await page.waitForTimeout(150); return parts(); };
    check(await parts() === '000100', 'production workspace: with a project open, the list collapses and only the Manual editor shows', await parts());
    check(await tab('ai') === '011000', 'production workspace: AI Production shows the brief and AI form only', await parts());
    check(await tab('manual') === '000100', 'production workspace: Manual Production shows the manual editor only', await parts());
    const stepper = await page.evaluate(() => { const r = document.querySelector('.prod-stepper').getBoundingClientRect(); return { n: document.querySelectorAll('.prod-step').length, h: Math.round(r.height) }; });
    check(stepper.n === 8 && stepper.h < 90, 'production workspace: eight stages in one compact row', JSON.stringify(stepper));
    // Rename the project (a misspelt title): only the title changes; stages and the student's request are kept.
    const before = sql(`select string_agg(id::text || stage_key || status, ',' order by position) from public.production_stages`) + '|' + sql(`select thesis_topic from public.thesis_requests where id = ${lit(reqId)}`);
    await page.click('#prodTitleShow [data-prod-rename]');
    await page.fill('#prodRenameTitle', 'Comparison of NCT and GAT in relation to CCT');
    await page.click('#prodRenameForm button[type=submit]');
    await waitStatus(page, 'prodNotice', /Project renamed/);
    check(sql('select title from public.production_projects') === 'Comparison of NCT and GAT in relation to CCT'
      && sql(`select string_agg(id::text || stage_key || status, ',' order by position) from public.production_stages`) + '|' + sql(`select thesis_topic from public.thesis_requests where id = ${lit(reqId)}`) === before
      && /Comparison of NCT and GAT/.test(await page.textContent('#prodTitleShow')),
      'production: project renamed in place (real database); stages and the student\'s request topic unchanged');
    // Write on Methodology (stage 4): it maps to the manuscript's Methods section used further below.
    await page.click(`.prod-step[data-prod-stage="${sql(`select id from public.production_stages where stage_key = 'methodology'`)}"]`);
    await page.waitForFunction(() => document.querySelector('.prod-step.active')?.textContent.includes('Methods'), null, { timeout: 15000 });
    await page.click('#prodStagePanel [data-prod-mode=manual]');
    await page.fill('#prodManualContent', 'Protocol draft written by hand for the layout test.');
    await page.click('#prodManualForm button[type=submit]');
    await waitStatus(page, 'prodStageStatus', /New manual version saved/);
    check(sql('select count(*) from public.production_versions') === '1', 'production: manual version saved from the Manual Production tab');
    await page.click('[data-prod-submit-review]');
    await waitStatus(page, 'prodStageStatus', /Sent for review/);
    check(await tab('review') === '000001', 'production workspace: Review & Approval shows the review panel only', await parts());
    check(await page.locator('[data-mode-panel=review] >> text=Pending review').isVisible() && await page.locator('[data-prod-decision=approved]').isVisible() && await page.locator('[data-prod-decision=changes_requested]').isVisible(),
      'review: pending-review label with clear Approve and Request revision buttons');
    await page.click('[data-prod-close]');
    check(await page.locator('#prodReviewQueue [data-prod-review-open]').count() === 1, 'review: the pending-review queue lists the stage (real database)');
    await page.click('#prodReviewQueue [data-prod-review-open]');
    await page.waitForSelector('[data-prod-decision=approved]', { state: 'visible', timeout: 15000 });
    await page.check('.prod-review-form input[name=attest]');
    await page.fill('#prodReviewNotes', 'Checked against the protocol.');
    await page.click('[data-prod-decision=approved]');
    await waitStatus(page, 'prodStageStatus', /Version approved/);
    check(sql(`select status from public.production_stages where stage_key = 'methodology'`) === 'approved' && sql('select count(*) from public.production_reviews where attested') === '1',
      'review: approval recorded by prod_review_version with attestation (real database)');

    // References: adding is separate from verifying; only verified ones count.
    await page.click('#prodStagePanel [data-prod-mode=refs]');
    await page.click('.ref-add summary');
    await page.fill('#prodRefCitation', 'Smith J. Trabeculectomy outcomes in glaucoma. Ophthalmology. 2020;127:1-9.');
    await page.fill('#prodRefDoi', '10.1016/j.ophtha.2020.01.001');
    await page.click('#prodRefForm button[type=submit]');
    await waitStatus(page, 'prodRefStatus', /added as unverified/);
    check(sql(`select verification_status from public.production_references`) === 'unverified', 'references: a new citation is stored unverified');
    await page.click('[data-ref-verify-open]');
    await page.selectOption('.verify-form select[name=method]', 'pubmed');
    await page.fill('.verify-form input[name=notes]', 'PubMed record matches');
    await page.check('.verify-form input[name=confirm]');
    await page.click('.verify-form [data-verify-action=verified]');
    await waitStatus(page, 'prodRefStatus', /Reference verified/);
    check(sql(`select verification_status || '|' || verification_notes from public.production_references`) === 'verified|PubMed record: PubMed record matches',
      'references: verified only through the separate verification step, with the method recorded');

    // Knowledge Base page (the reported navigation bug) against the real database.
    await nav(page, 'admin-knowledge');
    check(await page.evaluate(() => document.querySelector('.page.active').id === 'admin-knowledge' && !document.getElementById('admin-production').getClientRects().length
      && document.querySelector('#sidebar nav a.active')?.textContent.trim() === 'Knowledge base'), 'knowledge base: sidebar opens its own page and highlights it; Thesis Production hidden');
    await page.waitForFunction(() => /Trabeculectomy outcomes/.test(document.getElementById('kbResults').textContent), null, { timeout: 15000 });
    check(true, 'knowledge base: the verified project reference is searchable');
    await page.click('#admin-knowledge .tabbar [data-kb-tab=add]');
    await page.fill('#kbTitle', 'Target IOP in primary open-angle glaucoma');
    await page.selectOption('#kbEntrySub', 'glaucoma');
    await page.fill('#kbBody', 'Lowering IOP slows visual field progression.');
    await page.fill('#kbCitation', 'Example A, et al. Glaucoma trial. Ophthalmology. 2002.');
    const kbSaveGeometry = await page.evaluate(() => { const button=document.querySelector('#kbSave'), sidebar=document.querySelector('#sidebar'), rect=button.getBoundingClientRect(), side=sidebar.getBoundingClientRect(), hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2); return {buttonLeft:rect.left,sidebarRight:side.right,hit:hit?.id||hit?.tagName}; });
    check(kbSaveGeometry.buttonLeft >= kbSaveGeometry.sidebarRight && kbSaveGeometry.hit === 'kbSave', 'knowledge base: Save button is clear of the fixed sidebar after scroll', JSON.stringify(kbSaveGeometry));
    await page.click('#kbSave');
    await waitStatus(page, 'kbEntryStatus', /saved as unverified/);
    check(sql(`select verification_status from public.production_knowledge`) === 'unverified', 'knowledge base: entry stored unverified (migration 005)');
    await page.click('#admin-knowledge .tabbar [data-kb-tab=verify]');
    await page.click('#kbQueue .kb-item[data-kind=entry] [data-ref-verify-open]');
    await page.selectOption('#kbQueue .verify-form select[name=method]', 'pubmed');
    await page.fill('#kbQueue .verify-form input[name=notes]', 'Abstract checked');
    await page.check('#kbQueue .verify-form input[name=confirm]');
    await page.click('#kbQueue .verify-form [data-verify-action=verified]');
    await waitStatus(page, 'kbVerifyStatus', /Marked verified/);
    check(sql(`select verification_status || '|' || verification_method from public.production_knowledge`) === 'verified|pubmed', 'knowledge base: entry verified through prod_kb_verify (real database)');
    await page.click('#admin-knowledge .tabbar [data-kb-tab=search]');
    await page.fill('#kbQuery', 'target iop');
    check(await page.locator('#kbResults .kb-item', { hasText: 'Target IOP in primary open-angle glaucoma' }).count() === 1, 'knowledge base: search finds the verified entry');

    // Publication Studio against the real database (server-side checks and status changes).
    await nav(page, 'admin-publication');
    const pj = sql('select id from public.production_projects');
    await page.waitForFunction(id => !!document.querySelector(`#pubProject option[value="${id}"]`), pj, { timeout: 15000 });
    await page.selectOption('#pubProject', pj);
    await page.waitForSelector('#pubWorkspace', { state: 'visible', timeout: 15000 });
    await page.click('#pubBuild');
    await page.waitForFunction(() => /Protocol draft written by hand/.test(document.getElementById('pubManuscript').value), null, { timeout: 15000 })
      .catch(async () => { throw new Error('manuscript not built: ' + JSON.stringify(await page.evaluate(() => ({ m: document.getElementById('pubManuscript').value.slice(0, 400), info: document.getElementById('pubBuildInfo').textContent, st: document.getElementById('pubStatus').textContent })))); });
    check(true, 'publication: manuscript built from the approved stage version');
    await page.click('#admin-publication .pub-steps [data-pub-step=journal]');
    await page.fill('#pubJournal', 'Journal of Glaucoma');
    await page.fill('#pubGuidelineUrl', 'https://journals.example.org/jog/authors');
    await page.check('#pubReqConfirm');
    await page.click('#pubSave');
    await waitStatus(page, 'pubStatus', /Package saved/);
    check(sql(`select status || '|' || (validation->>'has_blocking') from public.production_publications`) === 'draft|true', 'publication: saved as draft; the server flags the [data needed] markers');
    check(sql(`select (requirements->>'confirmed') || '|' || (requirements->>'instructions_url') || '|' || (validation->>'requirements_confirmed') from public.production_publications`) === 'true|https://journals.example.org/jog/authors|true',
      'publication: the administrator\'s confirmation of the journal requirements is saved and accepted by the server (migration 006)');
    await page.click('#admin-publication .pub-steps [data-pub-step=submission]');
    await page.click('#pubLetterDraft');
    await page.click('#admin-publication .pub-steps [data-pub-step=approval]');
    await page.click('#pubApprovalActions [data-pub-status=ready_for_approval]');
    await waitStatus(page, 'pubStatus', /Sent for approval/);
    await page.evaluate(() => document.querySelectorAll('[data-pub-check]').forEach(c => { c.checked = true; }));
    await page.check('#pubAttest'); await page.fill('#pubApprovalNotes', 'Read the whole package');
    await page.click('#pubApprovalActions [data-pub-status=approved]');
    await waitStatus(page, 'pubStatus', /Resolve placeholders/);
    check(sql('select status from public.production_publications') === 'ready_for_approval', 'publication: the SERVER refuses approval while placeholders remain');
    await page.click('#admin-publication .pub-steps [data-pub-step=manuscript]');
    await page.fill('#pubManuscript', 'Abstract\nPurpose: a\nMethods: b\nResults: c\nConclusions: d\n\nIntroduction\nText.\n\nResults\nIOP fell (doi:10.1016/j.ophtha.2020.01.001) [1].\n\nReferences\n1. Smith J. Trabeculectomy outcomes in glaucoma. Ophthalmology. 2020;127:1-9.');
    await page.click('#admin-publication .pub-steps [data-pub-step=submission]');
    await page.fill('#pubLetter', 'Dear Editor, please consider our manuscript.');
    await page.click('#pubSave');
    await waitStatus(page, 'pubStatus', /approval again|Package saved/);
    check(sql(`select status || '|' || (validation->>'placeholders') || '|' || jsonb_array_length(validation->'unverified_dois') || '|' || jsonb_array_length(validation->'unmatched_references') || '|' || (validation->>'reference_list') || '|' || (validation->'unapproved_stages' ? 'results') from public.production_publications`) === 'draft|0|0|0|true|true',
      'publication: editing returned it to draft; clean text whose reference list matches the verified reference passes; unapproved stages are still flagged (migration 006)',
      sql(`select validation::text from public.production_publications`));
    await page.click('#admin-publication .pub-steps [data-pub-step=approval]');
    await page.click('#pubApprovalActions [data-pub-status=ready_for_approval]');
    await waitStatus(page, 'pubStatus', /Sent for approval/);
    await page.evaluate(() => document.querySelectorAll('[data-pub-check]').forEach(c => { c.checked = true; }));
    await page.check('#pubAttest'); await page.fill('#pubApprovalNotes', 'Read the whole package and checked the reference');
    await page.click('#pubApprovalActions [data-pub-status=approved]');
    await waitStatus(page, 'pubStatus', /Approval refused: .*thesis stages not approved/);
    check(sql('select status from public.production_publications') === 'ready_for_approval' && sql(`select count(*) from public.production_publications where checklist = '{}'::jsonb`) === '0',
      'publication: the SERVER refuses approval while thesis stages are unapproved (migration 006); the ticked checklist was saved first');
    // Approve the other five stages an original article is built from (disposable data, as the database owner).
    const five = `stage_key in ('question_objectives','literature_review','sample_size_statistics','results','discussion_conclusion')`;
    sql(`insert into public.production_versions(stage_id, content, source) select id, 'Clean test text.', 'manual' from public.production_stages where ${five}`);
    sql(`update public.production_stages st set status = 'approved', approved_at = now(), approved_version_id = (select v.id from public.production_versions v where v.stage_id = st.id order by v.created_at desc limit 1) where ${five}`);
    check(sql(`select count(*) from public.production_stages where status = 'approved'`) === '6', 'publication setup: the six original-article stages are approved');
    await page.click('#pubApprovalActions [data-pub-status=approved]');
    await waitStatus(page, 'pubStatus', /Package approved/);
    check(sql(`select status || '|' || (approved_at is not null) from public.production_publications`) === 'approved|true', 'publication: human approval recorded by prod_pub_set_status (real database)');
    await page.fill('#pubApprovalNotes', 'Submitted on the journal portal, ID JG-1');
    await page.click('#pubApprovalActions [data-pub-status=submitted]');
    await waitStatus(page, 'pubStatus', /frozen/);
    check(sql('select status from public.production_publications') === 'submitted' && await page.locator('#pubManuscript').isDisabled(), 'publication: recorded as submitted by a person, then frozen');

    // Student Messages: internal note vs student-visible update (checked from the student side below).
    await nav(page, 'admin-thesis');
    const rq = sql(`select id from public.thesis_requests where thesis_topic = 'Decision accepted'`);
    await page.waitForFunction(id => !!document.querySelector(`#atRequest option[value="${id}"]`), rq, { timeout: 15000 });
    await page.selectOption('#atRequest', rq);
    await page.waitForSelector('#atWorkspace', { state: 'visible', timeout: 15000 });
    await page.click('#atWorkspace .seg [data-at-tab=internal]');
    await page.fill('#atUpdateForm input[name=title]', 'INTERNAL layout note');
    await page.click('#atUpdateSubmit');
    await waitStatus(page, 'atUpdateStatus', /Internal note saved/);
    await page.click('#atWorkspace .seg [data-at-tab=visible]');
    await page.fill('#atUpdateForm input[name=title]', 'Visible layout update');
    await page.click('#atUpdateSubmit');
    await waitStatus(page, 'atUpdateStatus', /published to the student/);
    check(sql(`select string_agg(title || ':' || visible_to_student, ',' order by title) from public.thesis_updates where title like '%layout%'`) === 'INTERNAL layout note:false,Visible layout update:true',
      'messages: internal note and student-visible update stored with the right visibility');

    await page.click('#admin-production .tabbar a[data-prod-tab=dashboard]').catch(() => {});
    await nav(page, 'admin-production');
    await page.click('#admin-production .tabbar a[data-prod-tab=dashboard]');
    await page.waitForTimeout(150);
    const dash = await page.evaluate(() => ({ active: document.getElementById('prodStatActive').textContent, rows: document.querySelectorAll('#prodDashList tr').length,
      ws: document.getElementById('prodWorkspace').getClientRects().length }));
    check(dash.active === '1' && dash.rows === 1 && dash.ws === 0, 'production tabs: dashboard shows 1 active project and hides the workspace', JSON.stringify(dash));
    // Phone: sidebar close control and discoverable page tabs.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#menuToggle');
    check(await page.locator('#sidebarClose').isVisible(), 'mobile: the open sidebar has a visible Close control');
    await page.click('#sidebarClose');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => !document.getElementById('sidebar').classList.contains('open') && document.getElementById('sidebar').getBoundingClientRect().right <= 0), 'mobile: Close hides the sidebar');
    const rail = await page.evaluate(() => { const t = document.querySelector('#admin-production .tabbar'); return { scrolls: t.scrollWidth > t.clientWidth, hint: t.classList.contains('more-right') || t.classList.contains('more-left'), over: document.documentElement.scrollWidth > innerWidth }; });
    check(rail.scrolls && rail.hint && !rail.over, 'mobile: page tabs scroll sideways with an edge hint, and the page itself does not', JSON.stringify(rail));
    await page.setViewportSize({ width: 1280, height: 900 });
    check(page.errors.length === 0 && page.csp.length === 0, 'layout: admin pages without JavaScript errors', page.errors.concat(page.csp).join(' | '));
    await page.context().close();
  }  {
    const page = await newPage('new');
    await login(page, studentEmail, PW);
    await nav(page, 'updates');
    await page.waitForFunction(() => /Visible layout update/.test(document.getElementById('myRequests').textContent), null, { timeout: 15000 }).catch(() => {});
    const t = await page.textContent('#myRequests');
    check(/Visible layout update/.test(t) && !/INTERNAL layout note/.test(t), 'messages: the student sees the published update and never the internal note (real RLS)', t.slice(0, 200));
    await nav(page, 'submit');
    check(await page.locator('#submit .thesis-support').isVisible() && !(await page.locator('#home .home-services').count()), 'student: Thesis & research support promo moved into the Thesis tab');
    await page.context().close();
  }
}

// Logos, icons, manifest and the opening intro on the new page.
async function brandChecks(studentEmail) {
  const loaded = (page, sel) => page.evaluate(s => { const i = document.querySelector(s); return !!i && i.complete && i.naturalWidth > 0 ? i.naturalWidth + 'x' + i.naturalHeight : 'not loaded'; }, sel);
  {
    const page = await newPage('new');
    check(await loaded(page, '.lp-logo') === '504x345' && await page.locator('.lp-logo').isVisible(), 'brand: homepage shows the stacked approved logo', await loaded(page, '.lp-logo'));
    const links = await page.evaluate(() => [...document.querySelectorAll('link[rel~=icon],link[rel=apple-touch-icon],link[rel=manifest]')].map(l => l.href));
    // Playwright cannot intercept /favicon.ico requests, so that one file is checked on disk; the rest load in Chromium.
    const status = [];
    for (const href of links) {
      const path = href.replace(SITE, '');
      if (path === '/favicon.ico') { status.push((existsSync(resolve(ROOT, 'favicon.ico')) ? '200' : '404') + ' ' + path + ' (file)'); continue; }
      status.push((await page.evaluate(async h => (await fetch(h)).status, href)) + ' ' + path);
    }
    check(links.length === 4 && status.every(x => x.startsWith('200')), 'brand: favicon, app icon, iPhone icon and manifest links resolve', status.join(', '));
    const man = await page.evaluate(async () => {
      const m = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
      const icons = await Promise.all(m.icons.map(ic => new Promise(res => { const i = new Image(); i.onload = () => res(ic.sizes === i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => res(false); i.src = ic.src; })));
      return { theme: m.theme_color, name: m.short_name, ok: icons.every(Boolean), n: icons.length };
    });
    check(man.theme === '#0B2D4D' && man.name === 'OcuEd' && man.ok && man.n === 3, 'brand: manifest valid, navy theme, every icon loads at its stated size', JSON.stringify(man));
    const icoBuf = readFileSync(resolve(ROOT, 'favicon.ico'));
    const icoSizes = icoBuf.readUInt16LE(2) === 1 ? Array.from({ length: icoBuf.readUInt16LE(4) }, (_, k) => icoBuf[6 + 16 * k] || 256).join(',') : 'not an icon';
    check(icoSizes === '16,32,48', 'brand: favicon.ico holds 16, 32 and 48 px icons', icoSizes);
    const colours = await page.evaluate(() => { const b = getComputedStyle(document.querySelector('.lp-btn.primary')); const r = getComputedStyle(document.documentElement); return [r.getPropertyValue('--navy'), r.getPropertyValue('--teal'), r.getPropertyValue('--blue'), b.backgroundColor, b.color].join(' '); });
    check(colours === '#0B2D4D #00A79D #08A0E9 rgb(0, 167, 157) rgb(11, 45, 77)', 'brand: approved colours; teal buttons use navy text', colours);
    check(!(await page.evaluate(() => !!document.getElementById('ocuedIntro'))), 'intro: not shown when the browser asks for reduced motion');
    await login(page, studentEmail, PW);
    check(await loaded(page, '.top-brand img') === '506x168' && await page.locator('.top-brand img').isVisible(), 'brand: student header logo (reversed) loads and is shown', await loaded(page, '.top-brand img'));
    check(await loaded(page, '.brand-logo') === '506x168', 'brand: admin sidebar logo (reversed) loads', await loaded(page, '.brand-logo'));
    check(await loaded(page, '.hero-art img') === '261x215' && await page.evaluate(() => !!document.querySelector('.hero-art img').offsetParent),
      'brand: student welcome card shows the OcuEd symbol', await loaded(page, '.hero-art img'));
    await page.reload(); await entered(page); await page.waitForLoadState('load'); await page.waitForTimeout(300);
    check(await page.evaluate(() => scrollY) === 0, 'dashboard opens at the top after a reload (no jump to the #page anchor)', await page.evaluate(() => scrollY));
    check(page.csp.length === 0 && page.errors.length === 0, 'brand: no security-policy blocks or JavaScript errors', page.csp.concat(page.errors).join(' | '));
    await page.context().close();
  }
  {
    const page = await newPage('new', '', { viewport: { width: 390, height: 844 } });
    const m = await page.evaluate(() => {
      const r = document.querySelector('.lp-logo').getBoundingClientRect();
      const btns = ['login', 'register', 'admin'].map(k => document.querySelector(`.lp-hero [data-auth-open="${k}"]`).getBoundingClientRect());
      return { over: document.documentElement.scrollWidth > innerWidth, logo: Math.round(r.width) + 'x' + Math.round(r.height), logoIn: r.left >= 0 && r.right <= innerWidth,
        buttons: btns.every(b => b.height >= 44 && b.bottom <= innerHeight), page: document.documentElement.scrollHeight, vh: innerHeight };
    });
    check(!m.over && m.logoIn && m.buttons && m.page <= m.vh, 'brand: phone width — one screen, no sideways scrolling, full logo, three large buttons above the fold', JSON.stringify(m));
    await page.context().close();
  }
  {
    const page = await newPage('new', '', { motion: 'no-preference', wait: false });
    await page.waitForSelector('#ocuedIntro', { state: 'visible', timeout: 5000 });
    const shown = await page.evaluate(() => document.documentElement.classList.contains('ocued-intro'));
    const t0 = Date.now();
    await page.waitForSelector('#ocuedIntro', { state: 'detached', timeout: 5000 });
    const ms = Date.now() - t0;
    check(shown && ms > 1200 && ms < 2600, 'intro: plays on first entry and ends after about 2 seconds', `visible then removed after ~${ms} ms`);
    check(await page.evaluate(() => !document.documentElement.classList.contains('ocued-intro')), 'intro: page usable afterwards');
    await page.evaluate(() => window.showPage('profile'));
    await page.waitForTimeout(100);
    check(!(await page.evaluate(() => !!document.getElementById('ocuedIntro'))), 'intro: not shown on internal navigation');
    await page.reload();
    await page.waitForTimeout(400);
    check(!(await page.evaluate(() => !!document.getElementById('ocuedIntro') || document.documentElement.classList.contains('ocued-intro'))), 'intro: not replayed on reload in the same browser session');
    await login(page, studentEmail, PW);
    check(page.errors.length === 0 && page.csp.length === 0, 'intro: login works after the intro, no errors', page.errors.concat(page.csp).join(' | '));
    await page.context().close();
  }
  {
    const page = await newPage('new', '', { motion: 'no-preference', wait: false });
    await page.waitForSelector('#ocuedIntro', { state: 'visible', timeout: 5000 });
    await page.click('#ocuedIntro');
    check(!(await page.evaluate(() => !!document.getElementById('ocuedIntro'))), 'intro: a tap skips it');
    await page.context().close();
  }
}

if (PHASE === 'before') {
  // Administrator, created the way the live site has it: an auth user plus a row in admin_users.
  signUp('admin@ocued.test', PW, { full_name: 'OcuEd Admin' });
  sql(`insert into public.admin_users(user_id) select id from auth.users where email = 'admin@ocued.test'`);

  await oldQuizDemo();
  const a = await studentFlow('old', 'oldbefore');
  const counts = () => ({ students: Number(sql('select count(*) from public.profiles')), requests: Number(sql('select count(*) from public.thesis_requests')) });
  await adminFlow('old', [[a.topic, 'quoted', 6500]], counts());
  // The new page published BEFORE the database deploy: the core student actions must still work.
  const n = await studentFlow('new', 'newbefore');
  await adminFlow('new', [[n.topic, 'quoted', 3000]], counts());
  // Evidence (not counted): what a student can forge on the CURRENT live schema, which the deploy fixes.
  const st = Object.values(users).find(u => u.email === n.email);
  await rest('POST', '/thesis_requests', { user: st, body: { student_id: st.id, service_type: 'x', thesis_topic: 'evidence forged insert', status: 'accepted', quotation: 1 } });
  const ev = sql(`select coalesce(string_agg(status || ':' || coalesce(quotation::text, '-'), ','), 'refused') from public.thesis_requests where thesis_topic = 'evidence forged insert'`);
  console.log(`  INFO [before] live schema today: a student's forged request with status "accepted" and quotation 1 is stored as ${ev}`);
  sql(`delete from public.thesis_requests where thesis_topic = 'evidence forged insert'`);
} else {
  const counts = () => ({ students: Number(sql('select count(*) from public.profiles')), requests: Number(sql('select count(*) from public.thesis_requests')) });
  // Rows created before the deploy are still there, unchanged.
  const pre = sql(`select string_agg(thesis_topic || ':' || status || ':' || coalesce(quotation::text, '-'), ',' order by thesis_topic)
                   from public.thesis_requests where thesis_topic in ('Topic oldbefore', 'Topic newbefore', 'Legacy quoted')`);
  check(pre === 'Legacy quoted:quoted:4500.00,Topic newbefore:quoted:3000.00,Topic oldbefore:quoted:6500.00', 'requests made before the deploy are unchanged', pre);

  // The existing live page keeps working after the deploy (no downtime for it).
  await oldQuizDemo();
  const a = await studentFlow('old', 'oldafter');
  await adminFlow('old', [[a.topic, 'quoted', 7000], ['Legacy odd status', 'reviewing', 0], ['Topic oldbefore', 'accepted', 6500]], counts());

  // The new page after the deploy.
  const n = await studentFlow('new', 'newafter');
  await adminFlow('new', [[n.topic, 'quoted', 9000]], counts());
  {
    const page = await newPage('new');
    await login(page, n.email, PW);
    await nav(page, 'updates');
    await page.waitForSelector('[data-quote-accept]', { timeout: 15000 });
    await page.click('[data-quote-accept]');
    const t = await waitText(page, '#myRequestsStatus', ['Accepting']);
    const row = sql(`select status || '|' || coalesce(quotation_accepted_amount::text, '-') from public.thesis_requests where thesis_topic = ${lit(n.topic)}`);
    check(/Quotation accepted/.test(t) && row === 'accepted|9000.00', 'new page: student accepts the quotation (respond_to_quotation)', t + ' / ' + row);
    check(page.errors.length === 0, 'new page: no JavaScript errors (quotation)', page.errors.join(' | '));
    await page.context().close();
  }
  {
    // Live from midnight today (India) for 24 hours, so the question is open whenever the test runs (migration 034).
    sql(`insert into public.quiz_questions(question, option_a, option_b, option_c, option_d, correct_option, explanation, publish_date, live_time, published)
         values ('Which nerve supplies the superior oblique?', 'III', 'IV', 'VI', 'V', 'B', 'Trochlear nerve.', public.ocued_today(), '00:00', true)`);
    const page = await newPage('new');
    await login(page, n.email, PW);
    await nav(page, 'quiz');
    const form = page.locator('#quizLive form.live-quiz').first();
    await form.waitFor({ timeout: 15000 });
    check(!(await page.content()).includes('Trochlear nerve.'), 'new page: quiz answer and explanation not sent before answering');
    await form.locator('input[value=B]').check();
    await form.locator('button').click();
    await page.locator('#quizLive .quiz-done .status-msg').first().waitFor({ timeout: 15000 });
    const t = await page.locator('#quizLive .quiz-done .status-msg').first().innerText();
    check(/Correct/.test(t), 'new page: student answers the live quiz (ocued_check_quiz_answer)', t);
    // One attempt only: after a reload the question stays answered and locked.
    await page.reload(); await nav(page, 'quiz');
    await page.locator('#quizLive .quiz-done').first().waitFor({ timeout: 15000 });
    check(await page.locator('#quizLive form.live-quiz').count() === 0 && await page.locator('#quizLive input[type=radio]:not([disabled])').count() === 0,
      'new page: after a reload the answered question is locked (single attempt)');
    await page.context().close();
  }

  await newPageAuthFlows(n.email);
  await brandChecks(n.email);
  await adminDecisionChecks(n.email);

  // Forged requests with a real student login, straight to PostgREST (bypassing the website).
  const s = Object.values(users).find(u => u.email === n.email);
  const other = Object.values(users).find(u => u.email === a.email);
  const mine = sql(`select id from public.thesis_requests where thesis_topic = ${lit(a.topic)}`);
  const patchQ = await rest('PATCH', `/thesis_requests?id=eq.${mine}`, { user: other, body: { quotation: 1 } });
  check(sql(`select quotation from public.thesis_requests where id = ${lit(mine)}`) === '7000.00', 'forged: student cannot change own quotation', patchQ.status + ' ' + patchQ.text);
  const patchS = await rest('PATCH', `/thesis_requests?id=eq.${mine}`, { user: other, body: { status: 'completed' } });
  check(sql(`select status from public.thesis_requests where id = ${lit(mine)}`) === 'quoted', 'forged: student cannot change own status', patchS.status + ' ' + patchS.text);
  const ins = await rest('POST', '/thesis_requests', { user: other, body: { student_id: other.id, service_type: 'x', thesis_topic: 'forged insert', status: 'accepted', quotation: 1 } });
  const insRow = sql(`select coalesce(string_agg(status || ':' || coalesce(quotation::text, '-'), ','), 'none') from public.thesis_requests where thesis_topic = 'forged insert'`);
  check(insRow === 'none' || insRow === 'submitted:-', 'forged: student cannot submit a request already accepted or priced', ins.status + ' ' + insRow);
  const insOther = await rest('POST', '/thesis_requests', { user: other, body: { student_id: s.id, service_type: 'x', thesis_topic: 'forged for someone else' } });
  check(insOther.status >= 400 && sql(`select count(*) from public.thesis_requests where thesis_topic = 'forged for someone else'`) === '0', 'forged: student cannot submit a request in another student\'s name', insOther.status);
  const del = await rest('DELETE', `/thesis_requests?id=eq.${mine}`, { user: other });
  check(sql(`select count(*) from public.thesis_requests where id = ${lit(mine)}`) === '1', 'forged: student cannot delete a request', del.status);
  const readOthers = await rest('GET', '/thesis_requests?select=id,student_id', { user: other });
  check(Array.isArray(readOthers.json) && readOthers.json.every(r => r.student_id === other.id), 'forged: student reads only own requests', readOthers.text);
  const readProfiles = await rest('GET', '/profiles?select=id', { user: other });
  check(Array.isArray(readProfiles.json) && readProfiles.json.length === 1 && readProfiles.json[0].id === other.id, 'forged: student reads only own profile', readProfiles.text);
  const otherProf = await rest('PATCH', `/profiles?id=eq.${s.id}`, { user: other, body: { full_name: 'hijacked' }, prefer: 'return=representation' });
  check(sql(`select full_name from public.profiles where id = ${lit(s.id)}`) !== 'hijacked', 'forged: student cannot edit another student\'s profile', otherProf.text);
  await rest('PATCH', `/profiles?id=eq.${other.id}`, { user: other, body: { email: 'admin@ocued.test' } });
  check(sql(`select email from public.profiles where id = ${lit(other.id)}`) === other.email, 'forged: student cannot set a different email on own profile');
  const adm = await rest('POST', '/admin_users', { user: other, body: { user_id: other.id } });
  check(sql(`select count(*) from public.admin_users where user_id = ${lit(other.id)}`) === '0', 'forged: student cannot make themselves an administrator', adm.status);
  const isAdm = await rest('POST', '/rpc/is_ocued_admin', { user: other, body: {} });
  check(isAdm.json === false, 'forged: is_ocued_admin() is false for a student', isAdm.text);
  const proj = await rest('POST', '/rpc/prod_create_project', { user: other, body: { p_request_id: mine } });
  check(proj.status >= 400 && sql('select count(*) from public.production_projects where request_id is not null') === '0', 'forged: student cannot start Thesis Production', proj.status + ' ' + proj.text);
  const prodRead = await rest('GET', '/production_versions?select=id', { user: other });
  check(Array.isArray(prodRead.json) ? prodRead.json.length === 0 : prodRead.status >= 400, 'forged: student reads no production drafts', prodRead.text);
  const anonQuiz = await rest('GET', '/quiz_questions?select=correct_option');
  check(anonQuiz.status >= 400, 'forged: visitor cannot read quiz answer keys', anonQuiz.status);
  const anonProf = await rest('GET', '/profiles?select=email');
  check(anonProf.status >= 400 || (Array.isArray(anonProf.json) && anonProf.json.length === 0), 'forged: visitor reads no profiles', anonProf.text);
  const acceptOther = await rest('POST', '/rpc/respond_to_quotation', { user: s, body: { p_request_id: mine, p_accept: true, p_note: null, p_expected_quotation: 7000 } });
  check(acceptOther.status >= 400 && sql(`select status from public.thesis_requests where id = ${lit(mine)}`) === 'quoted', 'forged: student cannot accept another student\'s quotation', acceptOther.status);

  await layoutChecks(n.email);
  if (PHASE === 'after') await adminPublicationChecks(n.email);
}

const errors = restLog.filter(r => r.status >= 500);
check(errors.length === 0, 'no server errors from PostgREST during the page flows', JSON.stringify(errors));
await browser.close();
console.log(`RESULT browser (${PHASE} deploy, Chromium + PostgREST 12.2.3 + real PostgreSQL): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
