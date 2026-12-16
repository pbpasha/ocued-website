/* OcuEd Manual Thesis — FOT direct editing and revision comparison.
 * Admin-only. No AI and no paid service.
 * - "Edit thesis" turns the assembled FOT into one continuous, editable document: every saved chapter
 *   in order, with editable titles and bodies, a shared formatting toolbar, undo/redo, table and figure
 *   insertion, add / move / archive section.
 * - Saving writes each changed chapter through the existing manual_thesis_save_chapter RPC, so every
 *   change becomes a new immutable revision. Nothing is overwritten; older revisions stay restorable.
 * - A chapter changed elsewhere since FOT loaded it is not saved (conflict), so nobody's work is lost.
 * - Autosave saves pending changes after 60 seconds without typing.
 * - "Compare" in a chapter's revision history shows what changed between that revision and the current text.
 * Uses only existing OcuEd styles (panel, field, btn, item, status-msg, hint, muted, manual-thesis-toolbar,
 * manual-thesis-editable).
 */
(() => {
  'use strict';

  // ------------------------------------------------------------ pure helpers (tested in Node)
  const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Longest-common-subsequence diff of two token arrays. Returns [{op:'same'|'del'|'ins', value}].
  function diffTokens(a, b, limit = 4000000) {
    const n = a.length, m = b.length;
    if (n * m > limit) {
      // Too large to compare token by token: report as a single replacement rather than freezing the page.
      const out = [];
      if (n) out.push({ op: 'del', value: a });
      if (m) out.push({ op: 'ins', value: b });
      return out.map(x => ({ op: x.op, value: x.value }));
    }
    const w = m + 1;
    const t = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    const out = []; let i = 0, j = 0;
    const push = (op, v) => { const last = out[out.length - 1]; if (last && last.op === op) last.value.push(v); else out.push({ op, value: [v] }); };
    while (i < n && j < m) {
      if (a[i] === b[j]) { push('same', a[i]); i++; j++; }
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) { push('del', a[i]); i++; }
      else { push('ins', b[j]); j++; }
    }
    while (i < n) push('del', a[i++]);
    while (j < m) push('ins', b[j++]);
    return out;
  }

  const words = s => String(s || '').match(/\S+|\s+/g) || [];

  // Block-level text of a chapter's HTML (paragraphs, headings, list items, captions, table rows).
  function blocksFromHtml(html, doc) {
    const root = doc.createElement('div');
    root.innerHTML = String(html || '');
    const blocks = [];
    const visit = node => {
      for (const child of node.children) {
        const tag = child.tagName;
        if (tag === 'TABLE') {
          const cap = child.querySelector('caption');
          if (cap && cap.textContent.trim()) blocks.push('[Table] ' + cap.textContent.trim());
          child.querySelectorAll('tr').forEach(tr => {
            const cells = [...tr.children].map(c => c.textContent.replace(/\s+/g, ' ').trim());
            if (cells.some(Boolean)) blocks.push(cells.join(' | '));
          });
        } else if (tag === 'FIGURE') {
          const cap = child.querySelector('figcaption');
          blocks.push('[Figure] ' + (cap ? cap.textContent.replace(/\s+/g, ' ').trim() : ''));
        } else if (['UL', 'OL', 'BLOCKQUOTE', 'DIV', 'SECTION'].includes(tag)) {
          visit(child);
        } else {
          const text = child.textContent.replace(/\s+/g, ' ').trim();
          if (text) blocks.push(text);
        }
      }
      // Text written directly inside the root without a paragraph.
      [...node.childNodes].filter(c => c.nodeType === 3 && c.textContent.trim()).forEach(c => blocks.push(c.textContent.replace(/\s+/g, ' ').trim()));
    };
    visit(root);
    return blocks;
  }

  // Compare two chapter versions. Returns {rows:[{op, html}], added, removed, changed}.
  function compareHtml(oldHtml, newHtml, doc) {
    const a = blocksFromHtml(oldHtml, doc), b = blocksFromHtml(newHtml, doc);
    const parts = diffTokens(a, b);
    const rows = []; let added = 0, removed = 0, changed = 0;
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      if (p.op === 'same') { p.value.forEach(v => rows.push({ op: 'same', html: escapeHtml(v) })); continue; }
      const next = parts[k + 1];
      if (p.op === 'del' && next && next.op === 'ins') {
        // Pair removed and added blocks and show word-level changes inside each pair.
        const pairs = Math.min(p.value.length, next.value.length);
        for (let x = 0; x < pairs; x++) {
          changed++;
          const wd = diffTokens(words(p.value[x]), words(next.value[x]), 1000000);
          rows.push({ op: 'changed', html: wd.map(d => d.op === 'same' ? escapeHtml(d.value.join('')) : d.op === 'del' ? '<del>' + escapeHtml(d.value.join('')) + '</del>' : '<ins>' + escapeHtml(d.value.join('')) + '</ins>').join('') });
        }
        p.value.slice(pairs).forEach(v => { removed++; rows.push({ op: 'del', html: escapeHtml(v) }); });
        next.value.slice(pairs).forEach(v => { added++; rows.push({ op: 'ins', html: escapeHtml(v) }); });
        k++;
        continue;
      }
      p.value.forEach(v => { if (p.op === 'del') removed++; else added++; rows.push({ op: p.op, html: escapeHtml(v) }); });
    }
    return { rows, added, removed, changed };
  }

  const api = { diffTokens, blocksFromHtml, compareHtml, escapeHtml };
  if (typeof window !== 'undefined') window.OcuEdManualThesisFotEditor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined' || typeof client === 'undefined' || window.__OcuEdFotEditorTest) return;

  // ------------------------------------------------------------ browser workspace
  const $ = id => document.getElementById(id);
  const AUTOSAVE_MS = 60000;
  const state = { on: false, chapters: [], dirty: new Set(), assets: [], timer: null, saving: false, lastFocus: null };

  const panelSection = $('manualThesisFotPanel')?.querySelector('section.panel');
  const fotDoc = $('manualThesisFotDocument');
  if (!panelSection || !fotDoc) return;

  const say = (type, msg) => setStatus($('manualThesisFotEditStatus'), type, msg);
  const projectId = () => manualThesisState.projectId;

  // Controls (inserted next to the existing FOT actions; existing buttons are untouched).
  const actions = panelSection.querySelector('.panel-head .row-actions');
  const editBtn = document.createElement('button');
  editBtn.className = 'btn ghost'; editBtn.type = 'button'; editBtn.id = 'manualThesisFotEditToggle';
  editBtn.textContent = 'Edit thesis';
  actions.prepend(editBtn);

  const wrap = document.createElement('div');
  wrap.id = 'manualThesisFotEditor'; wrap.hidden = true;
  wrap.innerHTML =
    '<div class="panel-head"><div><h4>Edit the complete thesis</h4><p class="hint">Edit headings, paragraphs, tables and figures directly in the assembled thesis. Every save creates a new revision of each changed chapter; earlier revisions are kept and can be restored or compared.</p></div>' +
    '<div class="row-actions"><button class="btn" type="button" id="manualThesisFotSave" disabled>Save changes</button><button class="btn ghost" type="button" id="manualThesisFotDiscard">Discard changes</button><button class="btn ghost" type="button" id="manualThesisFotAddSection">Add section</button><button class="btn ghost" type="button" id="manualThesisFotDone">Finish editing</button></div></div>' +
    '<div class="form-grid"><div class="field"><label for="manualThesisFotNote">Revision note (optional)</label><input id="manualThesisFotNote" maxlength="400" placeholder="What changed? (saved with each changed chapter)"></div>' +
    '<div class="field"><label for="manualThesisFotAutosave">Automatic saving</label><select id="manualThesisFotAutosave"><option value="on">On — save 60 seconds after typing stops</option><option value="off">Off — save manually</option></select></div></div>' +
    '<div class="manual-thesis-toolbar" role="toolbar" aria-label="FOT formatting tools">' +
      '<button type="button" data-fot-cmd="undo" title="Undo">↶ Undo</button><button type="button" data-fot-cmd="redo" title="Redo">↷ Redo</button>' +
      '<button type="button" data-fot-cmd="bold" title="Bold"><strong>B</strong></button><button type="button" data-fot-cmd="italic" title="Italic"><em>I</em></button><button type="button" data-fot-cmd="underline" title="Underline"><u>U</u></button>' +
      '<button type="button" data-fot-cmd="formatBlock" data-fot-val="p" title="Paragraph">¶</button><button type="button" data-fot-cmd="formatBlock" data-fot-val="h2" title="Subheading">H2</button><button type="button" data-fot-cmd="formatBlock" data-fot-val="h3" title="Minor heading">H3</button>' +
      '<button type="button" data-fot-cmd="insertUnorderedList" title="Bulleted list">• List</button><button type="button" data-fot-cmd="insertOrderedList" title="Numbered list">1. List</button>' +
      '<button type="button" data-fot-cmd="justifyFull" title="Justify">Justify</button><button type="button" data-fot-cmd="justifyCenter" title="Centre">Centre</button>' +
      '<button type="button" data-fot-insert="table" title="Insert a table at the cursor">+ Table</button>' +
    '</div>' +
    '<div class="manual-thesis-insert-tools"><div class="field"><label for="manualThesisFotFigure">Insert project figure / clinical image</label><select id="manualThesisFotFigure"><option value="">Choose an approved project image…</option></select></div><button class="btn small" type="button" id="manualThesisFotInsertFigure">Insert figure at cursor</button></div>' +
    '<div id="manualThesisFotEditStatus" class="status-msg" role="status"></div>' +
    '<div id="manualThesisFotSections"></div>';
  fotDoc.before(wrap);

  // ---------------------------------------------------------- loading
  async function signAssets() {
    state.assets = [];
    const sel = $('manualThesisFotFigure');
    sel.innerHTML = '<option value="">Choose an approved project image…</option>';
    const { data, error } = await client.from('manual_thesis_documents')
      .select('id,original_name,document_type,storage_path,caption,source_description,source_url,rights_confirmed,consent_confirmed')
      .eq('project_id', projectId()).in('document_type', ['figure', 'clinical_image']).order('created_at', { ascending: false });
    if (error) return;
    for (const a of data || []) {
      if (!a.rights_confirmed || (a.document_type === 'clinical_image' && !a.consent_confirmed)) continue;
      const { data: s } = await client.storage.from(MANUAL_THESIS_BUCKET).createSignedUrl(a.storage_path, 3600);
      if (!s?.signedUrl) continue;
      a.signedUrl = s.signedUrl; state.assets.push(a);
      const o = document.createElement('option'); o.value = a.id; o.textContent = a.caption || a.original_name; sel.append(o);
    }
  }

  function hydrate(root) {
    root.querySelectorAll('img[data-manual-asset-id]').forEach(img => {
      const a = state.assets.find(x => x.id === img.dataset.manualAssetId);
      if (a) { img.src = a.signedUrl; img.alt = a.caption || a.original_name; }
      else { img.removeAttribute('src'); img.alt = 'Private image unavailable — permission/consent not confirmed or file missing'; }
    });
  }

  async function loadChapters() {
    const { data, error } = await client.from('manual_thesis_chapters')
      .select('id,chapter_key,title,sort_order,content_html,version_no,status,archived_at,created_at')
      .eq('project_id', projectId()).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
    if (error) throw error;
    state.chapters = (data || []).filter(c => !c.archived_at);
  }

  function render() {
    const host = $('manualThesisFotSections');
    host.innerHTML = '';
    if (!state.chapters.length) { host.innerHTML = '<div class="empty">No chapters yet. Use "Add section" to start.</div>'; return; }
    state.chapters.forEach((c, i) => {
      const sec = document.createElement('section');
      sec.className = 'panel';
      sec.dataset.chapterId = c.id;
      sec.style.marginTop = '14px';
      sec.innerHTML =
        '<div class="panel-head" style="flex-wrap:wrap;gap:10px"><div class="field" style="flex:1 1 320px;margin:0"><label for="fotTitle-' + c.id + '">Section ' + (i + 1) + ' title</label><input id="fotTitle-' + c.id + '" maxlength="250" data-fot-title value="' + escapeHtml(c.title) + '"></div>' +
        '<div class="row-actions"><span class="muted" data-fot-state>Saved · v' + (c.version_no || 0) + '</span>' +
        '<button class="btn small ghost" type="button" data-fot-move="up"' + (i === 0 ? ' disabled' : '') + ' title="Move section up">↑</button>' +
        '<button class="btn small ghost" type="button" data-fot-move="down"' + (i === state.chapters.length - 1 ? ' disabled' : '') + ' title="Move section down">↓</button>' +
        '<button class="btn small ghost" type="button" data-fot-archive title="Remove from the thesis (kept and restorable)">Archive</button></div></div>' +
        '<div class="manual-thesis-editable" contenteditable="true" role="textbox" aria-multiline="true" aria-label="' + escapeHtml(c.title) + ' content" data-fot-body style="max-height:none;min-height:140px;font-family:\'Times New Roman\',Times,serif;text-align:justify" data-placeholder="Write this section here."></div>';
      const body = sec.querySelector('[data-fot-body]');
      body.innerHTML = manualThesisSanitizeHtml(c.content_html);
      hydrate(body);
      host.append(sec);
      // "+ Image" on every subheading and placeholder of this section (manual-thesis-subsection-images.js).
      window.OcuEdSubsectionImages?.attach?.(body, {
        getAssets: () => state.assets,
        onChange: () => { manualThesisRenumberElements(body); hydrate(body); markDirty(c.id); },
        notify: (type, msg) => say(type, msg),
        openGallery: () => { if (typeof manualThesisTab === 'function') manualThesisTab('images'); }
      });
    });
    refreshState();
  }

  function refreshState() {
    document.querySelectorAll('#manualThesisFotSections section[data-chapter-id]').forEach(sec => {
      const c = state.chapters.find(x => x.id === sec.dataset.chapterId);
      const label = sec.querySelector('[data-fot-state]');
      if (state.dirty.has(sec.dataset.chapterId)) { label.textContent = 'Unsaved changes'; label.style.color = 'var(--warning,#b7791f)'; }
      else { label.textContent = 'Saved · v' + (c?.version_no || 0); label.style.color = ''; }
    });
    $('manualThesisFotSave').disabled = !state.dirty.size || state.saving;
  }

  function markDirty(id) {
    state.dirty.add(id);
    refreshState();
    say('warning', state.dirty.size + ' section(s) with unsaved changes.');
    clearTimeout(state.timer);
    if ($('manualThesisFotAutosave').value === 'on') state.timer = setTimeout(() => save(true), AUTOSAVE_MS);
  }

  async function open() {
    if (!requireAdmin()) return;
    if (!projectId()) return manualThesisFotStatus('error', 'Open a manual thesis project first.');
    if (manualThesisEditorState.dirty) return manualThesisFotStatus('error', 'Save or discard the unsaved chapter in the chapter editor first.');
    say(null, 'Loading the saved thesis for editing…');
    wrap.hidden = false; fotDoc.hidden = true; $('manualThesisFotChecks').hidden = true;
    state.on = true; state.dirty.clear(); editBtn.textContent = 'Editing…'; editBtn.disabled = true;
    try { await signAssets(); await loadChapters(); }
    catch (e) { return say('error', 'Could not load chapters. ' + friendlyError(e)); }
    render();
    say('success', 'Edit any section below. Changes are saved as new revisions; nothing is overwritten.');
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function close(force) {
    if (state.dirty.size && !force && !confirm('Discard unsaved changes in ' + state.dirty.size + ' section(s)?')) return false;
    clearTimeout(state.timer);
    state.on = false; state.dirty.clear();
    wrap.hidden = true; $('manualThesisFotChecks').hidden = false;
    editBtn.textContent = 'Edit thesis'; editBtn.disabled = false;
    if (typeof manualThesisLoadChapters === 'function') { try { await manualThesisLoadChapters(); } catch (_) {} }
    await manualThesisAssembleFot();
    return true;
  }

  // ---------------------------------------------------------- saving
  async function save(auto) {
    if (state.saving || !state.dirty.size) return;
    if (!requireAdmin()) return;
    state.saving = true; refreshState(); clearTimeout(state.timer);
    say(null, (auto ? 'Saving automatically' : 'Saving') + ' ' + state.dirty.size + ' section(s)…');
    const ids = [...state.dirty];
    const { data: live, error: liveError } = await client.from('manual_thesis_chapters').select('id,version_no').in('id', ids);
    if (liveError) { state.saving = false; refreshState(); return say('error', 'Could not check for conflicts. ' + friendlyError(liveError)); }
    const note = ($('manualThesisFotNote').value || '').trim();
    const saved = [], conflicts = [], failed = [];
    for (const id of ids) {
      const c = state.chapters.find(x => x.id === id);
      const sec = document.querySelector('#manualThesisFotSections section[data-chapter-id="' + id + '"]');
      if (!c || !sec) { state.dirty.delete(id); continue; }
      const current = (live || []).find(x => x.id === id);
      if (current && current.version_no !== c.version_no) { conflicts.push(c.title); continue; }
      const title = sec.querySelector('[data-fot-title]').value.trim();
      if (!title) { failed.push(c.title + ' (title is empty)'); continue; }
      const body = sec.querySelector('[data-fot-body]').cloneNode(true);
      manualThesisRenumberElements(body);
      const html = manualThesisSanitizeHtml(body.innerHTML);
      if (new Blob([html]).size > 1048576) { failed.push(title + ' (over 1 MB)'); continue; }
      const { error } = await client.rpc('manual_thesis_save_chapter', {
        p_project_id: projectId(), p_chapter_id: id, p_chapter_key: c.chapter_key, p_title: title,
        p_sort_order: c.sort_order, p_content_html: html,
        p_change_note: ('Edited in FOT' + (auto ? ' (autosave)' : '') + (note ? ': ' + note : '')).slice(0, 500)
      });
      if (error) { failed.push(title + ' (' + friendlyError(error) + ')'); continue; }
      c.title = title; c.content_html = html; c.version_no = (c.version_no || 0) + 1;
      state.dirty.delete(id); saved.push(title);
    }
    state.saving = false; refreshState();
    if (conflicts.length || failed.length) {
      return say('error', (saved.length ? 'Saved: ' + saved.join(', ') + '. ' : '') +
        (conflicts.length ? 'Not saved because someone changed them elsewhere since you opened FOT: ' + conflicts.join(', ') + '. Copy your text, choose "Discard changes" to reload, then reapply. ' : '') +
        (failed.length ? 'Could not save: ' + failed.join('; ') + '.' : ''));
    }
    say('success', 'Saved ' + saved.length + ' section(s) as new revisions' + (auto ? ' (automatic save)' : '') + '. Earlier revisions are kept.');
  }

  // ---------------------------------------------------------- structure actions (need a clean state)
  async function needClean(what) {
    if (!state.dirty.size) return true;
    if (!confirm('Save your unsaved changes before you ' + what + '?')) return false;
    await save(false);
    return !state.dirty.size;
  }

  async function reload() {
    try { await loadChapters(); } catch (e) { return say('error', 'Could not reload chapters. ' + friendlyError(e)); }
    render();
  }

  async function move(id, direction) {
    if (!(await needClean('move a section'))) return;
    // The order also counts archived chapters, which are hidden here. Step past them until the section
    // passes its visible neighbour, so one click always moves it one visible place.
    const visible = state.chapters.map(c => c.id);
    const neighbour = visible[visible.indexOf(id) + (direction === 'up' ? -1 : 1)];
    if (!neighbour) return;
    for (let step = 0; step < 60; step++) {
      const { data, error } = await client.rpc('manual_thesis_reorder_chapter', { p_project_id: projectId(), p_chapter_id: id, p_direction: direction });
      if (error) { await reload(); return say('error', 'Could not move the section. ' + friendlyError(error)); }
      if (data === false) break;
      const { data: order, error: orderError } = await client.from('manual_thesis_chapters').select('id,sort_order,created_at')
        .eq('project_id', projectId()).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
      if (orderError) break;
      const ids = (order || []).map(c => c.id);
      if (direction === 'up' ? ids.indexOf(id) < ids.indexOf(neighbour) : ids.indexOf(id) > ids.indexOf(neighbour)) break;
    }
    await reload();
    say('success', 'Section moved. Its content and revisions are unchanged; figures and tables are renumbered in the assembled thesis.');
  }

  async function archive(id) {
    if (!(await needClean('archive a section'))) return;
    const c = state.chapters.find(x => x.id === id);
    if (!confirm('Archive "' + (c?.title || 'this section') + '"? It leaves the thesis and exports. Its content and every revision are kept and it can be restored from the chapter editor.')) return;
    const { error } = await client.from('manual_thesis_chapters').update({ archived_at: new Date().toISOString() }).eq('id', id).eq('project_id', projectId());
    if (error) return say('error', 'Could not archive the section. ' + friendlyError(error));
    await reload();
    say('success', 'Section archived. Restore it any time from "Archived chapters" in the chapter editor.');
  }

  async function addSection() {
    if (!(await needClean('add a section'))) return;
    const title = (prompt('Title of the new section (for example "List of Abbreviations"):') || '').trim();
    if (!title) return;
    const key = typeof manualThesisSlug === 'function' ? manualThesisSlug(title) : title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
    const { data: all } = await client.from('manual_thesis_chapters').select('chapter_key,sort_order').eq('project_id', projectId());
    if ((all || []).some(c => c.chapter_key === key)) return say('error', 'A section with this name already exists (it may be archived). Restore or rename it instead.');
    const maxOrder = Math.max(0, ...(all || []).map(c => Number(c.sort_order) || 0));
    const { error } = await client.rpc('manual_thesis_save_chapter', {
      p_project_id: projectId(), p_chapter_id: null, p_chapter_key: key, p_title: title,
      p_sort_order: Math.min(10000, maxOrder + 10), p_content_html: '', p_change_note: 'Section added in FOT'
    });
    if (error) return say('error', 'Could not add the section. ' + friendlyError(error));
    await reload();
    say('success', 'Section "' + title + '" added at the end. Use ↑ to move it into place.');
    const last = document.querySelector('#manualThesisFotSections section:last-child [data-fot-body]');
    if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); last.focus(); }
  }

  // ---------------------------------------------------------- editing commands
  function activeBody() {
    const sel = window.getSelection();
    const node = sel && sel.rangeCount ? sel.anchorNode : null;
    const el = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
    return el?.closest('#manualThesisFotSections [data-fot-body]') || state.lastFocus;
  }

  function insertHtml(html) {
    const body = activeBody();
    if (!body) return say('error', 'Click inside a section where the item should go, then try again.');
    body.focus();
    const sel = window.getSelection();
    if (!(sel && sel.rangeCount && body.contains(sel.anchorNode))) { body.insertAdjacentHTML('beforeend', html); }
    else document.execCommand('insertHTML', false, html);
    manualThesisRenumberElements(body);
    hydrate(body);
    markDirty(body.closest('section').dataset.chapterId);
  }

  wrap.addEventListener('mousedown', e => { if (e.target.closest('[data-fot-cmd],[data-fot-insert]')) e.preventDefault(); });
  wrap.addEventListener('click', e => {
    const cmd = e.target.closest('[data-fot-cmd]');
    if (cmd) {
      const body = activeBody();
      if (!body) return say('error', 'Click inside a section first.');
      body.focus();
      document.execCommand(cmd.dataset.fotCmd, false, cmd.dataset.fotVal || null);
      markDirty(body.closest('section').dataset.chapterId);
      return;
    }
    if (e.target.closest('[data-fot-insert="table"]')) {
      return insertHtml('<table><caption>Table 1 — Title to be completed</caption><thead><tr><th>Heading</th><th>Heading</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>');
    }
    const mv = e.target.closest('[data-fot-move]');
    if (mv) return move(mv.closest('section').dataset.chapterId, mv.dataset.fotMove);
    const ar = e.target.closest('[data-fot-archive]');
    if (ar) return archive(ar.closest('section').dataset.chapterId);
  });
  wrap.addEventListener('focusin', e => { const b = e.target.closest('[data-fot-body]'); if (b) state.lastFocus = b; });
  wrap.addEventListener('input', e => {
    const sec = e.target.closest('#manualThesisFotSections section[data-chapter-id]');
    if (sec) markDirty(sec.dataset.chapterId);
  });
  wrap.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.on) { e.preventDefault(); save(false); }
  });

  $('manualThesisFotInsertFigure').addEventListener('click', () => {
    const a = state.assets.find(x => x.id === $('manualThesisFotFigure').value);
    if (!a) return say('error', 'Choose an approved project image first.');
    const caption = a.caption || a.original_name;
    const source = a.source_description || a.source_url || '';
    insertHtml('<figure><img data-manual-asset-id="' + escapeHtml(a.id) + '" alt="' + escapeHtml(caption) + '"><figcaption>Figure 1 — ' + escapeHtml(caption) + (source ? ' · Source: ' + escapeHtml(source) : '') + '</figcaption></figure><p><br></p>');
  });
  editBtn.addEventListener('click', () => open());
  $('manualThesisFotSave').addEventListener('click', () => save(false));
  $('manualThesisFotDone').addEventListener('click', async () => {
    if (state.dirty.size) { if (confirm('Save your changes before finishing?')) { await save(false); if (state.dirty.size) return; } else if (!confirm('Finish without saving? Unsaved changes will be lost.')) return; }
    close(true);
  });
  $('manualThesisFotDiscard').addEventListener('click', async () => {
    if (state.dirty.size && !confirm('Discard unsaved changes in ' + state.dirty.size + ' section(s)?')) return;
    state.dirty.clear(); clearTimeout(state.timer); await reload(); say('success', 'Changes discarded. Showing the latest saved thesis.');
  });
  $('manualThesisFotAddSection').addEventListener('click', addSection);
  $('manualThesisFotAutosave').addEventListener('change', e => { clearTimeout(state.timer); if (e.target.value === 'on' && state.dirty.size) state.timer = setTimeout(() => save(true), AUTOSAVE_MS); });
  window.addEventListener('beforeunload', e => { if (state.on && state.dirty.size) { e.preventDefault(); e.returnValue = ''; } });

  // Leaving the FOT tab or switching project while editing.
  document.addEventListener('click', e => {
    const tab = e.target.closest('#admin-manual-thesis [data-manual-thesis-tab]');
    if (tab && state.on && tab.dataset.manualThesisTab !== 'fot' && state.dirty.size) {
      if (!confirm('You have unsaved FOT changes. Leave without saving?')) { e.preventDefault(); e.stopImmediatePropagation(); }
      else { state.dirty.clear(); close(true); }
    }
  }, true);
  // Assembling or exporting always uses saved content: finish editing first.
  ['manualThesisAssembleFot', 'manualThesisDocxExport', 'manualThesisPrintFot'].forEach(id => {
    $(id)?.addEventListener('click', e => {
      if (!state.on) return;
      e.preventDefault(); e.stopImmediatePropagation();
      say('error', 'Save and choose "Finish editing" first. Assembly, PDF and Word export use saved content only.');
    }, true);
  });

  // ---------------------------------------------------------- revision comparison (chapter editor history)
  const history = $('manualThesisVersionHistory');
  if (history) {
    const box = document.createElement('div');
    box.id = 'manualThesisVersionCompare'; box.className = 'panel'; box.hidden = true; box.style.marginTop = '10px';
    history.after(box);
    const decorate = () => {
      history.querySelectorAll('[data-manual-thesis-restore]').forEach(btn => {
        if (btn.parentElement.querySelector('[data-fot-compare]')) return;
        const c = document.createElement('button');
        c.className = 'btn small ghost'; c.type = 'button'; c.dataset.fotCompare = btn.dataset.manualThesisRestore; c.textContent = 'Compare with current';
        btn.before(c);
      });
    };
    new MutationObserver(decorate).observe(history, { childList: true, subtree: true });
    decorate();
    history.addEventListener('click', async e => {
      const b = e.target.closest('[data-fot-compare]');
      if (!b) return;
      e.stopPropagation();
      const { data, error } = await client.from('manual_thesis_chapter_versions').select('version_no,title,content_html,saved_at').eq('id', b.dataset.fotCompare).single();
      if (error) { box.hidden = false; box.innerHTML = '<div class="status-msg error">Could not load the revision. ' + escapeHtml(friendlyError(error)) + '</div>'; return; }
      const currentHtml = manualThesisSanitizeHtml($('manualThesisChapterBody').innerHTML);
      const r = compareHtml(data.content_html, currentHtml, document);
      const rows = r.rows.filter(x => x.op !== 'same');
      box.hidden = false;
      box.innerHTML = '<div class="panel-head"><div><h4>Version ' + data.version_no + ' compared with the text in the editor</h4><p class="hint"><ins>Underlined green</ins> = added since that version · <del>struck red</del> = removed. ' + r.changed + ' changed, ' + r.added + ' added, ' + r.removed + ' removed block(s).</p></div><button class="btn small ghost" type="button" data-fot-compare-close>Close</button></div>' +
        (rows.length ? '<div class="item-list">' + rows.map(x => '<div class="item" style="display:block"><span class="muted">' + ({ changed: 'Changed', ins: 'Added', del: 'Removed' }[x.op]) + '</span><div>' + (x.op === 'ins' ? '<ins>' + x.html + '</ins>' : x.op === 'del' ? '<del>' + x.html + '</del>' : x.html) + '</div></div>').join('') + '</div>' : '<div class="empty">No differences in text.</div>');
      box.querySelectorAll('ins').forEach(n => { n.style.background = '#e6f4ea'; n.style.color = '#1e6b34'; });
      box.querySelectorAll('del').forEach(n => { n.style.background = '#fdecea'; n.style.color = '#a3261b'; });
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    box.addEventListener('click', e => { if (e.target.closest('[data-fot-compare-close]')) box.hidden = true; });
  }
})();
