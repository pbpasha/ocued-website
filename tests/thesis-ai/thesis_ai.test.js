// Thesis AI Generator frontend tests (Phase 1 Step 3): the real index.html + assets/js/thesis-ai.js in jsdom,
// with a FAKE Supabase client (no network, no real database). The fake models the migration 005 functions
// closely enough to drive the interface; the real rules are tested against PostgreSQL in
// tests/rls/rls_tests_005_thesis_ai.sql and in the real-browser suite (tests/browser/thesis_ai_browser.mjs).
//
// Every RPC the page calls is checked against the REAL function signatures parsed from migration 005
// (name granted to authenticated, argument names known, required arguments present), and every column the
// page selects from a tai_* or production_* table is checked against the migrations' CREATE TABLE statements.
//
// Usage: node tests/thesis-ai/thesis_ai.test.js            (needs jsdom: cd tests/admin-sidebar && npm ci)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { JSDOM } = require(require.resolve('jsdom', { paths: [path.join(__dirname, '../admin-sidebar')] }));

const ROOT = path.resolve(__dirname, '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MODULE = fs.readFileSync(path.join(ROOT, 'assets/js/thesis-ai.js'), 'utf8');
const M005 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261215_005_thesis_ai_foundation.sql'), 'utf8');
const M003 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261213_003_thesis_production.sql'), 'utf8');
const CDN = (SRC.match(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/) || [])[0];
const TAG = '<script src="assets/js/thesis-ai.js"></script>';
if (!CDN) throw new Error('Supabase CDN tag not found');

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== '' ? ' — ' + detail : '')); }
}
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));

// ---------- the real database contract, parsed from the migrations ----------
const SIG = new Map();     // function name -> [{ name, optional }]
for (const m of M005.matchAll(/create or replace function public\.(tai_\w+)\(([\s\S]*?)\)\s*returns/g)) {
  const args = m[2].trim() ? m[2].split(',').map(a => a.trim()).map(a => ({ name: a.split(/\s+/)[0], optional: /\sdefault\s/i.test(a) })) : [];
  SIG.set(m[1], args);
}
const GRANTED = new Set([...M005.matchAll(/grant execute on function public\.(tai_\w+)\(/g)].map(m => m[1]));
function columns(sql, table) {
  const m = sql.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  if (!m) return null;
  return new Set(m[1].split('\n').map(l => l.match(/^\s{2}([a-z_]+)\s/)).filter(Boolean).map(x => x[1]).filter(c => c !== 'constraint'));
}
const COLS = {};
for (const t of ['tai_templates', 'tai_theses', 'tai_chapters', 'tai_sections', 'tai_section_versions', 'tai_reviews']) COLS[t] = columns(M005, t);
for (const t of ['production_projects', 'production_stages']) COLS[t] = columns(M003, t);

// ---------- fake Supabase, with a small model of the migration 005 functions ----------
function fake(ROLE, OPTS) {
  const uid = () => 'id-' + Math.random().toString(36).slice(2, 10);
  const now = () => new Date().toISOString();
  const user = ROLE === 'anon' ? null : { id: ROLE === 'admin' ? 'a1' : 's1', email: ROLE + '@example.test', user_metadata: {} };
  const db = window.__db = {
    profiles: [{ id: 's1', full_name: 'Asha Rao', email: 'asha@example.test' }, { id: 's2', full_name: 'Ravi <b>K</b>', email: 'ravi@example.test' }],
    thesis_requests: [
      { id: 'r1', student_id: 's1', service_type: 'Full Thesis Support', thesis_topic: 'Glaucoma <i>study</i>', status: 'accepted', created_at: '2026-12-01' },
      { id: 'r2', student_id: 's2', service_type: 'Statistics', thesis_topic: 'Cornea', status: 'quoted', created_at: '2026-11-01' },
      { id: 'r3', student_id: 's2', service_type: 'Full Thesis Support', thesis_topic: 'Retina', status: 'in_progress', created_at: '2026-10-01' }
    ],
    production_projects: [], production_stages: [], production_versions: [],
    tai_templates: [], tai_theses: [], tai_chapters: [], tai_sections: [], tai_section_versions: [], tai_reviews: [],
    ...(OPTS.db || {})
  };
  window.__calls = [];
  const fail = (message, code = '22023') => { throw { message, code }; };
  const KEYS = ['setup_protocol', 'question_objectives', 'literature_review', 'methodology', 'sample_size_statistics', 'results', 'discussion_conclusion', 'final_compilation'];
  const PH = /\[(todo|tbd|citation needed|insert[^\]]*|reference[^\]]*|ref|cite|placeholder|data[^\]]*)\]|\bXX+\b|\?\?\?|<<[^>]*>>/gi;
  const thesisOfSection = sid => { const s = db.tai_sections.find(x => x.id === sid); if (!s) fail('Section not found', 'P0002'); return db.tai_chapters.find(c => c.id === s.chapter_id).thesis_id; };
  function editable(tid) {
    const t = db.tai_theses.find(x => x.id === tid);
    if (!t) fail('Thesis not found', 'P0002');
    if (t.status !== 'active') fail(`This thesis is ${t.status.replace('_', ' ')} and read-only: set it back to active before changing it`);
  }
  const keyOk = k => /^[a-z][a-z0-9_]{0,59}$/.test(k || '');
  const F = {
    tai_structure_problem: a => Array.isArray(a.p_structure) && a.p_structure.length ? null : 'the structure must have 1 to 40 chapters',
    tai_create_template(a) {
      if (!/^[A-Z][A-Z0-9_]{1,29}$/.test(a.p_code || '')) fail('Template code must be 2 to 30 capital letters, digits or _ (e.g. RGUHS)');
      if (!String(a.p_name || '').trim()) fail('Template name is required');
      const p = F.tai_structure_problem(a); if (p) fail('Template structure: ' + p);
      const version = Math.max(0, ...db.tai_templates.filter(t => t.code === a.p_code).map(t => t.version)) + 1;
      const id = uid();
      db.tai_templates.push({ id, code: a.p_code, version, name: a.p_name, status: 'draft', structure: a.p_structure, settings: a.p_settings || {}, source_note: a.p_source_note || null, created_at: now(), activated_at: null, retired_at: null });
      return id;
    },
    tai_update_template(a) {
      const t = db.tai_templates.find(x => x.id === a.p_template_id);
      if (!t) fail('Template not found', 'P0002');
      if (t.status !== 'draft') fail('Only a draft template can be edited: create a new version instead');
      Object.assign(t, { name: a.p_name, structure: a.p_structure, settings: a.p_settings, source_note: a.p_source_note });
    },
    tai_activate_template(a) {
      const t = db.tai_templates.find(x => x.id === a.p_template_id);
      if (!t || t.status !== 'draft') fail('Only a draft template can be activated');
      db.tai_templates.filter(x => x.code === t.code && x.status === 'active').forEach(x => { x.status = 'retired'; x.retired_at = now(); });
      t.status = 'active'; t.activated_at = now();
    },
    tai_retire_template(a) {
      const t = db.tai_templates.find(x => x.id === a.p_template_id && x.status === 'active');
      if (!t) fail('Only an active template can be retired');
      t.status = 'retired'; t.retired_at = now();
    },
    tai_create_thesis(a) {
      const t = db.tai_templates.find(x => x.id === a.p_template_id);
      if (!t) fail('Template not found', 'P0002');
      if (t.status !== 'active') fail('Only an active template can be used for a new thesis');
      const r = db.thesis_requests.find(x => x.id === a.p_request_id);
      let p = db.production_projects.find(x => x.request_id === a.p_request_id);
      if (!p) {
        if (!['accepted', 'in_progress', 'completed'].includes(r.status)) fail('Production starts only after the student accepts the quotation');
        p = { id: uid(), request_id: r.id, title: r.thesis_topic, status: 'active' };
        db.production_projects.push(p);
        KEYS.forEach((k, i) => db.production_stages.push({ id: uid(), project_id: p.id, stage_key: k, position: i + 1, status: 'not_started', approved_version_id: null }));
      }
      const ex = db.tai_theses.find(x => x.production_project_id === p.id);
      if (ex) return ex.id;
      const id = uid();
      db.tai_theses.push({ id, production_project_id: p.id, template_id: t.id, template_snapshot: { template_id: t.id, code: t.code, version: t.version, name: t.name, structure: t.structure, settings: t.settings }, working_title: a.p_working_title || p.title, status: 'active', created_at: now(), updated_at: now() });
      t.structure.forEach((c, i) => {
        const cid = uid();
        db.tai_chapters.push({ id: cid, thesis_id: id, position: i + 1, key: c.key, title: c.title, guidance: c.guidance || null, required: !!c.required, origin: 'template', source_stage_key: c.source_stage_key || null, archived: false });
        c.sections.forEach((s, j) => db.tai_sections.push({ id: uid(), chapter_id: cid, position: j + 1, key: s.key, title: s.title, guidance: s.guidance || null, required: !!s.required, origin: 'template', word_target: s.word_target || null, archived: false, status: 'not_started', approved_version_id: null, approved_at: null }));
      });
      return id;
    },
    tai_update_thesis(a) {
      const t = db.tai_theses.find(x => x.id === a.p_thesis_id);
      if (!t) fail('Thesis not found', 'P0002');
      if (a.p_working_title !== null && a.p_working_title !== undefined && t.status !== 'active' && (a.p_status || t.status) !== 'active') fail(`This thesis is ${t.status.replace('_', ' ')} and read-only: set it back to active before changing it`);
      if (a.p_status === 'completed' && t.status !== 'completed') {
        const chs = db.tai_chapters.filter(c => c.thesis_id === t.id && !c.archived).map(c => c.id);
        if (db.tai_sections.some(s => chs.includes(s.chapter_id) && !s.archived && s.status !== 'approved')) fail('Every active section must be approved before the thesis is marked completed');
      }
      if (a.p_working_title) t.working_title = a.p_working_title;
      if (a.p_status) t.status = a.p_status;
    },
    tai_add_chapter(a) {
      editable(a.p_thesis_id);
      if (!keyOk(a.p_key)) fail('Key must start with a letter and use only a-z, 0-9 and _ (at most 60)');
      if (db.tai_chapters.some(c => c.thesis_id === a.p_thesis_id && c.key === a.p_key)) fail('A chapter with this key already exists');
      const id = uid();
      db.tai_chapters.push({ id, thesis_id: a.p_thesis_id, position: Math.max(0, ...db.tai_chapters.filter(c => c.thesis_id === a.p_thesis_id).map(c => c.position)) + 1, key: a.p_key, title: a.p_title, guidance: a.p_guidance, required: false, origin: 'custom', source_stage_key: a.p_source_stage_key, archived: false });
      return id;
    },
    tai_add_section(a) {
      const c = db.tai_chapters.find(x => x.id === a.p_chapter_id);
      editable(c.thesis_id);
      if (!keyOk(a.p_key)) fail('Key must start with a letter and use only a-z, 0-9 and _ (at most 60)');
      const id = uid();
      db.tai_sections.push({ id, chapter_id: c.id, position: Math.max(0, ...db.tai_sections.filter(s => s.chapter_id === c.id).map(s => s.position)) + 1, key: a.p_key, title: a.p_title, guidance: a.p_guidance, required: false, origin: 'custom', word_target: a.p_word_target, archived: false, status: 'not_started', approved_version_id: null, approved_at: null });
      return id;
    },
    tai_update_chapter(a) {
      const c = db.tai_chapters.find(x => x.id === a.p_chapter_id); editable(c.thesis_id);
      if (c.required && a.p_title !== null && a.p_title !== c.title) fail('A required university chapter keeps its template title');
      if (a.p_title !== null) c.title = a.p_title;
      if (a.p_guidance !== null) c.guidance = a.p_guidance || null;
    },
    tai_update_section(a) {
      const s = db.tai_sections.find(x => x.id === a.p_section_id); editable(thesisOfSection(s.id));
      if (s.required && a.p_title !== null && a.p_title !== s.title) fail('A required university section keeps its template title');
      if (a.p_title !== null) s.title = a.p_title;
      if (a.p_guidance !== null) s.guidance = a.p_guidance || null;
      if (a.p_word_target !== null) s.word_target = a.p_word_target || null;
    },
    tai_move_item(a) {
      const list = a.p_kind === 'chapter' ? db.tai_chapters : db.tai_sections;
      const x = list.find(i => i.id === a.p_id);
      const parent = a.p_kind === 'chapter' ? 'thesis_id' : 'chapter_id';
      editable(a.p_kind === 'chapter' ? x.thesis_id : thesisOfSection(x.id));
      const sib = list.filter(i => i[parent] === x[parent]).sort((p, q) => p.position - q.position);
      const k = sib.indexOf(x), o = sib[a.p_direction === 'up' ? k - 1 : k + 1];
      if (o) [x.position, o.position] = [o.position, x.position];
    },
    tai_set_item_archived(a) {
      const x = (a.p_kind === 'chapter' ? db.tai_chapters : db.tai_sections).find(i => i.id === a.p_id);
      editable(a.p_kind === 'chapter' ? x.thesis_id : thesisOfSection(x.id));
      if (a.p_archived && x.required) fail('A required university item cannot be archived');
      x.archived = a.p_archived;
    },
    _version(sid, source, content, stageVersion) {
      editable(thesisOfSection(sid));
      const s = db.tai_sections.find(x => x.id === sid);
      const n = (content.match(PH) || []).length;
      const id = uid();
      db.tai_section_versions.push({ id, section_id: sid, version_no: Math.max(0, ...db.tai_section_versions.filter(v => v.section_id === sid).map(v => v.version_no)) + 1, source, content, source_stage_version_id: stageVersion || null, validation: { placeholders: n, has_blocking: n > 0, words: content.trim().split(/\s+/).length }, created_at: now() });
      Object.assign(s, { status: 'drafting', approved_version_id: null, approved_at: null });
      return id;
    },
    tai_save_section_version: a => { if (!String(a.p_content || '').trim()) fail('Write some content first'); return F._version(a.p_section_id, 'manual', a.p_content); },
    tai_import_stage_version(a) {
      const pv = db.production_versions.find(v => v.id === a.p_stage_version_id);
      const st = pv && db.production_stages.find(s => s.id === pv.stage_id && s.status === 'approved' && s.approved_version_id === pv.id);
      if (!st) fail('Only the approved version of a stage of this thesis\'s production project can be imported');
      return F._version(a.p_section_id, 'stage_import', pv.content, pv.id);
    },
    tai_submit_section(a) {
      editable(thesisOfSection(a.p_section_id));
      const s = db.tai_sections.find(x => x.id === a.p_section_id);
      if (s.status !== 'drafting' || !db.tai_section_versions.some(v => v.section_id === s.id)) fail('Only an active section with a new draft can be sent for review');
      s.status = 'in_review';
    },
    tai_review_version(a) {
      const v = db.tai_section_versions.find(x => x.id === a.p_version_id);
      if (!v) fail('Version not found', 'P0002');
      editable(thesisOfSection(v.section_id));
      const s = db.tai_sections.find(x => x.id === v.section_id);
      if (s.status !== 'in_review') fail('Send the section for review before recording a decision');
      if (v.version_no !== Math.max(...db.tai_section_versions.filter(x => x.section_id === s.id).map(x => x.version_no))) fail('Only the latest version of a section can be reviewed');
      if (a.p_decision === 'approved') {
        if (!a.p_attest) fail('Approval requires confirming that a qualified person reviewed this version');
        if (v.validation.has_blocking) fail('Resolve placeholders and blocking validation issues before approval');
        if (v.source !== 'manual' && !a.p_notes) fail('Record what you checked before approving imported text');
      } else if (!a.p_notes) fail('Describe the changes needed');
      db.tai_reviews.push({ id: uid(), section_id: s.id, version_id: v.id, decision: a.p_decision, notes: a.p_notes, attested: !!a.p_attest, created_at: now() });
      Object.assign(s, a.p_decision === 'approved' ? { status: 'approved', approved_version_id: v.id, approved_at: now() } : { status: 'changes_requested', approved_version_id: null, approved_at: null });
      return a.p_decision;
    }
  };
  function builder(table) {
    const q = { table, ops: [] };
    const b = {
      select(c) { q.ops.push(['select', c]); return b; },
      order(c, o) { q.ops.push(['order', c, o]); return b; },
      limit(n) { q.ops.push(['limit', n]); return b; },
      eq(c, v) { q.ops.push(['eq', c, v]); return b; },
      in(c, v) { q.ops.push(['in', c, v]); return b; },
      update(v) { q.ops.push(['update', v]); return b; },
      maybeSingle() { q.ops.push(['maybeSingle']); return b; },
      then(res, rej) {
        window.__calls.push(q);
        let out;
        if (OPTS.missing005 && table.startsWith('tai_')) out = { data: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` } };
        else if (ROLE !== 'admin' && table.startsWith('tai_')) out = { data: [], error: null };     // RLS: admins only
        else if (q.ops.some(o => o[0] === 'maybeSingle')) out = { data: db.profiles.find(p => p.id === (user && user.id)) || null, error: null };
        else if (q.ops.some(o => o[0] === 'update')) out = { data: null, error: null };
        else {
          let r = (db[table] || []).slice();
          for (const o of q.ops) {
            if (o[0] === 'eq') r = r.filter(x => x[o[1]] === o[2]);
            if (o[0] === 'in') r = r.filter(x => o[2].includes(x[o[1]]));
          }
          const orders = q.ops.filter(o => o[0] === 'order');
          r.sort((x, y) => { for (const [, c, o] of orders) { const d = x[c] < y[c] ? -1 : x[c] > y[c] ? 1 : 0; if (d) return (o && o.ascending === false) ? -d : d; } return 0; });
          out = { data: JSON.parse(JSON.stringify(r)), error: null };
        }
        return Promise.resolve(out).then(res, rej);
      }
    };
    return b;
  }
  window.supabase = { createClient() { return {
    auth: {
      getSession: async () => ({ data: { session: user ? { user } : null }, error: null }),
      onAuthStateChange(cb) { window.__authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ data: {}, error: null }),
      signUp: async () => ({ data: {}, error: null })
    },
    rpc: async (name, args) => {
      window.__calls.push({ rpc: name, args: JSON.parse(JSON.stringify(args || {})) });
      if (name === 'is_ocued_admin') return { data: ROLE === 'admin', error: null };
      if (!F[name] || name.startsWith('_')) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
      if (ROLE !== 'admin') return { data: null, error: { code: '42501', message: 'Administrator access required' } };
      try { return { data: F[name](args || {}), error: null }; } catch (e) { return { data: null, error: e }; }
    },
    from: builder
  }; } };
}

async function load(role, hash = '', opts = {}) {
  const page = SRC.replace(CDN, `<script>(${fake.toString()})(${JSON.stringify(role)}, ${JSON.stringify(opts)});</script>`)
    .replace(TAG, opts.noModule ? '' : `<script>${MODULE}</script>`);
  const errors = [];
  const dom = new JSDOM(page, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/index.html' + hash,
    beforeParse(w) {
      w.alert = m => { (w.__alerts = w.__alerts || []).push(m); };
      w.__confirms = [];
      w.confirm = m => { w.__confirms.push(m); return w.__confirm !== undefined ? w.__confirm : true; };
      w.scrollTo = () => {};
      w.addEventListener('error', e => errors.push(String(e.message)));
    }
  });
  await tick(120);
  const w = dom.window, d = w.document;
  const $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  const api = {
    w, d, $, $$, errors,
    active: () => $('.page.active')?.id,
    taiTab: () => $('#admin-thesis-ai').dataset.taiTab,
    notice: () => $('#taiNotice').textContent,
    enter: async () => { $('#enterOcuEd').click(); await tick(120); },
    go: async id => { w.history.replaceState(null, '', '#' + id); w.showPage(id); await tick(120); },
    tab: async name => { $(`#admin-thesis-ai .tabbar a[data-tai-tab="${name}"]`).click(); await tick(80); },
    click: async (sel, ms = 120) => { const el = typeof sel === 'string' ? $(sel) : sel; if (!el) throw new Error('missing ' + sel); el.click(); await tick(ms); },
    submit: async (form, ms = 150) => { form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await tick(ms); },
    change: async (el, value, ms = 150) => { el.value = value; el.dispatchEvent(new w.Event('change', { bubbles: true })); await tick(ms); },
    rpcs: name => w.__calls.filter(c => c.rpc && (!name || c.rpc === name)),
    lastRpc: name => api.rpcs(name).at(-1),
    taiReads: () => w.__calls.filter(c => c.table && (c.table.startsWith('tai_') || c.table.startsWith('production_'))),
    db: () => w.__db,
  };
  return api;
}
const STRUCTURE = [
  { key: 'introduction', title: 'Introduction', required: true, sections: [{ key: 'background', title: 'Background', required: true, word_target: 400 }, { key: 'rationale', title: 'Rationale' }] },
  { key: 'review_of_literature', title: 'Review of literature', source_stage_key: 'literature_review', sections: [{ key: 'overview', title: 'Overview', required: true }] }
];
function seedTemplates() {   // fictional test university, NOT a real university's rules
  return { tai_templates: [{ id: 't1', code: 'TESTUNI', version: 1, name: 'Test University MS', status: 'active', structure: STRUCTURE, settings: {}, source_note: 'Test handbook 2026, pp. 1-4', created_at: '2026-12-01T00:00:00Z', activated_at: '2026-12-02T00:00:00Z', retired_at: null }] };
}
// Every call the page made matches the real database contract.
function contractCheck(p, label) {
  const bad = [];
  for (const c of p.w.__calls) {
    if (c.rpc && c.rpc.startsWith('tai_')) {
      const sig = SIG.get(c.rpc);
      if (!sig || !GRANTED.has(c.rpc)) { bad.push(`${c.rpc}: not a granted migration 005 function`); continue; }
      const names = sig.map(a => a.name);
      for (const k of Object.keys(c.args)) if (!names.includes(k)) bad.push(`${c.rpc}: unknown argument ${k}`);
      for (const a of sig) if (!a.optional && !(a.name in c.args)) bad.push(`${c.rpc}: missing required argument ${a.name}`);
    }
    if (c.table && COLS[c.table]) {
      for (const o of c.ops) {
        if (o[0] === 'select') for (const col of o[1].split(',')) if (!COLS[c.table].has(col.trim())) bad.push(`${c.table}.${col}: no such column`);
        if (['eq', 'in', 'order'].includes(o[0]) && !COLS[c.table].has(o[1])) bad.push(`${c.table}.${o[1]}: no such column (${o[0]})`);
        if (o[0] === 'update') bad.push(`${c.table}: direct update (must use a tai_* function)`);
      }
    }
    if (c.table && c.table.startsWith('tai_') && c.ops.some(o => ['insert', 'upsert', 'delete', 'update'].includes(o[0]))) bad.push(`${c.table}: direct write`);
  }
  check(`${label}: every tai_* call uses a real migration 005 function, argument and column`, bad.length === 0, [...new Set(bad)].join('; '));
}

(async () => {
  console.log('\n=== Thesis AI Generator frontend (jsdom) ===');

  console.log('\n[Contract parsed from migration 005]');
  check('16 RPCs and 2 validators granted to authenticated', GRANTED.size === 18, GRANTED.size);
  check('all six tai_* tables parsed', Object.values(COLS).every(Boolean) && COLS.tai_sections.has('approved_version_id'));
  check('the module never writes a table directly', !/\.(insert|upsert|delete|update)\(/.test(MODULE));
  check('the module calls only tai_* functions', [...MODULE.matchAll(/rpc\('([a-z_]+)'/g)].every(m => GRANTED.has(m[1])));
  check('every granted tai_* RPC (except tai_valid_key) is used by the module', [...GRANTED].filter(n => n !== 'tai_valid_key').every(n => MODULE.includes(`'${n}'`)),
    [...GRANTED].filter(n => n !== 'tai_valid_key' && !MODULE.includes(`'${n}'`)).join());
  check('no AI, upload, DOCX or external API calls in the module', !/functions\.invoke|fetch\(|XMLHttpRequest|storage\.|\.docx|FileReader|type="file"/i.test(MODULE));
  check('no university rules built in (no RGUHS structure or seed)', !/RGUHS[^']{0,40}(structure|chapter)/i.test(MODULE) && !/tai_create_template[^\n]*RGUHS/.test(MODULE));

  // ---------- navigation and tabs ----------
  console.log('\n[Sidebar navigation and tabs (admin)]');
  {
    const p = await load('admin', '', { db: seedTemplates() });
    await p.enter();
    const link = p.$('#adminNav a[data-page="admin-thesis-ai"]');
    await p.click(link);
    check('sidebar link opens #admin-thesis-ai with crumb, hash and highlight', p.active() === 'admin-thesis-ai' && p.$('#crumb').textContent === 'Administration / Thesis AI Generator'
      && p.w.location.hash === '#admin-thesis-ai' && link.classList.contains('active') && p.$$('#sidebar nav a.active').length === 1);
    check('Thesis Production submenu stays closed on the Thesis AI page', !p.$('#prodNavGroup').classList.contains('open'));
    const tabs = p.$$('#admin-thesis-ai .tabbar a').map(a => a.textContent);
    check('six tabs in the approved order', JSON.stringify(tabs) === JSON.stringify(['Theses', 'Structure', 'Section Editor', 'Review & Approval', 'University Guidelines & Resources', 'Templates']), tabs.join(' | '));
    check('opens on the Theses tab and loads templates, theses and projects', p.taiTab() === 'theses' && ['tai_templates', 'tai_theses', 'production_projects'].every(t => p.w.__calls.some(c => c.table === t)));
    const reads = p.w.__calls.filter(c => c.table === 'tai_templates').length;
    for (const [key, panel] of [['structure', 'taiStructure'], ['editor', 'taiEditor'], ['review', 'taiReview'], ['library', 'taiLibrary'], ['templates', 'taiTemplates'], ['theses', 'taiTheses']]) {
      await p.tab(key);
      const a = p.$(`#admin-thesis-ai .tabbar a[data-tai-tab="${key}"]`);
      check(`tab "${a.textContent}": shown, highlighted alone, sidebar still highlighted, panel rendered`, p.taiTab() === key && a.classList.contains('active')
        && p.$$('#admin-thesis-ai .tabbar a.active').length === 1 && link.classList.contains('active') && p.$('#' + panel).innerHTML.trim() !== '' && p.active() === 'admin-thesis-ai');
    }
    check('switching tabs does not reload data', p.w.__calls.filter(c => c.table === 'tai_templates').length === reads);
    const css = SRC.match(/#admin-thesis-ai\[data-tai-tab=theses\] \[data-tai-panel=theses\]/);
    check('one panel per tab is shown (CSS rules present for all six)', !!css && ['structure', 'editor', 'review', 'library', 'templates'].every(t => SRC.includes(`#admin-thesis-ai[data-tai-tab=${t}] [data-tai-panel=${t}]`)));
    check('every panel is inside the admin page', p.$$('[data-tai-panel]').length === 6 && p.$$('[data-tai-panel]').every(e => e.closest('#admin-thesis-ai')));
    await p.tab('templates');
    await p.click('#adminNav a[data-page="admin-production"][data-prod-tab="projects"]');
    check('leaving for Thesis Production works and leaves its tabs intact', p.active() === 'admin-production' && p.$('#admin-production').dataset.prodTab === 'projects');
    await p.click(link);
    check('coming back reopens the last Thesis AI tab and reloads', p.active() === 'admin-thesis-ai' && p.taiTab() === 'templates' && p.w.__calls.filter(c => c.table === 'tai_templates').length > reads);
    check('no page errors', p.errors.length === 0, p.errors.join('; '));
    contractCheck(p, 'navigation');
  }

  // ---------- access ----------
  console.log('\n[Admin-only access and deep links]');
  {
    const a = await load('admin', '#admin-thesis-ai', { db: seedTemplates() });
    check('admin deep link #admin-thesis-ai opens it', a.active() === 'admin-thesis-ai' && /TESTUNI/.test(a.$('#taiTheses').textContent));
    const s = await load('student', '#admin-thesis-ai', { db: seedTemplates() });
    check('student deep link → home, with no Thesis AI data requested', s.active() === 'home' && s.taiReads().length === 0, s.active());
    await s.go('admin-thesis-ai');
    check('student showPage(#admin-thesis-ai) blocked → home', s.active() === 'home' && /Administrator access required/.test(s.$('#appNotice').textContent));
    check('student has no Thesis AI link', !s.$$('#studentNav a, #userDrop a').some(x => x.dataset.page === 'admin-thesis-ai') && s.$('#adminNav').style.display === 'none');
    await s.w.ThesisAI.load();
    check('ThesisAI.load() refuses a student (no queries, no RPCs)', s.taiReads().length === 0 && s.rpcs().every(c => c.rpc === 'is_ocued_admin'));
    s.$('#admin-thesis-ai').dataset.taiTab = 'templates';
    s.w.ThesisAI.tabShown('templates');
    check('a student sees no Thesis AI content', s.$('#taiTemplates').innerHTML === '' && s.$('#taiTheses').textContent.trim() === 'Loading…');
    const n = await load('anon', '#admin-thesis-ai');
    check('signed-out deep link → landing page with the admin login', !n.$('#appShell').classList.contains('entered') && n.$('#authCard').classList.contains('admin-mode') && /administrator/i.test(n.$('#authMessage').textContent));
    await n.go('admin-thesis-ai');
    check('signed-out showPage(#admin-thesis-ai) stays on the landing page, no data', !n.$('#appShell').classList.contains('entered') && n.taiReads().length === 0);
    const m = await load('admin', '#admin-thesis-ai', { missing005: true });
    check('migration 005 not applied: a clear setup message, no crash', /migration 005/.test(m.notice()) && /05_deploy\.sql/.test(m.$('#taiTheses').textContent) && m.errors.length === 0, m.notice());
    // The real page loads the module as a separate file, which can arrive AFTER a saved session is restored.
    {
      const page = SRC.replace(CDN, `<script>(${fake.toString()})("admin", ${JSON.stringify({ db: seedTemplates() })});</script>`);
      // Serves the module from disk a little late, like a network download; nothing else is fetched.
      const { ResourceLoader } = require(require.resolve('jsdom', { paths: [path.join(__dirname, '../admin-sidebar')] }));
      class Files extends ResourceLoader {
        fetch(url) {
          const u = new URL(url);
          if (u.pathname !== '/assets/js/thesis-ai.js') return null;
          return new Promise(r => setTimeout(() => r(fs.readFileSync(path.join(ROOT, u.pathname))), 150));
        }
      }
      const dom = new JSDOM(page, { runScripts: 'dangerously', resources: new Files(), pretendToBeVisual: true, url: 'http://localhost/index.html#admin-thesis-ai',
        beforeParse(w) { w.scrollTo = () => {}; } });
      await new Promise(r => dom.window.addEventListener('load', r));
      await tick(200);
      const d = dom.window.document;
      check('saved session + deep link, module as a separate file: the page waits for it and loads (no false "did not load")',
        d.querySelector('.page.active')?.id === 'admin-thesis-ai' && !/did not load/.test(d.getElementById('taiNotice').textContent) && /TESTUNI/.test(d.getElementById('taiTheses').textContent),
        d.getElementById('taiNotice').textContent);
      dom.window.close();
    }
    const x = await load('admin', '#admin-thesis-ai', { noModule: true });
    check('module file missing: a clear message, the rest of the dashboard still works', /thesis-ai\.js/.test(x.notice()) && x.errors.length === 0);
    await x.go('admin-production');
    check('…and Thesis Production still opens', x.active() === 'admin-production');
  }

  // ---------- library and empty states ----------
  console.log('\n[University Guidelines & Resources: empty states]');
  {
    const p = await load('admin', '#admin-thesis-ai');
    check('no template is created automatically (no seed)', p.rpcs('tai_create_template').length === 0 && p.db().tai_templates.length === 0);
    check('Theses tab: no active template → explanation, Create disabled', !!p.$('[data-tai-empty="no-active-template"]') && /official documents/.test(p.$('#taiTheses').textContent) && p.$('form[data-tai-form="create-thesis"] button').disabled);
    await p.tab('library');
    const lib = p.$('#taiLibrary').textContent;
    check('library: official documents must be supplied before verification and activation', /official documents/i.test(lib) && /verified and activated/.test(lib) && /not available yet/.test(lib));
    check('library: universities empty state', !!p.$('[data-tai-empty="no-universities"]'));
    const cats = p.$$('[data-tai-category]').map(c => c.querySelector('h4').textContent);
    check('library: the six resource categories', JSON.stringify(cats) === JSON.stringify(['Official dissertation guidelines', 'Synopsis formats', 'Formatting manuals', 'Departmental instructions', 'Sample approved theses', 'Referencing requirements']), cats.join(' | '));
    check('library: every category shows its empty state', p.$$('[data-tai-category]').every(c => /No documents yet/.test(c.textContent)));
    check('library: no upload control', p.$$('#admin-thesis-ai input[type=file]').length === 0);
    check('library: no invented university rules shown', !/RGUHS/.test(p.$('#taiLibrary').textContent.replace(/e\.g\. RGUHS/g, '')));
    await p.tab('templates');
    check('templates: empty state names the official documents and no pre-loaded rules', !!p.$('[data-tai-empty="no-templates"]') && /No RGUHS or other university rules are pre-loaded/.test(p.$('#taiTemplates').textContent));
    for (const [t, sel] of [['structure', '#taiStructure'], ['editor', '#taiEditor'], ['review', '#taiReview']]) {
      await p.tab(t);
      check(`${t}: no thesis → empty state`, /No theses yet/.test(p.$(sel).textContent));
    }
  }

  // ---------- templates and version selection ----------
  console.log('\n[Templates: draft, verify, activate, versions, retire]');
  let flow;
  {
    const p = flow = await load('admin', '#admin-thesis-ai');
    await p.tab('templates');
    await p.click('[data-tai-act="new-template"]');
    const f = () => p.$('form[data-tai-form="template"]');
    f().elements.code.value = 'testuni';
    f().elements.name.value = 'Test University MS';
    f().elements.structure.value = '[not json';
    await p.submit(f());
    check('invalid JSON is caught before any call', /not valid JSON/.test(p.$('#taiTplCheck').textContent) && p.rpcs('tai_create_template').length === 0);
    f().elements.structure.value = JSON.stringify(STRUCTURE);
    await p.click('[data-tai-act="check-structure"]');
    check('Check structure asks the server validator (tai_structure_problem)', p.lastRpc('tai_structure_problem') && /valid/.test(p.$('#taiTplCheck').textContent));
    await p.submit(f());
    const c = p.lastRpc('tai_create_template');
    check('Save draft → tai_create_template(code upper-cased, name, structure, settings {}, source note null)', c && c.args.p_code === 'TESTUNI' && c.args.p_name === 'Test University MS'
      && JSON.stringify(c.args.p_structure) === JSON.stringify(STRUCTURE) && JSON.stringify(c.args.p_settings) === '{}' && c.args.p_source_note === null, JSON.stringify(c && c.args));
    check('the draft is listed as v1 Draft, the form closes', /v1\s*Draft/.test(p.$('#taiTemplates').textContent) && !p.$('form[data-tai-form="template"]'));
    const t1 = p.db().tai_templates[0].id;
    await p.click(`[data-tai-act="activate-template"][data-id="${t1}"]`);
    check('activation is refused without recorded source documents (no call)', p.rpcs('tai_activate_template').length === 0 && /source note/.test(p.notice()));
    await p.click(`[data-tai-act="edit-template"][data-id="${t1}"]`);
    check('Edit draft keeps the code read-only', f().elements.code.readOnly && f().elements.code.value === 'TESTUNI');
    f().elements.source_note.value = 'Test University handbook, 2026 edition, pages 3-9';
    await p.submit(f());
    const u = p.lastRpc('tai_update_template');
    check('Edit draft → tai_update_template(p_template_id, …, source note)', u && u.args.p_template_id === t1 && /pages 3-9/.test(u.args.p_source_note));
    await p.click(`[data-tai-act="activate-template"][data-id="${t1}"]`);
    check('Verify and activate asks for confirmation naming the sources', /verified it against the official documents/.test(p.w.__confirms.at(-1)) && /pages 3-9/.test(p.w.__confirms.at(-1)));
    check('→ tai_activate_template; v1 is Active', p.lastRpc('tai_activate_template')?.args.p_template_id === t1 && p.db().tai_templates[0].status === 'active' && /v1\s*Active/.test(p.$('#taiTemplates').textContent));
    check('an active template can no longer be edited or activated in the interface', !p.$(`[data-tai-act="edit-template"][data-id="${t1}"]`) && !p.$(`[data-tai-act="activate-template"][data-id="${t1}"]`) && !!p.$(`[data-tai-act="retire-template"][data-id="${t1}"]`));
    await p.tab('library');
    check('library lists the university with its active version', /TESTUNI/.test(p.$('#taiLibrary').textContent) && /active v1/.test(p.$('#taiLibrary').textContent));
    await p.click('[data-tai-act="pick-university"][data-code="TESTUNI"]');
    check('choosing the university shows its versions, usage and sources', /Template versions/.test(p.$('#taiLibrary').textContent) && /Used by 0/.test(p.$('#taiLibrary').textContent) && /pages 3-9/.test(p.$('#taiLibrary').textContent));
    check('…and still the six resource categories, empty', p.$$('[data-tai-category]').length === 6);
    contractCheck(p, 'templates');
  }

  // ---------- thesis creation, template version selection and snapshot ----------
  console.log('\n[Thesis creation and template version selection]');
  {
    const p = flow;
    await p.tab('theses');
    const form = p.$('form[data-tai-form="create-thesis"]');
    const reqs = [...form.elements.request.options].map(o => o.value).filter(Boolean);
    check('only accepted / in-progress requests can get a thesis', JSON.stringify(reqs.sort()) === JSON.stringify(['r1', 'r3']), reqs.join());
    check('request labels are escaped', !form.querySelector('i,b') && /Glaucoma <i>study<\/i>/.test(form.elements.request.textContent));
    const t1 = p.db().tai_templates[0].id;
    form.elements.request.value = 'r1'; form.elements.template.value = t1; form.elements.title.value = '  ';
    await p.submit(form);
    const ct = p.lastRpc('tai_create_thesis');
    check('Create thesis → tai_create_thesis(p_request_id, p_template_id, p_working_title null)', ct && ct.args.p_request_id === 'r1' && ct.args.p_template_id === t1 && ct.args.p_working_title === null, JSON.stringify(ct && ct.args));
    check('the thesis is listed with its frozen template snapshot TESTUNI v1', /TESTUNI v1/.test(p.$('#taiTheses').textContent) && /Asha Rao/.test(p.$('#taiTheses').textContent));
    check('the thesis title from the request is escaped', !p.$('#taiTheses i') && /Glaucoma <i>study<\/i>/.test(p.$('#taiTheses').textContent));
    // new template version: v2 replaces v1; the existing thesis keeps v1
    await p.tab('templates');
    await p.click(`[data-tai-act="version-template"][data-id="${t1}"]`);
    const f = p.$('form[data-tai-form="template"]');
    check('New version from this copies the structure and keeps the code', f.elements.code.value === 'TESTUNI' && f.elements.code.readOnly && JSON.parse(f.elements.structure.value).length === 2);
    f.elements.name.value = 'Test University MS (2027)';
    await p.submit(f);
    check('→ tai_create_template with the same code (the server numbers it v2)', p.lastRpc('tai_create_template').args.p_code === 'TESTUNI' && p.db().tai_templates.some(t => t.version === 2 && t.status === 'draft'));
    const t2 = p.db().tai_templates.find(t => t.version === 2).id;
    await p.click(`[data-tai-act="activate-template"][data-id="${t2}"]`);
    check('activating v2 warns that v1 will be retired and theses keep their snapshot', /retires v1/.test(p.w.__confirms.at(-1)) && /keep the template snapshot/.test(p.w.__confirms.at(-1)));
    check('v2 active, v1 retired', p.db().tai_templates.find(t => t.id === t1).status === 'retired' && p.db().tai_templates.find(t => t.id === t2).status === 'active');
    await p.tab('theses');
    const opts = [...p.$('form[data-tai-form="create-thesis"]').elements.template.options].filter(o => o.value);
    check('version selection: only the active version can be chosen; retired v1 is listed disabled', opts.find(o => o.value === t2 && !o.disabled) && opts.find(o => o.value === t1 && o.disabled));
    check('the existing thesis still shows TESTUNI v1 (its snapshot)', /TESTUNI v1/.test(p.$('#taiTheses [data-tai-thesis]').textContent));
    await p.tab('templates');
    check('usage: v1 used by 1 thesis, v2 by 0', /v1[\s\S]*used by 1/.test(p.$(`[data-tai-template="${t1}"]`).textContent) && /used by 0/.test(p.$(`[data-tai-template="${t2}"]`).textContent));
    await p.click(`[data-tai-act="retire-template"][data-id="${t2}"]`);
    check('Retire → tai_retire_template; then no active template for new theses', p.lastRpc('tai_retire_template').args.p_template_id === t2 && p.db().tai_templates.every(t => t.status !== 'active'));
    await p.tab('theses');
    check('…the Theses tab explains it, and Create is disabled', !!p.$('[data-tai-empty="no-active-template"]') && p.$('form[data-tai-form="create-thesis"] button').disabled);
    contractCheck(p, 'theses');
  }

  // ---------- structure editing ----------
  console.log('\n[Structure editing]');
  {
    const p = flow;
    const tid = p.db().tai_theses[0].id;
    await p.click(`[data-tai-act="open-thesis"][data-id="${tid}"]`, 200);
    check('Open structure → Structure tab with the thesis selected', p.taiTab() === 'structure' && p.$('#taiThesisPick').value === tid);
    check('template chapters and sections are shown in order', /1\. Introduction/.test(p.$('#taiStructure').textContent) && /1\.1 Background/.test(p.$('#taiStructure').textContent) && /2\. Review of literature/.test(p.$('#taiStructure').textContent));
    const intro = p.db().tai_chapters.find(c => c.key === 'introduction');
    check('a required chapter has no Archive button and a locked title', !p.$(`[data-tai-act="archive"][data-id="${intro.id}"]`) && p.$(`form[data-tai-form="update-chapter"][data-id="${intro.id}"]`).elements.title.disabled);
    const add = p.$('form[data-tai-form="add-chapter"]');
    add.elements.key.value = 'annexures'; add.elements.title.value = 'Annexures'; add.elements.stage.value = '';
    await p.submit(add);
    const ac = p.lastRpc('tai_add_chapter');
    check('Add chapter → tai_add_chapter(thesis, key, title, guidance null, stage null)', ac && ac.args.p_thesis_id === tid && ac.args.p_key === 'annexures' && ac.args.p_guidance === null && ac.args.p_source_stage_key === null);
    const ann = p.db().tai_chapters.find(c => c.key === 'annexures');
    check('the custom chapter is shown as 3. Annexures, Custom', /3\. Annexures/.test(p.$(`[data-tai-chapter="${ann.id}"]`).textContent) && /Custom/.test(p.$(`[data-tai-chapter="${ann.id}"]`).textContent));
    const as = p.$(`form[data-tai-form="add-section"][data-id="${ann.id}"]`);
    as.elements.key.value = 'consent_form'; as.elements.title.value = 'Consent form'; as.elements.word_target.value = '150';
    await p.submit(as);
    const asc = p.lastRpc('tai_add_section');
    check('Add section → tai_add_section(chapter, key, title, guidance null, word target 150)', asc && asc.args.p_chapter_id === ann.id && asc.args.p_word_target === 150 && asc.args.p_guidance === null);
    const bad = p.$(`form[data-tai-form="add-section"][data-id="${ann.id}"]`);
    bad.elements.key.value = 'Bad Key'; bad.elements.title.value = 'x';
    await p.submit(bad);
    check('the server\'s validation message is shown', /Key must start with a letter/.test(p.notice()), p.notice());
    await p.click(`[data-tai-act="move"][data-kind="chapter"][data-id="${ann.id}"][data-dir="up"]`);
    check('Move up → tai_move_item(chapter, id, up); order updated', JSON.stringify(p.lastRpc('tai_move_item').args) === JSON.stringify({ p_kind: 'chapter', p_id: ann.id, p_direction: 'up' }) && /2\. Annexures/.test(p.$('#taiStructure').textContent));
    const sec = p.db().tai_sections.find(s => s.key === 'consent_form');
    const ef = p.$(`form[data-tai-form="update-section"][data-id="${sec.id}"]`);
    ef.elements.title.value = 'Informed consent form'; ef.elements.word_target.value = ''; ef.elements.guidance.value = 'Bilingual';
    await p.submit(ef);
    const us = p.lastRpc('tai_update_section');
    check('Edit section → tai_update_section(title, guidance, word target 0 clears it)', us && us.args.p_title === 'Informed consent form' && us.args.p_word_target === 0 && us.args.p_guidance === 'Bilingual', JSON.stringify(us && us.args));
    const bg = p.db().tai_sections.find(s => s.key === 'background');
    const rf = p.$(`form[data-tai-form="update-section"][data-id="${bg.id}"]`);
    rf.elements.guidance.value = 'Keep it short';
    await p.submit(rf);
    check('a required section keeps its title (p_title null), other fields still change', p.lastRpc('tai_update_section').args.p_title === null && p.db().tai_sections.find(s => s.id === bg.id).guidance === 'Keep it short');
    p.w.__confirm = false;
    await p.click(`[data-tai-act="archive"][data-kind="section"][data-id="${sec.id}"]`);
    check('Archive asks first; declining does nothing', p.rpcs('tai_set_item_archived').length === 0);
    p.w.__confirm = true;
    await p.click(`[data-tai-act="archive"][data-kind="section"][data-id="${sec.id}"]`);
    check('Archive → tai_set_item_archived(section, id, true); shown archived with Restore', p.lastRpc('tai_set_item_archived').args.p_archived === true && !!p.$(`[data-tai-act="archive"][data-id="${sec.id}"][data-archived="false"]`));
    await p.click(`[data-tai-act="archive"][data-id="${sec.id}"][data-archived="false"]`);
    check('Restore → tai_set_item_archived(…, false)', p.lastRpc('tai_set_item_archived').args.p_archived === false);
    contractCheck(p, 'structure');
  }

  // ---------- versions and review ----------
  console.log('\n[Section versions and the review workflow]');
  {
    const p = flow;
    const bg = p.db().tai_sections.find(s => s.key === 'background');
    await p.click(`[data-tai-act="edit-section"][data-id="${bg.id}"]`, 200);
    check('Open in editor → Section Editor with the section chosen', p.taiTab() === 'editor' && p.$('#taiSectionPick').value === bg.id && /Background/.test(p.$('#taiEditor h3').textContent));
    check('Send for review disabled before any version', p.$('[data-tai-act="submit-section"]').disabled);
    const sv = () => p.$('form[data-tai-form="save-version"]');
    sv().elements.content.value = '   ';
    await p.submit(sv());
    check('empty content is refused before any call', p.rpcs('tai_save_section_version').length === 0 && /Write some content/.test(p.notice()));
    sv().elements.content.value = 'Glaucoma is a leading cause [citation needed] of blindness.';
    await p.submit(sv());
    const s1 = p.lastRpc('tai_save_section_version');
    check('Save → tai_save_section_version(p_section_id, p_content) — the only way to create a version', s1 && JSON.stringify(Object.keys(s1.args)) === '["p_section_id","p_content"]' && s1.args.p_section_id === bg.id);
    check('version 1 in the history, placeholder reported', /Version 1/.test(p.$('#taiEditor').textContent) && /1 placeholder/.test(p.$('#taiEditor').textContent));
    await p.submit(sv());
    check('saving unchanged text makes no new version', p.rpcs('tai_save_section_version').length === 1 && /No changes/.test(p.notice()));
    await p.click('[data-tai-act="submit-section"]');
    check('Send for review → tai_submit_section(p_section_id)', p.lastRpc('tai_submit_section')?.args.p_section_id === bg.id && p.db().tai_sections.find(s => s.id === bg.id).status === 'in_review');
    await p.tab('review');
    check('Review & Approval lists the section waiting', /Background/.test(p.$('#taiReview').textContent) && !p.$('[data-tai-empty="no-review"]'));
    await p.click(`[data-tai-act="review-section"][data-id="${bg.id}"]`, 200);
    const rf = () => p.$('form[data-tai-form="review"]');
    check('the latest version is shown for review; Approve disabled while placeholders remain', /Reviewing the latest version, 1/.test(p.$('#taiReview').textContent) && rf().querySelector('option[value="approved"]').disabled);
    rf().elements.decision.value = 'changes_requested'; rf().elements.notes.value = '';
    await p.submit(rf());
    check('Request changes needs notes (no call)', p.rpcs('tai_review_version').length === 0 && /Describe the changes/.test(p.notice()));
    rf().elements.notes.value = 'Add the citation.';
    await p.submit(rf());
    const r1 = p.lastRpc('tai_review_version');
    check('Request changes → tai_review_version(version, changes_requested, notes, attest false)', r1 && r1.args.p_decision === 'changes_requested' && r1.args.p_notes === 'Add the citation.' && r1.args.p_attest === false);
    check('the decision is in the review history; section shows Changes requested', /Changes requested on version 1/.test(p.$('#taiReview').textContent) && !rf());
    await p.tab('editor');
    check('Send for review disabled until a new draft exists', p.$('[data-tai-act="submit-section"]').disabled);
    sv().elements.content.value = 'Glaucoma is a leading cause of irreversible blindness (Tham et al., 2014).';
    await p.submit(sv());
    await p.click('[data-tai-act="submit-section"]');
    await p.tab('review');
    rf().elements.decision.value = 'approved'; rf().elements.notes.value = '';
    await p.submit(rf());
    check('Approve without attestation is refused (no call)', p.rpcs('tai_review_version').length === 1 && /qualified person/.test(p.notice()));
    rf().elements.attest.checked = true;
    await p.submit(rf());
    const r2 = p.lastRpc('tai_review_version');
    const v2 = p.db().tai_section_versions.find(v => v.section_id === bg.id && v.version_no === 2);
    check('Approve → tai_review_version(latest version 2, approved, notes null, attest true)', r2 && r2.args.p_version_id === v2.id && r2.args.p_decision === 'approved' && r2.args.p_notes === null && r2.args.p_attest === true);
    check('the section is approved, with version 2 immutable', p.db().tai_sections.find(s => s.id === bg.id).approved_version_id === v2.id && /Approved version 2 is immutable/.test(p.$('#taiReview').textContent));
    await p.tab('editor');
    check('the editor says the approved version is kept unchanged', /approved version is stored unchanged/.test(p.$('#taiEditor').textContent) && /Version 2 — approved/.test(p.$('#taiEditor').textContent));
    p.w.__confirm = false;
    sv().elements.content.value = 'Changed after approval';
    await p.submit(sv());
    check('saving over an approved section asks first; declining makes no version', p.rpcs('tai_save_section_version').length === 2 && /clears the approval/.test(p.w.__confirms.at(-1)));
    p.w.__confirm = true;
    // import from Thesis Production: the literature review chapter is linked to that stage
    const db = p.db();
    const proj = db.tai_theses[0].production_project_id;
    const st = db.production_stages.find(s => s.project_id === proj && s.stage_key === 'literature_review');
    db.production_versions.push({ id: 'pv1', stage_id: st.id, content: 'Approved literature review text.' });
    Object.assign(st, { status: 'approved', approved_version_id: 'pv1' });
    const ov = db.tai_sections.find(s => s.key === 'overview');
    await p.go('admin-thesis-ai');   // the stage was approved elsewhere: opening the page again reloads it
    check('reopening the page keeps the chosen thesis, section and tab', p.taiTab() === 'editor' && p.$('#taiSectionPick').value === bg.id);
    await p.change(p.$('#taiSectionPick'), ov.id, 200);
    check('a section of a chapter linked to an approved stage offers the import', !!p.$('[data-tai-act="import-stage"]') && /Literature review/.test(p.$('[data-tai-act="import-stage"]').textContent));
    await p.click('[data-tai-act="import-stage"]', 200);
    const im = p.lastRpc('tai_import_stage_version');
    check('Import → tai_import_stage_version(p_section_id, p_stage_version_id of the APPROVED stage version)', im && im.args.p_section_id === ov.id && im.args.p_stage_version_id === 'pv1');
    check('imported version shown as imported from Thesis Production', /imported from Thesis Production/.test(p.$('#taiEditor').textContent));
    contractCheck(p, 'versions and review');
  }

  // ---------- read-only theses ----------
  console.log('\n[On-hold, completed and archived theses are read-only]');
  for (const status of ['on_hold', 'archived', 'completed']) {
    const p = flow;
    const t = p.db().tai_theses[0];
    if (status === 'completed') {
      // every active section must be approved first (server rule): try, then approve all and complete
      await p.tab('theses');
      const uf = p.$(`form[data-tai-form="update-thesis"][data-id="${t.id}"]`);
      uf.elements.status.value = 'completed';
      await p.submit(uf);
      check('completing with unapproved sections shows the server\'s refusal', /Every active section must be approved/.test(p.notice()) && p.db().tai_theses[0].status === 'active', p.notice());
      for (const s of p.db().tai_sections) Object.assign(s, { status: 'approved', approved_version_id: 'x' });
    }
    await p.tab('theses');
    const uf = p.$(`form[data-tai-form="update-thesis"][data-id="${t.id}"]`);
    uf.elements.status.value = status;
    await p.submit(uf);
    const ut = p.lastRpc('tai_update_thesis');
    check(`set ${status} → tai_update_thesis(p_thesis_id, title null, status)`, ut && ut.args.p_status === status && ut.args.p_working_title === null && p.db().tai_theses[0].status === status);
    await p.tab('structure');
    check(`${status}: read-only banner`, !!p.$('[data-tai-readonly]') && /read-only/.test(p.$('#taiThesisBar').textContent));
    const ctrls = p.$$('#taiStructure form [name], #taiStructure button[data-tai-act="move"], #taiStructure button[data-tai-act="archive"], #taiStructure form button');
    check(`${status}: every structure control is disabled`, ctrls.length > 10 && ctrls.every(c => c.disabled), ctrls.filter(c => !c.disabled).map(c => c.outerHTML.slice(0, 60)).join(' '));
    const before = p.rpcs().length;
    for (const b of p.$$('#taiStructure button[data-tai-act="move"], #taiStructure button[data-tai-act="archive"]')) b.click();
    await tick(80);
    check(`${status}: clicking disabled buttons calls nothing`, p.rpcs().length === before);
    await p.tab('editor');
    check(`${status}: editor content, Save, Send for review and Import disabled`, p.$('#taiContent').disabled && p.$('form[data-tai-form="save-version"] button[type=submit]').disabled
      && p.$('[data-tai-act="submit-section"]').disabled && (!p.$('[data-tai-act="import-stage"]') || p.$('[data-tai-act="import-stage"]').disabled));
    // A forged submit (bypassing the disabled controls) is refused by the server and the refusal is shown.
    const sf = p.$('form[data-tai-form="save-version"]');
    p.$('#taiContent').value = 'forged change';
    await p.submit(sf);
    check(`${status}: a forced save is refused by the server (read-only), nothing stored`, /read-only/.test(p.notice()) && !p.db().tai_section_versions.some(v => v.content === 'forged change'), p.notice());
    await p.tab('review');
    check(`${status}: no review controls are enabled`, p.$$('#taiReview form [name], #taiReview form button').every(c => c.disabled));
    // title cannot change while read-only, except together with reactivation
    await p.tab('theses');
    const tf = p.$(`form[data-tai-form="update-thesis"][data-id="${t.id}"]`);
    tf.elements.title.value = 'Renamed while ' + status;
    await p.submit(tf);
    check(`${status}: renaming without reactivating is refused by the server`, /read-only/.test(p.notice()) && p.db().tai_theses[0].working_title !== 'Renamed while ' + status);
    const rf2 = p.$(`form[data-tai-form="update-thesis"][data-id="${t.id}"]`);
    rf2.elements.status.value = 'active';
    await p.submit(rf2);
    check(`${status} → active: editable again`, p.db().tai_theses[0].status === 'active' && !p.$('[data-tai-readonly]'));
    await p.tab('structure');
    check(`${status} → active: structure controls enabled again`, !p.$('form[data-tai-form="add-chapter"] button').disabled);
  }
  contractCheck(flow, 'read-only');
  check('no page errors during the whole flow', flow.errors.length === 0, flow.errors.join('; '));

  // ---------- logout ----------
  console.log('\n[Logout clears the Thesis AI workspace]');
  {
    const p = flow;
    p.$('#authLogout').click(); await tick(120);
    const st = p.w.ThesisAI.state();
    check('state cleared and panels emptied', st.theses.length === 0 && st.templates.length === 0 && st.thesisId === null
      && ['taiTheses', 'taiStructure', 'taiEditor', 'taiReview', 'taiLibrary', 'taiTemplates', 'taiThesisBar'].every(id => p.$('#' + id).innerHTML === ''));
    check('tab reset to Theses; page blocked after logout', p.taiTab() === 'theses' && (await p.go('admin-thesis-ai'), !p.$('#appShell').classList.contains('entered')));
  }

  // ---------- Thesis Production Beta unchanged ----------
  console.log('\n[Existing Thesis Production Beta unchanged]');
  {
    // the whole page, up to the next page (it contains nested <section> panels)
    const block = html => (html.match(/<section class="page" id="admin-production"[\s\S]*?(?=\n<section class="page" )/) || [''])[0];
    const nav = html => (html.match(/<div class="nav-sub" id="prodNavGroup">[\s\S]*?<\/div>\n    <\/div>/) || [''])[0];
    const prodJs = html => (html.match(/const PROD_STAGES = \[[\s\S]*?\n\/\/ Reloads the project list/) || [''])[0];
    let base = null;
    try { base = execFileSync('git', ['-C', ROOT, 'show', 'c5ddce8:index.html'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { /* no git history */ }
    if (base) {
      check('Thesis Production page markup identical to main (c5ddce8)', block(SRC).length > 5000 && block(SRC) === block(base), block(SRC).length);
      check('Thesis Production submenu markup identical to main', nav(SRC) !== '' && nav(SRC) === nav(base));
      check('Thesis Production script (stages, loaders, handlers) identical to main', prodJs(SRC) !== '' && prodJs(SRC) === prodJs(base));
      const h = s => crypto.createHash('sha256').update(s).digest('hex');
      const prodCss = html => html.split('\n').filter(l => l.includes('#admin-production') || l.startsWith('.prod-')).join('\n');
      check('Thesis Production CSS identical to main', h(prodCss(SRC)) === h(prodCss(base)));
    } else console.log('  SKIP git history not available: markup comparison with main');
    const p = await load('admin', '#admin-production');
    check('Thesis Production opens with its tabs and Beta tag', p.active() === 'admin-production' && p.$('#admin-production .tag').textContent === 'Beta' && p.$$('#admin-production .tabbar a').length === 5);
    check('Thesis Production makes no Thesis AI calls', !p.w.__calls.some(c => (c.table || '').startsWith('tai_') || (c.rpc || '').startsWith('tai_')));
    check('eight production stages unchanged', (SRC.match(/const PROD_STAGES = \[([\s\S]*?)\];/) || [, ''])[1].split('\n').filter(l => l.trim().startsWith("['")).length === 8);
  }

  console.log(`\nRESULT thesis_ai_frontend: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
