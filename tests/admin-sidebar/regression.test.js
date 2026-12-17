// Regression tests for the OcuEd navigation: admin sidebar + tabs, student top tabs, and the page guards.
// Runs the page in jsdom with a FAKE Supabase client: no network, no real database.
// Usage: node regression.test.js <html-file> <draft|baseline>
const fs = require('fs');
const { JSDOM } = require('jsdom');

const [file, mode] = process.argv.slice(2);
const isDraft = mode === 'draft';
const SRC = fs.readFileSync(file, 'utf8');
const SELECTION_SRC = fs.readFileSync(require('path').join(__dirname, '../../assets/js/thesis-selection.js'), 'utf8');
const ILLUSTRATION_SRC = fs.readFileSync(require('path').join(__dirname, '../../assets/js/thesis-illustrations.js'), 'utf8');
// The Supabase CDN <script> (pinned version + SRI) is replaced by the fake client.
const CDN = (SRC.match(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/) || [])[0];
if (!CDN) throw new Error('Supabase CDN tag not found');

// The admin pages: core admin workspaces plus the Verified Publications, Knowledge Base, Publication Studio and ORIE pages.
const SEVEN = ['admin', 'admin-quiz', 'admin-digest', 'admin-selection', 'admin-thesis', 'admin-production', 'admin-illustrations', 'admin-tables-statistics', 'admin-verified-publications', 'admin-knowledge', 'admin-publication', 'admin-orie', 'admin-payments', 'admin-guidelines', 'admin-conferences', 'admin-manual-thesis'];
// Approved OcuEd Admin Command Centre navigation: [page, tab, label], in visible order.
const ADMIN_NAV = [
  ['admin', 'overview', 'Dashboard'],
  ['admin', 'requests', 'Thesis Requests'],
  ['admin-selection', '', 'Help in Thesis Selection'],
  ['admin-thesis', '', 'Update Thesis'],
  ['admin-production', 'projects', 'Thesis Projects'],
  ['admin-manual-thesis', '', 'Manual Thesis Production'],
  ['admin-orie', 'workspace', 'Project Management'],
  ['admin-orie', 'literature', 'Literature Intelligence'],
  ['admin-orie', 'workspace', 'Protocol Development'],
  ['admin-orie', 'literature', 'Research Toolbox'],
  ['admin-tables-statistics', '', 'Data Management'],
  ['admin-tables-statistics', '', 'Statistical Analysis'],
  ['admin-illustrations', '', 'Images & Illustrations'],
  ['admin-production', 'ai', 'Thesis Writing'],
  ['admin-production', 'review', 'Final Delivery'],
  ['admin-production', 'ai', 'Thesis Content'],
  ['admin-production', 'manual', 'Manual Thesis Production'],
  ['admin-verified-publications', '', 'Verified Publications'],
  ['admin-illustrations', '', 'Images and Illustrations'],
  ['admin-tables-statistics', '', 'Tables and Statistics'],
  ['admin-orie', 'queue', 'References'],
  ['admin-production', 'review', 'Final Thesis'],
  ['admin-orie', 'conferences', 'Conference Automater'],
  ['admin-knowledge', '', 'Ophthalmology Knowledge Base'],
  ['admin-publication', '', 'Publication Studio'],
  ['admin-payments', '', 'Payments & Finance'],
  ['admin-guidelines', '', 'University Guidelines'],
  ['admin', 'students', 'Users & Access'],
];
// Approved student top tabs; Thesis covers Submit and Thesis Update (sub-tabs).
const STUDENT_TABS = [['home', 'Home'], ['submit', 'Thesis'], ['compass', 'Thesis Compass'], ['dailyblog', 'Daily Digest'], ['journals', 'Journals'], ['quiz', 'Quiz'], ['conferences', 'Conferences'], ['profile', 'Profile']];
// Every student page and where its link lives in the new layout.
const STUDENT_NAV = ['profile', 'submit', 'updates', 'compass', 'conferences', 'dailyblog', 'journals', 'quiz', 'telegram', 'contact'];
const STUDENT_PAGES = ['home', 'profile', 'submit', 'updates', 'compass', 'conferences', 'dailyblog', 'journals', 'quiz', 'telegram', 'contact'];
const ADMIN_IDS = isDraft ? SEVEN : ['admin'];

// ---- fake Supabase ----
function mockScript(role) {
  return `<script>
window.__calls = [];
window.__db = {
  profiles: [
    {id:'s1', full_name:'Asha Rao', email:'asha@example.test', mobile:'900', college:'GMC', course:'MS'},
    {id:'s2', full_name:'Ravi <b>K</b>', email:'ravi@example.test', mobile:'901', college:'AIIMS', course:'DNB'}
  ],
  thesis_selection_cases: [],
  manual_thesis_projects: [],
  manual_thesis_documents: [],
  manual_thesis_chapters: [],
  manual_thesis_chapter_versions: [],
  thesis_requests: [
    {id:'r1', student_id:'s1', service_type:'Full Thesis Support', thesis_topic:'Glaucoma', requirements:'', deadline:'2027-01-01', status:'submitted', quotation:null, created_at:'2026-12-01'},
    {id:'r2', student_id:'s2', service_type:'Statistics', thesis_topic:'Cornea', requirements:'x', deadline:null, status:'reviewing', quotation:5000, created_at:'2026-11-01'},
    {id:'r3', student_id:'s1', service_type:'Synopsis', thesis_topic:'Retina', requirements:'y', deadline:null, status:'quoted', quotation:8000, created_at:'2026-10-01'}
  ]
};
(function(){
  window.OcuOrie = { TABS: ['workspace','literature','queue','conferences'] };
  const ROLE = ${JSON.stringify(role)};
  const user = ROLE === 'anon' ? null : {id: ROLE === 'admin' ? 'a1' : 's1', email: ROLE + '@example.test', user_metadata:{}};
  function builder(table){
    const q = {table, ops:[]};
    const b = {
      select(c){ q.ops.push(['select', c]); return b; },
      order(c,o){ q.ops.push(['order', c]); return b; },
      limit(n){ q.ops.push(['limit', n]); return b; },
      range(){ return b; }, is(c,v){ q.ops.push(['is', c, v]); return b; }, lte(c,v){ q.ops.push(['lte', c, v]); return b; },
      eq(c,v){ q.ops.push(['eq', c, v]); return b; },
      in(c,v){ q.ops.push(['in', c, v]); return b; },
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
    from: builder,
    storage: { from(){ return { createSignedUrl: async () => ({data:{signedUrl:'https://example.test/private'},error:null}), upload: async()=>({error:null}), remove:async()=>({error:null}) }; } }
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
  const html = SRC.replace(CDN, mockScript(role)).replace(/<script src="(assets\/js\/[^"?]+)(?:\?[^"]*)?"[^>]*><\/script>/g, (_, asset) => '<script>' + fs.readFileSync(require('path').resolve(__dirname, '..', '..', asset), 'utf8') + '\n</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'http://localhost/index.html' + hash,
    beforeParse(w) { w.alert = m => { (w.__alerts = w.__alerts || []).push(m); }; w.confirm = () => true; w.prompt = () => 'Please clarify'; w.scrollTo = () => {}; }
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
    // navigation links a user can actually see (sidebar or student tabs, inside a visible group)
    visibleNav: () => [...d.querySelectorAll('#sidebar nav a[data-page], #studentNav a[data-page]')].filter(a => { for (let e = a; e && e !== d.body; e = e.parentElement) if (e.style && e.style.display === 'none') return false; return true; }).map(a => a.dataset.page),
    roleClass: () => ['role-admin', 'role-student'].filter(c => d.body.classList.contains(c)).join(','),
    msg: () => d.getElementById('authMessage').textContent,
    shellEntered: () => d.getElementById('appShell').classList.contains('entered'),
    enter: () => d.getElementById('enterOcuEd').click(),
    go: id => w.showPage(id),
    // the link a user would use: sidebar (admin), top tab, Thesis sub-tab or account menu (student)
    navLink: id => d.querySelector(`#sidebar nav a[data-page="${id}"]`) && d.getElementById('adminNav').style.display !== 'none'
      ? d.querySelector(`#sidebar nav a[data-page="${id}"]`)
      : d.querySelector(`#studentNav a[data-page="${id}"], #submit .subtabs a[data-page="${id}"], #userDrop a[data-page="${id}"]`),
    clickNav: id => api.navLink(id).click(),
    calls: t => w.__calls.filter(c => c.table === t).length,
  };
  return api;
}

(async () => {
  console.log(`\n=== ${file} (${mode}) ===`);

  // ---------- Sidebar structure (draft only) ----------
  if (isDraft) {
    check('Thesis Production exposes guarded DOCX and Markdown exports', SRC.includes('data-prod-download-approved="docx"') && SRC.includes('data-prod-download-approved="md"') && SRC.includes('stages.length !== PROD_STAGES.length') && SRC.includes("s.status !== 'approved'"));
    check('DOCX export builds an Office Open XML package without a third-party runtime', SRC.includes('word/document.xml') && SRC.includes('[Content_Types].xml') && SRC.includes('makeDocxZip') && SRC.includes('zipCrc32'));
    check('DOCX export uses only approved stage versions and verified references', SRC.includes("approved_version_id") && SRC.includes(".eq('verification_status', 'verified')") && SRC.includes("validation.has_blocking === true"));
    console.log('\n[Navigation structure]');
    const p = await load('admin');
    const links = [...p.d.querySelectorAll('#adminNav a[data-page]')];
    check('admin sidebar has the approved items in order', JSON.stringify(links.map(a => [a.dataset.page, a.dataset.adminTab || a.dataset.prodTab || a.dataset.orieTab || '', a.querySelector('.nav-text').textContent])) === JSON.stringify(ADMIN_NAV),
      links.map(a => a.textContent.trim()).join(' | '));
    check('every admin page is reachable from the sidebar', ['admin','admin-selection','admin-thesis','admin-production','admin-manual-thesis','admin-illustrations','admin-tables-statistics','admin-verified-publications','admin-knowledge','admin-publication','admin-orie','admin-payments','admin-guidelines'].every(id => links.some(a => a.dataset.page === id)));
    check('published Thesis Selection recommendations use real paragraph breaks', /parts\.join\('\\n\\n'\)/.test(SELECTION_SRC));
    check('Thesis Selection captures title, literature gap, novelty, eligibility and statistical plan', ['proposed_titles','literature_gap','novelty_assessment','inclusion_criteria','exclusion_criteria','statistical_analysis_plan'].every(n => !!p.d.querySelector('#selectionForm [name="'+n+'"]')));
    check('Help in Thesis Selection opens its dedicated admin workspace', !!p.d.querySelector('#adminNav a[data-page="admin-selection"]') && !!p.d.getElementById('admin-selection') && !p.d.querySelector('#adminNav .nav-placeholder .nav-text')?.textContent.includes('Help in Thesis Selection'));
    check('Verified Publications opens a dedicated admin-only library page', !!p.d.querySelector('#adminNav a[data-page="admin-verified-publications"]') && !!p.d.getElementById('admin-verified-publications') && !!p.d.getElementById('verifiedPubList') && !!p.d.getElementById('verifiedPubFilter'));
    check('Images and Illustrations opens a dedicated admin-only workspace', !!p.d.querySelector('#adminNav a[data-page="admin-illustrations"]') && !!p.d.getElementById('admin-illustrations') && !!p.d.getElementById('illForm') && !!p.d.getElementById('illList'));
    const illForm = p.d.getElementById('illForm');
    check('figure library defaults to Diagram, not Clinical image', illForm.elements.asset_kind.value === 'diagram');
    check('figure library keeps source/licence details collapsed by default', [...illForm.querySelectorAll('details.ill-advanced')].length === 2 && [...illForm.querySelectorAll('details.ill-advanced')].every(x => !x.open));
    check('figure library makes alt text optional', illForm.elements.alt_text.required === false);
    check('figure library allows draft save while rights review is pending', illForm.elements.rights_notes.required === false && /Rights review pending/.test(ILLUSTRATION_SRC));
    check('figure library uses caption as alt-text fallback', /alt_text:v\('alt_text'\)\|\|v\('caption'\)/.test(ILLUSTRATION_SRC));
    check('figure approval remains blocked until rights review is complete', /a\.rights_status==='unknown'/.test(ILLUSTRATION_SRC) && /Complete source and usage-rights details/.test(ILLUSTRATION_SRC));
    check('clinical-image approval retains de-identification and consent safeguards', /a\.asset_kind==='clinical_image'/.test(ILLUSTRATION_SRC) && /Complete patient de-identification and consent details/.test(ILLUSTRATION_SRC));
    check('Tables and Statistics opens a dedicated admin-only workspace', !!p.d.querySelector('#adminNav a[data-page="admin-tables-statistics"]') && !!p.d.getElementById('admin-tables-statistics') && !!p.d.getElementById('tsTableForm') && !!p.d.getElementById('statsUploadForm') && !!p.d.getElementById('statsAnalysisForm') && !!p.d.getElementById('statsDatasetList') && !!p.d.getElementById('statsHistory') && !!p.d.getElementById('tsTableForm') && !!p.d.getElementById('tsTablesList'));
    check('sidebar holds only the brand and admin links (no student links)', [...p.d.querySelectorAll('#sidebar a[data-page]')].every(a => SEVEN.includes(a.dataset.page)));
    check('Manual Thesis Production has its own independent admin page and editor shell', !!p.d.getElementById('admin-manual-thesis') && !!p.d.getElementById('manualThesisChapterEditor') && !!p.d.getElementById('manualThesisChapterBody') && !!p.d.getElementById('manualThesisSaveChapter'));
    check('Manual Thesis Production exposes chapter versioning and inline figure/table tools', ['manualThesisSaveChapter','manualThesisVersionHistory','manualThesisInsertFigure','manualThesisInsertTable','manualThesisPreviewPage','manualThesisCustomChapter','manualThesisAddCustomChapter'].every(id => !!p.d.getElementById(id)) && /manual_thesis_save_chapter/.test(SRC));
    check('Manual Thesis Production exposes explicit chapter reorder controls and a revision-safe reorder RPC', ['manualThesisMoveChapterUp','manualThesisMoveChapterDown'].every(id => !!p.d.getElementById(id)) && /manual_thesis_reorder_chapter/.test(SRC));
        check('Thesis Production is an expandable submenu', ['thesisManagementNav','orieNavGroup','prodNavGroup'].every(id => !!p.d.querySelector(`#${id} .nav-parent`)) && p.d.querySelectorAll('#thesisManagementChildren a').length >= 5 && p.d.querySelectorAll('#prodNavChildren a').length >= 6 && p.d.querySelectorAll('#orieNavChildren a').length >= 9);
    const tags = [...p.d.querySelectorAll('#adminNav .soon-tag')];
    check('unimplemented modules are visibly disabled rather than presented as working', tags.length === p.d.querySelectorAll('#adminNav .nav-placeholder').length && [...p.d.querySelectorAll('#adminNav .nav-placeholder')].every(x => x.getAttribute('aria-disabled') === 'true' && !x.hasAttribute('href')));
    const tabs = [...p.d.querySelectorAll('#studentNav a[data-page]')].map(a => [a.dataset.page, a.textContent.trim()]);
    check('student top tabs in the approved order', JSON.stringify(tabs) === JSON.stringify(STUDENT_TABS), tabs.join(' | '));
    check('Thesis tab also covers Thesis Update', p.d.querySelector('#studentNav a[data-page="submit"]').dataset.also === 'updates');
    check('Submit and Thesis Update pages have Thesis sub-tabs', ['submit', 'updates'].every(id => p.d.querySelectorAll(`#${id} .subtabs a`).length === 2));
    check('Telegram and Contact Us are in the account menu', ['telegram', 'contact', 'profile'].every(id => p.d.querySelector(`#userDrop a.student-only[data-page="${id}"]`)) && !!p.d.querySelector('#userDrop #appLogout') && !!p.d.querySelector('#userDrop #topUser'));
    check('every student page is reachable from the student navigation', STUDENT_NAV.every(id => p.d.querySelector(`#studentNav a[data-page="${id}"], #submit .subtabs a[data-page="${id}"], #userDrop a[data-page="${id}"]`)));
    check('Command Centre tabs: Overview, Requests, Production, Payments, Content', [...p.d.querySelectorAll('#admin .tabbar a')].map(a => a.textContent).join() === 'Overview,Requests,Production,Payments,Content');
    check('Knowledge Base and Publication Studio remain separate top-level admin pages', !!p.d.querySelector('#admin-knowledge.page') && !!p.d.querySelector('#admin-publication.page') && !p.d.querySelector('#admin-production .tabbar a[data-page="admin-knowledge"]') && !p.d.querySelector('#admin-production .tabbar a[data-page="admin-publication"]'));
    check('no live admin page shows "Coming soon"', ['admin-quiz', 'admin-digest', 'admin-selection', 'admin-illustrations', 'admin-tables-statistics', 'admin-verified-publications', 'admin-thesis', 'admin-payments', 'admin-conferences'].every(id => !/coming soon/i.test(p.d.getElementById(id).textContent)));
    const mods = [...p.d.querySelectorAll('#admin-production .module-card h3')].map(h => h.lastChild.textContent);
    check('Thesis Production has the eight approved modules',
      JSON.stringify(mods) === JSON.stringify(['Production Dashboard', 'Thesis Projects', 'AI Production Studio', 'Manual Production', 'Student Messages', 'Review & Approval', 'Ophthalmology Knowledge Base', 'Publication Studio']), mods.join(' | '));
    check('no production module is "Coming soon" any more (Publication Studio is live)', ![...p.d.querySelectorAll('#admin-production .module-card')].some(c => /coming soon/i.test(c.textContent)));
    check('Knowledge Base and Publication Studio are separate pages, not Thesis Production tabs', !p.d.querySelector('[data-prod-tab="refs"]') && !!p.d.querySelector('#admin-knowledge.page') && !!p.d.querySelector('#admin-publication.page'));
    check('production workspace containers present', !!p.d.getElementById('prodProjects') && !!p.d.getElementById('prodWorkspace') && !!p.d.getElementById('prodStartForm'));
    check('Command Centre heading unchanged', p.d.querySelector('#admin h2').textContent === 'Admin Command Centre');
    check('Submit request button removed from the header', !p.d.getElementById('topSubmitBtn'));
    const css = SRC.match(/\.sidebar\{overflow-y:auto[^}]*\}/);
    check('sidebar scrolls (overflow-y:auto)', !!css);
    check('all student pages still exist', STUDENT_PAGES.every(id => p.d.getElementById(id)));
    check('all admin pages still exist', SEVEN.every(id => p.d.getElementById(id)?.classList.contains('page')));
  }

  // ---------- Logged out ----------
  console.log('\n[Logged-out visitor]');
  {
    const p = await load('anon');
    p.enter();
    check('admin sidebar group hidden', !p.navShown());
    check('Enter OcuEd keeps a signed-out visitor on the landing page', !p.shellEntered() && p.d.getElementById('welcomeScreen').style.display !== 'none' && /log in/i.test(p.msg()), p.msg());
    check('no student links for a signed-out visitor', !p.studentNavShown());
    check('sign-in dialog opens with the message', p.d.getElementById('authOverlay').classList.contains('open'));
    check('no role layout for a signed-out visitor', p.roleClass() === '', p.roleClass());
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
    if (isDraft) {
      check('sees exactly the student tabs, no admin items', JSON.stringify(p.visibleNav()) === JSON.stringify(STUDENT_TABS.map(x => x[0])), p.visibleNav().join(','));
      check('student layout (top tabs, no sidebar)', p.roleClass() === 'role-student', p.roleClass());
      check('sign-in dialog closed after entering', !p.d.getElementById('authOverlay').classList.contains('open'));
      check('welcome card shows the student name', p.d.getElementById('welcomeTitle').textContent === 'Welcome, Asha Rao' && p.d.getElementById('userMenuName').textContent === 'Asha Rao');
      check('bell opens Thesis Update for a student', p.d.getElementById('topBell').dataset.page === 'updates');
    }
    for (const id of STUDENT_NAV) {
      if (id === 'updates') p.go('submit'); else p.go('home');
      const link = p.navLink(id);
      link.click(); await tick();
      const highlighted = link.closest('#userDrop') ? true : link.classList.contains('active');
      check(`student link → #${id}`, p.active() === id && highlighted && p.w.location.hash === '#' + id, p.active());
    }
    p.go('updates');
    check('Thesis tab stays highlighted on Thesis Update', p.d.querySelector('#studentNav a[data-page="submit"]').classList.contains('active')
      && p.d.querySelector('#updates .subtabs a[data-page="updates"]').classList.contains('active'));
    for (const id of STUDENT_PAGES) {
      p.go(id);
      check(`student page #${id} opens`, p.active() === id, p.active());
    }
    p.go('home');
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
      check('admin sees exactly the approved sidebar items', JSON.stringify(p.visibleNav()) === JSON.stringify(ADMIN_NAV.map(x => x[0])), p.visibleNav().join(','));
      check('admin layout (navy sidebar)', p.roleClass() === 'role-admin', p.roleClass());
      check('account menu shows "Admin"', p.d.getElementById('userMenuName').textContent === 'Admin');
      check('bell opens Student Messages for an admin', p.d.getElementById('topBell').dataset.page === 'admin-thesis');
    }
    if (isDraft) {
      for (const [id, tab, label] of ADMIN_NAV) {
        p.go('home');
        const link = [...p.d.querySelectorAll(`#sidebar nav a[data-page="${id}"]`)].find(a => (a.dataset.adminTab || a.dataset.prodTab || a.dataset.orieTab || '') === tab);
        link.click(); await tick();
        const tabOk = !tab || (id === 'admin' ? p.d.getElementById('admin').dataset.tab === tab : id === 'admin-production' ? p.d.getElementById('admin-production').dataset.prodTab === tab : id === 'admin-orie' ? true : true); // ORIE tab content is an external module not loaded by this jsdom fixture.
        check(`sidebar "${label}" → #${id}${tab ? ' / ' + tab : ''}: page, tab, crumb, highlight, hash`,
          p.active() === id && tabOk && p.crumb().startsWith('Administration / ') && link.classList.contains('active')
          && [...p.d.querySelectorAll('#sidebar nav a.active')].every(active => active.dataset.page === id) && p.w.location.hash === '#' + id,
          `${p.active()} / ${p.crumb()}`);
        check(`  only #${id} is displayed (no other page visible)`, p.d.querySelectorAll('.page.active').length === 1 && p.d.querySelector('.page.active').id === id);
      }
      p.go('admin-production');
      p.d.querySelector('#sidebar nav a[data-page="admin-knowledge"]').click(); await tick();
      check('Knowledge Base (the reported bug): its own page is shown and Thesis Production is hidden',
        p.active() === 'admin-knowledge' && !p.d.getElementById('admin-production').classList.contains('active') && /Ophthalmology Knowledge Base/.test(p.d.querySelector('.page.active h2').textContent)
        && p.d.querySelector('#sidebar nav a.active').textContent.trim() === 'Ophthalmology Knowledge Base');
      check('Thesis Production submenu open on production pages', p.d.getElementById('prodNavGroup').classList.contains('open') || (p.go('admin-production'), p.d.getElementById('prodNavGroup').classList.contains('open')));
      check('sidebar closes after navigation (mobile)', !p.d.getElementById('sidebar').classList.contains('open'));
      // switching tabs on the open page does not reload it
      p.clickNav('admin'); await tick(60);
      const n = p.calls('thesis_requests');
      p.d.querySelector('#admin .tabbar a[data-admin-tab="requests"]').click(); await tick(60);
      check('Command Centre tab switch: no reload, tab shown, tab highlighted', p.calls('thesis_requests') === n && p.d.getElementById('admin').dataset.tab === 'requests'
        && p.d.querySelector('#admin .tabbar a[data-admin-tab="requests"]').classList.contains('active') && p.d.querySelector('#sidebar a[data-admin-tab="requests"]').classList.contains('active'));
      p.d.querySelector('#admin .tabbar a[data-prod-tab="dashboard"]').click(); await tick(60);
      check('Production tab opens the Production Dashboard', p.active() === 'admin-production' && p.d.getElementById('admin-production').dataset.prodTab === 'dashboard');
      p.d.querySelector('#admin-production .tabbar a[data-prod-tab="review"]').click(); await tick(60);
      check('Thesis Production tab switch → Review & Approval', p.d.getElementById('admin-production').dataset.prodTab === 'review' && p.d.querySelector('#prodNavChildren a[data-prod-tab="review"]').classList.contains('active'));
      p.d.querySelector('#sidebar .brand').click(); await tick(60);
      check('sidebar logo → Command Centre overview', p.active() === 'admin' && p.d.getElementById('admin').dataset.tab === 'overview');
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
    check('overview: 0 in progress / 0 completed', t('adminInProgressCount') === '0' && t('adminCompletedCount') === '0');
    const recent = [...p.d.querySelectorAll('#adminRecentRequests tr')];
    check('overview: recent requests table (newest first, names escaped)', recent.length === 3 && recent[0].cells[0].textContent === 'Asha Rao'
      && recent[1].cells[0].textContent === 'Ravi <b>K</b>' && !recent[1].querySelector('b') && recent[0].querySelector('.rs').textContent === 'submitted');
    const cards = p.d.querySelectorAll('#adminRequestsList .admin-request');
    check('three request cards rendered', cards.length === 3);
    check('student names joined from profiles', cards[0].querySelector('h3').textContent === 'Asha Rao');
    check('HTML in names is escaped', cards[1].querySelector('h3').textContent === 'Ravi <b>K</b>' && !cards[1].querySelector('h3 b'));
    const reqQuery = p.w.__calls.find(c => c.table === 'thesis_requests' && c.ops.some(o => o[0] === 'order'));
    check('requests ordered by created_at', reqQuery && reqQuery.ops.find(o => o[0] === 'order')[1] === 'created_at');

    // A submitted request must enter review before the admin can quote it.
    const review = cards[0].querySelector('[data-req-action="review"]');
    review.click();
    await tick(80);
    const reviewCall = p.w.__calls.find(c => c.ops && c.ops.some(o => o[0] === 'update')
      && JSON.stringify(c.ops.find(o => o[0] === 'update')[1]) === JSON.stringify({ status: 'reviewing' }));
    check('Start review sends only the reviewing transition for the right request',
      reviewCall && reviewCall.ops.find(o => o[0] === 'eq')[2] === 'r1');
    const reviewedCard = [...p.d.querySelectorAll('#adminRequestsList .admin-request')].find(x => x.querySelector('form')?.dataset.id === 'r1');
    const form = reviewedCard.querySelector('form.adminRequestForm');
    check('status is read-only and quotation becomes editable after review',
      !!form.elements.quotation && form.elements.quotation.disabled === false
      && [...form.elements].every(el => el.name !== 'status'));
    form.elements.quotation.value = '12000';
    form.dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
    await tick(80);
    const quoteCall = p.w.__calls.find(c => c.ops && c.ops.some(o => o[0] === 'update')
      && JSON.stringify(c.ops.find(o => o[0] === 'update')[1]) === JSON.stringify({ status: 'quoted', quotation: 12000 }));
    check('Save quotation sends quoted status and amount for the right id',
      quoteCall && quoteCall.ops.find(o => o[0] === 'eq')[2] === 'r1');
    check('dashboard reloads after quotation (pending now 1)', t('adminPendingCount') === '1', t('adminPendingCount'));
    check('success message explains student acceptance is next', /sent to the student for acceptance/.test(p.d.getElementById('adminSaveStatus').textContent));

    // invalid quotation
    const n = p.w.__calls.length;
    const f2 = p.d.querySelectorAll('#adminRequestsList form')[1];
    f2.elements.quotation.value = '-5';
    f2.dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
    await tick();
    check('negative quotation rejected without a database call', /Enter a valid quotation\./.test(p.d.getElementById('adminSaveStatus').textContent) && p.w.__calls.length === n);

    // refresh
    const before = p.w.__calls.length;
    p.d.getElementById('adminRefresh').click(); await tick(60);
    check('Refresh button reloads data', p.w.__calls.length > before);

    // logout hides admin
    p.d.getElementById('authLogout').click(); await tick(60);
    check('logout hides admin sidebar group', !p.navShown());
    check('logout returns to the landing page, no menu', !p.shellEntered() && !p.studentNavShown());
    check('logout resets the layout and tabs', p.roleClass() === '' && p.d.getElementById('admin').dataset.tab === 'overview' && p.d.getElementById('admin-production').dataset.prodTab === 'dashboard'
      && p.d.getElementById('adminRecentRequests').innerHTML === '' && p.d.getElementById('adminInProgressCount').textContent === '—');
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
