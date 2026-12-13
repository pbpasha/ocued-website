// OcuEd Thesis AI Generator: administrator workspace (frontend foundation, Phase 1 Step 3).
//
// Loaded by index.html after its main script, and uses that script's shared helpers
// (client, currentUser, isOcuEdAdmin, esc, byId, setStatus, errText, fmtDateTime, trunc,
// fetchAdminCore, adminData, studentOf, requestLabel, ACCEPTED_STATUSES, PROD_STAGE_TITLE).
//
// Every rule is enforced in the database by migration 005 (supabase/migrations/20261215_005_thesis_ai_foundation.sql):
// the tai_* tables are readable only by OcuEd administrators and are never written directly. Every change goes
// through one of its SECURITY DEFINER functions, which check is_ocued_admin() and validate on the server:
//   templates  tai_create_template, tai_update_template, tai_activate_template, tai_retire_template
//   theses     tai_create_thesis, tai_update_thesis
//   structure  tai_add_chapter, tai_add_section, tai_update_chapter, tai_update_section, tai_move_item, tai_set_item_archived
//   versions   tai_save_section_version, tai_import_stage_version  (the ONLY ways to create a section version)
//   review     tai_submit_section, tai_review_version
//   check      tai_structure_problem (pure validator)
// The checks in this file only keep the interface tidy; the server is the authority.
//
// Not in this step (by decision): AI generation, document upload or extraction, DOCX, literature APIs,
// statistics. No university rules are built in: templates come only from official documents.
(function () {
  'use strict';

  const CATEGORIES = [
    ['guidelines', 'Official dissertation guidelines', 'The university’s current rules for the MS/DNB dissertation.'],
    ['synopsis', 'Synopsis formats', 'Required synopsis or protocol format and submission forms.'],
    ['formatting', 'Formatting manuals', 'Page layout, fonts, margins, binding and front-matter order.'],
    ['department', 'Departmental instructions', 'Instructions from the department of ophthalmology.'],
    ['samples', 'Sample approved theses', 'Previously accepted theses, for reference only.'],
    ['referencing', 'Referencing requirements', 'Citation style and reference-list rules.']
  ];
  const THESIS_STATUS = { active: 'Active', on_hold: 'On hold', completed: 'Completed', archived: 'Archived' };
  const SECTION_STATUS = { not_started: 'Not started', drafting: 'Drafting', in_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved' };
  const TEMPLATE_STATUS = { draft: 'Draft', active: 'Active', retired: 'Retired' };
  const SETUP_005 = 'The Thesis AI Generator database (migration 005) is not set up yet. An administrator needs to apply deploy/thesis_ai/05_deploy.sql (see deploy/thesis_ai/).';
  const FORMAT_EXAMPLE = '[\n  {\n    "key": "chapter_key",\n    "title": "Chapter title",\n    "required": true,\n    "sections": [\n      { "key": "section_key", "title": "Section title", "required": true, "word_target": 500 }\n    ]\n  }\n]';

  const S = {
    token: 0, busy: false, loading: 0, ready: false, error: null,
    templates: [], theses: [], projects: [],
    thesisId: null, chapters: [], sections: [], stages: [],
    sectionId: null, versions: [], reviews: [],
    uniCode: null, form: null   // template form: null | { mode: 'new' | 'edit' | 'version', id?, code, name, structure, settings, source_note }
  };

  // ---------- small helpers ----------
  const root = () => byId('admin-thesis-ai');
  const tab = () => (root() && root().dataset.taiTab) || 'theses';
  const isAdmin = () => !!(currentUser && isOcuEdAdmin);
  const notice = (type, text) => setStatus(byId('taiNotice'), type, text);
  const thesis = () => S.theses.find(t => t.id === S.thesisId) || null;
  const readOnly = t => !t || t.status !== 'active';
  const chip = (map, status) => `<span class="st st-${esc(status)}">${esc(map[status] || status)}</span>`;
  const dis = on => on ? ' disabled' : '';
  const section = id => S.sections.find(s => s.id === id) || null;
  const chapterOf = s => S.chapters.find(c => c.id === (s && s.chapter_id)) || null;
  const latest = () => S.versions[0] || null;
  function snapshotLabel(t) {
    const s = t && t.template_snapshot || {};
    return s.code ? `${s.code} v${s.version}${s.name ? ' — ' + s.name : ''}` : 'Template snapshot';
  }
  function studentFor(t) {
    const p = S.projects.find(x => x.id === t.production_project_id);
    const r = p && adminData.requests.find(x => x.id === p.request_id);
    return r ? (studentOf(r).full_name || 'Student') : 'Student';
  }
  function taiError(error) {
    if (isMissingTable(error)) return SETUP_005;
    return errText(error);
  }
  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  async function rows(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }
  // Runs one change at a time, only for an administrator, and reports the server's answer.
  async function act(fn, okText) {
    if (!isAdmin()) { notice('error', 'Administrator access required.'); return false; }
    if (S.busy) return false;
    S.busy = true;
    notice(null);
    try {
      await fn();
      if (okText) notice('success', okText);
      return true;
    } catch (error) {
      console.error('Thesis AI error:', error);
      notice('error', taiError(error));
      return false;
    } finally { S.busy = false; }
  }

  // ---------- loading ----------
  // Counts loads in progress, so busy() is true until the page has redrawn.
  function tracked(fn) {
    return async (...a) => { S.loading++; try { return await fn(...a); } finally { S.loading--; } };
  }
  const load = tracked(async function load() {
    if (!isAdmin()) return;
    const token = ++S.token;
    notice(null);
    try {
      await fetchAdminCore();
      const [tp, th, pj] = await Promise.all([
        rows(client.from('tai_templates').select('id,code,version,name,status,structure,settings,source_note,created_at,activated_at,retired_at').order('code', { ascending: true }).order('version', { ascending: false })),
        rows(client.from('tai_theses').select('id,production_project_id,template_id,template_snapshot,working_title,status,created_at,updated_at').order('created_at', { ascending: false })),
        rows(client.from('production_projects').select('id,request_id,title,status'))
      ]);
      if (token !== S.token) return;
      S.templates = tp; S.theses = th; S.projects = pj; S.ready = true; S.error = null;
    } catch (error) {
      if (token !== S.token) return;
      console.error('Thesis AI load error:', error);
      S.ready = false; S.error = taiError(error);
      notice('error', S.error);
      render();
      return;
    }
    if (S.thesisId && !thesis()) { S.thesisId = null; S.sectionId = null; }
    if (S.uniCode && !S.templates.some(t => t.code === S.uniCode)) S.uniCode = null;
    if (S.thesisId) await loadThesis(token); else { S.chapters = []; S.sections = []; S.stages = []; S.versions = []; S.reviews = []; }
    if (token === S.token) render();
  });

  async function loadThesis(token = S.token) {
    const t = thesis();
    if (!t) return;
    const ch = await rows(client.from('tai_chapters').select('id,thesis_id,position,key,title,guidance,required,origin,source_stage_key,archived').eq('thesis_id', t.id).order('position', { ascending: true }));
    const ids = ch.map(c => c.id);
    const [sc, st] = await Promise.all([
      ids.length ? rows(client.from('tai_sections').select('id,chapter_id,position,key,title,guidance,required,origin,word_target,archived,status,approved_version_id,approved_at').in('chapter_id', ids).order('position', { ascending: true })) : Promise.resolve([]),
      rows(client.from('production_stages').select('id,project_id,stage_key,status,approved_version_id').eq('project_id', t.production_project_id))
    ]);
    if (token !== S.token) return;
    S.chapters = ch; S.sections = sc; S.stages = st;
    if (S.sectionId && !section(S.sectionId)) S.sectionId = null;
    if (S.sectionId) await loadSection(token); else { S.versions = []; S.reviews = []; }
  }

  async function loadSection(token = S.token) {
    const id = S.sectionId;
    const [vs, rv] = await Promise.all([
      rows(client.from('tai_section_versions').select('id,section_id,version_no,source,content,source_stage_version_id,validation,created_at').eq('section_id', id).order('version_no', { ascending: false })),
      rows(client.from('tai_reviews').select('id,section_id,version_id,decision,notes,attested,created_at').eq('section_id', id).order('created_at', { ascending: false }))
    ]);
    if (token !== S.token || id !== S.sectionId) return;
    S.versions = vs; S.reviews = rv;
  }

  const selectThesis = tracked(async function selectThesis(id) {
    S.thesisId = S.theses.some(t => t.id === id) ? id : null;
    S.sectionId = null; S.versions = []; S.reviews = [];
    const token = ++S.token;
    try { await loadThesis(token); } catch (error) { notice('error', taiError(error)); }
    if (token === S.token) render();
  });
  const selectSection = tracked(async function selectSection(id) {
    S.sectionId = section(id) ? id : null;
    const token = ++S.token;
    try { if (S.sectionId) await loadSection(token); else { S.versions = []; S.reviews = []; } } catch (error) { notice('error', taiError(error)); }
    if (token === S.token) render();
  });
  async function reloadThesis() {
    const token = ++S.token;
    const th = await rows(client.from('tai_theses').select('id,production_project_id,template_id,template_snapshot,working_title,status,created_at,updated_at').order('created_at', { ascending: false }));
    if (token !== S.token) return;
    S.theses = th;
    await loadThesis(token);
  }

  // ---------- rendering ----------
  function render() {
    if (!root()) return;
    renderBar();
    const t = tab();
    if (!S.ready) {
      const msg = `<div class="empty">${esc(S.error || 'Loading…')}</div>`;
      for (const id of ['taiTheses', 'taiStructure', 'taiEditor', 'taiReview', 'taiLibrary', 'taiTemplates']) byId(id).innerHTML = msg;
      return;
    }
    if (t === 'theses') renderTheses();
    if (t === 'structure') renderStructure();
    if (t === 'editor') renderEditor();
    if (t === 'review') renderReview();
    if (t === 'library') renderLibrary();
    if (t === 'templates') renderTemplates();
  }

  // The selected thesis, shown above Structure, Section Editor and Review & Approval.
  function renderBar() {
    const bar = byId('taiThesisBar');
    if (!bar) return;
    if (!S.ready || !['structure', 'editor', 'review'].includes(tab())) { bar.innerHTML = ''; return; }
    const t = thesis();
    const opts = S.theses.map(x => `<option value="${esc(x.id)}"${x.id === S.thesisId ? ' selected' : ''}>${esc(trunc(x.working_title, 80))} (${esc(THESIS_STATUS[x.status] || x.status)})</option>`).join('');
    bar.innerHTML = `<div class="panel" style="margin-bottom:12px">
      <div class="field"><label for="taiThesisPick">Thesis</label>
        <select id="taiThesisPick" data-tai-change="thesis"><option value="">Choose a thesis</option>${opts}</select></div>
      ${t ? `<p class="muted" style="margin-top:8px">${chip(THESIS_STATUS, t.status)} Template: <strong>${esc(snapshotLabel(t))}</strong> — frozen when the thesis was created.</p>` : ''}
      ${t && readOnly(t) ? `<div class="tai-ro" data-tai-readonly>This thesis is ${esc((THESIS_STATUS[t.status] || t.status).toLowerCase())} and read-only. Set it back to active on the Theses tab to make changes.</div>` : ''}
    </div>`;
  }

  function noThesis(el) {
    el.innerHTML = `<div class="empty">${S.theses.length ? 'Choose a thesis above, or open one from the Theses tab.' : 'No theses yet. Create one on the Theses tab.'}</div>`;
  }

  function renderTheses() {
    const el = byId('taiTheses');
    const active = S.templates.filter(t => t.status === 'active');
    const others = S.templates.filter(t => t.status !== 'active');
    const used = new Set(S.theses.map(t => t.production_project_id));
    const reqWithThesis = new Set(S.projects.filter(p => used.has(p.id)).map(p => p.request_id));
    const eligible = adminData.requests.filter(r => ACCEPTED_STATUSES.includes(r.status) && !reqWithThesis.has(r.id));
    const tplOpts = active.map(t => `<option value="${esc(t.id)}">${esc(t.code)} v${t.version} — ${esc(t.name)}</option>`).join('')
      + (others.length ? `<optgroup label="Not available: only an active template can be used">${others.map(t => `<option value="${esc(t.id)}" disabled>${esc(t.code)} v${t.version} — ${esc(TEMPLATE_STATUS[t.status])}</option>`).join('')}</optgroup>` : '');
    const create = `<div class="panel">
      <h3 class="subhead">New thesis</h3>
      <p class="muted">A thesis is created for an accepted thesis request, from an active university template. It keeps a frozen copy of that template version for good, even when the template is later retired or replaced. Creating it also starts (or reuses) the Thesis Production project for the request.</p>
      ${active.length ? '' : '<div class="empty" data-tai-empty="no-active-template">No active university template yet. A template must be checked against the university’s official documents and activated on the Templates tab before a thesis can be created.</div>'}
      <form data-tai-form="create-thesis" class="form-grid" novalidate style="margin-top:10px">
        <div class="field"><label for="taiNewRequest">Thesis request (accepted)</label><select id="taiNewRequest" name="request" required><option value="">${eligible.length ? 'Select an accepted request' : 'No accepted request without a thesis'}</option>${eligible.map(r => `<option value="${esc(r.id)}">${esc(requestLabel(r))}</option>`).join('')}</select></div>
        <div class="field"><label for="taiNewTemplate">University template version</label><select id="taiNewTemplate" name="template" required><option value="">Select an active template</option>${tplOpts}</select></div>
        <div class="field full"><label for="taiNewTitle">Working title (optional)</label><input id="taiNewTitle" name="title" maxlength="300" placeholder="Defaults to the request’s thesis topic"></div>
        <div class="field full"><button class="btn" type="submit"${dis(!active.length || !eligible.length)}>Create thesis</button></div>
      </form>
    </div>`;
    const list = S.theses.length ? S.theses.map(t => {
      const ro = readOnly(t);
      return `<div class="item tai-item${t.id === S.thesisId ? ' active' : ''}" data-tai-thesis="${esc(t.id)}">
        <div><strong>${esc(t.working_title)}</strong> ${chip(THESIS_STATUS, t.status)}
          <div class="muted">${esc(studentFor(t))} · Template ${esc(snapshotLabel(t))} · created ${esc(fmtDateTime(t.created_at))}</div></div>
        <div class="tai-actions">
          <button class="btn small" type="button" data-tai-act="open-thesis" data-id="${esc(t.id)}">Open structure</button>
        </div>
        <details style="margin-top:8px"><summary>Title and status</summary>
          <form data-tai-form="update-thesis" data-id="${esc(t.id)}" class="form-grid" novalidate style="margin-top:8px">
            <div class="field"><label>Working title</label><input name="title" maxlength="300" value="${esc(t.working_title)}"></div>
            <div class="field"><label>Status</label><select name="status">${Object.keys(THESIS_STATUS).map(s => `<option value="${s}"${s === t.status ? ' selected' : ''}>${esc(THESIS_STATUS[s])}</option>`).join('')}</select></div>
            <p class="hint field full">On hold, completed and archived theses are read-only. Completed needs every active section approved. ${ro ? 'The title can change only together with setting the thesis back to active.' : ''}</p>
            <div class="field full"><button class="btn small" type="submit">Save</button></div>
          </form>
        </details>
      </div>`;
    }).join('') : '<div class="empty" data-tai-empty="no-theses">No theses yet.</div>';
    el.innerHTML = create + `<div class="panel section"><h3 class="subhead">Theses</h3>${list}</div>`;
  }

  function renderStructure() {
    const el = byId('taiStructure');
    const t = thesis();
    if (!t) return noThesis(el);
    const ro = readOnly(t);
    const stageOpts = sel => '<option value="">None</option>' + [...PROD_STAGE_TITLE].map(([k, v]) => `<option value="${esc(k)}"${k === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const tags = x => `${x.required ? '<span class="tag">Required by template</span> ' : ''}<span class="tag">${x.origin === 'template' ? 'Template' : 'Custom'}</span>${x.archived ? ' <span class="tag">Archived</span>' : ''}`;
    const itemActions = (kind, x) => `<div class="tai-actions">
        <button class="btn small ghost" type="button" data-tai-act="move" data-kind="${kind}" data-id="${esc(x.id)}" data-dir="up"${dis(ro)} aria-label="Move up">↑</button>
        <button class="btn small ghost" type="button" data-tai-act="move" data-kind="${kind}" data-id="${esc(x.id)}" data-dir="down"${dis(ro)} aria-label="Move down">↓</button>
        ${x.required ? '' : `<button class="btn small ghost" type="button" data-tai-act="archive" data-kind="${kind}" data-id="${esc(x.id)}" data-archived="${x.archived ? 'false' : 'true'}"${dis(ro)}>${x.archived ? 'Restore' : 'Archive'}</button>`}
        ${kind === 'section' ? `<button class="btn small" type="button" data-tai-act="edit-section" data-id="${esc(x.id)}">Open in editor</button>` : ''}
      </div>`;
    const editForm = (kind, x) => `<details><summary>Edit</summary>
        <form data-tai-form="update-${kind}" data-id="${esc(x.id)}" class="form-grid" novalidate style="margin-top:8px">
          <div class="field"><label>Title</label><input name="title" maxlength="300" value="${esc(x.title)}"${dis(ro || x.required)}>${x.required ? '<span class="hint">A required university heading keeps its template title.</span>' : ''}</div>
          ${kind === 'section' ? `<div class="field"><label>Word target</label><input name="word_target" type="number" min="0" max="100000" step="1" value="${x.word_target ?? ''}"${dis(ro)}><span class="hint">0 or empty clears it.</span></div>` : ''}
          <div class="field full"><label>Guidance</label><textarea name="guidance" maxlength="5000"${dis(ro)}>${esc(x.guidance || '')}</textarea></div>
          <div class="field full"><button class="btn small" type="submit"${dis(ro)}>Save</button></div>
        </form></details>`;
    const chapters = S.chapters.map(c => {
      const secs = S.sections.filter(s => s.chapter_id === c.id);
      return `<div class="tai-item${c.archived ? ' archived' : ''}" data-tai-chapter="${esc(c.id)}">
        <strong>${c.position}. ${esc(c.title)}</strong> ${tags(c)}
        ${c.source_stage_key ? `<div class="muted">Linked Thesis Production stage: ${esc(PROD_STAGE_TITLE.get(c.source_stage_key) || c.source_stage_key)}</div>` : ''}
        ${c.guidance ? `<div class="muted">${esc(c.guidance)}</div>` : ''}
        ${itemActions('chapter', c)}${editForm('chapter', c)}
        <div class="tai-sections">
          ${secs.map(s => `<div class="tai-item${s.archived ? ' archived' : ''}" data-tai-section="${esc(s.id)}">
            ${c.position}.${s.position} ${esc(s.title)} ${chip(SECTION_STATUS, s.status)} ${tags(s)}
            ${s.word_target ? `<div class="muted">Word target: ${s.word_target}</div>` : ''}
            ${itemActions('section', s)}${editForm('section', s)}</div>`).join('') || '<div class="empty">No sections.</div>'}
          <details><summary>Add a section</summary>
            <form data-tai-form="add-section" data-id="${esc(c.id)}" class="form-grid" novalidate style="margin-top:8px">
              <div class="field"><label>Key</label><input name="key" required maxlength="60" pattern="[a-z][a-z0-9_]*" placeholder="e.g. limitations"${dis(ro || c.archived)}></div>
              <div class="field"><label>Title</label><input name="title" required maxlength="300"${dis(ro || c.archived)}></div>
              <div class="field"><label>Word target</label><input name="word_target" type="number" min="1" max="100000" step="1"${dis(ro || c.archived)}></div>
              <div class="field full"><label>Guidance</label><textarea name="guidance" maxlength="5000"${dis(ro || c.archived)}></textarea></div>
              <div class="field full"><button class="btn small" type="submit"${dis(ro || c.archived)}>Add section</button></div>
            </form></details>
        </div>
      </div>`;
    }).join('');
    el.innerHTML = `<div class="panel">
      <h3 class="subhead">Structure</h3>
      <p class="muted">Chapters and sections from the template are marked Template; required ones cannot be archived or renamed. Nothing is ever deleted: archive instead.</p>
      ${chapters || '<div class="empty">No chapters.</div>'}
      <details style="margin-top:10px"><summary>Add a chapter</summary>
        <form data-tai-form="add-chapter" class="form-grid" novalidate style="margin-top:8px">
          <div class="field"><label>Key</label><input name="key" required maxlength="60" pattern="[a-z][a-z0-9_]*" placeholder="e.g. appendix_extra"${dis(ro)}><span class="hint">Starts with a letter; a-z, 0-9 and _ only.</span></div>
          <div class="field"><label>Title</label><input name="title" required maxlength="300"${dis(ro)}></div>
          <div class="field"><label>Linked Thesis Production stage (optional)</label><select name="stage"${dis(ro)}>${stageOpts('')}</select></div>
          <div class="field full"><label>Guidance</label><textarea name="guidance" maxlength="5000"${dis(ro)}></textarea></div>
          <div class="field full"><button class="btn small" type="submit"${dis(ro)}>Add chapter</button></div>
        </form></details>
    </div>`;
  }

  function versionList() {
    const s = section(S.sectionId);
    if (!S.versions.length) return '<div class="empty">No versions yet.</div>';
    return S.versions.map(v => {
      const val = v.validation || {};
      const approved = s && s.approved_version_id === v.id;
      return `<details class="tai-item" data-tai-version="${esc(v.id)}"><summary>Version ${v.version_no}${approved ? ' — <strong>approved</strong>' : ''} · ${v.source === 'stage_import' ? 'imported from Thesis Production' : 'manual'} · ${esc(fmtDateTime(v.created_at))} · ${Number(val.words) || 0} words${Number(val.placeholders) ? ` · ${Number(val.placeholders)} placeholder(s)` : ''}</summary>
        <div class="tai-content">${esc(v.content)}</div></details>`;
    }).join('');
  }

  function renderEditor() {
    const el = byId('taiEditor');
    const t = thesis();
    if (!t) return noThesis(el);
    const ro = readOnly(t);
    const groups = S.chapters.map(c => `<optgroup label="${esc(c.position + '. ' + c.title)}">${S.sections.filter(s => s.chapter_id === c.id).map(s => `<option value="${esc(s.id)}"${s.id === S.sectionId ? ' selected' : ''}>${c.position}.${s.position} ${esc(s.title)}${s.archived || c.archived ? ' (archived)' : ''} — ${esc(SECTION_STATUS[s.status] || s.status)}</option>`).join('')}</optgroup>`).join('');
    const pick = `<div class="field"><label for="taiSectionPick">Section</label><select id="taiSectionPick" data-tai-change="section"><option value="">Choose a section</option>${groups}</select></div>`;
    const s = section(S.sectionId);
    if (!s) { el.innerHTML = `<div class="panel">${pick}<div class="empty" style="margin-top:10px">Choose a section to write or edit it.</div></div>`; return; }
    const c = chapterOf(s);
    const archived = s.archived || (c && c.archived);
    const locked = ro || archived;
    const v = latest();
    const val = (v && v.validation) || {};
    const stage = c && c.source_stage_key ? S.stages.find(x => x.stage_key === c.source_stage_key) : null;
    const canImport = stage && stage.status === 'approved' && stage.approved_version_id;
    el.innerHTML = `<div class="panel">${pick}
      <h3 class="subhead" style="margin-top:12px">${esc(s.title)} ${chip(SECTION_STATUS, s.status)}</h3>
      ${s.guidance ? `<p class="muted">${esc(s.guidance)}</p>` : ''}
      <p class="muted">${s.word_target ? `Word target: ${s.word_target}. ` : ''}${v ? `Latest: version ${v.version_no}, ${Number(val.words) || 0} words${Number(val.placeholders) ? `, <strong>${Number(val.placeholders)} placeholder(s) to resolve before approval</strong>` : ''}.` : 'No versions yet.'}</p>
      ${archived ? '<div class="tai-ro">This section is archived. Restore it on the Structure tab before adding versions.</div>' : ''}
      ${s.status === 'approved' ? '<p class="muted">The approved version is stored unchanged. Saving a new version reopens the section for drafting and clears the approval; the approved version stays in the history.</p>' : ''}
      <form data-tai-form="save-version" data-id="${esc(s.id)}" novalidate>
        <div class="field"><label for="taiContent">Content (Markdown)</label><textarea id="taiContent" name="content" maxlength="200000" style="min-height:260px"${dis(locked)}>${esc(v ? v.content : '')}</textarea>
          <span class="hint">Every save creates a new numbered, immutable version on the server. Earlier versions are never changed.</span></div>
        <div class="tai-actions" style="margin-top:8px">
          <button class="btn" type="submit"${dis(locked)}>Save as new version</button>
          <button class="btn ghost" type="button" data-tai-act="submit-section" data-id="${esc(s.id)}"${dis(locked || s.status !== 'drafting')}>Send for review</button>
          ${canImport ? `<button class="btn ghost" type="button" data-tai-act="import-stage" data-id="${esc(s.id)}" data-version="${esc(stage.approved_version_id)}"${dis(locked)}>Import approved stage: ${esc(PROD_STAGE_TITLE.get(stage.stage_key) || stage.stage_key)}</button>` : ''}
        </div>
        ${s.status === 'drafting' || locked ? '' : `<p class="hint">${s.status === 'in_review' ? 'This section is waiting for review.' : 'Save a new version, then send it for review.'}</p>`}
      </form>
    </div>
    <div class="panel section"><h3 class="subhead">Version history</h3>${versionList()}</div>`;
  }

  function renderReview() {
    const el = byId('taiReview');
    const t = thesis();
    if (!t) return noThesis(el);
    const ro = readOnly(t);
    const waiting = S.sections.filter(s => s.status === 'in_review');
    const queue = waiting.length ? waiting.map(s => {
      const c = chapterOf(s);
      return `<div class="tai-item"><strong>${c ? c.position + '.' : ''}${s.position} ${esc(s.title)}</strong> ${chip(SECTION_STATUS, s.status)}
        <div class="tai-actions"><button class="btn small" type="button" data-tai-act="review-section" data-id="${esc(s.id)}">Review</button></div></div>`;
    }).join('') : '<div class="empty" data-tai-empty="no-review">No sections are waiting for review.</div>';
    const s = section(S.sectionId);
    let detail = '';
    if (s) {
      const v = latest();
      const val = (v && v.validation) || {};
      const blocking = !v || val.has_blocking !== false;
      const history = S.reviews.length ? S.reviews.map(r => {
        const rv = S.versions.find(x => x.id === r.version_id);
        return `<div class="tai-item">${chip(SECTION_STATUS, r.decision)} on version ${rv ? rv.version_no : '?'} · ${esc(fmtDateTime(r.created_at))}${r.attested ? ' · human review attested' : ''}${r.notes ? `<div class="muted">${esc(r.notes)}</div>` : ''}</div>`;
      }).join('') : '<div class="empty">No review decisions yet.</div>';
      const approvedV = s.approved_version_id && S.versions.find(x => x.id === s.approved_version_id);
      detail = `<div class="panel section">
        <h3 class="subhead">${esc(s.title)} ${chip(SECTION_STATUS, s.status)}</h3>
        ${approvedV ? `<p class="muted">Approved version ${approvedV.version_no} is immutable. A new version would reopen the section for drafting.</p>` : ''}
        ${s.status === 'in_review' && v ? `<p class="muted">Reviewing the latest version, ${v.version_no} (${v.source === 'stage_import' ? 'imported from Thesis Production: notes are required to approve' : 'manual'}), ${Number(val.words) || 0} words.</p>
          <div class="tai-content">${esc(v.content)}</div>
          ${blocking ? `<div class="tai-ro">${Number(val.placeholders) ? `${Number(val.placeholders)} placeholder(s) must be resolved before approval.` : 'This version has blocking validation issues.'} You can still request changes.</div>` : ''}
          <form data-tai-form="review" data-id="${esc(v.id)}" class="form-grid" novalidate style="margin-top:10px">
            <div class="field"><label>Decision</label><select name="decision"${dis(ro)}><option value="changes_requested">Request changes</option><option value="approved"${dis(blocking)}>Approve</option></select></div>
            <div class="field full"><label>Notes</label><textarea name="notes" maxlength="5000" placeholder="What you checked, or the changes needed"${dis(ro)}></textarea></div>
            <label class="field full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="attest" style="width:auto"${dis(ro)}> I confirm a qualified person has reviewed this version in full (required to approve).</label>
            <div class="field full"><button class="btn" type="submit"${dis(ro)}>Record decision</button></div>
          </form>` : `<p class="muted">${s.status === 'in_review' ? 'Loading the version…' : 'This section is not waiting for review. Decisions are recorded only after it is sent for review from the Section Editor.'}</p>`}
        <h4 style="margin:14px 0 4px">Review history</h4>${history}
      </div>`;
    }
    el.innerHTML = `<div class="panel"><h3 class="subhead">Waiting for review</h3>
      <p class="muted">Send for Review → Admin Review → Approve or Request Changes. Only the latest version can be reviewed; approval needs attestation and no placeholders. Decisions are permanent.</p>${queue}</div>${detail}`;
  }

  // University list: in this release a university is the code of its template line (e.g. a code per
  // university). The document library itself needs its own storage (a later migration); see docs.
  function universities() {
    const map = new Map();
    for (const t of S.templates) {
      if (!map.has(t.code)) map.set(t.code, { code: t.code, name: t.name, versions: [] });
      map.get(t.code).versions.push(t);
    }
    return [...map.values()];
  }
  const usage = id => S.theses.filter(t => t.template_id === id).length;

  function renderLibrary() {
    const el = byId('taiLibrary');
    const unis = universities();
    if (S.uniCode && !unis.some(u => u.code === S.uniCode)) S.uniCode = null;
    const u = unis.find(x => x.code === S.uniCode) || null;
    const list = unis.length ? unis.map(x => {
      const act = x.versions.find(v => v.status === 'active');
      return `<button type="button" class="tai-uni${x.code === S.uniCode ? ' active' : ''}" data-tai-act="pick-university" data-code="${esc(x.code)}">
        <strong>${esc(x.code)}</strong><div class="muted">${esc(x.name)}</div>
        <div class="muted">${x.versions.length} template version(s) · ${act ? `active v${act.version}` : 'no active template'}</div></button>`;
    }).join('') : '<div class="empty" data-tai-empty="no-universities">No universities yet. A university appears here when its first template draft is created on the Templates tab, from its official documents.</div>';
    const cats = CATEGORIES.map(([key, title, about]) => `<div class="tai-cat" data-tai-category="${key}"><h4>${esc(title)}</h4><p class="muted">${esc(about)}</p>
      <div class="empty" style="margin-top:8px;padding:10px">No documents yet.</div></div>`).join('');
    const versions = u ? u.versions.map(v => `<div class="tai-item">v${v.version} ${chip(TEMPLATE_STATUS, v.status)} ${esc(v.name)}
        <div class="muted">Used by ${usage(v.id)} thesis/theses · created ${esc(fmtDateTime(v.created_at))}${v.activated_at ? ' · activated ' + esc(fmtDateTime(v.activated_at)) : ''}${v.retired_at ? ' · retired ' + esc(fmtDateTime(v.retired_at)) : ''}</div>
        <div class="muted">Sources: ${v.source_note ? esc(v.source_note) : '<em>none recorded</em>'}</div></div>`).join('') : '';
    el.innerHTML = `<div class="notice" data-tai-library-notice><strong>Official documents first.</strong> A university template can be verified and activated only after the university’s official documents have been supplied and checked: dissertation guidelines, synopsis format, formatting manual, departmental instructions and referencing requirements. No university rules are built in, and none are guessed. Document upload and extraction are not available yet.</div>
      <div class="tai-grid">
        <div class="panel"><h3 class="subhead">Universities</h3>${list}</div>
        <div class="panel">
          ${u ? `<h3 class="subhead">${esc(u.code)} — ${esc(u.name)}</h3>` : '<h3 class="subhead">Resource library</h3><p class="muted">Shared by every thesis project. Choose a university to see its resources and template versions.</p>'}
          <div class="tai-cats">${cats}</div>
          ${u ? `<h4 style="margin:16px 0 4px">Template versions</h4>${versions}` : ''}
          <h4 style="margin:16px 0 4px">How a university template becomes usable</h4>
          <ol class="tai-steps">
            <li>Supply the official documents for the university (categories above).</li>
            <li>Create a draft template from them on the Templates tab, recording each source document, its edition and the pages each rule comes from in the source note.</li>
            <li>An administrator verifies the draft against the documents and activates it. Activation freezes it and retires the previous version.</li>
            <li>Any number of theses can use the active version. Each thesis keeps the frozen snapshot it was created from, even after the template is retired or replaced.</li>
          </ol>
        </div>
      </div>`;
  }

  function renderTemplates() {
    const el = byId('taiTemplates');
    const unis = universities();
    const f = S.form;
    const groups = unis.length ? unis.map(u => `<div class="tai-item"><strong>${esc(u.code)}</strong>
      ${u.versions.map(v => `<div class="tai-item" data-tai-template="${esc(v.id)}">v${v.version} ${chip(TEMPLATE_STATUS, v.status)} ${esc(v.name)}
        <div class="muted">${(v.structure || []).length} chapter(s) · used by ${usage(v.id)} thesis/theses · sources: ${v.source_note ? esc(trunc(v.source_note, 160)) : '<em>none recorded</em>'}</div>
        <div class="tai-actions">
          ${v.status === 'draft' ? `<button class="btn small ghost" type="button" data-tai-act="edit-template" data-id="${esc(v.id)}">Edit draft</button>
            <button class="btn small" type="button" data-tai-act="activate-template" data-id="${esc(v.id)}">Verify and activate</button>` : ''}
          ${v.status === 'active' ? `<button class="btn small ghost" type="button" data-tai-act="retire-template" data-id="${esc(v.id)}">Retire</button>` : ''}
          <button class="btn small ghost" type="button" data-tai-act="version-template" data-id="${esc(v.id)}">New version from this</button>
        </div></div>`).join('')}</div>`).join('')
      : '<div class="empty" data-tai-empty="no-templates">No templates yet. Official documents must be supplied before a university template can be drafted, verified and activated. No RGUHS or other university rules are pre-loaded.</div>';
    const form = f ? `<div class="panel section" id="taiTemplateFormPanel">
      <h3 class="subhead">${f.mode === 'edit' ? `Edit draft ${esc(f.code)}` : f.mode === 'version' ? `New version of ${esc(f.code)}` : 'New university template'}</h3>
      <p class="muted">Saved as a draft. Drafts can be edited; activation freezes a version for good.</p>
      <form data-tai-form="template" novalidate class="form-grid">
        <div class="field"><label for="taiTplCode">Code</label><input id="taiTplCode" name="code" maxlength="30" value="${esc(f.code || '')}" placeholder="e.g. RGUHS"${f.mode === 'new' ? '' : ' readonly'}><span class="hint">2 to 30 capital letters, digits or _. The server assigns the version number.</span></div>
        <div class="field"><label for="taiTplName">Name</label><input id="taiTplName" name="name" maxlength="200" value="${esc(f.name || '')}" placeholder="University and degree"></div>
        <div class="field full"><label for="taiTplStructure">Structure (JSON: chapters with sections)</label><textarea id="taiTplStructure" name="structure" class="tai-code" placeholder="${esc(FORMAT_EXAMPLE)}">${esc(f.structure || '')}</textarea>
          <span class="hint">Format only (the placeholder is not a university rule). Fields: key, title, required, guidance, source_stage_key; sections: key, title, required, guidance, word_target.</span></div>
        <div class="field full"><label for="taiTplSettings">Settings (JSON object)</label><textarea id="taiTplSettings" name="settings" class="tai-code" style="min-height:80px">${esc(f.settings || '{}')}</textarea></div>
        <div class="field full"><label for="taiTplSource">Source documents (traceability)</label><textarea id="taiTplSource" name="source_note" maxlength="2000" placeholder="Official document, edition or date, and the pages each rule comes from">${esc(f.source_note || '')}</textarea>
          <span class="hint">Required before activation in this interface.</span></div>
        <div class="field full tai-actions">
          <button class="btn ghost" type="button" data-tai-act="check-structure">Check structure</button>
          <button class="btn" type="submit">Save draft</button>
          <button class="btn ghost" type="button" data-tai-act="cancel-template">Cancel</button>
        </div>
        <div id="taiTplCheck" class="status-msg field full" role="status"></div>
      </form></div>` : '';
    el.innerHTML = `<div class="panel"><div class="panel-head"><h3 class="subhead">University templates</h3>
        <button class="btn small" type="button" data-tai-act="new-template">New template</button></div>
      <p class="muted">Versioned. Only one version of a code is active at a time; active and retired versions cannot be changed. Theses keep the version they were created from.</p>
      ${groups}</div>${form}`;
  }

  // ---------- reading forms ----------
  function parseJson(text, what) {
    try { return { value: JSON.parse(text) }; } catch (e) { return { error: `${what} is not valid JSON: ${e.message}` }; }
  }
  function templateFromForm(form) {
    const st = parseJson(form.elements.structure.value, 'The structure');
    if (st.error) return st;
    const se = parseJson(form.elements.settings.value.trim() || '{}', 'The settings');
    if (se.error) return se;
    if (!se.value || typeof se.value !== 'object' || Array.isArray(se.value)) return { error: 'The settings must be a JSON object.' };
    return { value: { code: form.elements.code.value.trim().toUpperCase(), name: form.elements.name.value.trim(), structure: st.value, settings: se.value, source_note: textOrNull(form.elements.source_note.value) } };
  }
  const intOrNull = v => { const t = String(v ?? '').trim(); return t === '' ? null : Number(t); };
  const pretty = v => JSON.stringify(v, null, 2);

  // ---------- actions ----------
  const ACTIONS = {
    'open-thesis': async b => { await selectThesis(b.dataset.id); setTab('structure'); },
    'edit-section': async b => { await selectSection(b.dataset.id); setTab('editor'); },
    'review-section': async b => { await selectSection(b.dataset.id); },
    'pick-university': async b => { S.uniCode = b.dataset.code; renderLibrary(); },
    'move': b => act(async () => { await rpc('tai_move_item', { p_kind: b.dataset.kind, p_id: b.dataset.id, p_direction: b.dataset.dir }); await reloadThesis(); render(); }),
    'archive': b => {
      const archive = b.dataset.archived === 'true';
      if (archive && !confirm('Archive this item? It is kept (never deleted) and can be restored.')) return;
      return act(async () => { await rpc('tai_set_item_archived', { p_kind: b.dataset.kind, p_id: b.dataset.id, p_archived: archive }); await reloadThesis(); render(); }, archive ? 'Archived.' : 'Restored.');
    },
    'submit-section': b => act(async () => { await rpc('tai_submit_section', { p_section_id: b.dataset.id }); await reloadThesis(); render(); }, 'Sent for review.'),
    'import-stage': b => {
      if (!confirm('Import the approved Thesis Production stage text as a new version of this section? It needs review notes before approval.')) return;
      return act(async () => { await rpc('tai_import_stage_version', { p_section_id: b.dataset.id, p_stage_version_id: b.dataset.version }); await reloadThesis(); render(); }, 'Imported as a new version.');
    },
    'new-template': () => { S.form = { mode: 'new', code: '', name: '', structure: '', settings: '{}', source_note: '' }; renderTemplates(); focusForm(); },
    'cancel-template': () => { S.form = null; renderTemplates(); },
    'edit-template': b => { const t = S.templates.find(x => x.id === b.dataset.id); if (!t) return; S.form = { mode: 'edit', id: t.id, code: t.code, name: t.name, structure: pretty(t.structure), settings: pretty(t.settings || {}), source_note: t.source_note || '' }; renderTemplates(); focusForm(); },
    'version-template': b => { const t = S.templates.find(x => x.id === b.dataset.id); if (!t) return; S.form = { mode: 'version', code: t.code, name: t.name, structure: pretty(t.structure), settings: pretty(t.settings || {}), source_note: t.source_note || '' }; renderTemplates(); focusForm(); },
    'check-structure': () => act(async () => {
      const form = document.querySelector('#taiTemplates form[data-tai-form="template"]');
      const st = parseJson(form.elements.structure.value, 'The structure');
      const out = byId('taiTplCheck');
      if (st.error) { setStatus(out, 'error', st.error); return; }
      const problem = await rpc('tai_structure_problem', { p_structure: st.value });
      setStatus(out, problem ? 'error' : 'success', problem ? 'Structure problem: ' + problem : 'The structure is valid.');
    }),
    'activate-template': b => {
      const t = S.templates.find(x => x.id === b.dataset.id);
      if (!t) return;
      if (!t.source_note) { notice('error', 'Record the official source documents (edition and pages) in the draft’s source note before verifying and activating it.'); return; }
      const current = S.templates.find(x => x.code === t.code && x.status === 'active');
      if (!confirm(`Activate ${t.code} v${t.version}?\n\nConfirm that you have verified it against the official documents in its source note:\n${trunc(t.source_note, 400)}\n\nActivation freezes this version${current ? ` and retires v${current.version}` : ''}. Existing theses keep the template snapshot they were created from.`)) return;
      return act(async () => { await rpc('tai_activate_template', { p_template_id: t.id }); await load(); }, `${t.code} v${t.version} is active.`);
    },
    'retire-template': b => {
      const t = S.templates.find(x => x.id === b.dataset.id);
      if (!t || !confirm(`Retire ${t.code} v${t.version}? New theses cannot use it; existing theses keep their snapshot.`)) return;
      return act(async () => { await rpc('tai_retire_template', { p_template_id: t.id }); await load(); }, `${t.code} v${t.version} is retired.`);
    }
  };
  function focusForm() { const el = byId('taiTplCode'); if (el) { try { el.focus({ preventScroll: true }); } catch (_) { /* old browsers */ } scrollToEl(el); } }

  const FORMS = {
    'create-thesis': form => {
      const request = form.elements.request.value, template = form.elements.template.value;
      if (!request || !template) { notice('error', 'Select an accepted thesis request and an active template version.'); return; }
      return act(async () => {
        const id = await rpc('tai_create_thesis', { p_request_id: request, p_template_id: template, p_working_title: textOrNull(form.elements.title.value) });
        S.thesisId = id; S.sectionId = null;
        await load();
      }, 'Thesis created from the template snapshot.');
    },
    'update-thesis': form => {
      const t = S.theses.find(x => x.id === form.dataset.id);
      if (!t) return;
      const title = form.elements.title.value.trim(), status = form.elements.status.value;
      const args = { p_thesis_id: t.id, p_working_title: title !== t.working_title ? title : null, p_status: status !== t.status ? status : null };
      if (args.p_working_title === null && args.p_status === null) { notice('info', 'Nothing to change.'); return; }
      return act(async () => { await rpc('tai_update_thesis', args); await load(); }, 'Thesis updated.');
    },
    'add-chapter': form => act(async () => {
      await rpc('tai_add_chapter', { p_thesis_id: S.thesisId, p_key: form.elements.key.value.trim(), p_title: form.elements.title.value, p_guidance: textOrNull(form.elements.guidance.value), p_source_stage_key: form.elements.stage.value || null });
      await reloadThesis(); render();
    }, 'Chapter added.'),
    'add-section': form => act(async () => {
      await rpc('tai_add_section', { p_chapter_id: form.dataset.id, p_key: form.elements.key.value.trim(), p_title: form.elements.title.value, p_guidance: textOrNull(form.elements.guidance.value), p_word_target: intOrNull(form.elements.word_target.value) });
      await reloadThesis(); render();
    }, 'Section added.'),
    'update-chapter': form => {
      const c = S.chapters.find(x => x.id === form.dataset.id);
      if (!c) return;
      return act(async () => {
        await rpc('tai_update_chapter', { p_chapter_id: c.id, p_title: c.required ? null : form.elements.title.value, p_guidance: form.elements.guidance.value });
        await reloadThesis(); render();
      }, 'Chapter saved.');
    },
    'update-section': form => {
      const s = section(form.dataset.id);
      if (!s) return;
      const wt = intOrNull(form.elements.word_target.value);
      return act(async () => {
        await rpc('tai_update_section', { p_section_id: s.id, p_title: s.required ? null : form.elements.title.value, p_guidance: form.elements.guidance.value, p_word_target: wt === null ? (s.word_target ? 0 : null) : wt });
        await reloadThesis(); render();
      }, 'Section saved.');
    },
    'save-version': form => {
      const s = section(form.dataset.id);
      if (!s) return;
      const content = form.elements.content.value;
      if (!content.trim()) { notice('error', 'Write some content first.'); return; }
      const v = latest();
      if (v && v.content === content) { notice('info', 'No changes since version ' + v.version_no + '.'); return; }
      if (s.status === 'approved' && !confirm('This section is approved. A new version reopens it for drafting and clears the approval (the approved version stays unchanged in the history). Continue?')) return;
      if (s.status === 'in_review' && !confirm('This section is waiting for review. A new version takes it back to drafting. Continue?')) return;
      return act(async () => { await rpc('tai_save_section_version', { p_section_id: s.id, p_content: content }); await reloadThesis(); render(); }, 'Saved as a new version.');
    },
    'review': form => {
      const decision = form.elements.decision.value, notes = textOrNull(form.elements.notes.value), attest = form.elements.attest.checked;
      if (decision === 'approved' && !attest) { notice('error', 'Approval requires confirming that a qualified person reviewed this version.'); return; }
      if (decision === 'changes_requested' && !notes) { notice('error', 'Describe the changes needed.'); return; }
      return act(async () => { await rpc('tai_review_version', { p_version_id: form.dataset.id, p_decision: decision, p_notes: notes, p_attest: attest }); await reloadThesis(); render(); },
        decision === 'approved' ? 'Section approved.' : 'Changes requested.');
    },
    'template': form => {
      const r = templateFromForm(form);
      if (r.error) { setStatus(byId('taiTplCheck'), 'error', r.error); return; }
      const f = S.form, t = r.value;
      return act(async () => {
        if (f.mode === 'edit') await rpc('tai_update_template', { p_template_id: f.id, p_name: t.name, p_structure: t.structure, p_settings: t.settings, p_source_note: t.source_note });
        else await rpc('tai_create_template', { p_code: t.code, p_name: t.name, p_structure: t.structure, p_settings: t.settings, p_source_note: t.source_note });
        S.form = null;
        await load();
      }, 'Template draft saved.');
    }
  };

  function wire() {
    const r = root();
    if (!r || r.dataset.taiWired) return;
    r.dataset.taiWired = '1';
    r.addEventListener('click', e => {
      const b = e.target.closest('[data-tai-act]');
      if (!b || !r.contains(b) || b.disabled) return;
      const fn = ACTIONS[b.dataset.taiAct];
      if (!fn || !isAdmin()) return;
      e.preventDefault();
      Promise.resolve(fn(b)).catch(err => { console.error('Thesis AI error:', err); notice('error', taiError(err)); });
    });
    r.addEventListener('submit', e => {
      const form = e.target.closest('form[data-tai-form]');
      if (!form) return;
      e.preventDefault();
      const fn = FORMS[form.dataset.taiForm];
      if (!fn || !isAdmin()) return;
      Promise.resolve(fn(form)).catch(err => { console.error('Thesis AI error:', err); notice('error', taiError(err)); });
    });
    r.addEventListener('change', e => {
      const el = e.target.closest('[data-tai-change]');
      if (!el || !isAdmin()) return;
      if (el.dataset.taiChange === 'thesis') selectThesis(el.value || null);
      if (el.dataset.taiChange === 'section') selectSection(el.value || null);
    });
  }

  // Switch to one of this page's tabs the way its tab bar does.
  function setTab(name) {
    const link = document.querySelector(`#admin-thesis-ai .tabbar a[data-tai-tab="${name}"]`);
    if (link) link.click(); else render();
  }

  function reset() {
    S.token++;
    Object.assign(S, { busy: false, ready: false, error: null, templates: [], theses: [], projects: [], thesisId: null, chapters: [], sections: [], stages: [], sectionId: null, versions: [], reviews: [], uniCode: null, form: null });
    const n = byId('taiNotice'); if (n) setStatus(n, null);
    const bar = byId('taiThesisBar'); if (bar) bar.innerHTML = '';
    for (const id of ['taiTheses', 'taiStructure', 'taiEditor', 'taiReview', 'taiLibrary', 'taiTemplates']) { const el = byId(id); if (el) el.innerHTML = ''; }
  }

  wire();
  window.ThesisAI = {
    load,
    reset,
    tabShown: () => { if (isAdmin()) { notice(null); render(); } },
    busy: () => S.busy || S.loading > 0,
    // for tests and debugging only: a read-only copy of the state
    state: () => JSON.parse(JSON.stringify({ ...S, busy: undefined }))
  };
})();
