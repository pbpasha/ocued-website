// Phase 2 + Phase 4 functional tests for OcuEd (admin tools + student communication).
// Runs the real page in jsdom with a FAKE Supabase client (no network, no real database).
// The fake applies filters (eq/in/lte/gte/order/limit), insert/update/delete, the
// respond_to_quotation RPC, and a simple emulation of the RLS policies in
// supabase/migrations/20261212_001_command_centre.sql. Real RLS is tested separately
// against PostgreSQL by tests/rls/run_rls_tests.sh.
// Usage: node tests/phase2/phase2.test.js [index.html]
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(require.resolve('jsdom', { paths: [path.join(__dirname, '../admin-sidebar')] }));

const file = process.argv[2] || path.join(__dirname, '../../index.html');
const SRC = fs.readFileSync(file, 'utf8');
// The Supabase CDN <script> (pinned version + SRI) is replaced by the fake client below.
const CDN_RE = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/;
const CDN = (SRC.match(CDN_RE) || [])[0];
if (!CDN) throw new Error('Supabase CDN tag not found');

const today = (() => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; })();
const shift = days => { const d = new Date(); d.setDate(d.getDate() + days); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

const PROD_KEYS = ['setup_protocol','question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion','final_compilation'];
function seed() {
  return {
    production_projects: [], production_stages: [], production_versions: [], production_reviews: [], production_references: [],
    production_knowledge: [], production_publications: [],
    ocued_audit_log: [
      // Shaped like the real records written by ocued_audit_thesis_request / ocued_audit_payment (migration 002):
      // lower-case actions, and only status / quotation stored for requests (no topic).
      { id: 1, table_name: 'thesis_requests', row_id: 'r3', action: 'update', actor: 'a1', old_row: { status: 'reviewing', quotation: null }, new_row: { status: 'quoted', quotation: 8000, quotation_accepted_amount: null }, created_at: '2026-12-02T10:00:00Z' },
      { id: 2, table_name: 'thesis_requests', row_id: 'r4', action: 'insert', actor: 's2', old_row: null, new_row: { status: 'submitted', quotation: null, quotation_accepted_amount: null }, created_at: '2026-12-03T10:00:00Z' },
      { id: 3, table_name: 'payments', row_id: 'p9', action: 'void', actor: 'a1', old_row: { amount: 5000, voided_at: null }, new_row: { amount: 5000, voided_at: '2026-12-01T11:00:00Z' }, created_at: '2026-12-01T11:00:00Z' }
    ],
    profiles: [
      { id: 's1', full_name: 'Asha Rao', email: 'asha@example.test', mobile: '9000000000', college: 'GMC', course: 'MS Ophthalmology', university: 'KNRUHS' },
      { id: 's2', full_name: 'Ravi <b>K</b>', email: 'ravi@example.test', mobile: '9000000001', college: 'AIIMS', course: 'DNB Ophthalmology', university: 'NBEMS' }
    ],
    thesis_requests: [
      { id: 'r1', student_id: 's1', service_type: 'Full Thesis Support', thesis_topic: 'Glaucoma', requirements: '', deadline: '2027-01-01', status: 'accepted', quotation: 20000, created_at: '2026-12-01T10:00:00Z' },
      { id: 'r2', student_id: 's2', service_type: 'Statistics', thesis_topic: 'Cornea', requirements: 'x', deadline: null, status: 'reviewing', quotation: 5000, created_at: '2026-11-01T10:00:00Z' },
      { id: 'r3', student_id: 's1', service_type: 'Synopsis', thesis_topic: 'Retina', requirements: 'y', deadline: null, status: 'quoted', quotation: 8000, created_at: '2026-10-01T10:00:00Z' },
      { id: 'r4', student_id: 's2', service_type: 'Synopsis', thesis_topic: 'Uvea', requirements: '', deadline: null, status: 'submitted', quotation: null, created_at: '2026-09-01T10:00:00Z' }
    ],
    thesis_updates: [
      { id: 'u1', request_id: 'r1', stage: 'synopsis', progress: 30, title: 'Synopsis approved', body: 'Next: data collection', visible_to_student: true, created_at: '2026-12-05T10:00:00Z' },
      { id: 'u2', request_id: 'r1', stage: 'analysis', progress: 60, title: 'INTERNAL draft note', body: 'not for student', visible_to_student: false, created_at: '2026-12-06T10:00:00Z' },
      { id: 'u3', request_id: 'r2', stage: 'intake', progress: 5, title: 'Other student update', body: '', visible_to_student: true, created_at: '2026-12-06T10:00:00Z' }
    ],
    thesis_messages: [
      { id: 'm1', request_id: 'r1', sender_role: 'student', sender_id: 's1', kind: 'message', body: 'When is the next update?', admin_read: false, created_at: '2026-12-07T10:00:00Z' },
      { id: 'm2', request_id: 'r1', sender_role: 'admin', sender_id: 'a1', kind: 'message', body: 'This week.', admin_read: false, created_at: '2026-12-07T11:00:00Z' },
      { id: 'm3', request_id: 'r2', sender_role: 'student', sender_id: 's2', kind: 'change_request', body: 'Other student <script>x</script>', admin_read: false, created_at: '2026-12-07T12:00:00Z' }
    ],
    payments: [
      { id: 'p1', request_id: 'r1', amount: 5000, status: 'received', paid_on: '2026-12-02', method: 'UPI', reference: 'TX1', note: null, created_at: '2026-12-02T10:00:00Z' },
      { id: 'p2', request_id: 'r1', amount: 1000, status: 'refunded', paid_on: '2026-12-03', method: 'UPI', reference: 'TX2', note: null, created_at: '2026-12-03T10:00:00Z' },
      { id: 'p3', request_id: 'r2', amount: 2000, status: 'pending', paid_on: null, method: null, reference: null, note: null, created_at: '2026-12-04T10:00:00Z' }
    ],
    conferences: [
      { id: 'c1', name: 'AIOC <img src=x onerror=alert(1)>', city: 'Delhi', state: 'Delhi', start_date: shift(30), end_date: shift(33), registration_deadline: shift(10), fees: '₹5000', website: 'https://aioc.example.test', notes: 'Annual', published: true },
      { id: 'c2', name: 'Draft conference', city: 'Pune', state: 'MH', start_date: shift(40), end_date: null, registration_deadline: null, fees: null, website: null, notes: null, published: false },
      { id: 'c3', name: 'Past conference', city: 'Goa', state: 'Goa', start_date: shift(-20), end_date: shift(-18), registration_deadline: null, fees: null, website: null, notes: null, published: true },
      { id: 'c4', name: 'Bad link conference', city: 'Agra', state: 'UP', start_date: shift(50), end_date: null, registration_deadline: null, fees: null, website: 'javascript:alert(1)', notes: null, published: true }
    ],
    quiz_questions: [
      { id: 'q1', question: 'Which nerve supplies the superior oblique?', option_a: 'III', option_b: 'IV', option_c: 'VI', option_d: 'V', correct_option: 'B', explanation: 'Trochlear nerve.', subspecialty: 'Neuro-ophthalmology', publish_date: today, published: true },
      { id: 'q2', question: 'FUTURE question', option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: 'A', explanation: '', subspecialty: '', publish_date: shift(3), published: true },
      { id: 'q3', question: 'UNPUBLISHED question', option_a: 'a', option_b: 'b', option_c: 'c', option_d: 'd', correct_option: 'A', explanation: '', subspecialty: '', publish_date: today, published: false }
    ],
    digest_posts: [
      { id: 'd1', title: 'Pearl: RAPD', category: 'Clinical Pearls', body: 'Swinging flashlight test.', source: 'https://example.test/rapd', publish_date: today, published: true },
      { id: 'd2', title: 'DRAFT post', category: 'Announcements', body: 'hidden', source: null, publish_date: today, published: false },
      { id: 'd3', title: 'Retinal gene therapy review', category: 'Journal Highlights', body: 'Evidence summary with limitations and clinical context.', source: 'https://journal.example.test/article', publish_date: today, published: true },
      { id: 'd4', title: 'Draft Journal update', category: 'Journal Highlights', body: 'Not for students.', source: 'https://journal.example.test/draft', publish_date: today, published: false }
    ]
  };
}

function mockScript(role, opts = {}) {
  return `<script>
window.__calls = [];
window.__db = ${JSON.stringify(seed()).replace(/</g, "\\u003c")};
window.__missing = ${JSON.stringify(opts.missing || [])};
(function(){
  // Mutable so the fake sign-in / sign-out can switch the signed-in account.
  let ROLE = ${JSON.stringify(role)};
  let UID = ROLE === 'admin' ? 'a1' : ROLE === 'student' ? 's1' : null;
  let user = UID ? {id: UID, email: ROLE + '@example.test', user_metadata:{}} : null;
  const OPTS = ${JSON.stringify(opts)};
  window.__authCalls = [];
  window.__storageCalls = [];
  function become(role) {
    ROLE = role; UID = role === 'admin' ? 'a1' : role === 'student' ? 's1' : null;
    user = UID ? {id: UID, email: role + '@example.test', user_metadata:{}} : null;
  }
  const TODAY = ${JSON.stringify(today)};
  let seq = 100;
  const own = rid => window.__db.thesis_requests.some(r => r.id === rid && r.student_id === UID);
  // Emulation of the RLS select policies.
  function visible(table, r) {
    if (ROLE === 'admin') return true;
    switch (table) {
      case 'profiles': return r.id === UID;
      case 'thesis_requests': return r.student_id === UID;
      case 'thesis_request_details': return r.student_id === UID;
      case 'thesis_updates': return r.visible_to_student && own(r.request_id);
      case 'thesis_messages': case 'payments': return own(r.request_id);
      case 'conferences': return r.published;
      case 'quiz_questions': return false; // migration 002: answer keys are admin-only; students use the RPCs
      case 'digest_posts': return r.published && r.publish_date <= TODAY;
    }
    return false;
  }
  function canWrite(table, op, row) {
    if (ROLE === 'admin') return true;
    if (table === 'thesis_messages' && op === 'insert') return row.sender_role === 'student' && row.sender_id === UID && !row.admin_read && own(row.request_id);
    if (table === 'thesis_requests' && op === 'insert') return row.student_id === UID;
    if (table === 'profiles' && op === 'update') return true;
    if (table === 'profiles' && op === 'insert') return row.id === UID;
    if (table === 'thesis_request_details' && op === 'upsert') return row.student_id === UID && own(row.request_id);
    return false;
  }
  // Emulates trigger prod_prepare_version (migration 003): server-assigned version_no, server placeholder count.
  const PH = /\\[(todo|tbd|citation needed|insert[^\\]]*|reference[^\\]]*|ref|cite|placeholder|data[^\\]]*)\\]|\\bXX+\\b|\\?\\?\\?|<<[^>]*>>/gi;
  function prodPrepare(row) {
    const db = window.__db;
    const n = (String(row.content).match(PH) || []).length;
    const st = db.production_stages.find(x => x.id === row.stage_id);
    if (st && ['not_started','changes_requested','approved'].includes(st.status)) Object.assign(st, {status:'drafting', approved_version_id:null});
    const v = Object.assign({}, row, {version_no: (db.production_versions || []).filter(x => x.stage_id === row.stage_id).length + 1,
      validation: Object.assign({}, row.validation || {}, {placeholders:n, has_blocking: n > 0 || !!(row.validation && row.validation.checks_blocking)})});
    return v;
  }
  // Emulates trigger prod_guard_publication (migration 005): server-side placeholder and DOI checks.
  function pubPrepare(row) {
    const text = (row.manuscript || '') + '\\n' + (row.cover_letter || '');
    const n = (text.match(PH) || []).length;
    const verified = (window.__db.production_references || []).filter(r => r.project_id === row.project_id && r.verification_status === 'verified').map(r => String(r.doi || '').toLowerCase());
    const dois = [...new Set((text.match(/\\b10\\.\\d{4,9}\\/[^\\s"'<>\\]),;]+/g) || []).map(d => d.replace(/[.]+$/, '').toLowerCase()))].filter(d => !verified.includes(d));
    return Object.assign({}, row, {status: row.status || 'draft', validation:{placeholders:n, unverified_dois:dois, unverified_pmids:[], has_blocking: n > 0 || dois.length > 0}, updated_at:new Date().toISOString()});
  }
  function builder(table){
    const q = {table, ops:[]};
    const b = {};
    for (const m of ['select','order','eq','in','lte','gte','limit','update','insert','upsert','delete','maybeSingle'])
      b[m] = (...a) => { q.ops.push([m, ...a]); return b; };
    b.then = (res, rej) => {
      window.__calls.push(q);
      let out;
      try { out = run(); } catch (e) { return Promise.reject(e).then(res, rej); }
      const wait = (window.__delay || {})[table];   // simulate a slow network answer for one table
      return (wait ? new Promise(ok => setTimeout(ok, wait)).then(() => out) : Promise.resolve(out)).then(res, rej);
    };
    function run() {
      if (window.__missing.includes(table)) return {data:null, error:{code:'PGRST205', message:"Could not find the table 'public." + table + "' in the schema cache"}};
      const rows = window.__db[table] || (window.__db[table] = []);
      const match = r => q.ops.every(o =>
        o[0] === 'eq' ? r[o[1]] === o[2] :
        o[0] === 'in' ? o[2].includes(r[o[1]]) :
        o[0] === 'lte' ? r[o[1]] <= o[2] :
        o[0] === 'gte' ? r[o[1]] >= o[2] : true);
      const ins = q.ops.find(o => o[0] === 'insert');
      if (ins) {
        const list = Array.isArray(ins[1]) ? ins[1] : [ins[1]];
        for (const row of list) if (!canWrite(table, 'insert', row)) return {data:null, error:{code:'42501', message:'new row violates row-level security policy'}};
        const inserted = list.map(row => Object.assign({id: 'n' + (++seq), created_at: new Date(Date.now() + seq * 1000).toISOString()},
          table === 'production_versions' ? prodPrepare(row) : table === 'production_publications' ? pubPrepare(row) : ['production_knowledge', 'production_references'].includes(table) ? Object.assign({}, row, {verification_status:'unverified'}) : row));
        rows.push(...inserted);
        const selected = q.ops.some(o => o[0] === 'select')
          ? inserted.map(row => ({id: row.id}))
          : null;
        return {data:selected, error:null};
      }
      const ups = q.ops.find(o => o[0] === 'upsert');
      if (ups) {
        const list = Array.isArray(ups[1]) ? ups[1] : [ups[1]];
        for (const row of list) if (!canWrite(table, 'upsert', row)) return {data:null, error:{code:'42501', message:'new row violates row-level security policy'}};
        for (const row of list) {
          const index = rows.findIndex(existing => existing.request_id === row.request_id);
          if (index >= 0) Object.assign(rows[index], row);
          else rows.push(Object.assign({id:'n' + (++seq)}, row));
        }
        return {data:null, error:null};
      }
      const upd = q.ops.find(o => o[0] === 'update');
      if (upd) {
        if (!canWrite(table, 'update', upd[1])) return {data:null, error:null}; // RLS: silently 0 rows
        const hit = rows.filter(r => visible(table, r) && match(r));
        if (table === 'production_publications' && hit.some(r => r.status === 'submitted')) return {data:null, error:{code:'42501', message:'A submitted package is frozen; start a new package for a resubmission'}};
        hit.forEach(r => Object.assign(r, upd[1]));
        // as prod_guard_publication: a content change returns the package to draft; a checklist-only change keeps a package awaiting approval
        if (table === 'production_publications') hit.forEach(r => Object.assign(r, pubPrepare(r), Object.keys(upd[1]).join() === 'checklist' && r.status === 'ready_for_approval' ? {} : {status:'draft', approved_at:null}));
        if (table === 'production_knowledge') hit.forEach(r => Object.assign(r, {verification_status:'unverified', verification_method:null}));
        return {data: q.ops.some(o => o[0] === 'select') ? hit.map(r => ({id: r.id})) : null, error:null};
      }
      if (q.ops.some(o => o[0] === 'delete')) {
        if (ROLE !== 'admin') return {data:null, error:null};
        if (table === 'payments') return {data:null, error:{code:'42501', message:'Payment records cannot be deleted. Void the payment instead.'}};
        window.__db[table] = rows.filter(r => !match(r));
        return {data:null, error:null};
      }
      let data = rows.filter(r => visible(table, r) && match(r)).map(r => Object.assign({}, r));
      for (const o of q.ops.filter(o => o[0] === 'order')) {
        const asc = !o[2] || o[2].ascending !== false;
        data.sort((a, b) => (a[o[1]] > b[o[1]] ? 1 : a[o[1]] < b[o[1]] ? -1 : 0) * (asc ? 1 : -1));
      }
      const lim = q.ops.find(o => o[0] === 'limit'); if (lim) data = data.slice(0, lim[1]);
      if (q.ops.some(o => o[0] === 'maybeSingle')) return {data: data[0] || null, error:null};
      return {data, error:null};
    }
    return b;
  }
  window.supabase = { createClient(){ return {
    auth: {
      getSession: async () => ({data:{session: user ? {user} : null}, error:null}),
      onAuthStateChange(cb){ window.__authCb = cb; return {data:{subscription:{unsubscribe(){}}}}; },
      signOut: async () => { window.__authCalls.push({signOut:true}); become('anon'); return {error:null}; },
      // Test accounts: student@example.test and admin@example.test, password "correct-pass".
      signInWithPassword: async (c) => {
        window.__authCalls.push({signIn:c.email});
        const role = c.email === 'admin@example.test' ? 'admin' : c.email === 'student@example.test' ? 'student' : null;
        if (!role || c.password !== 'correct-pass') return {data:{user:null, session:null}, error:{message:'Invalid login credentials'}};
        become(role);
        // Like supabase-js: SIGNED_IN reaches onAuthStateChange listeners before signInWithPassword returns.
        if (OPTS.emitAuthEvents && window.__authCb) window.__authCb('SIGNED_IN', {user});
        return {data:{user, session:{user}}, error:null};
      },
      signUp: async (c) => {
        window.__authCalls.push({signUp:c.email, options:c.options});
        if (OPTS.autoConfirm) { become('student'); return {data:{user, session:{user}}, error:null}; }
        return {data:{user:{id:'new', email:c.email}, session:null}, error:null};
      },
      resetPasswordForEmail: async (email, o) => { window.__authCalls.push({reset:email, redirectTo:o && o.redirectTo}); return {data:{}, error:null}; },
      updateUser: async (a) => { window.__authCalls.push({updateUser:Object.keys(a)}); return {data:{user}, error: user ? null : {message:'Auth session missing'}}; },
      resend: async (a) => { window.__authCalls.push({resend:a.email, type:a.type}); return OPTS.resendError ? {data:null, error:{message:OPTS.resendError}} : {data:{}, error:null}; }
    },
    storage: { from(bucket) { return {
      upload: async (path, file, options) => {
        window.__storageCalls.push({action:'upload', bucket, path, size:file?.size, options});
        return OPTS.storageUploadError ? {data:null, error:{message:OPTS.storageUploadError}} : {data:{path}, error:null};
      },
      remove: async paths => { window.__storageCalls.push({action:'remove', bucket, paths}); return {data:[], error:null}; },
      createSignedUrl: async (path, expiresIn) => {
        window.__storageCalls.push({action:'signed-url', bucket, path, expiresIn, role:ROLE});
        return ROLE === 'admin' ? {data:{signedUrl:'https://storage.example.test/signed/' + encodeURIComponent(path)}, error:null} : {data:null, error:{message:'Access denied'}};
      }
    }; } },
    rpc: async (name, args) => {
      window.__calls.push({rpc:name, args});
      if (name === 'is_ocued_admin') return {data: ROLE === 'admin', error:null};
      if (name === 'respond_to_quotation') {
        if (window.__missing.includes('respond_to_quotation')) return {data:null, error:{code:'PGRST202', message:'Could not find the function'}};
        const r = window.__db.thesis_requests.find(x => x.id === args.p_request_id && x.student_id === UID);
        if (!r) return {data:null, error:{code:'42501', message:'Request not found'}};
        if (r.status !== 'quoted') return {data:null, error:{code:'22023', message:'This request has no open quotation'}};
        if (args.p_expected_quotation != null && Number(args.p_expected_quotation) !== Number(r.quotation))
          return {data:null, error:{code:'22023', message:'The quotation has changed. Please reload the page and review the new amount.'}};
        r.status = args.p_accept ? 'accepted' : 'reviewing';
        if (args.p_accept) r.quotation_accepted_amount = r.quotation;
        window.__db.thesis_messages.push({id:'n'+(++seq), request_id:r.id, sender_role:'student', sender_id:UID, kind: args.p_accept ? 'message' : 'change_request',
          body: args.p_accept ? 'Quotation accepted.' : 'Quotation declined.' + (args.p_note ? ' Reason: ' + args.p_note : ''), admin_read:false, created_at:new Date().toISOString()});
        return {data:r.status, error:null};
      }
      const released = q => q.published && q.publish_date <= TODAY;
      if (name === 'ocued_released_quiz') {
        if (window.__missing.includes('quiz_questions')) return {data:null, error:{code:'PGRST202', message:'Could not find the function'}};
        const rows = window.__db.quiz_questions.filter(released).sort((a, b) => a.publish_date < b.publish_date ? 1 : -1)
          .slice(0, args.p_limit || 5)
          .map(({id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date}) => ({id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date}));
        return {data: rows, error:null};
      }
      if (name === 'ocued_check_quiz_answer') {
        const q = window.__db.quiz_questions.find(x => x.id === args.p_question_id && released(x));
        if (!q) return {data:null, error:{code:'P0002', message:'This question is not available'}};
        return {data:[{correct: args.p_answer === q.correct_option, correct_option: q.correct_option, explanation: q.explanation}], error:null};
      }
      if (name.startsWith('prod_')) {
        if (ROLE !== 'admin') return {data:null, error:{code:'42501', message:'Administrator access required'}};
        const db = window.__db; db.production_projects = db.production_projects || []; db.production_stages = db.production_stages || [];
        db.production_versions = db.production_versions || []; db.production_reviews = db.production_reviews || []; db.production_references = db.production_references || [];
        if (name === 'prod_create_project') {
          const r = db.thesis_requests.find(x => x.id === args.p_request_id);
          if (!r) return {data:null, error:{code:'P0002', message:'Thesis request not found'}};
          const ex = db.production_projects.find(x => x.request_id === r.id); if (ex) return {data:ex.id, error:null};
          if (!['accepted','in_progress','completed'].includes(r.status)) return {data:null, error:{code:'22023', message:'Production starts only after the student accepts the quotation'}};
          const id = 'pj' + (++seq);
          db.production_projects.push({id, request_id:r.id, title:r.thesis_topic || r.service_type, status:'active', created_at:new Date().toISOString()});
          ${JSON.stringify(PROD_KEYS)}.forEach((k, i) => db.production_stages.push({id:'st' + (i + 1), project_id:id, stage_key:k, position:i + 1, status:'not_started', inputs:{}, approved_version_id:null, approved_at:null}));
          return {data:id, error:null};
        }
        if (name === 'prod_review_version') {
          const v = db.production_versions.find(x => x.id === args.p_version_id);
          if (!v) return {data:null, error:{code:'P0002', message:'Version not found'}};
          const st = db.production_stages.find(x => x.id === v.stage_id);
          const notes = (args.p_notes || '').trim();
          if (args.p_decision === 'approved') {
            if (!args.p_attest) return {data:null, error:{code:'22023', message:'Approval requires confirming that a qualified person reviewed this version'}};
            if (v.validation.has_blocking) return {data:null, error:{code:'22023', message:'Resolve placeholders and blocking validation issues before approval'}};
            if (v.source === 'ai' && !notes) return {data:null, error:{code:'22023', message:'Record what you checked before approving an AI-assisted draft'}};
          } else if (!notes) return {data:null, error:{code:'22023', message:'Describe the changes needed'}};
          db.production_reviews.push({id:'rv' + (++seq), stage_id:v.stage_id, version_id:v.id, decision:args.p_decision, notes:notes || null, attested:!!args.p_attest, created_at:new Date().toISOString()});
          if (args.p_decision === 'approved') Object.assign(st, {status:'approved', approved_version_id:v.id, approved_at:new Date().toISOString()});
          else Object.assign(st, {status:'changes_requested', approved_version_id:null});
          return {data:args.p_decision, error:null};
        }
        if (name === 'prod_submit_for_review') {
          const st = db.production_stages.find(x => x.id === args.p_stage_id);
          if (!st || !db.production_versions.some(v => v.stage_id === st.id) || !['drafting','changes_requested'].includes(st.status)) return {data:null, error:{code:'22023', message:'Only a stage with a draft can be sent for review'}};
          st.status = 'in_review'; return {data:null, error:null};
        }
        if (name === 'prod_kb_verify') {
          const e = (db.production_knowledge || []).find(x => x.id === args.p_id);
          if (!e) return {data:null, error:{code:'P0002', message:'Knowledge Base entry not found'}};
          if (args.p_status === 'verified' && (!args.p_method || (args.p_notes || '').length < 3)) return {data:null, error:{code:'22023', message:'Record how the source was verified (method and a note)'}};
          Object.assign(e, {verification_status:args.p_status, verification_method:args.p_method, verification_notes:args.p_notes}); return {data:null, error:null};
        }
        if (name === 'prod_pub_set_status') {
          const k = (db.production_publications || []).find(x => x.id === args.p_id);
          if (!k) return {data:null, error:{code:'P0002', message:'Publication package not found'}};
          const next = args.p_status, val = pubPrepare(k).validation;
          const ok = {ready_for_approval:['draft'], approved:['ready_for_approval'], submitted:['approved'], draft:['ready_for_approval','approved']}[next] || [];
          if (!ok.includes(k.status)) return {data:null, error:{code:'22023', message:'Not allowed from ' + k.status}};
          if (next === 'ready_for_approval' && (!k.manuscript.trim() || !k.cover_letter.trim())) return {data:null, error:{code:'22023', message:'Prepare the manuscript and the cover letter first'}};
          if (next === 'approved') {
            if (!args.p_attest || !args.p_notes) return {data:null, error:{code:'22023', message:'Approval requires confirming that a qualified person reviewed the whole package'}};
            if (val.has_blocking) return {data:null, error:{code:'22023', message:'Resolve placeholders and unverified DOIs / PMIDs before approval'}};
            k.approved_at = new Date().toISOString(); k.approval_notes = args.p_notes;
          }
          if (next === 'submitted') { if (!args.p_notes) return {data:null, error:{code:'22023', message:'Record where it was submitted'}}; k.submitted_at = new Date().toISOString(); k.submission_notes = args.p_notes; }
          if (next === 'draft') k.approved_at = null;
          k.status = next; k.validation = val;
          return {data:next, error:null};
        }
        if (name === 'prod_verify_reference') {
          const ref = db.production_references.find(x => x.id === args.p_reference_id);
          if (!ref) return {data:null, error:{code:'P0002', message:'Reference not found'}};
          ref.verification_status = args.p_status; ref.verification_notes = args.p_notes; return {data:null, error:null};
        }
      }
      if (name === 'ocued_void_payment') {
        if (ROLE !== 'admin') return {data:null, error:{code:'42501', message:'Administrator access required'}};
        const pm = window.__db.payments.find(x => x.id === args.p_payment_id && !x.voided_at);
        if (!pm) return {data:null, error:{code:'P0002', message:'Payment not found or already voided'}};
        pm.voided_at = new Date().toISOString(); pm.void_reason = args.p_reason;
        return {data:null, error:null};
      }
      return {data:null, error:{message:'unknown rpc'}};
    },
    from: builder,
    functions: { invoke: async (fn, opts) => {
      window.__calls.push({fn, body: opts && opts.body});
      if (window.__fnError) return {data:null, error:{message:'Edge Function returned a non-2xx status code', context:{status:500, json: async () => ({error: window.__fnError})}}};
      if (window.__fnStatus) return {data:null, error:{message:'Edge Function returned a non-2xx status code', context:{status: window.__fnStatus, json: async () => ({code:'NOT_FOUND', message:'Requested function was not found'})}}};
      if (ROLE !== 'admin') return {data:null, error:{message:'Edge Function returned a non-2xx status code', context:{json: async () => ({error:'Administrator access required.'})}}};
      const row = prodPrepare({stage_id: opts.body.stage_id, source:'ai', content: window.__aiText || 'AI draft [citation needed]\\n## For the reviewer\\n- assumptions', ai_provider:'anthropic', ai_model:'claude-opus-5-5', validation:{validated:false, checks:['1 placeholder(s) must be resolved by a human before approval.']}});
      row.id = 'n' + (++seq); row.created_at = new Date(Date.now() + seq * 1000).toISOString();
      window.__db.production_versions.push(row);
      return {data:{version_id:row.id, version_no:row.version_no, validation:row.validation}, error:null};
    } }
  }; } };
})();
</script>`;
}

const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== '' ? ' — ' + detail : '')); }
}

async function load(role, hash = '', opts = {}) {
  const html = SRC.replace(CDN, mockScript(role, opts));
  const errors = [];
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'http://localhost/index.html' + hash,
    beforeParse(w) {
      w.alert = m => { (w.__alerts = w.__alerts || []).push(m); };
      w.confirm = () => (w.__confirm !== undefined ? w.__confirm : true);
      w.prompt = () => (w.__prompt !== undefined ? w.__prompt : '');
      w.scrollTo = () => {};
      w.addEventListener('error', e => errors.push(String(e.message)));
    }
  });
  await tick(100);
  const w = dom.window, d = w.document;
  const $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  return {
    w, d, $, $$, errors,
    active: () => $('.page.active')?.id,
    enter: () => d.getElementById('enterOcuEd').click(),
    go: async id => { w.history.replaceState(null, '', '#' + id); w.showPage(id); await tick(80); },
    // the link a user has: admin sidebar, or the student top tabs / Thesis sub-tabs / account menu
    clickNav: async id => {
      const admin = d.getElementById('adminNav').style.display !== 'none';
      const link = admin
        ? ($(`#sidebar nav a[data-page="${id}"]`) || $(`#admin a[data-page="${id}"], #admin .content-cards a[data-page="${id}"]`))
        : $(`#studentNav a[data-page="${id}"], #submit .subtabs a[data-page="${id}"], #userDrop a[data-page="${id}"]`);
      if (!link) throw new Error(`Navigation link not found for "${id}" (admin=${admin})`);
      link.click(); await tick(80);
    },
    submit: async form => { form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await tick(80); },
    click: async el => { el.click(); await tick(80); },
    text: s => ($(s)?.textContent || '').trim(),
    calls: (table, op) => w.__calls.filter(c => c.table === table && (!op || c.ops.some(o => o[0] === op))),
    db: () => w.__db
  };
}

(async () => {
  console.log(`\n=== Phase 2 / Phase 4 functional tests: ${file} ===`);

  // ---------------- Admin: Command Centre ----------------
  console.log('\n[Admin Command Centre: stats, students, filters]');
  {
    const p = await load('admin');
    p.enter();
    await p.clickNav('admin');
    check('stats: 2 students / 4 requests / 2 pending', p.text('#adminStudentCount') === '2' && p.text('#adminRequestCount') === '4' && p.text('#adminPendingCount') === '2',
      [p.text('#adminStudentCount'), p.text('#adminRequestCount'), p.text('#adminPendingCount')].join('/'));
    check('unread student messages counted (2)', p.text('#adminUnreadCount') === '2', p.text('#adminUnreadCount'));
    check('payments received net of refunds, pending ignored (₹4,000)', p.text('#adminReceivedTotal') === '₹4,000', p.text('#adminReceivedTotal'));
    check('no setup notice when tables exist', p.$('#adminSetupNotice').style.display === 'none');
    check('four request cards', p.$$('#adminRequestsList .admin-request').length === 4);
    check('unread badge on request with new messages', /1 new message/.test(p.$$('#adminRequestsList .admin-request')[0].textContent));
    check('students listed with request counts', p.$$('#adminStudentsList .admin-student').length === 2 && /2 request\(s\)/.test(p.$$('#adminStudentsList .admin-student')[0].textContent));
    check('student names HTML-escaped in students list', !p.$('#adminStudentsList b') && /Ravi <b>K<\/b>/.test(p.text('#adminStudentsList')));
    const search = p.$('#adminRequestSearch'); search.value = 'cornea'; search.dispatchEvent(new p.w.Event('input'));
    check('request search filters (cornea → 1)', p.$$('#adminRequestsList .admin-request').length === 1 && p.text('#adminMessage') === 'Showing 1 of 4 request(s).', p.text('#adminMessage'));
    search.value = ''; search.dispatchEvent(new p.w.Event('input'));
    const sf = p.$('#adminStatusFilter'); sf.value = 'open'; sf.dispatchEvent(new p.w.Event('change'));
    check('status filter "open" → submitted + reviewing (2)', p.$$('#adminRequestsList .admin-request').length === 2);
    sf.value = 'quoted'; sf.dispatchEvent(new p.w.Event('change'));
    check('status filter "quoted" → 1', p.$$('#adminRequestsList .admin-request').length === 1);
    sf.value = ''; sf.dispatchEvent(new p.w.Event('change'));
    const ss = p.$('#adminStudentSearch'); ss.value = 'aiims'; ss.dispatchEvent(new p.w.Event('input'));
    check('student search by college', p.$$('#adminStudentsList .admin-student').length === 1);
    ss.value = 'nobody'; ss.dispatchEvent(new p.w.Event('input'));
    check('student search with no match shows message', /No students match/.test(p.text('#adminStudentsList')));
  }

  // ---------------- Admin: Update Thesis ----------------
  console.log('\n[Admin Update Thesis: progress + messages]');
  {
    const p = await load('admin');
    p.enter();
    await p.clickNav('admin');
    await p.click(p.$('#adminRequestsList [data-open-request="r1"]'));
    await tick(80);
    check('"Open progress & messages" opens Update Thesis', p.active() === 'admin-thesis' && p.w.location.hash === '#admin-thesis');
    check('request preselected', p.$('#atRequest').value === 'r1', p.$('#atRequest').value);
    check('workspace visible with summary', p.$('#atWorkspace').style.display === '' && /Asha Rao/.test(p.text('#atSummary')));
    check('student-visible updates and internal notes are listed separately',
      p.$$('#atUpdatesVisible .item').length === 1 && /Synopsis approved/.test(p.text('#atUpdatesVisible')) && /Visible to student/.test(p.text('#atUpdatesVisible'))
      && p.$$('#atUpdatesInternal .item').length === 1 && /INTERNAL draft note/.test(p.text('#atUpdatesInternal')) && /Internal note/.test(p.text('#atUpdatesInternal')),
      p.text('#atUpdatesVisible') + ' || ' + p.text('#atUpdatesInternal'));
    check('section counts shown (1 visible, 1 internal, 2 messages of which 1 new)', p.text('#atCountVisible') === '1' && p.text('#atCountInternal') === '1' && p.text('#atCountMessages') === '2 · 1 new', p.text('#atCountMessages'));
    check('unread student message marked New in the history, with timestamps', p.$$('#atThread .bubble.unread').length === 1 && /New/.test(p.text('#atThread .bubble.unread .new-tag')) && p.$$('#atThread .bubble small').every(x => /20\d\d|:/.test(x.textContent)));
    check('only one section is shown at a time (messages first)', p.$('#atWorkspace').dataset.atTab === 'messages');
    await p.click(p.$('#atWorkspace .seg [data-at-tab="internal"]'));
    check('Internal notes tab selects the internal visibility for new notes', p.$('#atWorkspace').dataset.atTab === 'internal' && p.$('#atUpdateForm').elements.visibility.value === 'internal' && /internal note/i.test(p.text('#atUpdateSubmit')));
    check('thread shows both sides', p.$$('#atThread .bubble.student').length === 1 && p.$$('#atThread .bubble.admin').length === 1);
    const markRead = p.calls('thesis_messages', 'update').find(c => c.ops.find(o => o[0] === 'update')[1].admin_read === true);
    check('opening the thread marks student messages read', !!markRead && p.db().thesis_messages.find(m => m.id === 'm1').admin_read === true && p.db().thesis_messages.find(m => m.id === 'm3').admin_read === false);

    const f = p.$('#atUpdateForm');
    const n0 = p.calls('thesis_updates', 'insert').length;
    f.elements.title.value = '  ';
    await p.submit(f);
    check('empty title rejected without a database call', /Enter a title/.test(p.text('#atUpdateStatus')) && p.calls('thesis_updates', 'insert').length === n0);
    f.elements.title.value = 'Data analysis started'; f.elements.progress.value = '150';
    await p.submit(f);
    check('progress over 100 rejected', /0 to 100/.test(p.text('#atUpdateStatus')) && p.calls('thesis_updates', 'insert').length === n0);
    f.elements.progress.value = '55'; f.elements.stage.value = 'analysis'; f.elements.body.value = 'Using the student dataset.';
    await p.submit(f);
    const ins = p.calls('thesis_updates', 'insert').pop();
    const row = ins && ins.ops.find(o => o[0] === 'insert')[1];
    check('valid update inserted as internal draft by default', row && row.request_id === 'r1' && row.progress === 55 && row.stage === 'analysis' && row.visible_to_student === false && row.title === 'Data analysis started',
      JSON.stringify(row));
    check('internal-note confirmation shown', /Internal note saved/.test(p.text('#atUpdateStatus')));
    check('list refreshed (2 internal notes, 1 visible update)', p.$$('#atUpdatesInternal .item').length === 2 && p.$$('#atUpdatesVisible .item').length === 1);
    check('form cleared after save', f.elements.title.value === '');

    const newId = p.db().thesis_updates.find(u => u.title === 'Data analysis started').id;
    await p.click(p.$(`#atWorkspace [data-upd-toggle="${newId}"]`));
    check('Publish sets visible_to_student = true', p.db().thesis_updates.find(u => u.id === newId).visible_to_student === true && /published to the student/.test(p.text('#atUpdateStatus')));
    await p.click(p.$(`#atWorkspace [data-upd-toggle="${newId}"]`));
    check('Unpublish hides it again', p.db().thesis_updates.find(u => u.id === newId).visible_to_student === false);
    p.w.__confirm = false;
    await p.click(p.$(`#atWorkspace [data-upd-delete="${newId}"]`));
    check('Delete cancelled at confirm → nothing deleted', p.db().thesis_updates.some(u => u.id === newId));
    p.w.__confirm = true;
    await p.click(p.$(`#atWorkspace [data-upd-delete="${newId}"]`));
    check('Delete confirmed → removed', !p.db().thesis_updates.some(u => u.id === newId) && p.$$('#atUpdatesInternal .item, #atUpdatesVisible .item').length === 2);
    await p.click(p.$('#atWorkspace .seg [data-at-tab="visible"]'));
    f.elements.title.value = 'Analysis complete'; f.elements.progress.value = '70';
    p.w.__confirm = false;
    await p.submit(f);
    check('publishing a student-visible update asks first (cancel → nothing saved)', !p.db().thesis_updates.some(u => u.title === 'Analysis complete'));
    p.w.__confirm = true;
    await p.submit(f);
    check('Student-visible tab publishes the update to the student', p.db().thesis_updates.some(u => u.title === 'Analysis complete' && u.visible_to_student === true) && /published to the student/.test(p.text('#atUpdateStatus')));
    p.db().thesis_updates = p.db().thesis_updates.filter(u => u.title !== 'Analysis complete');
    await p.click(p.$('#atWorkspace .seg [data-at-tab="messages"]'));

    const mf = p.$('#atMessageForm');
    mf.elements.body.value = 'Please share your data sheet.';
    await p.submit(mf);
    const sent = p.db().thesis_messages.find(m => m.body === 'Please share your data sheet.');
    check('admin message inserted with sender_role admin', sent && sent.sender_role === 'admin' && sent.request_id === 'r1' && sent.sender_id === 'a1');
    check('thread refreshed with the new message', /Please share your data sheet/.test(p.text('#atThread')) && /Message sent/.test(p.text('#atMessageStatus')));
    check('admin reply is recorded against the selected request and signed-in admin',
      sent && sent.request_id === 'r1' && sent.sender_id === 'a1' && sent.sender_role === 'admin');

    p.$('#atRequest').value = 'r2'; p.$('#atRequest').dispatchEvent(new p.w.Event('change')); await tick(80);
    check('switching request loads its thread (escaped)', /Other student <script>x<\/script>/.test(p.text('#atThread')) && !p.$('#atThread script'));
    check('change request highlighted', p.$$('#atThread .bubble.change_request').length === 1);
    p.$('#atRequest').value = ''; p.$('#atRequest').dispatchEvent(new p.w.Event('change')); await tick();
    check('no request selected → workspace hidden', p.$('#atWorkspace').style.display === 'none');
  }

  // ---------------- Admin: Payments ----------------
  console.log('\n[Admin Payments]');
  {
    const p = await load('admin');
    p.enter();
    await p.clickNav('admin-payments');
    check('accepted quotations total (₹20,000)', p.text('#payQuoted') === '₹20,000', p.text('#payQuoted'));
    check('received net (₹4,000)', p.text('#payReceived') === '₹4,000', p.text('#payReceived'));
    check('outstanding on accepted requests (₹16,000)', p.text('#payOutstanding') === '₹16,000', p.text('#payOutstanding'));
    check('payment history lists 3 payments', p.$$('#payList .item').length === 3);
    check('balances listed for requests with quotation or payment', p.$$('#payBalances .item').length === 3);
    check('request dropdown populated', p.$$('#payForm select[name="request_id"] option').length === 5);
    const f = p.$('#payForm');
    f.elements.request_id.value = 'r1'; f.elements.amount.value = '0';
    await p.submit(f);
    check('zero amount rejected', /greater than zero/.test(p.text('#payStatus')) && p.calls('payments', 'insert').length === 0);
    f.elements.amount.value = '';
    f.elements.request_id.value = 'r1'; f.elements.amount.value = '16000.555'; f.elements.paid_on.value = '2026-12-10'; f.elements.method.value = 'Bank transfer'; f.elements.reference.value = 'NEFT9';
    await p.submit(f);
    const pay = p.db().payments.find(x => x.reference === 'NEFT9');
    check('payment inserted (rounded to paise)', pay && pay.amount === 16000.56 && pay.status === 'received' && pay.method === 'Bank transfer' && pay.request_id === 'r1', JSON.stringify(pay));
    check('outstanding recalculated (₹0)', p.text('#payOutstanding') === '₹0', p.text('#payOutstanding'));
    check('success message', /Payment recorded/.test(p.text('#payStatus')));
    check('no Delete button for payments (append-only ledger)', !p.$('#payList [data-pay-delete]'));
    p.w.__prompt = null;
    await p.click(p.$(`#payList [data-pay-void="${pay.id}"]`));
    check('void cancelled at prompt → nothing changed', !p.w.__calls.some(c => c.rpc === 'ocued_void_payment') && !pay.voided_at);
    p.w.__prompt = 'x';
    await p.click(p.$(`#payList [data-pay-void="${pay.id}"]`));
    check('void without a real reason rejected', /at least 3 characters/.test(p.text('#payStatus')) && !p.w.__calls.some(c => c.rpc === 'ocued_void_payment'));
    p.w.__prompt = 'Duplicate entry';
    await p.click(p.$(`#payList [data-pay-void="${pay.id}"]`));
    const vc = p.w.__calls.find(c => c.rpc === 'ocued_void_payment');
    check('void calls ocued_void_payment(id, reason)', vc && vc.args.p_payment_id === pay.id && vc.args.p_reason === 'Duplicate entry');
    check('voided payment kept in history, excluded from totals', p.db().payments.some(x => x.id === pay.id) && p.text('#payOutstanding') === '₹16,000' && p.text('#payReceived') === '₹4,000', p.text('#payOutstanding'));
    check('voided payment shows reason and has no Void button', /Reason: Duplicate entry/.test(p.text('#payList')) && !p.$(`#payList [data-pay-void="${pay.id}"]`));
    check('netReceived ignores voided records', p.w.netReceived([{amount: 10, status: 'received'}, {amount: 5, status: 'received', voided_at: 'x'}, {amount: 3, status: 'refunded'}]) === 7);
  }

  // ---------------- Admin: content manager ----------------
  console.log('\n[Admin content: conferences, quiz, digest]');
  {
    const p = await load('admin');
    p.enter();
    await p.clickNav('admin-conferences');
    const f = p.$('form[data-cm="conferences"]'), st = () => p.text('[data-cm-status="conferences"]');
    check('conference list loaded (all 4, incl. drafts)', p.$$('[data-cm-list="conferences"] .item').length === 4);
    check('conference name escaped in admin list', !p.$('[data-cm-list="conferences"] img'));
    check('javascript: URL never rendered as a link', !p.$$('[data-cm-list="conferences"] a').some(a => /javascript/i.test(a.getAttribute('href'))));
    await p.submit(f);
    check('missing required fields reported', /Please fill in: Conference name, Start date/.test(st()), st());
    f.elements.name.value = 'Glaucoma Society Meet'; f.elements.start_date.value = '2027-03-10'; f.elements.end_date.value = '2027-03-09';
    await p.submit(f);
    check('end before start rejected', /end date cannot be before/.test(st()));
    f.elements.end_date.value = '2027-03-11'; f.elements.website.value = 'javascript:alert(1)';
    await p.submit(f);
    check('non-http website rejected', /must be a full link/.test(st()));
    f.elements.website.value = 'https://gs.example.test';
    const n0 = p.calls('conferences', 'insert').length;
    await p.submit(f);
    const c = p.db().conferences.find(x => x.name === 'Glaucoma Society Meet');
    check('conference inserted as draft', p.calls('conferences', 'insert').length === n0 + 1 && c && c.published === false && c.city === null && c.website === 'https://gs.example.test', JSON.stringify(c));
    check('draft message + list refreshed', /draft/.test(st()) && p.$$('[data-cm-list="conferences"] .item').length === 5);
    check('form reset after save', f.elements.name.value === '');
    await p.click(p.$(`[data-cm-list="conferences"] [data-cm-edit="${c.id}"]`));
    check('Edit fills the form', f.elements.name.value === 'Glaucoma Society Meet' && f.elements.start_date.value === '2027-03-10' && f.dataset.editId === c.id && f.querySelector('button[type="submit"]').textContent === 'Update');
    f.elements.city.value = 'Chennai';
    await p.submit(f);
    check('Update saves the same row (no duplicate)', p.db().conferences.filter(x => x.name === 'Glaucoma Society Meet').length === 1 && p.db().conferences.find(x => x.id === c.id).city === 'Chennai' && /Changes saved/.test(st()));
    check('form back in "Add new" mode', !f.dataset.editId && f.querySelector('button[type="submit"]').textContent === 'Save');
    await p.click(p.$(`[data-cm-list="conferences"] [data-cm-publish="${c.id}"]`));
    check('Publish toggles published = true', p.db().conferences.find(x => x.id === c.id).published === true);
    await p.click(p.$(`[data-cm-list="conferences"] [data-cm-delete="${c.id}"]`));
    check('Delete removes it', !p.db().conferences.some(x => x.id === c.id));

    await p.clickNav('admin-quiz');
    const qf = p.$('form[data-cm="quiz_questions"]');
    check('quiz publish date defaults to today', qf.elements.publish_date.value === today, qf.elements.publish_date.value);
    check('quiz list shows all 3 incl. future/unpublished', p.$$('[data-cm-list="quiz_questions"] .item').length === 3);
    qf.elements.question.value = 'Normal IOP upper limit?'; qf.elements.option_a.value = '21'; qf.elements.option_b.value = '30'; qf.elements.option_c.value = '10'; qf.elements.option_d.value = '40';
    qf.elements.correct_option.value = 'A'; qf.elements.published.checked = true;
    await p.submit(qf);
    const qq = p.db().quiz_questions.find(x => x.question === 'Normal IOP upper limit?');
    check('quiz question saved and published', qq && qq.correct_option === 'A' && qq.published === true && qq.publish_date === today && /published/i.test(p.text('[data-cm-status="quiz_questions"]')));

    await p.clickNav('admin-digest');
    const df = p.$('form[data-cm="digest_posts"]');
    df.elements.title.value = 'Update: anti-VEGF'; df.elements.body.value = 'Summary of evidence.'; df.elements.category.value = 'Ophthalmology Updates';
    await p.submit(df);
    const dp = p.db().digest_posts.find(x => x.title === 'Update: anti-VEGF');
    check('digest post saved as draft', dp && dp.published === false && dp.category === 'Ophthalmology Updates');
  }

  // ---------------- Student Home Dashboard ----------------
  console.log('\n[Student Home Dashboard: private activity overview]');
  {
    const p = await load('student');
    p.enter();
    await tick(120);
    check('home dashboard shows the private thesis activity summary', !!p.$('#studentOverview'));
    check('complete student profile does not show an unnecessary completion prompt', p.$('#profileCompletionHint').hidden && p.$('#profileCompletionLink').hidden);
    check('student profile loads the authenticated account details', p.$('#profileForm').elements.name.value === 'Asha Rao' && p.$('#profileForm').elements.email.value === 'student@example.test');
    await p.go('profile');
    const profileForm = p.$('#profileForm');
    profileForm.elements.phone.value = '123';
    await p.submit(profileForm);
    check('invalid profile mobile is rejected before database write', /valid mobile number/i.test(p.text('#profileSuccess')) && !p.calls('profiles','update').length);
    profileForm.elements.name.value = 'Asha Rao Updated';
    profileForm.elements.phone.value = '9876543210';
    profileForm.elements.college.value = 'Updated Medical College';
    await p.submit(profileForm);
    check('profile changes save only to the signed-in student row', p.db().profiles.find(x => x.id === 's1')?.full_name === 'Asha Rao Updated' && p.db().profiles.find(x => x.id === 's1')?.mobile === '9876543210' && p.db().profiles.find(x => x.id === 's1')?.college === 'Updated Medical College');
    check('successful profile save refreshes the welcome identity and thesis intake prefill', /Asha Rao Updated/.test(p.text('#welcomeTitle')) && profileForm.elements.name.value === 'Asha Rao Updated');
    check('profile save provides an accessible live confirmation', p.$('#profileSuccess').getAttribute('aria-live') === 'polite' && /saved securely/i.test(p.text('#profileSuccess')));
    check('summary counts only the signed-in student requests (2 / 2 / 1)',
      p.text('#studentRequestCount') === '2' && p.text('#studentActiveCount') === '2' && p.text('#studentQuoteCount') === '1',
      [p.text('#studentRequestCount'), p.text('#studentActiveCount'), p.text('#studentQuoteCount')].join('/'));
    const summaryQuery = p.calls('thesis_requests').find(c => c.ops.some(o => o[0] === 'select' && /service_type/.test(o[1] || '')));
    check('dashboard summary query is restricted by authenticated student_id',
      summaryQuery && summaryQuery.ops.some(o => o[0] === 'eq' && o[1] === 'student_id' && o[2] === 's1'));
    check('dashboard shows latest own request, not another student data',
      /Glaucoma/.test(p.text('#studentLatestActivity')) && !/Cornea|Uvea/.test(p.text('#studentLatestActivity')));
    check('dashboard shows latest student-visible progress update',
      /Synopsis approved/.test(p.text('#studentLatestActivity')) && !/INTERNAL draft|Other student/.test(p.text('#studentLatestActivity')));
    check('dashboard surfaces the latest admin reply from the student’s own request',
      /This week/.test(p.text('#studentLatestActivity')) && !/Other student/.test(p.text('#studentLatestActivity')));
    check('dashboard offers direct thesis tracking shortcut', !!p.$('#studentLatestActivity a[data-page="updates"]'));
  }

  // ---------------- Student Journal Updates ----------------
  console.log('\n[Student Journal Updates: published journal highlights]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('journals');
    check('journal page loads published Journal Highlights', p.$$('#journalList .item').length === 1 && /Retinal gene therapy review/.test(p.text('#journalList')));
    check('journal drafts remain hidden', !/Draft Journal update|Not for students/.test(p.text('#journalList')));
    check('journal feed filters by category and published flag',
      p.calls('digest_posts').some(c => c.ops.some(o => o[0] === 'eq' && o[1] === 'category' && o[2] === 'Journal Highlights')
        && c.ops.some(o => o[0] === 'eq' && o[1] === 'published' && o[2] === true)));
    check('journal source link is retained', p.$('#journalList a')?.href === 'https://journal.example.test/article');
  }

  // ---------------- Student: Thesis Update ----------------
  console.log('\n[Student Thesis Update: requests, quotation, progress, payments, messages]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('updates');
    const cards = p.$$('#myRequests .student-request');
    check('student sees only own requests (2)', cards.length === 2 && cards.every(c => ['r1', 'r3'].includes(c.dataset.request)), cards.map(c => c.dataset.request).join(','));
    const rq = p.calls('thesis_requests').pop();
    check('request query filtered by student_id', rq && rq.ops.some(o => o[0] === 'eq' && o[1] === 'student_id' && o[2] === 's1'));
    const requestLoadsBeforeRefresh = p.calls('thesis_requests').length;
    await p.click(p.$('#myRequestsRefresh'));
    check('student can refresh thesis requests without leaving the page',
      p.calls('thesis_requests').length === requestLoadsBeforeRefresh + 1 && p.$$('#myRequests .student-request').length === 2);
    const c1 = p.$('#myRequests [data-request="r1"]');
    check('published update shown', /Synopsis approved/.test(c1.textContent));
    check('internal draft update NOT shown', !/INTERNAL draft/.test(p.text('#myRequests')));
    check('other student data NOT shown', !/Other student/.test(p.text('#myRequests')));
    check('updates query also asks for visible_to_student = true', p.calls('thesis_updates').some(c => c.ops.some(o => o[0] === 'eq' && o[1] === 'visible_to_student' && o[2] === true)));
    check('progress bar from latest published update (30%)', c1.querySelector('.progress span').style.width === '30%');
    check('payments: received ₹4,000, balance ₹16,000', /Received ₹4,000 · Balance ₹16,000/.test(c1.textContent), c1.textContent.match(/Received[^·]*·[^R]*/)?.[0]);
    check('thread shown for request', c1.querySelectorAll('.bubble').length === 2);
    const c3 = p.$('#myRequests [data-request="r3"]');
    check('quoted request shows Accept / Decline', !!c3.querySelector('[data-quote-accept="r3"]') && !!c3.querySelector('[data-quote-decline="r3"]'));
    check('accepted request shows no Accept button', !c1.querySelector('[data-quote-accept]'));

    p.w.__confirm = false;
    await p.click(c3.querySelector('[data-quote-accept="r3"]'));
    check('accept cancelled at confirm → no RPC', !p.w.__calls.some(c => c.rpc === 'respond_to_quotation'));
    p.w.__confirm = true;
    await p.click(p.$('#myRequests [data-quote-accept="r3"]'));
    const rpc = p.w.__calls.find(c => c.rpc === 'respond_to_quotation');
    check('accept calls respond_to_quotation(r3, true, expected 8000)', rpc && rpc.args.p_request_id === 'r3' && rpc.args.p_accept === true && rpc.args.p_expected_quotation === 8000, JSON.stringify(rpc && rpc.args));
    check('status now accepted and buttons gone', p.db().thesis_requests.find(r => r.id === 'r3').status === 'accepted' && !p.$('#myRequests [data-quote-accept]'));
    check('acceptance confirmation shown', /Quotation accepted/.test(p.text('#myRequestsStatus')));

    const form = p.$('#myRequests .student-message-form[data-request="r1"]');
    form.elements.kind.value = 'change_request'; form.elements.body.value = 'Please add a table for IOP.';
    await p.submit(form);
    const msg = p.db().thesis_messages.find(m => m.body === 'Please add a table for IOP.');
    check('student change request inserted correctly', msg && msg.sender_role === 'student' && msg.kind === 'change_request' && msg.sender_id === 's1' && msg.request_id === 'r1' && !('admin_read' in msg && msg.admin_read));
    check('change request confirmation + thread refreshed', /Change request sent/.test(p.text('#myRequestsStatus')) && /add a table for IOP/.test(p.text('#myRequests [data-request="r1"] .thread')));
    const empty = p.$('#myRequests .student-message-form[data-request="r1"]');
    await p.submit(empty);
    check('empty message rejected', /Write a message first/.test(empty.querySelector('.status-msg').textContent));
  }
  {
    const p = await load('student');
    p.db().thesis_requests.find(r => r.id === 'r1').status = 'quoted';
    p.enter();
    await p.clickNav('updates');
    p.w.__prompt = 'Price too high';
    await p.click(p.$('#myRequests [data-quote-decline="r1"]'));
    const rpc = p.w.__calls.find(c => c.rpc === 'respond_to_quotation');
    check('decline calls respond_to_quotation(r1, false, note)', rpc && rpc.args.p_accept === false && rpc.args.p_note === 'Price too high');
    check('declined request back under review', p.db().thesis_requests.find(r => r.id === 'r1').status === 'reviewing' && /back under review/.test(p.text('#myRequestsStatus')));
    p.db().thesis_requests.find(r => r.id === 'r3').status = 'quoted';
    await p.go('updates');
    p.w.__prompt = null;
    const before = p.w.__calls.filter(c => c.rpc === 'respond_to_quotation').length;
    await p.click(p.$('#myRequests [data-quote-decline="r3"]'));
    check('decline cancelled at prompt → no RPC', p.w.__calls.filter(c => c.rpc === 'respond_to_quotation').length === before);
    check('student cannot open admin pages', (await p.go('admin-payments'), p.active()) === 'home');
    check('no payment/admin table loads for student beyond own data', !p.calls('payments').some(c => !c.ops.some(o => o[0] === 'in')));
  }

  // ---------------- Student: request form ----------------
  console.log('\n[Student request form]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('submit');
    const f = p.$('#requestForm');
    check('request form prefilled from profile', f.elements.name.value === 'Asha Rao' && f.elements.phone.value === '9000000000' && f.elements.university.value === 'KNRUHS');
    f.elements.service.value = 'Statistical Analysis'; f.elements.topic.value = 'Dry eye';
    await p.submit(f);
    const nr = p.db().thesis_requests.find(r => r.thesis_topic === 'Dry eye');
    check('request inserted for the student', nr && nr.student_id === 's1' && nr.service_type === 'Statistical Analysis');
    check('profile fields kept after reset', f.elements.name.value === 'Asha Rao' && f.elements.topic.value === '');
    check('success mentions Thesis Update page', /Thesis Update page/.test(p.text('#requestSuccess')));
    check('submission confirmation displays the database-generated request reference', /Reference: n\d+/.test(p.text('#requestSuccess')));
    check('request insert asks the database to return its generated reference', p.calls('thesis_requests','insert').some(c => c.ops.some(o => o[0] === 'select' && o[1] === 'id')));
    check('Home overview refreshes immediately after submission', p.text('#studentRequestCount') === '3');
    check('Thesis Update refreshes immediately after submission without navigation', /Dry eye/.test(p.text('#myRequests')));
    await p.clickNav('updates');
    check('new request remains visible on Thesis Update after navigation', /Dry eye/.test(p.text('#myRequests')));
  }
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('submit');
    const f = p.$('#requestForm');
    f.elements.service.value = 'Statistical Analysis';
    f.elements.topic.value = 'Private upload success case';
    Object.defineProperty(f.elements.attachment, 'files', {configurable:true, value:[new p.w.File(['harmless test file'], 'sample.pdf', {type:'application/pdf'})]});
    await p.submit(f);
    const request = p.db().thesis_requests.find(r => r.thesis_topic === 'Private upload success case');
    const upload = p.w.__storageCalls.find(c => c.action === 'upload');
    const detail = (p.db().thesis_request_details || []).find(r => r.request_id === request?.id);
    check('private attachment upload uses the authenticated student/request folder', !!request && upload?.bucket === 'thesis-intake' && upload.path.startsWith('s1/' + request.id + '/'), upload?.path || 'no upload');
    check('private attachment metadata is linked to the created request', !!detail && detail.student_id === 's1' && detail.document_path === upload?.path, JSON.stringify(detail));
    check('successful attachment request shows one success confirmation', /Success!/.test(p.text('#requestSuccess')));
  }
  {
    const p = await load('student', '', {storageUploadError:'simulated storage outage'});
    p.enter();
    await p.clickNav('submit');
    const f = p.$('#requestForm');
    f.elements.service.value = 'Statistical Analysis';
    f.elements.topic.value = 'Private upload failure case';
    Object.defineProperty(f.elements.attachment, 'files', {configurable:true, value:[new p.w.File(['harmless test file'], 'sample.pdf', {type:'application/pdf'})]});
    await p.submit(f);
    const requests = p.db().thesis_requests.filter(r => r.thesis_topic === 'Private upload failure case');
    check('upload failure clearly preserves the already-created request reference', requests.length === 1 && new RegExp(requests[0].id).test(p.text('#requestSuccess')));
    check('upload failure tells the student not to resubmit and contact support', /Do not submit this request again/.test(p.text('#requestSuccess')) && /Contact OcuEd support/.test(p.text('#requestSuccess')));
    check('upload failure resets the form after preserving the request', f.elements.topic.value === '');
  }
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('submit');
    const f = p.$('#requestForm');
    f.elements.topic.value = 'Rejected unsupported attachment';
    Object.defineProperty(f.elements.attachment, 'files', {configurable:true, value:[new p.w.File(['test'], 'payload.exe', {type:'application/octet-stream'})]});
    await p.submit(f);
    check('unsupported attachment extension is rejected before creating a request', !p.db().thesis_requests.some(r => r.thesis_topic === 'Rejected unsupported attachment') && /PDF, Word, Excel, PowerPoint or CSV/.test(p.text('#requestSuccess')));
    check('unsupported attachment never reaches private storage', p.w.__storageCalls.length === 0);
  }
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('submit');
    const f = p.$('#requestForm');
    f.elements.topic.value = 'Oversized attachment';
    const file = new p.w.File(['test'], 'large.pdf', {type:'application/pdf'});
    Object.defineProperty(file, 'size', {configurable:true, value:20 * 1024 * 1024 + 1});
    Object.defineProperty(f.elements.attachment, 'files', {configurable:true, value:[file]});
    await p.submit(f);
    check('attachment larger than 20 MiB is rejected before creating a request', !p.db().thesis_requests.some(r => r.thesis_topic === 'Oversized attachment') && /no larger than 20 MB/.test(p.text('#requestSuccess')));
    check('oversized attachment never reaches private storage', p.w.__storageCalls.length === 0);
  }
  {
    const p = await load('anon', '#submit');
    check('signed-out deep link #submit stays on the landing page', !p.$('#appShell').classList.contains('entered') && p.d.getElementById('welcomeScreen').style.display !== 'none');
    await p.submit(p.$('#requestForm'));
    check('logged-out submit sends visitor to login', !p.$('#appShell').classList.contains('entered') && /log in/i.test(p.text('#authMessage')));
    check('no request inserted when logged out', p.calls('thesis_requests', 'insert').length === 0);
  }

  // ---------------- Public pages ----------------
  console.log('\n[Published content on student pages]');
  {
    const a = await load('anon');
    a.enter();
    await a.go('updates');
    check('logged-out visitor cannot open Thesis Update, no request query', !a.$('#appShell').classList.contains('entered') && a.calls('thesis_requests').length === 0);
    const p = await load('student');
    p.enter();
    await p.go('conferences');
    const items = p.$$('#confList .item');
    check('only published, upcoming conferences (2)', items.length === 2 && !/Draft conference|Past conference/.test(p.text('#confList')), items.length);
    check('placeholder hidden when conferences exist', p.$('#confEmpty').style.display === 'none');
    check('published conference count is visible to students', /2 upcoming conferences published/.test(p.text('#confStatus')));
    check('student can manually refresh the conference calendar', !!p.$('#confRefresh') && /Refresh conferences/.test(p.text('#confRefresh')));
    const conferenceQueries = p.calls('conferences').length;
    await p.click(p.$('#confRefresh'));
    check('refresh reloads only published conference records', p.calls('conferences').length === conferenceQueries + 1 && p.calls('conferences').pop().ops.some(o => o[0] === 'eq' && o[1] === 'published' && o[2] === true));
    check('conference name escaped', !p.$('#confList img') && /<img src=x/.test(p.text('#confList')));
    check('conference query failure is not disguised as an empty calendar', await (async () => {
      const broken = await load('student', '', { missing: ['conferences'] });
      broken.enter(); await broken.go('conferences');
      return /not set up yet|not available/i.test(broken.text('#confStatus')) && broken.$('#confEmpty').style.display !== 'none';
    })());
    check('official https link rendered safely', p.$$('#confList a').length === 1 && p.$('#confList a').getAttribute('href') === 'https://aioc.example.test' && p.$('#confList a').rel.includes('noopener'));
    const confSearch = p.$('#confSearch');
    confSearch.value = 'Delhi';
    confSearch.dispatchEvent(new p.w.Event('input', { bubbles: true }));
    check('conference search filters by location without exposing unpublished records', p.$$('#confList .conf-card').length === 1 && /AIOC/.test(p.text('#confList')));
    confSearch.value = '';
    confSearch.dispatchEvent(new p.w.Event('input', { bubbles: true }));
    p.$('[data-conf-filter="deadlines"]').click();
    check('registration-deadline filter shows only eligible published events', p.$$('#confList .conf-card').length === 1 && /AIOC/.test(p.text('#confList')));
    p.$('[data-conf-filter="past"]').click();
    check('past-events filter includes published past conferences only', p.$$('#confList .conf-card').length === 1 && /Past conference/.test(p.text('#confList')));
    p.$('[data-conf-filter="upcoming"]').click();
    check('upcoming filter restores the published future calendar', p.$$('#confList .conf-card').length === 2);
    await p.go('quiz');
    const quiz = p.$$('#quizLive .live-quiz');
    check('only released + published quiz shown (1)', quiz.length === 1 && !/FUTURE|UNPUBLISHED/.test(p.text('#quizLive')));
    check('demo question hidden when live quiz exists', p.$('#quizDemo').style.display === 'none');
    await p.submit(quiz[0]);
    check('no answer → prompt to choose', /Choose an answer/.test(p.text('#quizLive [data-qresult]')));
    quiz[0].querySelector('input[value="A"]').checked = true;
    await p.submit(quiz[0]);
    check('wrong answer explained', /Not quite\. The correct answer is B\. Trochlear/.test(p.text('#quizLive [data-qresult]')));
    quiz[0].querySelector('input[value="B"]').checked = true;
    await p.submit(quiz[0]);
    check('right answer confirmed', /^Correct\./.test(p.text('#quizLive [data-qresult]')));
    await p.go('dailyblog');
    check('only published digest posts', p.$$('#digestList .item').length === 2 && /Pearl: RAPD/.test(p.text('#digestList')) && /Retinal gene therapy review/.test(p.text('#digestList')) && !/DRAFT/.test(p.text('#digestList')) && p.$('#digestEmpty').style.display === 'none');
    check('published digest count and refresh control are visible', /2 published updates available/.test(p.text('#digestStatus')) && !!p.$('#digestRefresh'));
    const digestQueries = p.calls('digest_posts').length;
    await p.click(p.$('#digestRefresh'));
    check('digest refresh reloads only published posts', p.calls('digest_posts').length === digestQueries + 1 && p.calls('digest_posts').pop().ops.some(o => o[0] === 'eq' && o[1] === 'published' && o[2] === true));
    check('no demonstration question is presented as live educational content', /No quiz published yet/.test(p.text('#quizDemo')));
  }
  {
    const p = await load('student', '', { missing: ['quiz_questions', 'conferences', 'digest_posts'] });
    p.enter();
    await p.go('quiz');
    check('quiz service unavailable → clear empty state, no demonstration question', p.$('#quizDemo').style.display === '' && /No quiz published yet/.test(p.text('#quizDemo')) && p.$$('#quizLive .live-quiz').length === 0);
    await p.go('conferences');
    check('conferences table missing → placeholder kept', p.$('#confEmpty').style.display === '' && p.$$('#confList .item').length === 0);
    await p.go('dailyblog');
    check('digest service failure is clearly distinguished from no published posts', /could not be loaded|not set up yet|not available/i.test(p.text('#digestStatus')) && p.$('#digestEmpty').style.display !== 'none');
  }

  // ---------------- Migration not yet applied ----------------
  console.log('\n[Graceful degradation before the migration is applied]');
  {
    const missing = ['thesis_updates', 'thesis_messages', 'payments', 'conferences', 'quiz_questions', 'digest_posts', 'respond_to_quotation'];
    const p = await load('admin', '', { missing });
    p.enter();
    await p.clickNav('admin');
    check('dashboard still works without new tables', p.$$('#adminRequestsList .admin-request').length === 4 && p.text('#adminUnreadCount') === '—');
    check('setup notice names the deploy file', p.$('#adminSetupNotice').style.display === 'block' && /02_ocued_deploy\.sql/.test(p.text('#adminSetupNotice')));
    await p.clickNav('admin-payments');
    check('payments page explains setup', /02_ocued_deploy\.sql/.test(p.text('#payStatus')));
    await p.clickNav('admin-quiz');
    check('quiz admin explains setup', /02_ocued_deploy\.sql/.test(p.text('[data-cm-status="quiz_questions"]')));
    const s = await load('student', '', { missing });
    s.enter();
    await s.clickNav('updates');
    check('student still sees own requests', s.$$('#myRequests .student-request').length === 2);
    check('student told extras unavailable', /not available right now/.test(s.text('#myRequestsStatus')));
    s.w.__confirm = true;
    await s.click(s.$('#myRequests [data-quote-accept="r3"]'));
    check('accept without RPC shows a readable error', /not set up yet/.test(s.text('#myRequestsStatus')));
  }

  // ---------------- Admin review decisions + audit trail ----------------
  console.log('\n[Admin review decisions and audit trail]');
  {
    const p = await load('admin');
    p.enter(); await tick(120);
    const card = topic => p.$$('#adminRequestsList .admin-request').find(c => c.textContent.includes(topic));
    const acts = topic => [...card(topic).querySelectorAll('[data-req-action]')].map(b => b.dataset.reqAction).join(',');
    check('submitted request offers review / clarify / reject', acts('Uvea') === 'review,clarify,reject', acts('Uvea'));
    check('accepted request offers "Approve & start work"', acts('Glaucoma') === 'start', acts('Glaucoma'));
    check('quoted request offers clarify / reject', acts('Retina') === 'clarify,reject', acts('Retina'));
    p.w.__prompt = '   ';
    await p.click(card('Uvea').querySelector('[data-req-action="clarify"]'));
    check('clarification needs a question', p.db().thesis_requests.find(r => r.id === 'r4').status === 'submitted' && /Write the question/.test(p.text('#adminSaveStatus')));
    p.w.__prompt = 'Please send the approved protocol.';
    await p.click(card('Uvea').querySelector('[data-req-action="clarify"]')); await tick(120);
    const cm = p.db().thesis_messages.find(m => m.request_id === 'r4' && /approved protocol/.test(JSON.stringify(m)));
    check('clarification moves the request to Under review', p.db().thesis_requests.find(r => r.id === 'r4').status === 'reviewing');
    check('clarification question sent to the student as an admin message', cm && cm.sender_role === 'admin' && cm.kind === 'message' && /^Clarification needed: /.test(cm.body || cm.message || ''), JSON.stringify(cm));
    p.w.__prompt = 'Outside our scope.'; p.w.__confirm = true;
    await p.click(card('Retina').querySelector('[data-req-action="reject"]')); await tick(120);
    const rm = p.db().thesis_messages.find(m => m.request_id === 'r3' && /Outside our scope/.test(JSON.stringify(m)));
    check('reject sets the status and tells the student why', p.db().thesis_requests.find(r => r.id === 'r3').status === 'rejected' && rm && /^Request rejected: /.test(rm.body || rm.message || ''));
    p.w.__confirm = false;
    await p.click(card('Glaucoma').querySelector('[data-req-action="start"]')); await tick(120);
    check('cancelled confirmation changes nothing', p.db().thesis_requests.find(r => r.id === 'r1').status === 'accepted');
    p.w.__confirm = true;
    p.db().thesis_requests.find(r => r.id === 'r4').thesis_topic = '<img src=x onerror=alert(1)>';
    await p.click(card('Glaucoma').querySelector('[data-req-action="start"]')); await tick(120);
    check('"Approve & start work" moves an accepted request to In progress', p.db().thesis_requests.find(r => r.id === 'r1').status === 'in_progress');
    const audit = p.$$('#adminAuditList .item').map(i => i.querySelector('h3').textContent);
    check('audit trail lists recorded activity, newest first', audit.length === 3 && /^new request/.test(audit[0]), JSON.stringify(audit));
    check('audit trail: new request (lower-case "insert") named with the topic from the loaded requests', audit[0] === 'new request: <img src=x onerror=alert(1)>', audit[0]);
    check('audit trail: status and quotation change (lower-case "update"), with the request topic', audit[1] === 'status reviewing → quoted; quotation — → 8000 (Retina)', audit[1]);
    check('audit trail: voided payment', audit[2] === 'voided payment 5000', audit[2]);
    check('audit trail text is HTML-escaped', !p.$('#adminAuditList img'));
    check('no errors in the Command Centre', !p.errors.length, p.errors.join(' | '));
  }

  // ---------------- Landing page + authentication (fake Supabase Auth) ----------------
  console.log('\n[Landing page and sign-in flows]');
  const entered = p => p.$('#appShell').classList.contains('entered');
  const landing = p => p.d.getElementById('welcomeScreen').style.display !== 'none' && !entered(p);
  async function fillAuth(p, mode, v) {
    if (mode) { p.$(`[data-auth-open="${mode}"]`).click(); await tick(20); }
    const set = (id, val) => { if (val !== undefined) p.$('#' + id).value = val; };
    set('authName', v.name); set('authEmail', v.email); set('authPassword', v.password); set('authConfirm', v.confirm);
    await p.submit(p.$('#authForm'));
    await tick(80);
  }
  {
    const p = await load('anon');
    check('signed-out visitor lands on the public homepage', landing(p) && !p.$('#lpSession').classList.contains('shown'));
    check('first screen offers Student Login, Registration and Admin Login',
      ['login', 'register', 'admin'].every(m => p.$(`.lp-hero [data-auth-open="${m}"]`)));
    check('no dashboard navigation for a visitor', p.$('#studentNav').style.display === 'none' && p.$('#adminNav').style.display === 'none');
    check('no data queried for a visitor', !p.w.__calls.some(c => ['profiles', 'thesis_requests', 'thesis_messages', 'payments'].includes(c.table)));
    p.enter(); await tick(40);
    check('"Continue" without a session opens the login card', landing(p) && /log in/i.test(p.text('#authMessage')));
    for (const id of ['home', 'profile', 'updates', 'admin', 'admin-production']) {
      await p.go(id);
      check(`direct page #${id} blocked for a visitor`, landing(p), p.active());
    }
    check('no errors on the landing page', !p.errors.length, p.errors.join(' | '));
  }
  for (const [hash, tab] of [['#profile', 'login'], ['#admin-production', 'admin']]) {
    const p = await load('anon', hash);
    check(`deep link ${hash} while signed out stays on the landing page`, landing(p));
    check(`deep link ${hash} opens the ${tab} tab`, p.$(`#auth${tab === 'admin' ? 'Admin' : 'Login'}Tab`).classList.contains('active'));
  }
  {
    const p = await load('anon');
    await fillAuth(p, 'register', { name: 'New Student', email: 'new@example.test', password: 'short', confirm: 'short' });
    check('registration rejects a short password', /at least 8/.test(p.text('#authMessage')) && !p.w.__authCalls.some(c => c.signUp));
    await fillAuth(p, null, { password: 'longenough1', confirm: 'different1' });
    check('registration rejects mismatched passwords', /do not match/.test(p.text('#authMessage')) && !p.w.__authCalls.some(c => c.signUp));
    await fillAuth(p, null, { name: '', password: 'longenough1', confirm: 'longenough1' });
    check('registration requires a name', /full name/.test(p.text('#authMessage')));
    await fillAuth(p, null, { name: 'New Student', email: 'new@example.test', password: 'longenough1', confirm: 'longenough1' });
    const su = p.w.__authCalls.find(c => c.signUp);
    check('registration calls signUp with a confirmation redirect', su && su.signUp === 'new@example.test' && su.options.emailRedirectTo === 'https://ocued-site.eeyeboizz.workers.dev/' && su.options.data.full_name === 'New Student');
    check('email confirmation required → stays signed out with instructions', landing(p) && /check your email/i.test(p.text('#authMessage')) && p.$('#authLoginTab').classList.contains('active'));
    check('resend confirmation offered', p.$('#authResend').style.display !== 'none');
    await p.click(p.$('#authResend'));
    check('resend sends a signup confirmation email', p.w.__authCalls.some(c => c.resend === 'new@example.test' && c.type === 'signup') && /sent again/.test(p.text('#authMessage')));
  }
  {
    const p = await load('anon', '', { resendError: 'Email rate limit exceeded' });
    p.$('#authEmail').value = 'new@example.test';
    p.$('#authResend').style.display = '';
    await p.click(p.$('#authResend'));
    check('confirmation resend rate-limit errors are shown without an unhandled rejection', /rate limit|too many/i.test(p.text('#authMessage')) && !/sent again/i.test(p.text('#authMessage')));
  }
  {
    const p = await load('anon', '', { autoConfirm: true });
    await fillAuth(p, 'register', { name: 'New Student', email: 'new@example.test', password: 'longenough1', confirm: 'longenough1' });
    check('registration without email confirmation opens the student dashboard', entered(p) && p.active() === 'home' && p.$('#studentNav').style.display !== 'none' && p.$('#adminNav').style.display === 'none');
  }
  {
    const p = await load('anon');
    await fillAuth(p, 'login', { email: 'student@example.test', password: 'wrong' });
    check('wrong password shows a friendly error and stays on the landing page', landing(p) && /incorrect|invalid/i.test(p.text('#authMessage')), p.text('#authMessage'));
    await fillAuth(p, null, { email: 'student@example.test', password: 'correct-pass' });
    check('student login opens the student dashboard', entered(p) && p.active() === 'home');
    check('student sees the student menu only', p.$('#studentNav').style.display !== 'none' && p.$('#adminNav').style.display === 'none');
    check('signed-in email shown with a Logout button', /student@example\.test/.test(p.text('#topUser')) && p.$('#appLogout'));
    await p.go('profile');
    check('student profile loaded after login', p.$('#profileForm').elements.name.value === 'Asha Rao');
    for (const id of ['admin', 'admin-production', 'admin-payments']) {
      await p.go(id);
      check(`student blocked from #${id}`, p.active() === 'home' && /administrator access required/i.test(p.text('#appNotice')), p.active());
    }
    await p.click(p.$('#appLogout'));
    check('Logout returns the student to the landing page', landing(p) && /logged out/i.test(p.text('#authMessage')) && p.w.__authCalls.some(c => c.signOut));
    await p.go('profile');
    check('after logout the dashboard cannot be reopened', landing(p));
  }
  {
    const p = await load('anon', '#profile');
    await fillAuth(p, null, { email: 'student@example.test', password: 'correct-pass' });
    check('login after a deep link opens the requested page', entered(p) && p.active() === 'profile', p.active());
  }
  {
    const p = await load('anon');
    await fillAuth(p, 'admin', { email: 'student@example.test', password: 'correct-pass' });
    check('Admin Login refuses a student account', landing(p) && /does not have administrator access/.test(p.text('#authMessage')));
    check('refused admin login is signed out at once', p.w.__authCalls.some(c => c.signOut) && !p.$('#lpSession').classList.contains('shown'));
    check('admin rights checked on the server (is_ocued_admin)', p.w.__calls.some(c => c.rpc === 'is_ocued_admin'));
  }
  {
    // D2: a slow profile answer for the refused account must not refill the form after sign-out.
    const p = await load('anon', '', { emitAuthEvents: true });
    p.w.__delay = { profiles: 150 };
    await fillAuth(p, 'admin', { email: 'student@example.test', password: 'correct-pass' });
    await tick(400);
    const v = ['name', 'phone', 'college'].map(n => p.$(`#profileForm [name="${n}"]`).value);
    check('refused admin login: a late profile answer does not refill the profile form', landing(p) && v.every(x => x === ''), JSON.stringify(v));
  }
  {
    const p = await load('anon');
    await fillAuth(p, 'admin', { email: 'student@example.test', password: 'correct-pass' });
    await fillAuth(p, 'admin', { email: 'admin@example.test', password: 'correct-pass' });
    check('Admin Login with an admin account opens the Command Centre', entered(p) && p.active() === 'admin' && p.$('#adminNav').style.display !== 'none' && p.$('#studentNav').style.display === 'none');
    await tick(80);
    check('Command Centre data loads for the admin', p.$$('#adminRequestsList .admin-request').length === 4);
  }
  {
    const p = await load('anon');
    await fillAuth(p, 'login', { email: 'admin@example.test', password: 'correct-pass' });
    check('admin using the student login is taken to the Command Centre', entered(p) && p.active() === 'admin');
  }
  {
    const p = await load('anon');
    p.$('[data-auth-open="login"]').click(); await tick(20);
    p.$('#authForgot').click(); await tick(20);
    check('forgot-password mode does not require the hidden password field', p.$('#authPassword').required === false);
    check('forgot-password mode still requires the email field', p.$('#authEmail').required === true);
    await fillAuth(p, null, { email: 'student@example.test' });
    const r = p.w.__authCalls.find(c => c.reset);
    check('forgot password sends a reset email back to this site', r && r.reset === 'student@example.test' && r.redirectTo === 'https://ocued-site.eeyeboizz.workers.dev/');
    check('reset message does not reveal whether the account exists', /If an account exists/.test(p.text('#authMessage')));
  }
  {
    const p = await load('student', '#access_token=t&refresh_token=r&type=recovery&expires_in=3600&token_type=bearer');
    check('password-reset link shows the new-password form, not the dashboard', landing(p) && p.$('#authConfirmWrap').style.display !== 'none' && /new password/i.test(p.text('#authTitle')), p.text('#authTitle'));
    check('recovery mode does not require the hidden email field', p.$('#authEmail').required === false);
    check('recovery mode requires the new password and confirmation', p.$('#authPassword').required === true && p.$('#authConfirm').required === true);
    await fillAuth(p, null, { password: 'newpassword1', confirm: 'newpassword1' });
    check('new password saved with updateUser', p.w.__authCalls.some(c => c.updateUser && c.updateUser.includes('password')));
    check('after the reset the student enters the dashboard', entered(p) && /password has been changed/i.test(p.text('#authMessage')));
  }
  {
    const p = await load('anon', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    check('expired email link opens the sign-in card with recovery guidance', landing(p) && p.$('#authOverlay').classList.contains('open') && /expired/i.test(p.text('#authMessage')), p.text('#authMessage'));
  }
  {
    const s = await load('student', '#updates');
    check('session restored on reload: student returns to the requested page', entered(s) && s.active() === 'updates', s.active());
    const a = await load('admin', '#admin-production');
    check('session restored on reload: admin returns to the admin page', entered(a) && a.active() === 'admin-production', a.active());
    const t = await load('student', '#admin-production');
    check('restored student session still cannot open an admin page', t.active() === 'home');
    const h = await load('admin', '#profile');
    check('admin session is kept to the Command Centre', entered(h) && /^admin/.test(h.active()), h.active());
    check('signed-in visitor sees "continue to my dashboard" on the landing page', (() => { s.w.showLanding(); return s.$('#lpSession').classList.contains('shown'); })());
  }

  // ---------------- Logout clears data ----------------
  console.log('\n[Logout]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('updates');
    p.d.getElementById('authLogout').click(); await tick(80);
    check('logout clears the student request view', !p.$$('#myRequests .student-request').length && /Log in/.test(p.text('#myRequests')));
  }

  // ---------------- Migration 002 frontend hardening ----------------
  console.log('\n[Shared-device privacy: logout and session end]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('profile');
    check('profile form filled while signed in', p.$('#profileForm').elements.name.value === 'Asha Rao');
    p.d.getElementById('authLogout').click(); await tick(80);
    const pf = p.$('#profileForm').elements, rf = p.$('#requestForm').elements;
    check('logout clears the profile form (name, mobile, college)', pf.name.value === '' && pf.phone.value === '' && pf.college.value === '', [pf.name.value, pf.phone.value, pf.college.value].join('|'));
    check('logout clears the request form', rf.name.value === '' && rf.phone.value === '' && rf.university.value === '');
    check('logout returns to the landing page and leaves the dashboard', p.d.getElementById('welcomeScreen').style.display !== 'none' && !p.$('#appShell').classList.contains('entered') && /logged out/i.test(p.text('#authMessage')));
  }
  {
    const p = await load('admin');
    p.enter();
    await p.clickNav('admin');
    check('admin data on screen before sign-out', p.$$('#adminRequestsList .admin-request').length === 4);
    p.w.__authCb('SIGNED_OUT', null); await tick(80);
    check('sign-out elsewhere (other tab / expiry) clears admin data', !p.$$('#adminRequestsList .admin-request').length && !p.$$('#adminStudentsList .admin-student').length && p.text('#adminStudentCount') === '—');
    check('sign-out elsewhere hides admin navigation and shows welcome', p.$('#adminNav').style.display === 'none' && !p.$('#appShell').classList.contains('entered') && /session has ended/i.test(p.text('#authMessage')));
    check('admin page blocked after sign-out elsewhere', (await p.go('admin'), p.active()) === 'home');
  }

  console.log('\n[Profile save: missing row, read-only email]');
  {
    const p = await load('student');
    p.db().profiles = p.db().profiles.filter(x => x.id !== 's1');
    p.enter();
    await p.clickNav('profile');
    const f = p.$('#profileForm');
    check('email fields are read-only (always the login email)', f.elements.email.readOnly && p.$('#requestForm').elements.email.readOnly);
    f.elements.name.value = 'Asha New'; f.elements.phone.value = '9999999999';
    await p.submit(f);
    const row = p.db().profiles.find(x => x.id === 's1');
    check('profile row created when none existed (no false "saved")', row && row.full_name === 'Asha New' && /saved securely/.test(p.text('#profileSuccess')), JSON.stringify(row));
    f.elements.name.value = '   ';
    await p.submit(f);
    check('blank name rejected before any request', /enter your full name/i.test(p.text('#profileSuccess')));
  }

  console.log('\n[Quiz answer keys never reach the browser]');
  {
    const p = await load('student');
    p.enter();
    await p.go('quiz');
    check('quiz loaded through ocued_released_quiz RPC', p.w.__calls.some(c => c.rpc === 'ocued_released_quiz'));
    check('no direct quiz_questions table query from student pages', p.calls('quiz_questions').length === 0);
    check('no answer key or explanation in page before answering', !/Trochlear/.test(p.$('#appShell').innerHTML) && !p.w.eval('quizRows').some(q => 'correct_option' in q || 'explanation' in q));
    const form = p.$('#quizLive .live-quiz');
    form.querySelector('input[value="B"]').checked = true;
    await p.submit(form);
    const cc = p.w.__calls.find(c => c.rpc === 'ocued_check_quiz_answer');
    check('answer checked server-side with question id and choice', cc && cc.args.p_question_id === 'q1' && cc.args.p_answer === 'B');
    check('explanation shown only after answering', /^Correct\. Trochlear/.test(p.text('#quizLive [data-qresult]')));
  }

  console.log('\n[Quotation changed while the student was looking]');
  {
    const p = await load('student');
    p.enter();
    await p.clickNav('updates');
    p.db().thesis_requests.find(r => r.id === 'r3').quotation = 9500; // admin revises in the meantime
    await p.click(p.$('#myRequests [data-quote-accept="r3"]'));
    check('stale acceptance refused with a clear message', /quotation has changed/i.test(p.text('#myRequestsStatus')) && p.db().thesis_requests.find(r => r.id === 'r3').status === 'quoted', p.text('#myRequestsStatus'));
  }

  console.log('\n[Thesis Production: admin-only, supervised workflow]');
  {
    const st = await load('student');
    st.enter();
    await st.go('admin-production');
    check('student cannot open Thesis Production', st.active() === 'home');
    check('student session never queries production tables or the AI function', !st.w.__calls.some(c => (c.table || '').startsWith('production_') || c.fn || (c.rpc || '').startsWith('prod_')));

    const p = await load('admin');
    p.enter();
    await p.clickNav('admin-production');
    const opts = p.$$('#prodStartRequest option').map(o => o.value).filter(Boolean);
    check('only accepted / in-progress requests can start production (r1)', JSON.stringify(opts) === '["r1"]', opts.join(','));
    await p.submit(p.$('#prodStartForm'));
    check('empty selection rejected without RPC', !p.w.__calls.some(c => c.rpc === 'prod_create_project'));
    p.$('#prodStartRequest').value = 'r1';
    await p.submit(p.$('#prodStartForm')); await tick(80);
    check('start calls prod_create_project(r1)', p.w.__calls.some(c => c.rpc === 'prod_create_project' && c.args.p_request_id === 'r1'));
    check('project listed with 0/8 approved', /0\/8 stages approved/.test(p.text('#prodProjects')));
    check('eight stage buttons in order', p.$$('#prodWorkspace [data-prod-stage]').length === 8 && /^Thesis setup/.test(p.$$('#prodWorkspace [data-prod-stage]')[0].title) && p.$$('#prodWorkspace .prod-step .n').map(x => x.textContent).join('') === '12345678');
    check('with a project open, the project list collapses into the project header', p.$('#admin-production').classList.contains('project-open') && !!p.$('#prodProjectSwitch'));
    check('one stage editor at a time (projects tab opens Manual edit)', p.$('#prodStagePanel').dataset.mode === 'manual');
    await p.click(p.$('#prodStagePanel [data-prod-mode="ai"]'));
    check('AI draft mode: sidebar and tabs follow (AI Production Studio highlighted)', p.$('#prodStagePanel').dataset.mode === 'ai' && p.$('#admin-production').dataset.prodTab === 'ai'
      && p.$('#sidebar a.active')?.textContent.trim() === 'Thesis Writing' && p.$('#admin-production .tabbar a.active')?.textContent.trim() === 'AI Production');
    p.$('#sidebar nav a[data-prod-tab="manual"]').click(); await tick(60);
    check('sidebar Manual Production switches the open stage to Manual edit', p.$('#prodStagePanel')?.dataset.mode === 'manual' && p.$('#sidebar a.active')?.textContent.trim() === 'Manual Thesis Production');
    check('first stage opened', p.$('#prodStagePanel h3') && /Thesis setup and research protocol/.test(p.text('#prodStagePanel h3')));

    // project rename (title only; stages, versions and the student's request untouched)
    { const pr = p.db().production_projects[0], reqTitle = JSON.stringify(p.db().thesis_requests), stagesBefore = JSON.stringify(p.db().production_stages);
      await p.click(p.$('#prodTitleShow [data-prod-rename]'));
      check('Rename opens an inline title form filled with the current title', p.$('#prodRenameForm').style.display === '' && p.$('#prodRenameTitle').value === pr.title);
      p.$('#prodRenameTitle').value = '  Comparison of  NCT and GAT in relation to CCT ';
      p.w.__confirm = false; const n0 = p.calls('production_projects', 'update').length;
      await p.submit(p.$('#prodRenameForm')); await tick(40);
      check('rename cancelled at confirm → nothing sent', p.calls('production_projects', 'update').length === n0 && pr.title !== 'Comparison of NCT and GAT in relation to CCT');
      p.$('#prodRenameTitle').value = 'ab'; p.w.__confirm = true;
      await p.submit(p.$('#prodRenameForm')); await tick(40);
      check('a title under 3 characters is refused in the browser', p.calls('production_projects', 'update').length === n0 && /at least 3 characters/.test(p.text('#prodNotice')));
      p.$('#prodRenameTitle').value = '  Comparison of  NCT and GAT in relation to CCT ';
      await p.submit(p.$('#prodRenameForm')); await tick(80);
      const up = p.calls('production_projects', 'update').slice(n0).map(c => c.ops.find(o => o[0] === 'update')[1]);
      check('rename sends only the title (whitespace tidied) for this project', up.length === 1 && JSON.stringify(up[0]) === '{"title":"Comparison of NCT and GAT in relation to CCT"}', JSON.stringify(up));
      check('renamed title shown; stages, versions and the student\'s request are unchanged',
        /Comparison of NCT and GAT in relation to CCT/.test(p.text('#prodTitleShow')) && /Nothing else was changed/.test(p.text('#prodNotice'))
        && JSON.stringify(p.db().thesis_requests) === reqTitle && JSON.stringify(p.db().production_stages) === stagesBefore && p.$('#prodStagePanel h3') && /Thesis setup/.test(p.text('#prodStagePanel h3'))); }

    // brief
    p.$('#prodBrief').value = 'University format: KNRUHS';
    await p.submit(p.$('#prodBriefForm'));
    check('brief saved into stage inputs', p.db().production_stages[0].inputs.brief === 'University format: KNRUHS' && /Brief saved/.test(p.text('#prodStageStatus')));

    // manual version with placeholder + XSS attempt
    p.$('#prodManualContent').value = 'Background <img src=x onerror=alert(1)> [citation needed]';
    await p.submit(p.$('#prodManualForm')); await tick(80);
    const ins = p.calls('production_versions', 'insert').map(c => c.ops.find(o => o[0] === 'insert')[1]);
    check('manual version inserted with only allowed columns', ins.length === 1 && JSON.stringify(Object.keys(ins[0]).sort()) === '["content","source","stage_id"]' && ins[0].source === 'manual', JSON.stringify(ins));
    check('version content escaped (no injected element)', !p.$('#prodStagePanel img') && /<img src=x/.test(p.$('#prodStagePanel pre').textContent));
    check('server placeholder count shown as blocking', /1 placeholder\(s\) found by the server/.test(p.text('#prodStagePanel')) && !!p.$('#prodStagePanel .prod-checks.blocking'));

    // approval rules
    const rf = () => p.$('#prodStagePanel form.prod-review-form');
    const decide = async d => { await p.click(rf().querySelector(`[data-prod-decision="${d}"]`)); };
    check('review shows clear Approve and Request revision actions', !!rf().querySelector('[data-prod-decision="approved"]') && !!rf().querySelector('[data-prod-decision="changes_requested"]') && /Approve version 1/.test(rf().textContent) && /Request revision/.test(rf().textContent));
    await decide('approved');
    check('approval without attestation blocked in the browser', /qualified person/.test(p.text('#prodStageStatus')) && !p.w.__calls.some(c => c.rpc === 'prod_review_version'));
    rf().elements.attest.checked = true;
    await decide('approved');
    check('server refuses approval while placeholders remain', /Resolve placeholders/.test(p.text('#prodStageStatus')) && p.db().production_stages[0].status === 'drafting', p.text('#prodStageStatus'));
    await decide('changes_requested');
    check('request revision needs notes', /Describe the revision needed/.test(p.text('#prodStageStatus')));
    rf().elements.notes.value = 'Add the citation';
    await decide('changes_requested'); await tick(80);
    check('changes requested recorded', p.db().production_stages[0].status === 'changes_requested' && /Changes requested/.test(p.text('#prodStagePanel')));

    p.$('#prodManualContent').value = 'Background with the verified source cited (Smith 2020).';
    await p.submit(p.$('#prodManualForm')); await tick(80);
    check('second version numbered by server (v2)', p.db().production_versions.some(v => v.version_no === 2) && /Version 2/.test(p.text('#prodStagePanel')));
    check('unsaved manual draft is kept when switching stage and back', await (async () => {
      p.$('#prodManualContent').value = 'Work in progress'; p.$('#prodManualContent').dispatchEvent(new p.w.Event('input', { bubbles: true }));
      await p.click(p.$$('#prodWorkspace [data-prod-stage]')[2]); await tick(40);
      const other = p.$('#prodManualContent').value;
      await p.click(p.$$('#prodWorkspace [data-prod-stage]')[0]); await tick(40);
      const back = p.$('#prodManualContent').value;
      p.$('#prodManualContent').value = 'Background with the verified source cited (Smith 2020).'; p.$('#prodManualContent').dispatchEvent(new p.w.Event('input', { bubbles: true }));
      return other === '' && back === 'Work in progress' && /Unsaved changes kept/.test(p.text('#prodStagePanel [data-mode-panel="manual"]'));
    })());
    check('version history keeps both versions', p.$$('#prodStagePanel [data-mode-panel="history"] .prod-version').length === 2);
    await p.click(p.$('#prodStagePanel [data-prod-submit-review]')); await tick(60);
    check('sent for review', p.db().production_stages[0].status === 'in_review');
    p.$('#sidebar nav a[data-prod-tab="review"]').click(); await tick(60);
    check('Review & Approval shows the stage as pending review', /Pending review/.test(p.text('#prodStagePanel [data-mode-panel="review"]')) && p.$('#prodStagePanel').dataset.mode === 'review');
    await p.click(p.$('#prodWorkspace [data-prod-close]'));
    check('pending-review queue lists the stage across projects', p.$$('#prodReviewQueue [data-prod-review-open]').length === 1 && /Thesis setup/.test(p.text('#prodReviewQueue')));
    await p.click(p.$('#prodReviewQueue [data-prod-review-open]')); await tick(60);
    check('queue opens the stage straight in Review', p.$('#prodStagePanel')?.dataset.mode === 'review' && !!rf());
    p.w.__confirm = false;
    rf().elements.attest.checked = true;
    await decide('approved');
    check('approval cancelled at confirm → no RPC approval', p.db().production_stages[0].status === 'in_review');
    p.w.__confirm = true;
    rf().elements.attest.checked = true;
    await decide('approved'); await tick(80);
    const rv = p.w.__calls.filter(c => c.rpc === 'prod_review_version').pop();
    check('approve calls prod_review_version with attestation', rv && rv.args.p_decision === 'approved' && rv.args.p_attest === true);
    check('stage approved and shown', p.db().production_stages[0].status === 'approved' && /1\/8 stages approved/.test(p.text('#prodProjects')));

    // AI draft on stage 2
    await p.click(p.$$('#prodWorkspace [data-prod-stage]')[1]); await tick(60);
    p.w.__confirm = false;
    await p.submit(p.$('#prodAiForm'));
    check('AI draft cancelled at cost confirm → function not called', !p.w.__calls.some(c => c.fn));
    p.w.__confirm = true;
    p.$('#prodAiInstructions').value = 'Use PICO';
    await p.submit(p.$('#prodAiForm')); await tick(100);
    const fc = p.w.__calls.find(c => c.fn === 'thesis-ai-draft');
    check('AI draft calls thesis-ai-draft with stage id, instructions and the administrator\'s explicit AI opt-in only', fc && fc.body.stage_id === 'st2' && fc.body.instructions === 'Use PICO' && fc.body.reopen === false && fc.body.ai_opt_in === true && Object.keys(fc.body).length === 4, JSON.stringify(fc && fc.body));
    check('AI version shown as unapproved AI-assisted draft', /AI-assisted \(claude-opus-5-5\)/.test(p.text('#prodStagePanel')) && /unapproved/.test(p.text('#prodStageStatus')));
    await p.click(p.$('#prodStagePanel [data-prod-mode="review"]'));
    rf().elements.attest.checked = true;
    await decide('approved');
    check('AI draft approval needs review notes', /Record what you checked/.test(p.text('#prodStageStatus')));
    p.w.__fnError = 'ANTHROPIC_API_KEY is not set';
    await p.submit(p.$('#prodAiForm')); await tick(80);
    check('AI function error message shown', /ANTHROPIC_API_KEY is not set/.test(p.text('#prodStageStatus')));
    p.w.__fnError = undefined;
    p.w.__fnStatus = 404;
    await p.submit(p.$('#prodAiForm')); await tick(80);
    check('function not deployed -> clear message', /not deployed yet/.test(p.text('#prodStageStatus')), p.text('#prodStageStatus'));
    p.w.__fnStatus = 401;
    await p.submit(p.$('#prodAiForm')); await tick(80);
    check('gateway rejects login -> log in again', /Log out, log in again/.test(p.text('#prodStageStatus')));
    p.w.__fnStatus = undefined;

    // references
    p.$('#prodRefCitation').value = 'Smith J. Cataract outcomes. Ophthalmology. 2020;127:1-9.';
    p.$('#prodRefDoi').value = 'not-a-doi';
    await p.submit(p.$('#prodRefForm'));
    check('invalid DOI rejected in the browser', /DOI should look like/.test(p.text('#prodRefStatus')) && !p.calls('production_references', 'insert').length);
    p.$('#prodRefDoi').value = 'https://doi.org/10.1016/j.ophtha.2020.01.001';
    await p.submit(p.$('#prodRefForm')); await tick(80);
    const ri = p.calls('production_references', 'insert').map(c => c.ops.find(o => o[0] === 'insert')[1])[0];
    check('reference inserted unverified, DOI normalised', ri && ri.doi === '10.1016/j.ophtha.2020.01.001' && !('verification_status' in ri), JSON.stringify(ri));
    const refsPanel = () => p.$('#prodStagePanel [data-mode-panel="refs"]');
    check('adding a citation does not verify it (listed under Awaiting verification)', /Awaiting verification \(1\)/.test(refsPanel().textContent) && /Verified — given to the AI \(0\)/.test(refsPanel().textContent));
    await p.click(refsPanel().querySelector('[data-ref-verify-open]'));
    const vf = () => p.$('#prodStagePanel .verify-form');
    vf().elements.notes.value = 'Checked on PubMed';
    await p.click(vf().querySelector('[data-verify-action="verified"]'));
    check('verification needs the source checked against', /Choose the source/.test(p.text('#prodRefStatus')) && !p.w.__calls.some(c => c.rpc === 'prod_verify_reference'));
    vf().elements.method.value = 'pubmed';
    await p.click(vf().querySelector('[data-verify-action="verified"]'));
    check('verification needs the confirmation box', /Tick the box/.test(p.text('#prodRefStatus')) && !p.w.__calls.some(c => c.rpc === 'prod_verify_reference'));
    vf().elements.confirm.checked = true;
    await p.click(vf().querySelector('[data-verify-action="verified"]')); await tick(80);
    check('verify calls prod_verify_reference with the method and note', p.w.__calls.some(c => c.rpc === 'prod_verify_reference' && c.args.p_status === 'verified' && c.args.p_notes === 'PubMed record: Checked on PubMed') && /Verified — given to the AI \(1\)/.test(refsPanel().textContent));
    check('AI panel states that only verified references are sent', /1 verified reference\(s\)/.test(p.text('#prodStagePanel [data-mode-panel="ai"]')) && /Unverified citations are never sent/.test(p.text('#prodStagePanel [data-mode-panel="ai"]')));

    p.w.__authCb('SIGNED_OUT', null); await tick(80);
    check('sign-out clears production workspace', !p.text('#prodWorkspace') && !p.text('#prodProjects') && !p.$$('#prodStartRequest option').filter(o => o.value).length);
    check('no page errors in production flow', !p.errors.length, p.errors.join(' | '));
  }

  console.log('\n[Knowledge Base: separate page, search, verification separate from adding]');
  {
    const st = await load('student');
    st.enter();
    await st.go('admin-knowledge'); await st.go('admin-publication');
    check('student cannot open the Knowledge Base or Publication Studio', st.active() === 'home' && !st.w.__calls.some(c => (c.table || '').startsWith('production_') || (c.rpc || '').startsWith('prod_')));

    const p = await load('admin');
    p.enter();
    const db = p.db();
    db.production_projects.push({id:'pj1', request_id:'r1', title:'Glaucoma outcomes after trabeculectomy', status:'active', created_at:'2026-12-08T10:00:00Z'});
    db.production_references.push({id:'ref1', project_id:'pj1', citation:'Smith J. Trabeculectomy outcomes in glaucoma. Ophthalmology. 2020.', doi:'10.1016/j.ophtha.2020.01.001', pmid:null, url:null, verification_status:'verified', verification_notes:'PubMed record: ok', created_at:'2026-12-08T10:00:00Z'},
      {id:'ref2', project_id:'pj1', citation:'Lee K. Keratoconus cross-linking. Cornea. 2019.', doi:null, pmid:'12345678', url:null, verification_status:'unverified', created_at:'2026-12-08T11:00:00Z'});
    await p.clickNav('admin-knowledge');
    check('sidebar Knowledge Base opens its own page (not Thesis Production)', p.active() === 'admin-knowledge' && p.w.location.hash === '#admin-knowledge');
    check('Knowledge Base highlighted, nothing else', p.$$('#sidebar a.active').map(a => a.textContent.trim()).join('|') === 'Ophthalmology Knowledge Base');
    check('verified project reference is searchable; unverified hidden by the default filter', /Trabeculectomy outcomes/.test(p.text('#kbResults')) && !/Keratoconus/.test(p.text('#kbResults')));
    p.$('#kbStatus').value = ''; p.$('#kbQuery').value = 'keratoconus';
    p.$('#kbQuery').dispatchEvent(new p.w.Event('input', { bubbles: true })); await tick(20);
    check('search filters by every word, across statuses', /Keratoconus/.test(p.text('#kbResults')) && !/Trabeculectomy/.test(p.text('#kbResults')) && /1 of 2/.test(p.text('#kbCount')));
    check('subspecialty recognised from the citation (Cornea)', /Cornea & external eye/.test(p.text('#kbResults')));
    check('verification queue counts the unverified reference', p.text('#kbQueueCount') === '1');

    p.$('#admin-knowledge .tabbar [data-kb-tab="add"]').click(); await tick(20);
    check('Add entry tab shows only the form', p.$('#admin-knowledge').dataset.kbTab === 'add');
    const f = p.$('#kbEntryForm');
    f.elements.title.value = 'Target IOP in POAG'; f.elements.subspecialty.value = 'glaucoma'; f.elements.body.value = 'Lower IOP slows progression <b>x</b>.';
    f.elements.citation.value = 'Example A. Trial. Ophthalmology. 2002.'; f.elements.doi.value = 'bad-doi';
    await p.submit(f);
    check('invalid DOI refused before saving', /DOI should look like/.test(p.text('#kbEntryStatus')) && !p.calls('production_knowledge', 'insert').length);
    f.elements.doi.value = ''; f.elements.tags.value = 'IOP, glaucoma, iop';
    await p.submit(f);
    const ki = p.calls('production_knowledge', 'insert').map(c => c.ops.find(o => o[0] === 'insert')[1])[0];
    check('entry saved without any verification field (server keeps it unverified)', ki && !Object.keys(ki).some(k => k.startsWith('verif')) && JSON.stringify(ki.tags) === '["iop","glaucoma"]', JSON.stringify(ki));
    check('new entry waits in the verification queue', p.text('#kbQueueCount') === '2' && /Target IOP in POAG/.test(p.text('#kbQueue')) && !p.$('#kbQueue b'));
    p.$('#admin-knowledge .tabbar [data-kb-tab="verify"]').click(); await tick(20);
    const card = p.$$('#kbQueue .kb-item').find(x => /Target IOP/.test(x.textContent));
    await p.click(card.querySelector('[data-ref-verify-open]'));
    const vf = p.$('#kbQueue .verify-form');
    vf.elements.method.value = 'pubmed'; vf.elements.notes.value = 'Abstract matches'; vf.elements.confirm.checked = true;
    await p.click(vf.querySelector('[data-verify-action="verified"]')); await tick(60);
    const kv = p.w.__calls.find(c => c.rpc === 'prod_kb_verify');
    check('entry verified through prod_kb_verify with method and note', kv && kv.args.p_status === 'verified' && kv.args.p_method === 'pubmed' && kv.args.p_notes === 'Abstract matches' && p.text('#kbQueueCount') === '1');
    p.$('#admin-knowledge .tabbar [data-kb-tab="search"]').click();
    p.$('#kbStatus').value = 'verified'; p.$('#kbQuery').value = 'iop';
    p.$('#kbQuery').dispatchEvent(new p.w.Event('input', { bubbles: true })); await tick(20);
    const entryCard = p.$$('#kbResults .kb-item').find(x => /Target IOP/.test(x.textContent));
    check('verified entry offers "Add to project references"', !!entryCard && !!entryCard.querySelector('[data-kb-to-project]'));
    await p.click(entryCard.querySelector('[data-kb-to-project]')); await tick(60);
    const pr = p.calls('production_references', 'insert').map(c => c.ops.find(o => o[0] === 'insert')[1]).pop();
    check('adding to a project creates an UNVERIFIED project reference (verified again per project)', pr && pr.project_id === 'pj1' && !('verification_status' in pr) && /unverified reference/.test(p.text('#kbNotice')));

    const m = await load('admin', '', { missing: ['production_knowledge'] });
    m.enter();
    await m.clickNav('admin-knowledge');
    check('without migration 005: clear notice, entries disabled, references still searchable', /migration 005/.test(m.text('#kbNotice')) && m.$('#kbSave').disabled && !m.errors.length);
  }

  console.log('\n[Publication Studio: approved content only, reference checks, human approval]');
  {
    const p = await load('admin');
    p.enter();
    const db = p.db();
    db.production_projects.push({id:'pj1', request_id:'r1', title:'Glaucoma outcomes after trabeculectomy', status:'active', created_at:'2026-12-08T10:00:00Z'});
    ['setup_protocol','question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion','final_compilation'].forEach((k, i) =>
      db.production_stages.push({id:'ps' + i, project_id:'pj1', stage_key:k, position:i + 1, status: k === 'methodology' || k === 'results' ? 'approved' : 'drafting', inputs:{}, approved_version_id: k === 'methodology' ? 'pv1' : k === 'results' ? 'pv2' : null}));
    db.production_versions.push({id:'pv1', stage_id:'ps3', version_no:1, source:'manual', content:'Prospective study of 60 eyes with glaucoma after trabeculectomy.', validation:{}},
      {id:'pv2', stage_id:'ps5', version_no:2, source:'manual', content:'Mean IOP fell from 28 to 14 mmHg (doi:10.1016/j.ophtha.2020.01.001).', validation:{}},
      {id:'pv3', stage_id:'ps6', version_no:1, source:'manual', content:'UNAPPROVED discussion text', validation:{}});
    db.production_references.push({id:'ref1', project_id:'pj1', citation:'Smith J. Trabeculectomy outcomes. Ophthalmology. 2020.', doi:'10.1016/j.ophtha.2020.01.001', verification_status:'verified', created_at:'2026-12-08T10:00:00Z'});
    await p.clickNav('admin-publication');
    check('Publication Studio is its own admin page, highlighted in the sidebar', p.active() === 'admin-publication' && p.$$('#sidebar a.active').map(a => a.textContent.trim()).join('|') === 'Publication Studio');
    check('project listed with its approved-stage count', /2\/8 stages approved/.test(p.text('#pubProject')));
    p.$('#pubProject').value = 'pj1'; p.$('#pubProject').dispatchEvent(new p.w.Event('change', { bubbles: true })); await tick(80);
    check('new package opened for the project', p.$('#pubWorkspace').style.display === '' && p.$('#pubPackage').value === 'new' && p.$('#pubTitle').value === 'Glaucoma outcomes after trabeculectomy');
    check('one step shown at a time (Manuscript)', p.$('#admin-publication').dataset.pubStep === 'manuscript');
    await p.click(p.$('#pubBuild')); await tick(60);
    const ms = p.$('#pubManuscript').value;
    check('manuscript built only from APPROVED stage versions', /Prospective study of 60 eyes/.test(ms) && /Mean IOP fell/.test(ms) && !/UNAPPROVED/.test(ms), ms.slice(0, 200));
    check('missing (unapproved) sections become blocking [data needed] markers', /Discussion\n\[data needed: Discussion and conclusion \(not approved yet\)\]/.test(ms));
    check('reference list uses verified references only', /References\n1\. Smith J\. Trabeculectomy outcomes/.test(ms));
    p.$('#admin-publication .pub-steps [data-pub-step="journal"]').click(); await tick(20);
    const first = p.$$('#pubJournalList [data-pub-journal]').map(b => b.dataset.pubJournal);
    check('journal matching ranks glaucoma journals first', /Glaucoma/.test(first[0]) && first.length === 8, first.slice(0, 3).join(' | '));
    check('requirements are entered from the journal, never invented (blank by default)', p.$('#pubWordLimit').value === '' && /does not hold official requirements/.test(p.text('[data-pub-panel="journal"]')));
    await p.click(p.$('#pubJournalList [data-pub-journal]'));
    check('choosing a journal fills the target', /Glaucoma/.test(p.$('#pubJournal').value));
    { const keepT = p.$('#pubTitle').value, keepM = p.$('#pubManuscript').value;
      p.$('#pubTitle').value = 'Comparision between NcT and Gat with relation to cct'; p.$('#pubManuscript').value = '';
      p.$('#admin-publication .pub-steps [data-pub-step="journal"]').click(); await tick(20);
      const top = p.$$('#pubJournalList [data-pub-journal]').map(b => b.dataset.pubJournal)[0];
      check('topics are detected from tonometry abbreviations in the title alone (NCT, GAT, CCT → glaucoma, cornea)',
        /Detected topics: Glaucoma, Cornea/.test(p.text('#pubJournalList')) && /Glaucoma/.test(top), p.text('#pubJournalList').slice(0, 120));
      p.$('#pubTitle').value = 'An unrelated title'; p.$('#admin-publication .pub-steps [data-pub-step="journal"]').click(); await tick(20);
      check('with no recognisable terms the page says so instead of guessing', /none yet — build or write the manuscript first/.test(p.text('#pubJournalList')));
      p.$('#pubTitle').value = keepT; p.$('#pubManuscript').value = keepM; }
    check('journal requirements start unconfirmed, and the page says approval needs an administrator\'s confirmation',
      !p.$('#pubReqConfirm').checked && /approval is refused until an administrator confirms/.test(p.text('#pubReqConfirmed')) && /never fills them in/.test(p.text('[data-pub-panel="journal"]')));
    p.$('#pubWordLimit').value = '3000';
    p.$('#pubGuidelineUrl').value = 'https://journals.example.org/jog/authors';
    p.$('#pubReqConfirm').checked = true;
    await p.click(p.$('#pubSave')); await tick(60);
    const pi = p.calls('production_publications', 'insert').map(c => c.ops.find(o => o[0] === 'insert')[1])[0];
    check('package saved with content columns only (no status or approval fields)', pi && pi.project_id === 'pj1' && !['status', 'approved_at', 'approved_by', 'validation', 'submitted_at'].some(k => k in pi) && pi.requirements.word_limit === 3000, JSON.stringify(pi && Object.keys(pi)));
    check('the administrator\'s confirmation of the requirements is saved with the date and the author-instructions address',
      pi.requirements.confirmed === true && /^\d{4}-\d{2}-\d{2}$/.test(pi.requirements.confirmed_on) && pi.requirements.instructions_url === 'https://journals.example.org/jog/authors' && /Confirmed by an administrator on/.test(p.text('#pubReqConfirmed')));
    check('saved package reopened as Draft', /Draft/.test(p.text('#pubStatusChip')) && p.$('#pubPackage').value !== 'new');
    p.$('#admin-publication .pub-steps [data-pub-step="refs"]').click(); await tick(20);
    check('citation check: DOI in the manuscript is a verified project reference', /Every DOI and PMID in the package is a verified reference/.test(p.text('#pubRefResult')));
    p.$('#pubManuscript').value += '\nAlso see doi:10.9999/fake.1';
    await p.click(p.$('#pubRefCheck'));
    check('citation check flags a DOI that is not verified', /1 identifier\(s\) are not verified/.test(p.text('#pubRefResult')) && /not in project references/.test(p.text('#pubRefResult')));
    p.$('#admin-publication .pub-steps [data-pub-step="format"]').click(); await tick(20);
    check('formatting checks report placeholders and the word limit', /placeholder\(s\)/.test(p.text('#pubFormatResult')) && /limit 3000/.test(p.text('#pubFormatResult')));
    p.$('#admin-publication .pub-steps [data-pub-step="submission"]').click(); await tick(20);
    await p.click(p.$('#pubLetterDraft'));
    check('cover letter drafted with journal and title, and [data needed] for author facts', /Glaucoma/.test(p.$('#pubLetter').value) && /“Glaucoma outcomes after trabeculectomy”/.test(p.$('#pubLetter').value) && /\[data needed: ethics committee/.test(p.$('#pubLetter').value));
    p.$('#admin-publication .pub-steps [data-pub-step="approval"]').click(); await tick(20);
    await p.click(p.$('#pubApprovalActions [data-pub-status="ready_for_approval"]')); await tick(60);
    const pk = () => p.db().production_publications[0];
    check('sent for approval (saved first)', pk().status === 'ready_for_approval');
    await p.click(p.$('#pubApprovalActions [data-pub-status="approved"]'));
    check('approval blocked until the submission checklist is complete', /submission checklist/.test(p.text('#pubStatus')) && pk().status === 'ready_for_approval');
    check('approval summary says when the database does not yet check stages, reference list, checklist and requirements (before 006)',
      /migration 006 not applied/.test(p.text('#pubApprovalInfo')));
    p.$$('[data-pub-check]').forEach(c => { c.checked = true; });
    p.$('[data-pub-check]').dispatchEvent(new p.w.Event('change', { bubbles: true }));
    check('the approval summary follows the checklist as it is ticked', /12 of 12 done \(saved: /.test(p.text('#pubApprovalInfo')) || /12 of 12 done/.test(p.text('#pubApprovalInfo')));
    p.$('#pubAttest').checked = true; p.$('#pubApprovalNotes').value = 'Read everything';
    const updBefore = p.calls('production_publications', 'update').length;
    await p.click(p.$('#pubApprovalActions [data-pub-status="approved"]')); await tick(60);
    const cl = p.calls('production_publications', 'update').slice(updBefore).map(c => c.ops.find(o => o[0] === 'update')[1]);
    check('the ticked checklist is saved before the server is asked to approve (the server checks the saved one)',
      cl.length === 1 && Object.keys(cl[0]).join() === 'checklist' && Object.values(cl[0].checklist).every(Boolean) && Object.keys(cl[0].checklist).length === 12, JSON.stringify(cl));
    check('server refuses approval while placeholders / unverified DOIs remain', /Resolve placeholders/.test(p.text('#pubStatus')) && pk().status === 'ready_for_approval', p.text('#pubStatus'));
    p.$('#pubManuscript').value = 'Glaucoma outcomes\n\nAbstract\nPurpose: x\nMethods: y\nResults: z\nConclusions: w\n\nIntroduction\nText.\n\nResults\nMean IOP fell (doi:10.1016/j.ophtha.2020.01.001) [1].\n\nReferences\n1. Smith J. Trabeculectomy outcomes. Ophthalmology. 2020.';
    p.$('#pubLetter').value = 'Dear Editor, please consider our manuscript.';
    await p.click(p.$('#pubSave')); await tick(60);
    check('editing returns the package to draft (approval needed again)', pk().status === 'draft' && /needs approval again/.test(p.text('#pubStatus')));
    await p.click(p.$('#pubApprovalActions [data-pub-status="ready_for_approval"]')); await tick(60);
    p.$$('[data-pub-check]').forEach(c => { c.checked = true; });
    p.$('#pubAttest').checked = true; p.$('#pubApprovalNotes').value = 'Read the whole package and checked the reference';
    p.w.__confirm = false;
    await p.click(p.$('#pubApprovalActions [data-pub-status="approved"]')); await tick(40);
    check('approval cancelled at confirm → nothing changed', pk().status === 'ready_for_approval');
    p.w.__confirm = true;
    await p.click(p.$('#pubApprovalActions [data-pub-status="approved"]')); await tick(60);
    const ap = p.w.__calls.filter(c => c.rpc === 'prod_pub_set_status').pop();
    check('approval goes through prod_pub_set_status with attestation and notes', pk().status === 'approved' && ap.args.p_attest === true && /checked the reference/.test(ap.args.p_notes));
    check('after approval the only forward action is recording a human submission', p.$$('#pubApprovalActions [data-pub-status]').map(b => b.dataset.pubStatus).join(',') === 'submitted,draft' && !p.w.__calls.some(c => c.fn && c.fn !== 'thesis-ai-draft'));
    p.$('#pubApprovalNotes').value = '';
    await p.click(p.$('#pubApprovalActions [data-pub-status="submitted"]'));
    check('recording a submission needs the manuscript ID / where it was submitted', /Record where/.test(p.text('#pubStatus')) && pk().status === 'approved');
    p.$('#pubApprovalNotes').value = 'Submitted by Dr A on the journal portal, ID JG-123';
    await p.click(p.$('#pubApprovalActions [data-pub-status="submitted"]')); await tick(60);
    check('submitted package is frozen (fields disabled, no save)', pk().status === 'submitted' && p.$('#pubManuscript').disabled && p.$('#pubSave').disabled && /frozen/.test(p.text('#pubApprovalInfo')));
    p.$('#pubPackage').value = 'new'; p.$('#pubPackage').dispatchEvent(new p.w.Event('change', { bubbles: true })); await tick(40);
    check('switching package clears the previous package\'s build, citation and formatting results',
      !p.text('#pubRefResult').trim() && !p.text('#pubFormatResult').trim() && !p.text('#pubBuildInfo').trim() && !p.$('#pubReqConfirm').checked);
    check('no errors in Knowledge Base / Publication Studio flows', !p.errors.length, p.errors.join(' | '));

    // the browser and migration 006 must agree on which stages and checklist items an article type needs
    { const sql = require('fs').readFileSync(require('path').join(__dirname, '../../supabase/migrations/20261216_006_publication_approval_rules.sql'), 'utf8');
      const map = p.w.eval('PUB_MAP'), keys = p.w.eval('PUB_CHECKLIST').map(c => c[0]);
      const fn = sql.slice(sql.indexOf('function public.prod_pub_required_stages'), sql.indexOf('function public.prod_pub_checklist_keys'));
      const sqlSets = {}; for (const m2 of fn.matchAll(/when '(\w+)'\s+then array\[([^\]]*)\]/g)) sqlSets[m2[1]] = m2[2].match(/'(\w+)'/g).map(x => x.slice(1, -1)).sort().join();
      const dflt = (fn.match(/else array\[([^\]]*)\]/) || [])[1];
      const ok = Object.entries(map).every(([t, secs]) => (sqlSets[t] || dflt.match(/'(\w+)'/g).map(x => x.slice(1, -1)).sort().join()) === [...new Set(secs.flatMap(x => x[1]))].sort().join());
      const sqlKeys = (sql.slice(sql.indexOf('function public.prod_pub_checklist_keys')).match(/array\[([^\]]*)\]/) || [])[1].match(/'(\w+)'/g).map(x => x.slice(1, -1));
      check('stages each article type is built from (PUB_MAP) match prod_pub_required_stages in migration 006', ok && Object.keys(sqlSets).length >= 5, JSON.stringify(sqlSets));
      check('submission checklist keys match prod_pub_checklist_keys in migration 006', sqlKeys.slice().sort().join() === keys.slice().sort().join(), sqlKeys.join());
      const html = p.w.pubRulesHtml({ rules_checked_at: '2026-12-13', unapproved_stages: ['results'], reference_list: true, reference_entries: 2, unmatched_references: ['2. Unknown B. Some trial.'], requirements_confirmed: false });
      check('after 006 the approval summary shows the server findings in plain words (stages, unmatched references, requirements)',
        /thesis stages not approved — Results/.test(html) && /1 of 2 reference\(s\) do not match a verified project reference — 2\. Unknown B/.test(html) && /journal requirements not confirmed/.test(html) && !/migration 006 not applied/.test(html), html);
      check('server findings are escaped', !/<img/.test(p.w.pubRulesHtml({ rules_checked_at: 'x', unapproved_stages: [], reference_list: true, reference_entries: 1, unmatched_references: ['<img src=x onerror=alert(1)>'], requirements_confirmed: true }))); }

    const m = await load('admin', '', { missing: ['production_publications'] });
    m.enter();
    await m.clickNav('admin-publication');
    check('without migration 005: clear notice; nothing can be saved', /migration 005/.test(m.text('#pubNotice')) && !m.errors.length);
  }

  console.log('\n[Rejected requests never enter production; mobile sidebar close; Thesis tab promo]');
  {
    const p = await load('admin');
    p.enter();
    p.db().thesis_requests.find(r => r.id === 'r2').status = 'rejected';
    await p.clickNav('admin-production');
    p.$('#sidebar nav a[data-prod-tab="projects"]').click(); await tick(60);
    const opts = p.$$('#prodStartRequest option').map(o => o.value).filter(Boolean);
    check('rejected request is not offered for production', !opts.includes('r2'));
    p.$('#prodStartRequest').insertAdjacentHTML('beforeend', '<option value="r2">forged</option>');
    p.$('#prodStartRequest').value = 'r2';
    await p.submit(p.$('#prodStartForm'));
    check('forged selection of a rejected request refused without calling the server', !p.w.__calls.some(c => c.rpc === 'prod_create_project') && /Rejected requests never can/.test(p.text('#prodNotice')));
    await p.click(p.$('#menuToggle'));
    check('menu opens', p.$('#sidebar').classList.contains('open'));
    await p.click(p.$('#sidebarClose'));
    check('sidebar has a visible Close control that closes it', !p.$('#sidebar').classList.contains('open') && /Close/.test(p.text('#sidebarClose')));
    await p.clickNav('admin-thesis');
    p.$('#atRequest').value = 'r2'; p.$('#atRequest').dispatchEvent(new p.w.Event('change', { bubbles: true })); await tick(80);
    check('Student Messages states that a rejected request cannot enter production', /cannot enter Thesis Production/.test(p.text('#atSummary')));

    const s2 = await load('student');
    s2.enter();
    check('student home no longer carries the Thesis & research support promo', !s2.$('#home .home-services') && !!s2.$('#home .welcome-card') && !!s2.$('#home .tiles'));
    check('the promo is in the Thesis tab', /Thesis & research support/.test(s2.text('#submit .thesis-support')));
    check('student thesis document upload is enabled with an allowlisted private-storage file picker', s2.$('#requestForm [name="attachment"]')?.disabled === false && /20 MB/.test(s2.text('#attachmentHint')));
    check('thesis intake explicitly warns students not to submit patient-identifiable records', /patient-identifiable records/.test(s2.text('#attachmentHint')));
    check('student upload is wired to the private thesis-intake bucket', SRC.includes("client.storage.from('thesis-intake').upload"));
    check('student upload metadata is linked to the authenticated request', SRC.includes("client.from('thesis_request_details').upsert"));
    check('admin document access uses a short-lived signed URL', SRC.includes("createSignedUrl(objectPath, 60)") && SRC.includes("requireAdmin()"));
  }

  console.log('\n[Form handlers survive inputs that shadow form properties]');
  {
    // A control named "id" replaces form.id in real browsers (jsdom does not emulate this), so a
    // handler that compares e.target.id never matches. The real-browser suite covers the KB form too.
    const forms = [...SRC.matchAll(/<form[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].filter(m => /name="id"/.test(m[2])).map(m => m[1]);
    const bad = forms.filter(id => new RegExp(`\\.id\\s*===\\s*'${id}'`).test(SRC));
    check('no submit handler identifies a form with a control named "id" by its id property', forms.length > 0 && !bad.length, 'forms ' + forms.join(',') + ' bad ' + bad.join(','));
  }

  console.log('\n[Supabase library integrity]');
  {
    check('supabase-js pinned to an exact version', /supabase-js@\d+\.\d+\.\d+\/dist\/umd\/supabase\.js/.test(CDN));
    check('supabase-js loaded with Subresource Integrity', /integrity="sha384-[A-Za-z0-9+/=]{64}"/.test(CDN) && /crossorigin="anonymous"/.test(CDN));
  }

  console.log(`\nRESULT phase2: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
