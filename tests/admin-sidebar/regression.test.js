// Regression tests for the OcuEd admin sidebar draft.
// Runs the page in jsdom with a FAKE Supabase client: no network, no real database.
// Usage: node regression.test.js <html-file> <draft|baseline>
const fs = require('fs');
const { JSDOM } = require('jsdom');

const [file, mode] = process.argv.slice(2);
const isDraft = mode === 'draft';
const SRC = fs.readFileSync(file, 'utf8');
// The Supabase CDN <script> (pinned version + SRI) is replaced by the fake client.
const CDN = (SRC.match(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/) || [])[0];
if (!CDN) throw new Error('Supabase CDN tag not found');

const SEVEN = [
  ['admin', 'Admin Common Interface'],
  ['admin-quiz', 'Add Daily Quiz'],
  ['admin-digest', 'Daily Digest'],
  ['admin-thesis', 'Update Thesis'],
  ['admin-production', 'Thesis Production — AI / Manual'],
  ['admin-payments', 'Payments'],
  ['admin-conferences', 'Update Conferences'],
];
// The nine student sidebar links, in their original order (Option B keeps them for students).
const STUDENT_NAV = ['profile', 'submit', 'updates', 'conferences', 'dailyblog', 'journals', 'quiz', 'telegram', 'contact'];
const STUDENT_PAGES = ['home', 'profile', 'submit', 'updates', 'conferences', 'dailyblog', 'journals', 'quiz', 'telegram', 'contact'];
const ADMIN_IDS = isDraft ? SEVEN.map(x => x[0]) : ['admin'];

// ---- fake Supabase ----
function mockScript(role) {
  return `<script>
window.__calls = [];
window.__db = {
  profiles: [
    {id:'s1', full_name:'Asha Rao', email:'asha@example.test', mobile:'900', college:'GMC', course:'MS'},
    {id:'s2', full_name:'Ravi <b>K</b>', email:'ravi@example.test', mobile:'901', college:'AIIMS', course:'DNB'}
  ],
  thesis_requests: [
    {id:'r1', student_id:'s1', service_type:'Full Thesis Support', thesis_topic:'Glaucoma', requirements:'', deadline:'2027-01-01', status:'submitted', quotation:null, created_at:'2026-12-01'},
    {id:'r2', student_id:'s2', service_type:'Statistics', thesis_topic:'Cornea', requirements:'x', deadline:null, status:'reviewing', quotation:5000, created_at:'2026-11-01'},
    {id:'r3', student_id:'s1', service_type:'Synopsis', thesis_topic:'Retina', requirements:'y', deadline:null, status:'quoted', quotation:8000, created_at:'2026-10-01'}
  ]
};
(function(){
  const ROLE = ${JSON.stringify(role)};
  const user = ROLE === 'anon' ? null : {id: ROLE === 'admin' ? 'a1' : 's1', email: ROLE + '@example.test', user_metadata:{}};
  function builder(table){
    const q = {table, ops:[]};
    const b = {
      select(c){ q.ops.push(['select', c]); return b; },
      order(c,o){ q.ops.push(['order', c]); return b; },
      limit(n){ q.ops.push(['limit', n]); return b; },
      eq(c,v){ q.ops.push(['eq', c, v]); return b; },
      update(v){ q.ops.push(['update', v]); return b; },
      maybeSingle(){ q.ops.push(['maybeSingle']); return b; },
      then(res, rej){
        window.__calls.push(q);
        const upd = q.ops.find(o => o[0] === 'update');
        let out;
        if (upd) {
          const id = q.ops.find(o => o[0] === 'eq')[2];
          const row = window.__db[table].find(r => r.id === id);
          Object.assign(row, upd[1]);
          out = {data:null, error:null};
        } else if (q.ops.some(o => o[0] === 'maybeSingle')) {
          out = {data: window.__db.profiles.find(p => p.id === (user && user.id)) || null, error:null};
        } else {
          out = {data: window.__db[table].slice(), error:null};
        }
        return Promise.resolve(out).then(res, rej);
      }
    };
    return b;
  }
  window.supabase = { createClient(){ return {
    auth: {
      getSession: async () => ({data:{session: user ? {user} : null}, error:null}),
      onAuthStateChange(cb){ window.__authCb = cb; return {data:{subscription:{unsubscribe(){}}}}; },
      signOut: async () => ({error:null}),
      signInWithPassword: async () => ({data:{}, error:null}),
      signUp: async () => ({data:{}, error:null})
    },
    rpc: async (name) => { window.__calls.push({rpc:name}); return {data: ROLE === 'admin', error:null}; },
    from: builder
  }; } };
})();
</script>`;
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

async function load(role, hash = '') {
  const html = SRC.replace(CDN, mockScript(role));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'http://localhost/index.html' + hash,
    beforeParse(w) { w.alert = m => { (w.__alerts = w.__alerts || []).push(m); }; w.scrollTo = () => {}; }
  });
  await tick(80);
  const w = dom.window, d = w.document;
  const api = {
    w, d,
    active: () => d.querySelector('.page.active')?.id,
    crumb: () => d.getElementById('crumb').textContent,
    navShown: () => d.getElementById('adminNav').style.display !== 'none',
    studentNavShown: () => { const g = d.getElementById('studentNav'); return g ? g.style.display !== 'none' : true; },
    // sidebar links a user can actually see (inside a visible group)
    visibleNav: () => [...d.querySelectorAll('#sidebar nav a[data-page]')].filter(a => { for (let e = a; e && e.id !== 'sidebar'; e = e.parentElement) if (e.style && e.style.display === 'none') return false; return true; }).map(a => a.dataset.page),
    submitShown: () => { const b = d.getElementById('topSubmitBtn') || d.querySelector('.top-actions a.btn'); return b.style.display !== 'none'; },
    msg: () => d.getElementById('authMessage').textContent,
    shellEntered: () => d.getElementById('appShell').classList.contains('entered'),
    enter: () => d.getElementById('enterOcuEd').click(),
    go: id => w.showPage(id),
    clickNav: id => d.querySelector(`#sidebar a[data-page="${id}"]`).click(),
  };
  return api;
}

(async () => {
  console.log(`\n=== ${file} (${mode}) ===`);

  // ---------- Sidebar structure (draft only) ----------
  if (isDraft) {
    console.log('\n[Sidebar structure]');
    const p = await load('admin');
    const links = [...p.d.querySelectorAll('#adminNav a[data-page]')];
    check('exactly seven sidebar items', links.length === 7, links.length);
    check('items in the approved order with exact labels',
      JSON.stringify(links.map(a => [a.dataset.page, a.querySelector('.nav-text').textContent])) === JSON.stringify(SEVEN));
    const asideLinks = [...p.d.querySelectorAll('#sidebar a[data-page]')].map(a => a.dataset.page);
    check('sidebar = brand + student group (9 links) + admin group (7 items)', JSON.stringify(asideLinks) === JSON.stringify(['home', ...STUDENT_NAV, ...SEVEN.map(x => x[0])]), asideLinks.join(','));
    // Pre-sidebar index.html. The untracked backup exists only in the original Termux checkout;
    // otherwise read the same file from git (commit 4b577a3, SHA-256 924c5e61…6a26c281).
    const basePath = require('path').join(__dirname, '../../index_before_admin_sidebar.html');
    const base = require('fs').existsSync(basePath)
      ? require('fs').readFileSync(basePath, 'utf8')
      : require('child_process').execFileSync('git', ['show', '4b577a3:index.html'], { cwd: __dirname, encoding: 'utf8' });
    const studentHtml = p.d.getElementById('studentNav').innerHTML;
    check('student links are byte-identical to the current index.html', base.includes(studentHtml.replace(/^<div class="nav-label">My account<\/div>/, '')));
    check('student group labelled "My account"', p.d.querySelector('#studentNav .nav-label')?.textContent === 'My account');
    check('old sidebar tagline removed', !p.d.querySelector('#sidebar .sidebar-note'));
    check('Administration heading present', p.d.querySelector('#adminNav .nav-label')?.textContent === 'Administration');
    check('every sidebar item has a matching page section', SEVEN.every(([id]) => p.d.getElementById(id)?.classList.contains('page')));
    const soon = SEVEN.filter(([id]) => p.d.querySelector(`#adminNav a[data-page="${id}"] .soon-tag`)).map(x => x[0]);
    // Thesis Production workspace shipped as Beta: it is the only admin item with a tag, and it says Beta, not Soon.
    check('only Thesis Production carries a tag', JSON.stringify(soon) === JSON.stringify(['admin-production']), soon.join(','));
    check('Thesis Production tag says Beta (no "Soon" in admin nav)', /^beta$/i.test(p.d.querySelector('#adminNav a[data-page="admin-production"] .soon-tag').textContent.trim())
      && !/\bsoon\b/i.test(p.d.getElementById('adminNav').textContent));
    check('no live admin page shows "Coming soon"', ['admin-quiz', 'admin-digest', 'admin-thesis', 'admin-payments', 'admin-conferences'].every(id => !/coming soon/i.test(p.d.getElementById(id).textContent)));
    const mods = [...p.d.querySelectorAll('#admin-production .module-card h3')].map(h => h.lastChild.textContent);
    check('Thesis Production has the eight approved modules',
      JSON.stringify(mods) === JSON.stringify(['Production Dashboard', 'Thesis Projects', 'AI Production Studio', 'Manual Production', 'Student Messages', 'Review & Approval', 'Ophthalmology Knowledge Base', 'Publication Studio']), mods.join(' | '));
    check('only Publication Studio is still Coming soon', [...p.d.querySelectorAll('#admin-production .module-card')].filter(c => /coming soon/i.test(c.textContent)).map(c => c.querySelector('h3').lastChild.textContent).join() === 'Publication Studio');
    check('production workspace containers present', !!p.d.getElementById('prodProjects') && !!p.d.getElementById('prodWorkspace') && !!p.d.getElementById('prodStartForm'));
    check('Command Centre heading unchanged', p.d.querySelector('#admin h2').textContent === 'Admin Command Centre');
    const css = SRC.match(/\.sidebar\{overflow-y:auto[^}]*\}/);
    check('sidebar scrolls (overflow-y:auto)', !!css);
    check('all student pages still exist', STUDENT_PAGES.every(id => p.d.getElementById(id)));
  }

  // ---------- Logged out ----------
  console.log('\n[Logged-out visitor]');
  {
    const p = await load('anon');
    p.enter();
    check('admin sidebar group hidden', !p.navShown());
    check('Enter OcuEd keeps a signed-out visitor on the landing page', !p.shellEntered() && p.d.getElementById('welcomeScreen').style.display !== 'none' && /log in/i.test(p.msg()), p.msg());
    check('no student links for a signed-out visitor', !p.studentNavShown());
    for (const id of STUDENT_NAV) {
      p.go(id);
      check(`#${id} blocked for a signed-out visitor`, !p.shellEntered(), p.active());
    }
    for (const id of ADMIN_IDS) {
      p.go('home'); p.go(id);
      check(`#${id} blocked → home`, p.active() === 'home' && /Administrator access required/.test(p.msg()), p.active());
    }
    check('no admin data requested', !p.w.__calls.some(c => c.table));
  }

  // ---------- Student ----------
  console.log('\n[Logged-in student (not admin)]');
  {
    const p = await load('student');
    p.enter();
    check('is_ocued_admin RPC checked', p.w.__calls.some(c => c.rpc === 'is_ocued_admin'));
    check('admin sidebar group hidden', !p.navShown());
    check('student links visible', p.studentNavShown());
    if (isDraft) check('sees exactly the 9 student links, no admin items', JSON.stringify(p.visibleNav()) === JSON.stringify(STUDENT_NAV), p.visibleNav().join(','));
    for (const id of STUDENT_NAV) {
      p.go('home'); p.clickNav(id); await tick();
      check(`student sidebar link → #${id}`, p.active() === id && p.d.querySelector('#sidebar a.active')?.dataset.page === id && p.w.location.hash === '#' + id, p.active());
    }
    for (const id of STUDENT_PAGES) {
      p.go(id);
      check(`student page #${id} opens`, p.active() === id, p.active());
    }
    p.go('home');
    check('Submit request button visible on student pages', p.submitShown());
    check('profile form still filled from profiles table', p.d.getElementById('profileForm').elements.name.value === 'Asha Rao');
    for (const id of ADMIN_IDS) {
      p.go('home'); p.go(id);
      check(`#${id} blocked → home`, p.active() === 'home', p.active());
    }
    await tick(); // let page loaders started by the navigation above finish
    const before = p.w.__calls.filter(c => c.table === 'thesis_requests').length;
    await p.w.loadAdminDashboard(); await tick();
    check('loadAdminDashboard refuses non-admin', p.d.getElementById('adminMessage').textContent === 'Administrator access required.'
      && p.w.__calls.filter(c => c.table === 'thesis_requests').length === before);
    // deep link
    const q = await load('student', '#' + ADMIN_IDS[ADMIN_IDS.length - 1]);
    check(`deep link #${ADMIN_IDS[ADMIN_IDS.length - 1]} as student → home`, q.active() === 'home', q.active());
  }

  // ---------- Admin ----------
  console.log('\n[Logged-in admin]');
  {
    const p = await load('admin');
    p.enter();
    check('admin sidebar group visible', p.navShown());
    if (isDraft) {
      check('student links hidden for admin', !p.studentNavShown());
      check('admin sees exactly the seven approved items', JSON.stringify(p.visibleNav()) === JSON.stringify(SEVEN.map(x => x[0])), p.visibleNav().join(','));
    }
    if (isDraft) {
      for (const [id, label] of SEVEN) {
        p.go('home');
        p.clickNav(id); await tick();
        const activeLink = p.d.querySelector('#sidebar a.active');
        check(`sidebar → #${id}: page, crumb, highlight, hash`,
          p.active() === id && p.crumb().startsWith('Administration / ') && activeLink?.dataset.page === id && p.w.location.hash === '#' + id,
          `${p.active()} / ${p.crumb()}`);
        check(`  Submit request hidden on #${id}`, !p.submitShown());
      }
      p.go('submit');
      check('Submit request shown again after leaving admin pages', p.submitShown());
      check('sidebar closes after navigation (mobile)', !p.d.getElementById('sidebar').classList.contains('open'));
    } else {
      p.clickNav('admin'); await tick();
      check('sidebar → #admin opens', p.active() === 'admin');
    }
    for (const id of STUDENT_PAGES) { p.go(id); }
    check('admin can still open student pages', p.active() === 'contact');

    // deep links
    for (const id of ADMIN_IDS) {
      const q = await load('admin', '#' + id);
      check(`deep link #${id} as admin opens it`, q.active() === id, q.active());
    }
  }

  // ---------- Admin Command Centre ----------
  console.log('\n[Admin Command Centre functionality]');
  {
    const p = await load('admin');
    p.enter();
    p.clickNav('admin'); await tick(60);
    const t = id => p.d.getElementById(id).textContent;
    check('stats: 2 students / 3 requests / 2 pending', t('adminStudentCount') === '2' && t('adminRequestCount') === '3' && t('adminPendingCount') === '2',
      `${t('adminStudentCount')}/${t('adminRequestCount')}/${t('adminPendingCount')}`);
    check('message "3 request(s) found."', t('adminMessage') === '3 request(s) found.');
    const cards = p.d.querySelectorAll('#adminRequestsList .admin-request');
    check('three request cards rendered', cards.length === 3);
    check('student names joined from profiles', cards[0].querySelector('h3').textContent === 'Asha Rao');
    check('HTML in names is escaped', cards[1].querySelector('h3').textContent === 'Ravi <b>K</b>' && !cards[1].querySelector('h3 b'));
    const reqQuery = p.w.__calls.find(c => c.table === 'thesis_requests' && c.ops.some(o => o[0] === 'order'));
    check('requests ordered by created_at', reqQuery && reqQuery.ops.find(o => o[0] === 'order')[1] === 'created_at');

    // update a request
    const form = cards[0].querySelector('form');
    form.elements.status.value = 'quoted';
    form.elements.quotation.value = '12000';
    form.dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
    await tick(80);
    const upd = p.w.__calls.find(c => c.ops && c.ops.some(o => o[0] === 'update'));
    check('Save sends update {status, quotation} for the right id',
      upd && JSON.stringify(upd.ops.find(o => o[0] === 'update')[1]) === JSON.stringify({ status: 'quoted', quotation: 12000 })
      && upd.ops.find(o => o[0] === 'eq')[2] === 'r1');
    check('dashboard reloads after save (pending now 1)', t('adminPendingCount') === '1', t('adminPendingCount'));
    check('success message shown on the admin page', /Request updated successfully/.test(p.d.getElementById('adminSaveStatus').textContent));

    // invalid quotation
    const n = p.w.__calls.length;
    const f2 = p.d.querySelectorAll('#adminRequestsList form')[1];
    f2.elements.quotation.value = '-5';
    f2.dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    check('negative quotation rejected without a database call', (p.w.__alerts || []).includes('Enter a valid quotation.') && p.w.__calls.length === n);

    // refresh
    const before = p.w.__calls.length;
    p.d.getElementById('adminRefresh').click(); await tick(60);
    check('Refresh button reloads data', p.w.__calls.length > before);

    // logout hides admin
    p.d.getElementById('authLogout').click(); await tick(60);
    check('logout hides admin sidebar group', !p.navShown());
    check('logout returns to the landing page, no menu', !p.shellEntered() && !p.studentNavShown());
    p.go('admin');
    check('after logout #admin is blocked', p.active() !== 'admin' && !p.shellEntered());
  }

  // ---------- Supabase-driven sign-out (onAuthStateChange with no session) ----------
  console.log('\n[Auth state change: signed out]');
  {
    const p = await load('admin');
    p.enter();
    check('admin before sign-out event', p.navShown());
    p.w.__authCb('SIGNED_OUT', null); await tick();
    check('sign-out event hides admin sidebar group', !p.navShown());
    check('sign-out event returns to the landing page, no menu', !p.shellEntered() && !p.studentNavShown());
    p.go('admin');
    check('sign-out event blocks #admin', p.active() !== 'admin' && !p.shellEntered());
  }

  console.log(`\nRESULT ${mode}: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
