/* Fake supabase-js for visual checks only (no network, no database). Signed in as an administrator,
 * with a small sample Manual Thesis project. Served in place of the CDN script by manual_thesis_visual.py. */
(() => {
  // The checks of the full thesis screens run with all tools shown; thesis_easy.py checks the simple view.
  try { if (!window.__easyThesis && localStorage.getItem('ocued-thesis-all-tools') === null) localStorage.setItem('ocued-thesis-all-tools', '1'); } catch (e) { /* no storage */ }
  const uid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', email: 'admin@ocued.test' };
  const P = '00000000-0000-4000-8000-000000000901', R1 = '11111111-1111-4111-8111-111111111111', R2 = '22222222-2222-4222-8222-222222222222', IMG = '00000000-0000-4000-8000-000000000911';
  const now = new Date().toISOString();
  const db = window.__fakeDb = {
    profiles: [{ id: ADMIN.id, full_name: 'OcuEd Admin', email: ADMIN.email }],
    manual_thesis_projects: [{ id: P, title: 'Central corneal thickness in primary open angle glaucoma', student_name: 'Demo resident', university: 'Demo University', degree: 'MS Ophthalmology', study_design: 'Cross-sectional', status: 'in_progress', reference_profile: 'THESIS AC -1.docx', created_at: now, updated_at: now }],
    manual_thesis_documents: [{ id: IMG, project_id: P, document_type: 'figure', original_name: 'disc.png', storage_path: P + '/disc.png', mime_type: 'image/png', size_bytes: 1000, version_no: 1, caption: 'Optic disc photograph', source_description: 'Hospital OPD', rights_confirmed: true, consent_confirmed: false, created_at: now }],
    manual_thesis_chapters: [
      { id: 'c1', project_id: P, chapter_key: 'introduction', title: 'Introduction', sort_order: 0, version_no: 2, status: 'draft', archived_at: null, created_at: now,
        content_html: '<p>Glaucoma affects 3.5% of adults worldwide<sup data-manual-cite="' + R1 + '">1</sup>. The prevalence in India is high.</p><figure><img data-manual-asset-id="' + IMG + '" alt="Optic disc"><figcaption>Figure 1 — Optic disc photograph · Source: Hospital OPD</figcaption></figure><p>See Table 2 for details.</p>' },
      { id: 'c2', project_id: P, chapter_key: 'results', title: 'Results', sort_order: 10, version_no: 1, status: 'draft', archived_at: null, created_at: now,
        content_html: '<p>Of n = 118 eyes, p = 0.000 was observed.</p><table><caption>Table 1 — Age distribution</caption><thead><tr><th>Age</th><th>Eyes</th></tr></thead><tbody><tr><td>40–50</td><td>12</td></tr></tbody></table><figure data-manual-placeholder="1"><p>[Figure placeholder: OCT scan]</p><figcaption>Figure 2 — OCT scan</figcaption></figure>' },
      { id: 'c3', project_id: P, chapter_key: 'discussion', title: 'Discussion', sort_order: 20, version_no: 1, status: 'draft', archived_at: null, created_at: now,
        content_html: '<p>Our results agree with earlier reports<sup data-manual-cite="' + R2 + '">2</sup>.</p>' },
      { id: 'c4', project_id: P, chapter_key: 'old-notes', title: 'Old notes', sort_order: 30, version_no: 1, status: 'draft', archived_at: now, created_at: now, content_html: '<p>Archived</p>' }
    ],
    manual_thesis_chapter_versions: [{ id: 'v1', chapter_id: 'c1', version_no: 2, title: 'Introduction', change_note: 'Added figure', saved_at: now, content_html: '' }],
    manual_thesis_references: [
      { id: R1, project_id: P, title: 'Global prevalence of glaucoma', vancouver_text: 'Tham YC, Li X, Wong TY, et al. Global prevalence of glaucoma. Ophthalmology. 2014;121(11):2081-90. doi:10.1016/j.ophtha.2014.05.013', doi: '10.1016/j.ophtha.2014.05.013', verification_status: 'verified', verification_note: 'Matched Crossref record', created_at: now },
      { id: R2, project_id: P, title: 'Sample unverified reference', vancouver_text: 'Sample A. Sample unverified reference. J Test. 2020;1:1-5.', verification_status: 'unverified', created_at: now }
    ],
    manual_thesis_qc_reviews: [],
    production_research_tables: [{ id: 't1', project_id: 'pp1', title: 'Age distribution of eyes', status: 'approved', reviewed_at: now, columns_data: [{ label: 'Age' }, { label: 'Eyes' }], rows_data: [['40–50', '12'], ['51–60', '28']], footnotes: '', source_note: 'Master chart' }],
    production_statistics_runs: [{ id: 's1', project_id: 'pp1', title: 'IOP before and after treatment', run_type: 'paired_t', review_status: 'approved', reviewed_at: now, variables: ['iop_pre', 'iop_post'], results: { n: 40, p_value: 0.0004 } }]
  };
  const matches = (row, filters) => filters.every(([op, col, val]) =>
    op === 'eq' ? row[col] === val : op === 'in' ? val.includes(row[col]) : op === 'is' ? (row[col] ?? null) === val : true);
  function builder(table) {
    const st = { filters: [], op: 'select', payload: null, single: false, order: [] };
    const run = () => {
      const rows = db[table] || (db[table] = []);
      let data;
      if (st.op === 'insert') { const items = (Array.isArray(st.payload) ? st.payload : [st.payload]).map(r => ({ id: uid(), created_at: new Date().toISOString(), ...r })); rows.push(...items); data = items; }
      else if (st.op === 'update') { data = rows.filter(r => matches(r, st.filters)); data.forEach(r => Object.assign(r, st.payload)); }
      else if (st.op === 'delete') { data = rows.filter(r => matches(r, st.filters)); for (const r of data) rows.splice(rows.indexOf(r), 1); }
      else data = rows.filter(r => matches(r, st.filters));
      for (const [col, asc] of st.order.slice().reverse()) data = [...data].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
      if (st.limit) data = data.slice(0, st.limit);
      // Like a real database, results are copies: changing them in the page never changes stored rows.
      data = JSON.parse(JSON.stringify(data));
      return { data: st.single ? (data[0] ?? null) : data, error: null, count: data.length };
    };
    const b = {
      select() { return b; }, insert(p) { st.op = 'insert'; st.payload = p; return b; }, update(p) { st.op = 'update'; st.payload = p; return b; },
      upsert(p) { st.op = 'insert'; st.payload = p; return b; }, delete() { st.op = 'delete'; return b; },
      eq(c, v) { st.filters.push(['eq', c, v]); return b; }, in(c, v) { st.filters.push(['in', c, v]); return b; }, is(c, v) { st.filters.push(['is', c, v]); return b; },
      neq() { return b; }, gte() { return b; }, lte() { return b; }, gt() { return b; }, lt() { return b; }, not() { return b; }, or() { return b; }, ilike() { return b; }, match() { return b; }, filter() { return b; }, contains() { return b; },
      order(c, o) { st.order.push([c, !(o && o.ascending === false)]); return b; }, limit(n) { st.limit = n; return b; }, range() { return b; },
      single() { st.single = true; return b; }, maybeSingle() { st.single = true; return b; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); }
    };
    return b;
  }
  const session = { access_token: 'fake', user: { ...ADMIN, aud: 'authenticated', role: 'authenticated', user_metadata: { full_name: 'OcuEd Admin' } } };
  window.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange(cb) { setTimeout(() => cb('SIGNED_IN', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => ({ error: null }), signInWithPassword: async () => ({ data: { session }, error: null })
    },
    from: builder,
    rpc: async (name, args) => {
      if (name === 'ocued_admin_delete_request' || name === 'ocued_admin_restore_request') {
        const db = window.__fakeDb; const r = (db.thesis_requests || []).find(x => x.id === args.p_request_id);
        if (!r) return { data: null, error: { code: 'P0002', message: 'This request no longer exists' } };
        if (name === 'ocued_admin_restore_request') { r.admin_archived_at = null; return { data: null, error: null }; }
        const linked = (db.payments || []).some(x => x.request_id === r.id) || (db.production_projects || []).some(x => x.request_id === r.id);
        if (linked) { r.admin_archived_at = new Date().toISOString(); return { data: 'removed', error: null }; }
        db.thesis_requests = db.thesis_requests.filter(x => x !== r); db.thesis_messages = (db.thesis_messages || []).filter(x => x.request_id !== r.id);
        return { data: 'deleted', error: null };
      }
      if (name === 'ocued_quiz_archive_days') { const m = new Map(); for (const q of (window.__fakeDb.quiz_questions || []).filter(q => q.published && q.archived)) m.set(q.publish_date, (m.get(q.publish_date) || 0) + 1); return { data: [...m].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([quiz_date, questions]) => ({ quiz_date, questions })), error: null }; }
      if (name === 'ocued_archived_quiz') return { data: (window.__fakeDb.quiz_questions || []).filter(q => q.published && q.archived && q.publish_date === args.p_date).map(({ id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date }) => ({ id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date })), error: null };
      if (name === 'ocued_released_quiz') return { data: (window.__fakeDb.quiz_questions || []).filter(q => q.published && !q.archived).map(({ id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date }) => ({ id, question, option_a, option_b, option_c, option_d, subspecialty, publish_date })), error: null };
      if (name === 'ocued_check_quiz_answer' || name === 'ocued_my_quiz_attempts') {
        const db = window.__fakeDb; db.quiz_attempts = db.quiz_attempts || [];
        if (name === 'ocued_check_quiz_answer') {
          const q = (db.quiz_questions || []).find(x => x.id === args.p_question_id); if (!q) return { data: null, error: { code: 'P0002', message: 'This question is not available' } };
          let a = db.quiz_attempts.find(x => x.question_id === q.id);
          if (!a) { a = { question_id: q.id, answer: String(args.p_answer).toUpperCase(), correct: String(args.p_answer).toUpperCase() === q.correct_option, answered_at: new Date().toISOString() }; db.quiz_attempts.push(a); }
          return { data: [{ correct: a.correct, correct_option: q.correct_option, explanation: q.explanation }], error: null };
        }
        return { data: db.quiz_attempts.map(a => { const q = db.quiz_questions.find(x => x.id === a.question_id); return { ...a, correct_option: q.correct_option, explanation: q.explanation }; }), error: null };
      }
      if (name === 'is_ocued_admin') { if (window.__fakeAdminDelay) await new Promise(r => setTimeout(r, window.__fakeAdminDelay)); return { data: window.__fakeStudent ? false : true, error: null }; }
      if (name === 'manual_thesis_save_chapter') {
        // Mirrors migration 022: a new chapter starts at v0; every content save adds an immutable revision.
        const rows = db.manual_thesis_chapters; let ch = rows.find(r => r.id === args.p_chapter_id);
        if (!ch) { ch = { id: uid(), project_id: args.p_project_id, chapter_key: args.p_chapter_key, title: args.p_title, sort_order: args.p_sort_order, content_html: args.p_content_html, version_no: 0, status: 'draft', archived_at: null, created_at: new Date().toISOString() }; rows.push(ch); if (!String(args.p_content_html).trim()) return { data: ch.id, error: null }; }
        ch.version_no += 1; Object.assign(ch, { title: args.p_title, chapter_key: args.p_chapter_key, sort_order: args.p_sort_order, content_html: args.p_content_html, status: 'draft' });
        db.manual_thesis_chapter_versions.push({ id: uid(), chapter_id: ch.id, version_no: ch.version_no, title: args.p_title, content_html: args.p_content_html, change_note: args.p_change_note, saved_at: new Date().toISOString() });
        return { data: ch.id, error: null };
      }
      if (name === 'manual_thesis_reorder_chapter') {
        const list = db.manual_thesis_chapters.filter(r => r.project_id === args.p_project_id).sort((a, b) => a.sort_order - b.sort_order);
        const i = list.findIndex(r => r.id === args.p_chapter_id), j = i + (args.p_direction === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= list.length) return { data: false, error: null };
        [list[i], list[j]] = [list[j], list[i]]; list.forEach((r, k) => { r.sort_order = (k + 1) * 10; });
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
    storage: { from: () => ({ createSignedUrl: async (path) => { const u = (window.__fakeUploads || []).find(x => x.path === path); return { data: { signedUrl: u ? URL.createObjectURL(u.file) : PNG }, error: null }; }, upload: async (path, file) => { (window.__fakeUploads = window.__fakeUploads || []).push({ path, file }); return { data: {}, error: null }; }, remove: async (paths) => { (window.__fakeRemoved = window.__fakeRemoved || []).push(...paths); return { error: null }; }, download: async () => ({ data: null, error: null }) }) },
    functions: { invoke: async () => ({ data: { status: 'complete', groups: [{ records: [{ provider: 'crossref', metadata: { title: 'Central corneal thickness and glaucoma risk', authors: [{ family: 'Brandt', given: 'James D' }], journal: 'Am J Ophthalmol', year: '2004', volume: '138', issue: '5', pages: '717-22', doi: '10.1016/j.ajo.2004.07.036' } }], conflicts: {} }], protocol_note: 'A search result is not verification (ORIE-RVP-001).' }, error: null }) },
    channel() { const c = { on() { return c; }, subscribe() { return c; }, unsubscribe() {} }; return c; }, removeChannel() {}
  }) };
})();
