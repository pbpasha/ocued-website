/* OcuEd: simple thesis view (admin only). One page per thesis:
 *   1 Details and blanks   2 Chapters   3 Results from the master chart   4 References   5 Download Word file
 * It uses the existing tools underneath (chapter saving, statistics, ORIE search, FOT, Word export); nothing is removed.
 * "Show all tools" brings back the full screens. The choice is remembered in this browser. */
(function () {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;
  const GAP = /\[data needed(?::\s*([^\]]*))?\]/gi;
  const ACTION = /^(confirm|replace|change|match|attach|operating surgeon|the operating surgeon)\b/i;
  const SAME = /^(study period|software|age limit|month and year)/i;
  const CITED = /^(introduction|review of (the )?literature|literature review|discussion)$/i;
  const BIB = /^(references|bibliography|references and bibliography)$/i;

  // ---------------------------------------------------------------- pure helpers (tested in Node)
  const STOP = new Set('with from that this were been have into than after before between among study studies effect effects using used patients patient clinical ophthalmology eyes'.split(' '));
  const stems = t => [...new Set(String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3 && !STOP.has(w)).map(w => w.slice(0, 6)))];
  // How well a real paper fits the search words: the share found in its title or abstract; title words count more.
  function fit(query, paper) {
    const q = stems(query); if (!q.length) return 0;
    const title = new Set(stems(paper.title)), all = new Set(stems((paper.title || '') + ' ' + (paper.abstract || '')));
    const hit = q.filter(w => all.has(w)).length, inTitle = q.filter(w => title.has(w)).length;
    return hit < Math.min(2, q.length) ? 0 : (hit / q.length) * 0.7 + (inTitle / q.length) * 0.3;
  }
  function pickPaper(query, papers) {
    let best = null, score = 0;
    (papers || []).forEach(m => { const s = (m.pmid || m.doi) && (m.authors || []).length && m.journal ? fit(query, m) : 0; if (s > score) { best = m; score = s; } });
    return score >= 0.5 ? best : null;
  }
  g.OcuEdThesisEasy = { fit, pickPaper, GAP, ACTION };
  if (typeof document === 'undefined' || typeof client === 'undefined') return;

  // ---------------------------------------------------------------- basics
  const $ = id => document.getElementById(id), E = s => esc(s), page = $('admin-manual-thesis');
  const say = (id, kind, text) => { const e = $(id); if (e) { e.className = 'status-msg' + (kind ? ' is-' + kind : ''); e.textContent = text || ''; } };
  const T = () => g.OcuEdThesisTools;
  const pid = () => manualThesisState.projectId;
  const project = () => manualThesisState.projects.find(p => p.id === pid()) || {};
  const S = { chapters: [], open: '', results: null, busy: false, added: [] };
  const KEY = 'ocued-thesis-all-tools';
  const allTools = () => { try { return localStorage.getItem(KEY) === '1'; } catch (_) { return false; } };
  const view = () => page.dataset.easy || '';
  function setView(v) { if (allTools()) { delete page.dataset.easy; return; } page.dataset.easy = v; }
  const toTop = () => g.scrollTo({ top: 0 });
  const dom = html => { const d = document.createElement('div'); d.innerHTML = manualThesisSanitizeHtml(html); return d; };
  const plain = t => String(t || '').replace(/\s+/g, ' ').trim();

  async function loadChapters() {
    const { data, error } = await client.from('manual_thesis_chapters').select('id,chapter_key,title,sort_order,content_html,version_no,archived_at').eq('project_id', pid()).order('sort_order', { ascending: true });
    if (error) throw new Error(friendlyError(error));
    S.chapters = (data || []).filter(c => !c.archived_at); return S.chapters;
  }
  // Every save is a new version; older versions stay in the chapter history.
  async function saveChapter(ch, html, note) {
    const clean = manualThesisSanitizeHtml(html);
    if (new Blob([clean]).size > 1048576) throw new Error('This chapter is too long to save (limit 1 MB).');
    const { data: now } = await client.from('manual_thesis_chapters').select('version_no').eq('id', ch.id).single();
    if (now && now.version_no !== ch.version_no) throw new Error('“' + ch.title + '” was changed in another window. Open the thesis again and retry.');
    const { error } = await client.rpc('manual_thesis_save_chapter', { p_project_id: pid(), p_chapter_id: ch.id, p_chapter_key: ch.chapter_key, p_title: ch.title, p_sort_order: ch.sort_order, p_content_html: clean, p_change_note: note });
    if (error) throw new Error(friendlyError(error));
    ch.content_html = clean; ch.version_no += 1;
    if (typeof manualThesisLoadChapters === 'function') await manualThesisLoadChapters();
  }

  // ---------------------------------------------------------------- blanks ([data needed: …])
  function gapsIn(ch) {
    const root = dom(ch.content_html), out = []; let nth = 0;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode, block = node.parentNode.closest('p,li,td,th,caption,figcaption,h2,h3,h4') || root;
      for (const m of node.nodeValue.matchAll(GAP)) out.push({ ch, nth: nth++, label: plain(m[1]), text: plain(block.textContent), table: !!node.parentNode.closest('table') });
    }
    return out;
  }
  const isResults = c => /^results?$/i.test(plain(c.title));
  function allGaps() {
    const groups = [], by = new Map();
    S.chapters.filter(c => !isResults(c)).forEach(c => gapsIn(c).forEach(x => {
      const key = SAME.test(x.label) ? 'same|' + x.label.toLowerCase() : null;
      if (key && by.has(key)) { by.get(key).places.push(x); return; }
      const item = { label: x.label, action: ACTION.test(x.label), ch: x.ch, text: x.text, places: [x] };
      if (key) by.set(key, item); groups.push(item);
    }));
    return groups;
  }
  function fillGaps(html, answers) {   // answers: Map(nth → text, or '' to remove the note)
    const root = dom(html); let nth = 0; const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
    nodes.forEach(n => {
      let hit = false;
      const next = n.nodeValue.replace(GAP, whole => { const k = nth++; if (!answers.has(k)) return whole; hit = true; return answers.get(k); });
      if (!hit) return;
      const block = n.parentNode.closest('p,li'); n.nodeValue = next.replace(/ {2,}/g, ' ');
      if (block && !plain(block.textContent) && !block.querySelector('img')) block.remove();
    });
    return root.innerHTML;
  }

  // ---------------------------------------------------------------- the page
  const MAIN = ['candidate', 'degree_full', 'university_full', 'institution', 'place', 'academic_year', 'guide_name', 'guide_designation', 'hod_name', 'principal_name'];
  const SHORT = { candidate: 'Student name', degree_full: 'Degree', university_full: 'University', institution: 'College', place: 'City', academic_year: 'Year (e.g. 2024–2027)', guide_name: 'Guide', guide_designation: 'Guide designation', hod_name: 'Head of department', principal_name: 'Principal' };
  const step = (n, title, hint, body) => '<section class="panel ez-step"><h4><b>' + n + '</b>' + title + '</h4>' + (hint ? '<p>' + hint + '</p>' : '') + body + '</section>';
  const status = id => '<div id="' + id + '" class="status-msg" role="status" aria-live="polite"></div>';
  const btn = (act, label, ghost) => '<button class="btn' + (ghost ? ' ghost' : '') + '" type="button" data-ez="' + act + '">' + label + '</button>';

  function citedIds() { const ids = new Set(); S.chapters.forEach(c => dom(c.content_html).querySelectorAll('sup[data-manual-cite]').forEach(s => s.dataset.manualCite.split(',').forEach(i => ids.add(i)))); return ids; }
  async function render() {
    const host = $('ezHome'); if (!host || !pid() || view() !== 'home') return;
    const id = pid(); const st = await T().loadSettings(); await loadChapters(); if (id !== pid()) return;
    const d = st.details, gaps = allGaps(), blankDetails = MAIN.filter(k => !d[k] && !(k === 'candidate' && project().student_name) && !(k === 'degree_full' && project().degree) && !(k === 'university_full' && project().university)).length, left = gaps.length + blankDetails;
    const res = S.chapters.find(isResults), resDone = res && plain(dom(res.content_html).textContent) && !gapsIn(res).length, cited = citedIds();
    const row = c => {
      const empty = !plain(dom(c.content_html).textContent), n = gapsIn(c).length;
      const tag = BIB.test(plain(c.title)) && empty ? 'Automatic' : empty ? 'Not started' : n ? n + ' blank' + (n > 1 ? 's' : '') : 'Written ✓';
      return '<button class="ez-chapter" type="button" data-ez-chapter="' + E(c.id) + '"><span>' + E(c.title) + '</span><span class="tag">' + tag + '</span></button>';
    };
    host.innerHTML = '<div class="row-actions" style="margin-bottom:12px">' + btn('list', '← All theses', true) + '</div><h3 style="margin:0 0 14px;color:var(--navy)">' + E(project().title) + '</h3>' +
      step(1, 'Fill details', left ? left + ' still to fill.' : 'All filled ✓', btn('details', left ? 'Fill details' : 'See details', !left) + '<div id="ezDetails"></div>') +
      step(2, 'Chapters', 'Tap a chapter to read, write or change it.', S.chapters.length ? S.chapters.map(row).join('') : '<p class="muted">Adding the chapters…</p>') +
      step(3, 'Results', resDone ? 'Written ✓ Upload again if the data changed.' : 'Upload the master chart. The tables, graphs and p values are made for you.', '<label class="btn' + (resDone ? ' ghost' : '') + '" for="ezFile">Upload master chart</label><input class="sr-only" id="ezFile" type="file" accept=".xlsx,.csv"><p class="hint">Excel or CSV. One row for each eye, headings in the first row, such as “CCT before”, “CCT day 1”, “CCT 8 weeks”. Patient names are never used.</p>' + status('ezResStatus') + '<div id="ezResults"></div>') +
      step(4, 'References', cited.size ? cited.size + ' in the thesis. The reference list is made automatically.' : 'Real papers from PubMed are found and added to your sentences for you.', btn('refs', cited.size ? 'Add more references' : 'Add references for me', !!cited.size) + (cited.size ? ' ' + btn('reflist', 'See references', true) : '') + status('ezRefStatus') + '<div id="ezRefs"></div>') +
      step(5, 'Download', left || !resDone ? 'You can download now. Blanks are marked in yellow.' : 'Ready to download.', btn('word', 'Download Word file') + status('ezWordStatus') + '<details id="ezStyle"' + (S.style ? ' open' : '') + ' style="margin-top:12px"><summary><strong>Change text style</strong></summary>' + styleForm(st.rules) + '</details>');
    if (S.open === 'details') showDetails();
    if (S.open === 'refs') showRefs();
    if (S.results) showResults();
  }

  // ---- text style of the whole Word file (a part of the text can be changed in its chapter)
  const pick = (id, label, value, list) => '<div class="field"><label for="' + id + '">' + label + '</label><select id="' + id + '" data-ez-style>' + (list.some(([v]) => String(v) === String(value)) ? list : [[value, value]].concat(list)).map(([v, t]) => '<option value="' + E(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select></div>';
  const pts = (...n) => n.map(x => [x, x + ' pt']);
  function styleForm(r) {
    return '<div class="form-grid" style="margin-top:10px">' + pick('ezs_font', 'Font', r.font || 'Times New Roman', ['Times New Roman', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Garamond'].map(x => [x, x])) +
      pick('ezs_size', 'Text size', r.font_size_pt || 12, pts(10, 11, 12, 13, 14)) + pick('ezs_head', 'Chapter heading size', r.heading_size_pt || 14, pts(12, 14, 16, 18, 20)) +
      pick('ezs_line', 'Line spacing', r.line_spacing || 1.5, [[1, 'Single'], [1.15, '1.15'], [1.5, '1.5'], [2, 'Double']]) + pick('ezs_border', 'Blue border on front pages', String(r.border === undefined ? !r.preset || r.preset === 'rguhs' : r.border), [['true', 'Yes'], ['false', 'No']]) +
      '</div><p class="hint">For the whole thesis. To change only some words, open the chapter, select the words and use Font or Size. The Word file itself is fully editable too.</p>' + status('ezStyleStatus');
  }
  async function saveStyle() {
    const st = await T().loadSettings(), rules = Object.assign({}, st.rules.preset ? st.rules : rulesFor('rguhs', st.rules), { font: $('ezs_font').value, font_size_pt: Number($('ezs_size').value), heading_size_pt: Number($('ezs_head').value), line_spacing: Number($('ezs_line').value), border: $('ezs_border').value === 'true' });
    await T().saveSettings(Object.assign({}, st, { rules })); S.style = true; say('ezStyleStatus', 'success', 'Saved.');
  }

  // ---- 1. details and blanks
  async function showDetails() {
    const host = $('ezDetails'); if (!host) return; S.open = 'details';
    const st = await T().loadSettings(), d = st.details, p = project(), groups = allGaps();
    const own = { candidate: p.student_name, degree_full: p.degree, university_full: p.university };
    const mark = x => E(x.text.length > 260 ? x.text.slice(Math.max(0, x.text.search(GAP) - 110), x.text.search(GAP) + 150) : x.text).replace(/\[data needed[^\]]*\]/gi, m => '<mark>' + (m.replace(/^\[data needed:?\s*/i, '').replace(/\]$/, '') || 'blank') + '</mark>');
    let last = '';
    S.gaps = groups;
    host.innerHTML = '<form id="ezDetailsForm" style="margin-top:14px"><div class="form-grid">' +
      MAIN.map(k => '<div class="field"><label for="ez_' + k + '">' + SHORT[k] + '</label><input id="ez_' + k + '" maxlength="300" value="' + E(d[k] || own[k] || '') + '"></div>').join('') +
      '<div class="field"><label for="ez_preset">Thesis format</label><select id="ez_preset"><option value="rguhs">RGUHS (blue border)</option><option value="generic">General MS / DNB</option>' + (st.rules.preset === 'custom' ? '<option value="custom">My own rules</option>' : '') + '</select></div></div>' +
      (groups.length ? '<h4 style="margin:18px 0 4px;color:var(--navy)">Blanks in the chapters</h4><p class="hint">Fill what you know. Leave the rest empty.</p>' : '') +
      groups.map((x, i) => {
        const head = x.ch.title !== last ? '<p style="margin:14px 0 6px"><strong>' + E(last = x.ch.title) + '</strong></p>' : '';
        const more = x.places.length > 1 ? ' <span class="muted">(used in ' + x.places.length + ' places)</span>' : '', idn = 'ez_gap_' + i;
        return head + '<div class="ez-gap"><p id="' + idn + '_t">' + mark(x) + more + '</p>' + (x.action
          ? '<label class="check"><input type="checkbox" id="' + idn + '"> Done. Remove this note: ' + E(x.label) + '</label>'
          : '<input id="' + idn + '" aria-labelledby="' + idn + '_t" maxlength="2000" placeholder="' + E(x.label || 'Fill this blank') + '" style="width:100%">') + '</div>';
      }).join('') + '<div class="row-actions" style="margin-top:14px"><button class="btn" type="submit">Save</button>' + btn('closedetails', 'Close', true) + '</div>' + status('ezDetailsStatus') + '</form>';
    $('ez_preset').value = st.rules.preset || 'rguhs';
    $('ezDetailsForm').addEventListener('submit', e => { e.preventDefault(); saveDetails().catch(err => say('ezDetailsStatus', 'error', err.message)); });
  }
  async function saveDetails() {
    if (S.busy) return; S.busy = true;
    try {
      say('ezDetailsStatus', 'info', 'Saving…');
      const st = await T().loadSettings(), next = { details: Object.assign({}, st.details), rules: st.rules, stats_project_id: st.stats_project_id };
      MAIN.forEach(k => { next.details[k] = $('ez_' + k).value.trim(); });
      next.rules = rulesFor($('ez_preset').value, st.rules); await T().saveSettings(next);
      const byCh = new Map(); let filled = 0;
      S.gaps.forEach((x, i) => {
        const el = $('ez_gap_' + i), v = x.action ? (el.checked ? '' : null) : el.value.trim() || null; if (v === null) return; filled++;
        x.places.forEach(pl => { if (!byCh.has(pl.ch.id)) byCh.set(pl.ch.id, { ch: pl.ch, a: new Map() }); byCh.get(pl.ch.id).a.set(pl.nth, v); });
      });
      for (const { ch, a } of byCh.values()) await saveChapter(ch, fillGaps(ch.content_html, a), 'Filled blanks');
      S.open = ''; await render(); manualThesisNotice('success', 'Saved.' + (filled ? ' ' + filled + ' blank' + (filled > 1 ? 's' : '') + ' filled.' : ''));
    } finally { S.busy = false; }
  }
  function rulesFor(preset, rules) {
    if (preset === 'custom' || rules.preset === preset) return rules;
    return Object.assign({}, g.OcuEdThesisStudio.PRESETS[preset], { preset, university: preset === 'rguhs' ? 'Rajiv Gandhi University of Health Sciences, Karnataka' : '' });
  }

  // ---- 3. results
  async function readChart(file) {
    if (file.size > 20 * 1048576) throw new Error('This file is larger than 20 MB.');
    let rows;
    if (/\.xlsx$/i.test(file.name)) { const b = await g.OcuXlsx.readWorkbook(await file.arrayBuffer()); const sh = b.sheets.find(s => s.rows.length > 2) || b.sheets[0]; rows = sh.rows; }
    else if (/\.csv$/i.test(file.name)) { const p = g.OcuStatsEngine.parseCsv(await file.text()); rows = [p.headers].concat(p.rows); }
    else throw new Error('Choose an Excel (.xlsx) or CSV file. In Excel, use Save As → Excel Workbook.');
    rows = rows.map(r => Array.from(r, v => String(v ?? '').trim())).filter(r => r.some(Boolean));
    // A title line above the headings is skipped: the heading row is the first with several filled cells.
    const start = rows.findIndex(r => r.filter(Boolean).length >= Math.min(3, Math.max(...rows.map(x => x.filter(Boolean).length)))), head = rows[start] || [], body = rows.slice(start + 1);
    if (body.length < 3) throw new Error('The master chart needs headings in the first row and at least 3 patients.');
    return { headers: head.map((h, i) => h || 'Column ' + (i + 1)), rows: body };
  }
  async function onFile(file) {
    if (!file) return; say('ezResStatus', 'info', 'Reading the master chart…');
    try {
      const { headers, rows } = await readChart(file), out = g.OcuEdThesisResults.build(headers, rows, g.OcuStatsEngine);
      if (!out.sections.length) throw new Error('No usable columns were found. Check that the first row has headings such as Age, Sex, CCT before, CCT day 1.');
      for (const s of out.sections) if (s.chart) { const c = document.createElement('canvas'); g.OcuCharts.draw(c, s.chart); s.png = c.toDataURL('image/png'); s.canvas = c; }
      S.results = Object.assign(out, { file: file.name }); say('ezResStatus', null, ''); showResults();
    } catch (e) { S.results = null; $('ezResults').innerHTML = ''; say('ezResStatus', 'error', e.message); }
  }
  function showResults() {
    const r = S.results, host = $('ezResults'); if (!host || !r) return;
    host.innerHTML = '<p style="margin:12px 0 0"><strong>' + r.n + ' rows read · ' + r.sections.length + ' tables made.</strong> Check them, then save.</p>' +
      (r.notes.length ? '<ul class="hint">' + r.notes.map(n => '<li>' + E(n) + '</li>').join('') + '</ul>' : '') +
      '<div class="ez-preview" tabindex="0" aria-label="Preview of the Results chapter">' + r.sections.map(s => s.html + (s.png ? '<img src="' + s.png + '" alt="' + E('Graph: ' + s.title) + '">' : '') + (s.text ? '<p>' + E(s.text) + '</p>' : '')).join('') + '</div>' +
      (r.skipped.length ? '<p class="hint">Not used: ' + r.skipped.map(s => E(s.h) + ' (' + E(s.why) + ')').join(', ') + '.</p>' : '') +
      '<div class="row-actions">' + btn('saveresults', 'Save to Results chapter') + btn('dropresults', 'Cancel', true) + '</div>';
  }
  async function saveResults() {
    const r = S.results; if (!r || S.busy) return;
    const ch = S.chapters.find(isResults); if (!ch) return say('ezResStatus', 'error', 'This thesis has no Results chapter. Add one in “Show all tools”.');
    if (plain(dom(ch.content_html).textContent) && !confirm('Replace the Results chapter with these tables and graphs? The present version stays in the chapter history.')) return;
    S.busy = true;
    try {
      let html = '<p>A total of ' + r.n + ' records were analysed.</p>', i = 0; const total = r.sections.filter(s => s.canvas).length;
      for (const s of r.sections) {
        html += s.html;
        if (s.canvas) {
          say('ezResStatus', 'info', 'Saving graph ' + (++i) + ' of ' + total + '…');
          const blob = await new Promise((ok, no) => s.canvas.toBlob(b => b ? ok(b) : no(new Error('A graph could not be made.')), 'image/png')), uid = crypto.randomUUID(), path = pid() + '/' + uid + '-graph.png';
          const up = await client.storage.from(MANUAL_THESIS_BUCKET).upload(path, new File([blob], 'graph.png', { type: 'image/png' }), { upsert: false, contentType: 'image/png' }); if (up.error) throw new Error('A graph could not be saved. ' + friendlyError(up.error));
          const cap = 'Graph showing ' + s.title.charAt(0).toLowerCase() + s.title.slice(1);
          const { data, error } = await client.from('manual_thesis_documents').insert({ project_id: pid(), document_type: 'figure', original_name: 'graph-' + uid.slice(0, 8) + '.png', storage_path: path, mime_type: 'image/png', size_bytes: blob.size, version_no: 1, caption: cap, source_description: 'study master chart', rights_confirmed: true, consent_confirmed: false }).select('id').single();
          if (error) throw new Error('A graph could not be saved. ' + friendlyError(error));
          html += '<figure><img data-manual-asset-id="' + data.id + '" alt="' + E(cap) + '"><figcaption>' + E(cap) + '</figcaption></figure>';
        }
        if (s.text) html += '<p>' + E(s.text) + '</p>';
      }
      await saveChapter(ch, html, ('Made from master chart: ' + r.file).slice(0, 500));
      S.results = null; await render(); manualThesisNotice('success', 'Results chapter saved with ' + r.sections.length + ' tables and ' + total + ' graphs.');
    } catch (e) { say('ezResStatus', 'error', e.message); } finally { S.busy = false; }
  }

  // ---- 4. references
  async function addReferences() {
    if (S.busy) return; const list = S.chapters.filter(c => CITED.test(plain(c.title)) && plain(dom(c.content_html).textContent));
    if (!list.length) return say('ezRefStatus', 'error', 'Write the Introduction, Review of Literature or Discussion first.');
    S.busy = true; S.added = []; let skipped = 0, stopped = '';
    try {
      const Q = g.OcuEdManualThesisQuality; if (Q && Q.reloadReferences) await Q.reloadReferences();
      for (const ch of list) {
        const root = dom(ch.content_html); let placed = 0;
        const blocks = [...root.querySelectorAll('p,li')].filter(e => !e.closest('table,figure') && !e.querySelector('p') && plain(e.textContent).length > 40 && !/\[data needed/i.test(e.textContent) && !/\bpresent study\b/i.test(e.textContent));
        const texts = blocks.map(e => { const c = e.cloneNode(true); c.querySelectorAll('sup[data-manual-cite]').forEach(s => { s.textContent = ' [1]'; }); return plain(c.textContent); });
        for (let i = 0; i < blocks.length; i += 15) {
          say('ezRefStatus', 'info', ch.title + ': reading…');
          let items = [];
          try { const r = await T().assist('citation_plan', { chapter_title: ch.title, thesis_title: project().title, paragraphs: texts.slice(i, i + 15) }); items = (r.result && r.result.items) || []; }
          catch (e) { stopped = e.message; break; }
          for (let k = 0; k < items.length; k++) {
            say('ezRefStatus', 'info', ch.title + ': finding paper ' + (k + 1) + ' of ' + items.length + '…');
            const it = items[k], el = blocks[i + Number(it.paragraph)]; if (!el) continue;
            let papers = []; try { papers = await T().literature(it.query, 5); } catch (_) { /* counted as not found */ }
            const m = pickPaper(it.query, papers); if (!m) { skipped++; continue; }
            const id = await T().saveReference(m, 'auto');
            if (T().insertCitationAfter(el, it.sentence, [id], true)) { placed++; S.added.push({ id, sentence: it.sentence, m }); }
          }
        }
        if (placed) await saveChapter(ch, root.innerHTML, 'Added ' + placed + ' references automatically');
        if (stopped) break;
      }
      if (Q && Q.reloadReferences) await Q.reloadReferences();
      S.open = 'refs'; await render(); const n = S.added.length;
      say('ezRefStatus', stopped ? 'error' : n ? 'success' : 'info', (n ? n + ' reference' + (n > 1 ? 's' : '') + ' added. Read each paper’s title below and remove any that does not fit.' : 'No new reference was added.') + (skipped ? ' No good match was found for ' + skipped + ' sentence' + (skipped > 1 ? 's' : '') + '.' : '') + (stopped ? ' Stopped early: ' + stopped : ''));
    } catch (e) { say('ezRefStatus', 'error', e.message); } finally { S.busy = false; }
  }
  async function showRefs() {
    const host = $('ezRefs'); if (!host) return; S.open = 'refs';
    const ids = [...citedIds()]; const { data } = await client.from('manual_thesis_references').select('id,title,vancouver_text,pmid,doi').eq('project_id', pid()), by = new Map((data || []).map(r => [r.id, r]));
    host.innerHTML = ids.length ? '<div class="item-list" style="margin-top:12px">' + ids.map((id, i) => { const r = by.get(id), a = S.added.find(x => x.id === id); if (!r) return ''; const url = r.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + encodeURIComponent(r.pmid) + '/' : r.doi ? 'https://doi.org/' + encodeURI(r.doi) : '';
      return '<div class="item"><div style="flex:1;min-width:0">' + (a ? '<div class="muted">For: “' + E(a.sentence) + '”</div>' : '') + '<div>' + (i + 1) + '. ' + E(r.vancouver_text || r.title) + '</div>' + (url ? '<a href="' + E(url) + '" target="_blank" rel="noopener">Read the paper</a>' : '') + '</div><button class="btn small ghost" type="button" data-ez-unref="' + E(id) + '">Remove</button></div>'; }).join('') + '</div>' : '<p class="muted">No references yet.</p>';
  }
  async function removeRef(id) {
    if (S.busy) return; S.busy = true;
    try {
      for (const ch of S.chapters) {
        const root = dom(ch.content_html); let hit = false;
        root.querySelectorAll('sup[data-manual-cite]').forEach(s => { const l = s.dataset.manualCite.split(','); if (!l.includes(id)) return; hit = true; const rest = l.filter(x => x !== id); if (rest.length) s.dataset.manualCite = rest.join(','); else s.remove(); });
        if (hit) await saveChapter(ch, root.innerHTML, 'Removed a reference');
      }
      await render(); say('ezRefStatus', 'success', 'Removed.');
    } catch (e) { say('ezRefStatus', 'error', e.message); } finally { S.busy = false; }
  }

  // ---- 5. Word file
  async function downloadWord() {
    if (S.busy) return; S.busy = true;
    try {
      say('ezWordStatus', 'info', 'Making the Word file…');
      const st = await T().loadSettings(); if (!st.rules.preset) await T().saveSettings(Object.assign({}, st, { rules: rulesFor('rguhs', st.rules) }));
      await manualThesisAssembleFot(); await T().decorateFot();
      const host = $('manualThesisFotDocument'); for (let i = 0; i < 40 && !host.querySelector('[data-ts-decorated]'); i++) await new Promise(r => setTimeout(r, 50));
      if (host.hidden || !host.innerHTML) throw new Error($('manualThesisFotStatus').textContent || 'The thesis could not be put together.');
      await g.OcuEdDocx.exportDocx(); const s = $('manualThesisFotStatus'); if (/is-error/.test(s.className)) throw new Error(s.textContent);
      say('ezWordStatus', 'success', 'Downloaded. If Word asks to update the page numbers, choose Yes.');
    } catch (e) { say('ezWordStatus', 'error', e.message); } finally { S.busy = false; }
  }

  // ---------------------------------------------------------------- moving around
  async function openChapter(id) {
    setView('edit'); const editor = $('manualThesisChapterEditor');
    if (editor.hidden || !manualThesisEditorState.chapters.some(c => c.id === id)) { editor.hidden = false; await manualThesisLoadChapters(); }
    $('manualThesisSaveChapter').textContent = 'Save'; await manualThesisOpenChapter(id);
    $('manualThesisChapterSelect').setAttribute('data-ez-open', id);   // lets the chapter tabs mark the open one
    toTop();
  }
  async function leaveEditor() {
    if (manualThesisEditorState.dirty) { if (confirm('Save your changes?\n\nOK = save. Cancel = leave without saving.')) { await manualThesisSaveChapter(); if (manualThesisEditorState.dirty) return; } else { manualThesisEditorState.dirty = false; await manualThesisLoadChapters(); } }
    document.querySelectorAll('#manualThesisChapterEditor .ez-show').forEach(e => e.classList.remove('ez-show')); setView('home'); await render(); toTop();
  }
  const ACT = {
    list: () => { S.open = ''; S.results = null; setView('list'); toTop(); }, details: showDetails, closedetails: () => { S.open = ''; $('ezDetails').innerHTML = ''; },
    refs: addReferences, reflist: () => S.open === 'refs' && $('ezRefs').innerHTML ? (S.open = '', $('ezRefs').innerHTML = '') : showRefs(), word: downloadWord, saveresults: saveResults, dropresults: () => { S.results = null; $('ezResults').innerHTML = ''; }, back: leaveEditor,
    'new': () => { const p = $('ezNewPanel'); p.hidden = !p.hidden; if (!p.hidden) $('manualThesisTitle').focus(); },
    toggle: () => { const on = !allTools(); try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) { /* private browsing: applies until reload */ } applyMode(); toTop(); },
  };
  function applyMode() {
    const all = allTools(); $('ezToggle').textContent = all ? 'Simple view' : 'Show all tools';
    if (all) { delete page.dataset.easy; $('ezNewPanel').hidden = false; $('manualThesisSaveChapter').textContent = 'Save revision'; return; }
    manualThesisTab('projects'); $('ezNewPanel').hidden = true; setView(pid() && !$('manualThesisProjectDetail').hidden ? 'home' : 'list'); render().catch(e => manualThesisNotice('error', e.message));
  }
  let timer = null; const later = () => { clearTimeout(timer); timer = setTimeout(() => render().catch(e => console.warn('Simple thesis view:', e)), 250); };
  function onProjectShown() {
    if (allTools() || !pid() || $('manualThesisProjectDetail').hidden) return;
    if (S.shown !== pid()) { S.open = ''; S.results = null; S.added = []; } S.shown = pid();
    $('ezNewPanel').hidden = true; setView('home'); later(); toTop();
  }
  function install() {
    if ($('ezHome') || !page) return;
    const home = document.createElement('div'); home.id = 'ezHome'; $('manualThesisProjectDetail').prepend(home);
    const tools = document.createElement('div'); tools.className = 'row-actions'; tools.id = 'ezToggleRow'; tools.style.marginTop = '18px'; tools.innerHTML = '<button class="btn ghost small" type="button" id="ezToggle" data-ez="toggle"></button>'; page.appendChild(tools);
    const add = document.createElement('div'); add.id = 'ezNew'; add.className = 'row-actions'; add.style.margin = '0 0 14px'; add.innerHTML = btn('new', '+ New thesis'); $('ezNewPanel').before(add);
    const back = document.createElement('div'); back.id = 'ezBack'; back.className = 'row-actions'; back.style.margin = '0 0 12px'; back.innerHTML = btn('back', '← Back to thesis', true); $('manualThesisChapterEditor').prepend(back);
    page.addEventListener('click', e => {
      const a = e.target.closest('[data-ez]'), c = e.target.closest('[data-ez-chapter]'), u = e.target.closest('[data-ez-unref]');
      const run = a ? ACT[a.dataset.ez] : c ? () => openChapter(c.dataset.ezChapter) : u ? () => removeRef(u.dataset.ezUnref) : null;
      if (run) { e.preventDefault(); if (S.busy) { manualThesisNotice('info', 'Please wait. The last step is still running.'); return; } Promise.resolve().then(run).catch(err => manualThesisNotice('error', err.message)); return; }
      // The AI buttons open their help box: show just that box in the simple view.
      if (e.target.closest('#tsAiRow [data-ts-ai=draft],#tsAiRow [data-ts-ai=polish]')) { let b = $('manualThesisChapterEditor').querySelector('[data-ai-help]'); while (b && b.id !== 'manualThesisChapterEditor') { b.classList.add('ez-show'); b = b.parentElement; } }
    }, true);
    page.addEventListener('change', e => { if (e.target.matches('[data-ez-style]')) { saveStyle().catch(err => say('ezStyleStatus', 'error', err.message)); return; } if (e.target.id === 'ezFile') { const f = e.target.files[0]; e.target.value = ''; onFile(f); } });
    const mo = new MutationObserver(onProjectShown); mo.observe($('manualThesisProjectDetail'), { attributes: true, attributeFilter: ['hidden'] }); mo.observe($('manualThesisDetailTitle'), { childList: true });
    new MutationObserver(() => { if (view() === 'home' && !S.busy && !S.open && !S.results) later(); }).observe($('manualThesisChapterSelect'), { childList: true });
    applyMode();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
