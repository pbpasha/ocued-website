/* OcuEd Thesis Studio — additions to Manual Thesis Production (admin only; students never see any of this).
 * - Chapter tabs above the chapter editor, and "Set up all chapters" from the university's chapter list.
 * - Thesis details and university rules per project (manual_thesis_projects.thesis_settings, migration 048):
 *   title page, declaration, certificates, endorsements, copyright, acknowledgement and list of abbreviations
 *   are generated in FOT, and the rules set the page size, margins, font and line spacing of print/PDF and Word.
 *   "Read rules with AI" turns pasted university rules into the checklist (Cloudflare AI; values not written in
 *   the rules are removed on the server).
 * - Find references for this chapter: Cloudflare AI points out sentences that need a source and suggests a
 *   PubMed search; ORIE searches PubMed / Europe PMC for REAL papers; the administrator ticks the right paper;
 *   OcuEd saves it to the project references (Vancouver text) and inserts the citation after the sentence.
 *   Numbering in order of first citation and the bibliography are made by manual-thesis-quality.js in FOT.
 *   A paper is saved as verified only when the administrator confirms the check, with a note (migration 027 rule).
 * - Statistics for this thesis: links the thesis to its own Statistics project (created on first use) and makes a
 *   master chart template from the Case Sheet Proforma chapter.
 * Uses only existing OcuEd classes (panel, panel-head, subhead, hint, muted, field, form-grid, full, btn, small, ghost,
 * row-actions, item, item-list, empty, status-msg, tabbar, tag, check, admin-form). No new styles.
 */
(function () {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;

  // ================================================================ pure helpers (tested in Node)
  const RGUHS_FRONT = ['Title page', 'Declaration by the candidate', 'Certificate by the guide', 'Certificate by the co-guide',
    'Endorsement by the Head of the Department', 'Endorsement by the Principal', 'Copyright declaration', 'Acknowledgement', 'List of abbreviations'];
  const RGUHS_CHAPTERS = ['Abstract', 'Introduction', 'Aims and Objectives', 'Review of Literature', 'Materials and Methods', 'Results', 'Discussion',
    'Conclusion', 'Summary', 'Bibliography', 'Written Informed Consent Form', 'Case Sheet Proforma', 'Annexures'];
  const PRESETS = {
    rguhs: { label: 'RGUHS (Karnataka) — from a submitted RGUHS thesis; confirm with current RGUHS rules', page_size: 'A4', margin_top_in: 1, margin_bottom_in: 1, margin_left_in: 1.5, margin_right_in: 1,
      font: 'Times New Roman', font_size_pt: 12, line_spacing: 1.5, citation_style: 'Vancouver', similarity_limit_percent: 10, front_pages: RGUHS_FRONT, chapters: RGUHS_CHAPTERS, other_rules: [] },
    generic: { label: 'General Indian MS/MD/DNB layout (OcuEd default)', page_size: 'Letter', margin_top_in: 1, margin_bottom_in: 1, margin_left_in: 1.5, margin_right_in: 1,
      font: 'Times New Roman', font_size_pt: 12, line_spacing: 2, citation_style: 'Vancouver', similarity_limit_percent: 10, front_pages: RGUHS_FRONT, chapters: RGUHS_CHAPTERS, other_rules: [] },
  };
  const DETAIL_FIELDS = [
    ['candidate', 'Candidate name (as on university records)'], ['degree_full', 'Degree in full (e.g. Master of Surgery in Ophthalmology)'],
    ['university_full', 'University in full (e.g. Rajiv Gandhi University of Health Sciences, Karnataka)'], ['department', 'Department (e.g. Department of Ophthalmology)'],
    ['institution', 'College / institution'], ['place', 'City / place'], ['academic_year', 'Academic year (e.g. 2022–2025)'],
    ['guide_name', 'Guide name'], ['guide_designation', 'Guide designation'], ['co_guide_name', 'Co-guide name (optional)'], ['co_guide_designation', 'Co-guide designation'],
    ['hod_name', 'Head of the Department'], ['hod_designation', 'HOD designation'], ['principal_name', 'Principal / Dean'], ['principal_designation', 'Principal designation'],
  ];
  const num = (v, lo, hi) => { const n = Number(v); return v !== '' && v !== null && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const lines = v => (Array.isArray(v) ? v : String(v || '').split(/\r?\n/)).map(x => String(x).trim()).filter(Boolean).slice(0, 40);
  function normalizeSettings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const d = s.details && typeof s.details === 'object' ? s.details : {};
    const details = {};
    DETAIL_FIELDS.forEach(([k]) => { details[k] = String(d[k] || '').trim().slice(0, 300); });
    details.acknowledgement = String(d.acknowledgement || '').trim().slice(0, 6000);
    details.abbreviations = String(d.abbreviations || '').trim().slice(0, 6000);
    const r = s.rules && typeof s.rules === 'object' ? s.rules : {};
    const rules = {
      preset: ['rguhs', 'generic', 'custom'].includes(r.preset) ? r.preset : '',
      page_size: ['A4', 'Letter'].includes(r.page_size) ? r.page_size : '',
      margin_top_in: num(r.margin_top_in, 0.3, 3), margin_bottom_in: num(r.margin_bottom_in, 0.3, 3), margin_left_in: num(r.margin_left_in, 0.3, 3), margin_right_in: num(r.margin_right_in, 0.3, 3),
      font: String(r.font || '').trim().slice(0, 60), font_size_pt: num(r.font_size_pt, 8, 16), line_spacing: num(r.line_spacing, 1, 3),
      citation_style: String(r.citation_style || '').trim().slice(0, 60), similarity_limit_percent: num(r.similarity_limit_percent, 0, 50),
      front_pages: lines(r.front_pages), chapters: lines(r.chapters), other_rules: lines(r.other_rules), university: String(r.university || '').trim().slice(0, 200),
    };
    if (num(r.heading_size_pt, 10, 28)) rules.heading_size_pt = num(r.heading_size_pt, 10, 28);
    if (typeof r.border === 'boolean') rules.border = r.border;   // blue border on the front pages; RGUHS has it unless switched off
    return { details, rules, stats_project_id: /^[0-9a-f-]{36}$/i.test(String(s.stats_project_id || '')) ? String(s.stats_project_id) : null };
  }
  // Page layout for print/PDF and Word. null = keep the existing OcuEd defaults (nothing changes until rules are saved).
  function layoutFrom(rules) {
    if (!rules || !(rules.page_size || rules.margin_left_in || rules.font_size_pt || rules.line_spacing || rules.font)) return null;
    const A4 = rules.page_size === 'A4';
    const safeFont = /^[A-Za-z0-9 \-]{2,60}$/.test(rules.font || '') ? rules.font : 'Times New Roman';
    return { page: A4 ? 'A4' : 'Letter', widthTwips: A4 ? 11906 : 12240, heightTwips: A4 ? 16838 : 15840,
      top: rules.margin_top_in ?? 1, bottom: rules.margin_bottom_in ?? 1, left: rules.margin_left_in ?? 1.5, right: rules.margin_right_in ?? 1,
      font: safeFont, sizePt: rules.font_size_pt ?? 12, line: rules.line_spacing ?? 2 };
  }
  // Abbreviations written in the text as "Full term (ABBR)".
  function detectAbbreviations(text) {
    const found = new Map(), stop = /^(of|and|the|in|for|to|with|on|by|a|an)$/i;
    for (const m of String(text || '').matchAll(/((?:[A-Za-z][A-Za-z'-]*[\s-]+){0,6}[A-Za-z][A-Za-z'-]*)\s*\(([A-Z][A-Za-z0-9:\-]{1,9})\)/g)) {
      const abbr = m[2]; if (found.has(abbr) || !/[A-Z].*[A-Z]|^[A-Z]{2}/.test(abbr)) continue;
      const words = m[1].trim().split(/[\s-]+/);
      // Take the shortest run of words before the brackets that starts with the abbreviation's first letter.
      let full = '';
      for (let i = words.length - 1; i >= 0; i--) {
        if (stop.test(words[i])) continue;
        if (words[i][0].toLowerCase() === abbr[0].toLowerCase()) { full = words.slice(i).join(' '); if (words.length - i >= Math.min(abbr.replace(/[^A-Z]/g, '').length, 3) - 1) break; }
      }
      if (full && full.length <= 90 && full.split(' ').length <= 8) found.set(abbr, full);
    }
    return [...found.entries()].map(([abbr, full]) => ({ abbr, full })).sort((a, b) => a.abbr.localeCompare(b.abbr));
  }
  function manualAbbreviations(text) {
    return lines(text).map(l => { const m = l.match(/^([^\s–:=-]{1,15})\s*[–:=-]+\s*(.+)$/); return m ? { abbr: m[1], full: m[2].trim() } : null; }).filter(Boolean);
  }
  // Front pages in the order the rules list them. Signatures, dates and seals are left blank for the people concerned.
  function frontPages(settings, project, abbreviations, esc) {
    const d = settings.details, title = String(project && project.title || 'Thesis').trim();
    const uni = d.university_full || (project && project.university) || '[University]';
    const degree = d.degree_full || (project && project.degree) || '[Degree]';
    const who = d.candidate || (project && project.student_name) || '[Candidate name]';
    const dept = d.department || 'Department of Ophthalmology', inst = d.institution || '[Institution]', place = d.place || '';
    const guide = d.guide_name || '[Guide name]', gdes = d.guide_designation || '[Designation]';
    const q = '“' + title.toUpperCase() + '”';
    const sig = (role, name, des) => '<p>Date:</p><p>Place: ' + esc(place) + '</p><p><strong>' + esc(role) + '</strong></p><p><strong>' + esc(name) + '</strong></p>' + (des ? '<p>' + esc(des) + '</p>' : '') + '<p>' + esc(dept) + '</p><p>' + esc(inst) + (place ? ', ' + esc(place) : '') + '</p>';
    const page = (key, heading, body) => '<section class="manual-thesis-fot-front" data-ts-front="' + key + '"><h1>' + esc(heading) + '</h1>' + body + '</section>';
    const ofUni = '<p style="text-align:center"><strong>' + esc(uni.toUpperCase()) + '</strong></p>';
    const make = {
      declaration: () => page('declaration', 'DECLARATION BY THE CANDIDATE', ofUni + '<p>I hereby declare that this dissertation entitled <strong>' + esc(q) + '</strong> is a bonafide and genuine research work carried out by me under the guidance of <strong>' + esc(guide) + '</strong>, ' + esc(gdes) + ', ' + esc(dept) + ', ' + esc(inst) + ', in partial fulfilment of the regulations of ' + esc(uni) + ' for the award of the degree of ' + esc(degree) + '.</p>' + sig('Signature of the candidate', who, '')),
      guide: () => page('guide', 'CERTIFICATE BY THE GUIDE', ofUni + '<p>This is to certify that the dissertation entitled <strong>' + esc(q) + '</strong> is a bonafide research work done by <strong>' + esc(who) + '</strong> under my guidance and supervision at ' + esc(inst) + ', in partial fulfilment of the regulations of ' + esc(uni) + ' for the award of the degree of ' + esc(degree) + '.</p>' + sig('Seal and signature of the guide', guide, gdes)),
      coguide: () => d.co_guide_name ? page('coguide', 'CERTIFICATE BY THE CO-GUIDE', ofUni + '<p>This is to certify that the dissertation entitled <strong>' + esc(q) + '</strong> is a bonafide research work done by <strong>' + esc(who) + '</strong> under the guidance of ' + esc(guide) + ' and my co-guidance, in partial fulfilment of the regulations of ' + esc(uni) + ' for the award of the degree of ' + esc(degree) + '.</p>' + sig('Seal and signature of the co-guide', d.co_guide_name, d.co_guide_designation)) : '',
      hod: () => page('hod', 'ENDORSEMENT BY THE HEAD OF THE DEPARTMENT', ofUni + '<p>This is to certify that the dissertation entitled <strong>' + esc(q) + '</strong> is a bonafide research work done by <strong>' + esc(who) + '</strong> under the guidance of ' + esc(guide) + ', ' + esc(gdes) + ', ' + esc(dept) + ', ' + esc(inst) + ', in partial fulfilment of the regulations of ' + esc(uni) + ' for the award of the degree of ' + esc(degree) + '.</p>' + sig('Seal and signature of the Head of the Department', d.hod_name || '[Head of the Department]', d.hod_designation)),
      principal: () => page('principal', 'ENDORSEMENT BY THE PRINCIPAL OF THE INSTITUTION', ofUni + '<p>This is to certify that the dissertation entitled <strong>' + esc(q) + '</strong> is a bonafide research work done by <strong>' + esc(who) + '</strong> under the guidance of ' + esc(guide) + ', ' + esc(gdes) + ', ' + esc(dept) + ', ' + esc(inst) + ', in partial fulfilment of the regulations of ' + esc(uni) + ' for the award of the degree of ' + esc(degree) + '.</p>' + sig('Seal and signature of the Principal', d.principal_name || '[Principal]', d.principal_designation)),
      copyright: () => page('copyright', 'COPYRIGHT — DECLARATION BY THE CANDIDATE', '<p>I hereby declare that ' + esc(uni) + ' shall have the perpetual rights to preserve, use and disseminate this dissertation/thesis entitled <strong>' + esc(q) + '</strong> in print or electronic format for academic or research purposes.</p>' + sig('Signature of the candidate', who, '') + '<p>© ' + esc(uni) + '</p>'),
      acknowledgement: () => page('acknowledgement', 'ACKNOWLEDGEMENT', (d.acknowledgement ? d.acknowledgement.split(/\n{1,}/).map(p => p.trim()).filter(Boolean).map(p => '<p>' + esc(p) + '</p>').join('') : '<p>[Write the acknowledgement in Thesis details: guide, head of department, staff, colleagues, family and the patients who took part.]</p>') + sig('Signature of the candidate', who, '')),
      abbreviations: () => {
        const all = new Map(); manualAbbreviations(d.abbreviations).concat(abbreviations || []).forEach(a => { if (!all.has(a.abbr)) all.set(a.abbr, a.full); });
        const list = [...all.entries()].sort((a, b) => a[0].localeCompare(b[0]));
        return page('abbreviations', 'LIST OF ABBREVIATIONS USED', list.length ? '<table><tbody>' + list.map(([a, f]) => '<tr><td>' + esc(a) + '</td><td>' + esc(f) + '</td></tr>').join('') + '</tbody></table>' : '<p>[No abbreviations found. Write them in the text as “Full term (ABBR)”, or list them in Thesis details.]</p>');
      },
    };
    const keyOf = name => { const n = String(name).toLowerCase();
      if (/title/.test(n)) return 'title'; if (/co-?guide/.test(n)) return 'coguide'; if (/guide|supervisor/.test(n)) return 'guide'; if (/head|hod/.test(n)) return 'hod';
      if (/principal|dean/.test(n)) return 'principal'; if (/copyright/.test(n)) return 'copyright'; if (/declaration/.test(n)) return 'declaration';
      if (/acknowledg/.test(n)) return 'acknowledgement'; if (/abbreviation/.test(n)) return 'abbreviations'; return null; };
    const order = (settings.rules.front_pages.length ? settings.rules.front_pages : RGUHS_FRONT).map(keyOf).filter(Boolean);
    const seen = new Set(), sections = [];
    order.forEach(k => { if (k === 'title' || seen.has(k)) return; seen.add(k); const h = make[k](); if (h) sections.push(h); });
    const titleHtml = '<h1>' + esc(q) + '</h1><p style="text-align:center">By</p><p style="text-align:center"><strong>' + esc(who.toUpperCase()) + '</strong></p>' +
      '<p style="text-align:center">Dissertation submitted to the</p><p style="text-align:center"><strong>' + esc(uni) + '</strong></p>' +
      '<p style="text-align:center">in partial fulfilment of the requirements for the degree of</p><p style="text-align:center"><strong>' + esc(degree.toUpperCase()) + '</strong></p>' +
      '<p style="text-align:center">Under the guidance of</p><p style="text-align:center"><strong>' + esc(guide.toUpperCase()) + '</strong></p><p style="text-align:center">' + esc(gdes) + '</p>' +
      '<p style="text-align:center">' + esc(dept.toUpperCase()) + '</p><p style="text-align:center">' + esc(inst.toUpperCase()) + (place ? ', ' + esc(place.toUpperCase()) : '') + '</p>' +
      (d.academic_year ? '<p style="text-align:center">' + esc(d.academic_year) + '</p>' : '');
    return { titleHtml, sections, hasTitle: order.includes('title') || !settings.rules.front_pages.length };
  }
  // Chapters still missing, in the order the rules give (titles compared without case and punctuation).
  function chapterPlan(rules, existingTitles) {
    const norm = t => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, ' ').trim();
    const alias = t => { const n = norm(t); if (/^(references|bibliography|references and bibliography)$/.test(n)) return 'bibliography'; if (/consent/.test(n)) return 'consent'; if (/proforma|case sheet|case record/.test(n)) return 'proforma'; if (/^(aims?|objectives?|aims? and objectives?)( of the study)?$/.test(n)) return 'aims'; if (/^(materials? and methods?|methodology|methods)$/.test(n)) return 'methods'; if (/^(results|observations( and results)?|results and observations)$/.test(n)) return 'results'; if (/^(annexures?|appendix|appendices)$/.test(n)) return 'annexures'; return n; };
    const have = new Set(existingTitles.map(alias));
    return (rules && rules.chapters && rules.chapters.length ? rules.chapters : RGUHS_CHAPTERS).filter(t => !have.has(alias(t)));
  }
  // Where a quoted sentence ends inside an element's text (tolerant of extra spaces). Returns the end index or -1.
  function sentenceEnd(raw, sentence) {
    const words = String(sentence || '').trim().split(/\s+/).filter(Boolean).slice(-12);
    if (!words.length) return -1;
    const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
    let m, last = -1; while ((m = re.exec(raw)) !== null) { last = m.index + m[0].length; if (m[0].length === 0) re.lastIndex++; }
    return last;
  }
  // Master chart columns from the Case Sheet Proforma ("Label :" lines). Direct identifiers become one study code.
  const IDENTIFIER = /^(name|patient name|address|phone|mobile|contact|op ?no|ip ?no|uhid|mrd|mrn|reg(istration)? ?no|hospital no|aadhaar|aadhar|email|date of birth|dob|signature)\b/i;
  function masterChartColumns(proformaText) {
    const cols = ['study_code'];
    String(proformaText || '').split(/\n|(?<=:)\s{2,}/).forEach(line => {
      const m = line.match(/^\s*([A-Za-z][A-Za-z0-9 ()/%&.,'-]{1,60}?)\s*:\s*$/) || line.match(/^\s*([A-Za-z][A-Za-z0-9 ()/%&.,'-]{1,60}?)\s*:/);
      if (!m) return; const label = m[1].trim(); if (IDENTIFIER.test(label) || /^(examination|procedure|post-procedure parameters studied)$/i.test(label)) return;
      const key = label.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50);
      if (key && !cols.includes(key)) cols.push(key);
    });
    return cols;
  }
  function csvLine(cells) { return cells.map(c => /[",\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c).join(','); }

  const api = { PRESETS, RGUHS_FRONT, RGUHS_CHAPTERS, normalizeSettings, layoutFrom, detectAbbreviations, manualAbbreviations, frontPages, chapterPlan, sentenceEnd, masterChartColumns, csvLine };
  g.OcuEdThesisStudio = api;
  if (typeof document === 'undefined' || typeof client === 'undefined' || g.__OcuEdThesisStudioTest) return;

  // ================================================================ browser UI
  const $ = id => document.getElementById(id);
  const E = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const say = (el, kind, text) => { if (!el) return; if (typeof setStatus === 'function') setStatus(el, kind, text); else { el.className = 'status-msg' + (kind ? ' is-' + kind : ''); el.textContent = text || ''; } };
  const errText = e => (typeof friendlyError === 'function' ? friendlyError(e) : (e && e.message) || 'Something went wrong.');
  const pid = () => (typeof manualThesisState !== 'undefined' && manualThesisState ? manualThesisState.projectId : null);
  const project = () => (typeof manualThesisState !== 'undefined' && manualThesisState ? manualThesisState.projects.find(p => p.id === manualThesisState.projectId) : null);
  const edState = () => (typeof manualThesisEditorState !== 'undefined' ? manualThesisEditorState : null);
  const S = { projectId: null, settings: normalizeSettings({}), loaded: false, available: true, finder: null };
  g.OcuEdThesisLayout = () => layoutFrom(S.loaded && S.projectId === pid() ? S.settings.rules : null);
  // Summary of the open thesis's university and rules for the AI (no student names; the server also removes contact details).
  g.OcuEdThesisContext = () => {
    const pr = project(); if (!pr || !S.loaded || S.projectId !== pid()) return null;
    const r = S.settings.rules, d = S.settings.details;
    const rules = [r.chapters.length && 'Chapters in order: ' + r.chapters.join(', ') + '.', r.front_pages.length && 'Front pages: ' + r.front_pages.join(', ') + '.',
      r.citation_style && 'Reference style: ' + r.citation_style + '.', r.similarity_limit_percent != null && 'Similarity limit: ' + r.similarity_limit_percent + '%.',
      r.other_rules.length && 'Other rules: ' + r.other_rules.join('; ') + '.'].filter(Boolean).join(' ');
    const c = { university: r.university || pr.university || '', degree: d.degree_full || pr.degree || '', design: pr.study_design || '', rules: rules.slice(0, 2000) };
    return c.university || c.degree || c.design || c.rules ? c : null;
  };
  g.OcuEdThesisRules = () => (S.loaded && S.projectId === pid() && S.settings.rules.chapters.length ? Object.assign({}, S.settings.rules) : null);

  async function invoke(name, body) {
    const { data, error } = await client.functions.invoke(name, { body });
    if (error) {
      let b = null; try { b = await error.context.json(); } catch (_) { /* no body */ }
      throw new Error(b && b.error ? b.error : /fetch|send a request/i.test(String(error.message)) ? 'The connection dropped before the answer arrived (slow network or the free AI was busy). Please try again.' : (error.message || 'The request failed.'));
    }
    return data;
  }
  const assist = (kind, input) => { const context = g.OcuEdThesisContext(); return invoke('orie-ai', Object.assign({ action: 'run', ai_opt_in: true, task: 'assist', stage: kind, provider: 'auto', input }, context ? { context } : {})); };

  // ---------------------------------------------------------------- settings (load / save)
  async function loadSettings(force) {
    const id = pid(); if (!id) return S.settings;
    if (!force && S.loaded && S.projectId === id) return S.settings;
    const { data, error } = await client.from('manual_thesis_projects').select('thesis_settings').eq('id', id).single();
    if (error) { S.available = !/thesis_settings/.test(error.message || ''); S.settings = normalizeSettings({}); S.loaded = true; S.projectId = id; return S.settings; }
    S.available = true; S.settings = normalizeSettings(data && data.thesis_settings); S.loaded = true; S.projectId = id; return S.settings;
  }
  async function saveSettings(next) {
    const id = pid(); if (!id) throw new Error('Open a project first.');
    const clean = normalizeSettings(next);
    const { error } = await client.from('manual_thesis_projects').update({ thesis_settings: clean }).eq('id', id);
    if (error) throw new Error(/thesis_settings/.test(error.message || '') ? 'Thesis settings need database migration 048. Ask the administrator to apply it.' : errText(error));
    S.settings = clean; S.loaded = true; S.projectId = id; return clean;
  }

  // ---------------------------------------------------------------- 1. thesis details and university rules panel
  function field(id, label, value, opts) {
    const o = opts || {};
    if (o.rows) return '<div class="field' + (o.full ? ' full' : '') + '"><label for="' + id + '">' + E(label) + '</label><textarea id="' + id + '" rows="' + o.rows + '" maxlength="' + (o.max || 6000) + '"' + (o.ph ? ' placeholder="' + E(o.ph) + '"' : '') + '>' + E(value) + '</textarea></div>';
    if (o.options) return '<div class="field"><label for="' + id + '">' + E(label) + '</label><select id="' + id + '">' + o.options.map(([v, t]) => '<option value="' + E(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + E(t) + '</option>').join('') + '</select></div>';
    return '<div class="field' + (o.full ? ' full' : '') + '"><label for="' + id + '">' + E(label) + '</label><input id="' + id + '"' + (o.type ? ' type="' + o.type + '" step="any"' : '') + ' maxlength="300" value="' + E(value ?? '') + '"' + (o.ph ? ' placeholder="' + E(o.ph) + '"' : '') + '></div>';
  }
  function renderSettingsPanel() {
    const host = $('tsSettingsBody'); if (!host) return;
    const s = S.settings, d = s.details, r = s.rules, p = project() || {};
    if (!S.available) { host.innerHTML = '<p class="hint">Thesis details need database migration 048. Until it is applied, the existing FOT front cover is used.</p>'; return; }
    host.innerHTML =
      '<details><summary><strong>Thesis details</strong> — used for the title page, declaration, certificates and endorsements</summary><div class="form-grid">' +
      DETAIL_FIELDS.map(([k, label]) => field('tsD_' + k, label, d[k] || (k === 'candidate' ? p.student_name : k === 'university_full' ? p.university : k === 'degree_full' ? p.degree : k === 'department' ? 'Department of Ophthalmology' : ''))).join('') +
      field('tsD_acknowledgement', 'Acknowledgement (one paragraph per line)', d.acknowledgement, { rows: 4, full: true }) +
      field('tsD_abbreviations', 'Extra abbreviations (one per line, e.g. "IOP – Intraocular pressure"). Abbreviations written as “Full term (ABBR)” in the chapters are found automatically.', d.abbreviations, { rows: 3, full: true }) +
      '</div></details>' +
      '<details><summary><strong>University rules</strong> — page layout, required pages and chapter order</summary>' +
      '<p class="hint">Students may upload their university\'s rules as a “University guideline” document above. Paste the rules text below and let the AI fill the checklist, or choose a preset. The checklist sets the PDF/Word layout, the generated front pages, “Set up all chapters” and the final check. Signatures, seals and dates stay blank for the people concerned.</p>' +
      '<div class="form-grid">' +
      field('tsR_preset', 'Start from', r.preset, { options: [['', 'Choose…'], ['rguhs', PRESETS.rguhs.label], ['generic', PRESETS.generic.label], ['custom', 'Custom (from the university\'s own rules)']] }) +
      field('tsR_university', 'University (for the rules)', r.university) +
      field('tsR_page_size', 'Paper size', r.page_size, { options: [['', 'Not set (OcuEd default: Letter)'], ['A4', 'A4'], ['Letter', 'Letter']] }) +
      field('tsR_font', 'Font', r.font, { ph: 'Times New Roman' }) +
      field('tsR_font_size_pt', 'Font size (pt)', r.font_size_pt, { type: 'number' }) +
      field('tsR_line_spacing', 'Line spacing (1, 1.5, 2)', r.line_spacing, { type: 'number' }) +
      field('tsR_margin_left_in', 'Left margin (inches)', r.margin_left_in, { type: 'number' }) + field('tsR_margin_right_in', 'Right margin (inches)', r.margin_right_in, { type: 'number' }) +
      field('tsR_margin_top_in', 'Top margin (inches)', r.margin_top_in, { type: 'number' }) + field('tsR_margin_bottom_in', 'Bottom margin (inches)', r.margin_bottom_in, { type: 'number' }) +
      field('tsR_citation_style', 'Reference style', r.citation_style, { ph: 'Vancouver' }) + field('tsR_similarity_limit_percent', 'Similarity (plagiarism) limit %', r.similarity_limit_percent, { type: 'number' }) +
      field('tsR_front_pages', 'Front pages, in order (one per line)', r.front_pages.join('\n'), { rows: 5 }) +
      field('tsR_chapters', 'Chapters, in order (one per line)', r.chapters.join('\n'), { rows: 5 }) +
      field('tsR_other_rules', 'Other rules to check by hand (one per line)', r.other_rules.join('\n'), { rows: 3, full: true }) +
      '</div>' +
      '<div class="field full"><label for="tsRulesText">Paste the university rules (text) to fill the checklist with AI</label><textarea id="tsRulesText" rows="4" maxlength="30000" placeholder="Paste the dissertation / thesis guidelines here (page size, margins, font, order of pages, reference style…)"></textarea></div>' +
      '<div class="row-actions"><button class="btn small ghost" type="button" id="tsRulesAi">Read rules with AI</button></div>' +
      '<p class="hint">The rules text goes only to Cloudflare AI (free; it does not train on your text). Values that are not written in the rules are removed automatically; check the result before saving.</p>' +
      '</details>' +
      '<div class="row-actions"><button class="btn" type="button" id="tsSaveSettings">Save thesis details and rules</button><span class="muted" id="tsSettingsSaved">' + (S.loaded && (r.preset || d.guide_name) ? 'Saved settings loaded.' : 'Not saved yet.') + '</span></div>';
    $('tsR_preset').addEventListener('change', e => { const pr = PRESETS[e.target.value]; if (!pr) return; fillRules(Object.assign({}, pr, { university: e.target.value === 'rguhs' ? 'Rajiv Gandhi University of Health Sciences, Karnataka' : $('tsR_university').value })); });
    $('tsRulesAi').addEventListener('click', readRulesWithAi);
    $('tsSaveSettings').addEventListener('click', () => onSave());
  }
  function fillRules(r) {
    const set = (k, v) => { const el = $('tsR_' + k); if (el && v !== undefined && v !== null && v !== '') el.value = Array.isArray(v) ? v.join('\n') : v; };
    ['university', 'page_size', 'font', 'font_size_pt', 'line_spacing', 'margin_left_in', 'margin_right_in', 'margin_top_in', 'margin_bottom_in', 'citation_style', 'similarity_limit_percent', 'front_pages', 'chapters', 'other_rules'].forEach(k => set(k, r[k]));
  }
  function readForm() {
    const v = id => ($(id) ? $(id).value : '');
    const details = {}; DETAIL_FIELDS.forEach(([k]) => { details[k] = v('tsD_' + k); }); details.acknowledgement = v('tsD_acknowledgement'); details.abbreviations = v('tsD_abbreviations');
    const rules = { preset: v('tsR_preset') || 'custom' };
    ['university', 'page_size', 'font', 'font_size_pt', 'line_spacing', 'margin_left_in', 'margin_right_in', 'margin_top_in', 'margin_bottom_in', 'citation_style', 'similarity_limit_percent', 'front_pages', 'chapters', 'other_rules'].forEach(k => { rules[k] = v('tsR_' + k); });
    return { details, rules, stats_project_id: S.settings.stats_project_id };
  }
  async function onSave() {
    const st = $('tsSettingsStatus'), b = $('tsSaveSettings');
    b.disabled = true; say(st, 'info', 'Saving…');
    try { await saveSettings(readForm()); renderSettingsPanel(); say(st, 'success', 'Saved. FOT now uses these details and rules for the front pages and the PDF/Word layout.'); }
    catch (e) { say(st, 'error', e.message || errText(e)); }
    finally { if ($('tsSaveSettings')) $('tsSaveSettings').disabled = false; }
  }
  async function readRulesWithAi() {
    const st = $('tsSettingsStatus'), text = ($('tsRulesText').value || '').trim(), b = $('tsRulesAi');
    if (text.length < 40) return say(st, 'error', 'Paste the university rules text first.');
    b.disabled = true; say(st, 'info', 'Reading the rules… (free AI, usually 10–40 seconds)');
    try {
      const r = await assist('rules_extract', { text });
      fillRules(r.result || {}); if ($('tsR_preset')) $('tsR_preset').value = 'custom';
      say(st, 'success', 'Checklist filled from the rules. Check every value, then tap Save. ' + (r.warnings || []).join(' '));
    } catch (e) { say(st, 'error', e.message); }
    finally { b.disabled = false; }
  }

  // ---------------------------------------------------------------- 2. statistics for this thesis
  async function openStatistics() {
    const st = $('tsSettingsStatus'), p = project();
    if (!p) return say(st, 'error', 'Open a project first.');
    try {
      await loadSettings();
      let id = S.settings.stats_project_id;
      if (id) { const { data } = await client.from('production_projects').select('id').eq('id', id).maybeSingle(); if (!data) id = null; }
      if (!id) {
        say(st, 'info', 'Creating the Statistics project for this thesis…');
        const { data, error } = await client.rpc('prod_create_research_project', { p_title: String(p.title || 'Thesis').slice(0, 300), p_specialty: p.specialty || 'Ophthalmology', p_research_question: null });
        if (error) throw new Error('Could not create the Statistics project. ' + errText(error));
        id = data; await saveSettings(Object.assign({}, S.settings, { stats_project_id: id }));
      }
      g.__OcuStatsPreselect = id;
      if (typeof showPage === 'function') showPage('admin-tables-statistics'); else location.hash = '#admin-tables-statistics';
    } catch (e) { say(st, 'error', e.message || errText(e)); }
  }
  // Columns from the thesis's Case Sheet Proforma (saved chapter; the open editor's unsaved copy if newer). Returns null or an error text.
  async function proformaColumns() {
    const ed = edState();
    // The saved chapter (the editor copy may be older); the open editor's unsaved text is used only for the open chapter.
    let proforma = null;
    if (pid()) { const { data } = await client.from('manual_thesis_chapters').select('id,title,content_html').eq('project_id', pid()); proforma = (data || []).find(c => /proforma|case sheet|case record/i.test(c.title || '')); }
    if (proforma && ed && ed.chapterId === proforma.id && ed.dirty && $('manualThesisChapterBody')) proforma = Object.assign({}, proforma, { content_html: $('manualThesisChapterBody').innerHTML });
    if (!proforma) proforma = (ed && ed.chapters || []).find(c => /proforma|case sheet|case record/i.test(c.title || ''));
    if (!proforma || !String(proforma.content_html || '').trim()) return { error: pid() ? 'Write the Case Sheet Proforma chapter first (one item per line, like "Age :", "IOP after 1 hour :").' : 'Open the thesis in Thesis Projects first, or type the column names yourself.' };
    const tmp = document.createElement('div'); tmp.innerHTML = typeof manualThesisSanitizeHtml === 'function' ? manualThesisSanitizeHtml(proforma.content_html) : '';
    tmp.querySelectorAll('p,li,br,h2,h3,h4,tr').forEach(n => n.insertAdjacentText('afterend', '\n'));
    const cols = masterChartColumns(tmp.textContent);
    if (cols.length < 2) return { error: 'No items like "Age :" were found in the Case Sheet Proforma.' };
    return { cols };
  }
  async function downloadMasterChart() {
    const st = $('tsSettingsStatus');
    const r = await proformaColumns(); if (r.error) return say(st, 'error', r.error); const cols = r.cols;
    const blob = new Blob([csvLine(cols) + '\n'], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'master-chart-template.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    say(st, 'success', 'Master chart template downloaded with ' + (cols.length - 1) + ' columns from the Case Sheet Proforma. Names, addresses and hospital numbers are left out: use a study code (P001, P002…) for each patient. Fill it in Excel, then upload it in Statistics for this thesis.');
  }

  function installSettingsPanel() {
    const detail = $('manualThesisProjectDetail'); if (!detail || $('tsSettingsPanel')) return;
    const anchor = $('manualThesisUploadForm'); if (!anchor) return;
    const panel = document.createElement('section'); panel.className = 'panel'; panel.id = 'tsSettingsPanel';
    panel.innerHTML = '<div class="row-actions"><button class="btn small" type="button" id="tsGoWrite">Write the thesis (chapter tabs)</button><button class="btn small ghost" type="button" id="tsOpenStats">Statistics for this thesis</button><button class="btn small ghost" type="button" id="tsMasterChart">Master chart template</button></div>' +
      '<div id="tsSettingsStatus" class="status-msg" role="status" aria-live="polite"></div>' +
      '<details id="tsSettingsDetails"><summary><strong>Thesis details and university rules</strong> — for the title page, certificates and PDF/Word layout (fill once)</summary><div id="tsSettingsBody"><p class="muted">Open a project to see its thesis details.</p></div></details>';
    anchor.parentNode.insertBefore(panel, anchor);
    $('tsOpenStats').addEventListener('click', openStatistics);
    $('tsGoWrite').addEventListener('click', () => openWriting(true));
    $('tsMasterChart').addEventListener('click', () => downloadMasterChart().catch(e => say($('tsSettingsStatus'), 'error', e.message)));
  }
  let lastOpened = null;
  async function onProjectShown() {
    if (!pid()) return;
    installSettingsPanel();
    say($('tsSettingsStatus'), null, '');
    const first = lastOpened !== pid(); lastOpened = pid();
    await loadSettings(S.projectId !== pid());
    renderSettingsPanel();
    if (first) await openWriting(false);
  }
  // Open the chapter editor with its tabs; a project with no chapters gets every heading at once.
  let opening = false;
  async function openWriting(scroll) {
    const editor = $('manualThesisChapterEditor'); if (!editor || !pid() || opening) return;
    opening = true;
    try {
      if (editor.hidden) { editor.hidden = false; if (typeof manualThesisLoadChapters === 'function') await manualThesisLoadChapters(); }
      const ed = edState();
      if (ed && !ed.chapters.length) await setupChapters();
      const tabs = $('tsChapterTabs');
      if (tabs && tabs.offsetParent) setTimeout(() => {
        const bar = document.querySelector('.topbar,header'); const off = (bar && /fixed|sticky/.test(getComputedStyle(bar).position) ? bar.getBoundingClientRect().height : 0) + 12;
        window.scrollTo({ top: Math.max(0, tabs.getBoundingClientRect().top + window.scrollY - off), behavior: 'smooth' });
      }, scroll ? 0 : 450);
    } catch (e) { console.warn('Thesis Studio:', e); }
    finally { opening = false; }
  }

  // ---------------------------------------------------------------- 3. chapter tabs and "Set up all chapters"
  function renderTabs() {
    const editor = $('manualThesisChapterEditor'), sel = $('manualThesisChapterSelect'); if (!editor || !sel) return;
    let nav = $('tsChapterTabs');
    if (!nav) {
      nav = document.createElement('nav'); nav.className = 'tabbar'; nav.id = 'tsChapterTabs'; nav.setAttribute('aria-label', 'Thesis chapters');
      const layout = editor.querySelector('.manual-thesis-editor-layout'); editor.insertBefore(nav, layout);
      nav.addEventListener('click', e => {
        const a = e.target.closest('[data-ts-chapter]'); if (!a) return; e.preventDefault();
        if (sel.value === a.dataset.tsChapter) return;
        sel.value = a.dataset.tsChapter; sel.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(renderTabs, 0);
      });
    }
    if (!$('tsAiRow')) {
      const row = document.createElement('div'); row.className = 'row-actions'; row.id = 'tsAiRow';
      row.innerHTML = '<button class="btn small" type="button" data-ts-ai="draft">AI: write this chapter</button><button class="btn small ghost" type="button" data-ts-ai="polish">AI: improve the language</button><button class="btn small ghost" type="button" data-ts-ai="refs">AI: add references</button><button class="btn small ghost" type="button" data-ts-ai="save">Save chapter</button><button class="btn small ghost" type="button" data-ts-ai="remember">Save to Thesis Brain</button>';
      nav.after(row);
      row.addEventListener('click', e => {
        const b = e.target.closest('[data-ts-ai]'); if (!b) return;
        const kind = b.dataset.tsAi;
        if (kind === 'save') { const sv = $('manualThesisSaveChapter'); if (sv) sv.click(); return; }
        if (kind === 'remember') { rememberChapter(); return; }
        if (kind === 'refs') { const f = $('tsRefFinder'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); findReferences(); return; }
        const box = editor.querySelector('[data-ai-help]');
        const label = kind === 'draft' ? 'Draft this chapter' : 'Polish whole chapter';
        const target = box && [...box.querySelectorAll('button')].find(x => x.textContent.trim() === label);
        if (!target) return typeof manualThesisNotice === 'function' && manualThesisNotice('error', 'AI help is not available on this page yet. Reload the page and try again.');
        box.scrollIntoView({ behavior: 'smooth', block: 'start' }); target.click();
      });
    }
    const opts = [...sel.options].filter(o => o.value);
    nav.innerHTML = opts.length ? opts.map(o => '<a href="#admin-manual-thesis" data-ts-chapter="' + E(o.value) + '"' + (o.value === sel.value ? ' class="active" aria-current="page"' : '') + '>' + E(String(o.textContent || '').replace(/^\s*\d+[.)]\s*/, '').replace(/\s*\(v\d+\)\s*$/i, '').replace(/\s*·\s*v\d+\s*$/i, '').replace(/\s*·\s*archived\s*$/i, '').trim()) + '</a>').join('') : '<span class="muted">No chapters yet — tap “Set up all chapters”.</span>';
  }
  function installChapterTools() {
    const sel = $('manualThesisChapterSelect'); if (!sel || $('tsSetupChapters')) return;
    const label = document.querySelector('label[for="manualThesisNewChapter"]'); if (!label) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = '<button class="btn small" type="button" id="tsSetupChapters">Set up all chapters</button><p class="hint">Adds every missing chapter in the university\'s order (Thesis details → University rules; RGUHS order by default). Existing chapters are not changed.</p>';
    label.parentNode.insertBefore(wrap, label);
    $('tsSetupChapters').addEventListener('click', setupChapters);
    // The tabs replace the long chapter list for everyday use: on phones the list and its tools fold away.
    const aside = sel.closest('.manual-thesis-chapter-list');
    if (aside && !$('tsChapterTools')) {
      const det = document.createElement('details'); det.id = 'tsChapterTools';
      det.innerHTML = '<summary><strong>Chapter list and tools</strong> — reorder, archive, add a chapter</summary>';
      while (aside.firstChild) det.appendChild(aside.firstChild);
      aside.appendChild(det);
      det.open = !(g.matchMedia && g.matchMedia('(max-width: 760px)').matches);
    }
    sel.addEventListener('change', () => setTimeout(renderTabs, 0));
    new MutationObserver(() => renderTabs()).observe(sel, { childList: true, subtree: true, attributes: true });
    renderTabs();
  }
  async function setupChapters() {
    const b = $('tsSetupChapters'); const ed = edState();
    if (!pid() || !ed) return typeof manualThesisNotice === 'function' && manualThesisNotice('error', 'Open a project first.');
    if (ed.dirty) return manualThesisNotice('error', 'Save the current chapter first.');
    b.disabled = true;
    try {
      await loadSettings();
      if (typeof manualThesisLoadChapters === 'function') await manualThesisLoadChapters();
      const todo = chapterPlan(S.settings.rules, ed.chapters.map(c => c.title));
      if (!todo.length) { manualThesisNotice('success', 'All chapters are already set up.'); return; }
      for (let i = 0; i < todo.length; i++) {
        b.textContent = 'Adding ' + (i + 1) + ' of ' + todo.length + '…';
        await manualThesisAddChapter(todo[i]);
      }
      manualThesisNotice('success', todo.length + ' chapter' + (todo.length > 1 ? 's' : '') + ' added: ' + todo.join(', ') + '. Use the tabs above the editor to move between chapters. If a chapter is out of place, use Move up / Move down.');
    } catch (e) { manualThesisNotice('error', e.message || errText(e)); }
    finally { b.disabled = false; b.textContent = 'Set up all chapters'; renderTabs(); }
  }

  // ---------------------------------------------------------------- 4. find references for this chapter
  function chapterBlocks() {
    const body = $('manualThesisChapterBody'); if (!body) return [];
    return [...body.querySelectorAll('p, li')].filter(el => !el.closest('table, figure, .manual-thesis-bibliography') && el.textContent.replace(/\s+/g, ' ').trim().length > 20);
  }
  function installFinder() {
    const editor = $('manualThesisChapterEditor'); if (!editor || $('tsRefFinder')) return;
    const panel = document.createElement('section'); panel.className = 'panel'; panel.id = 'tsRefFinder';
    panel.innerHTML = '<h3 class="subhead">Find references for this chapter</h3>' +
      '<p class="hint">The AI marks the sentences that need a source and suggests a PubMed search. OcuEd then finds <strong>real papers</strong> on PubMed and Europe PMC. Choose the paper that supports each sentence; OcuEd saves it to the project references in Vancouver style and puts the citation after the sentence. Numbers are given in order of first citation, and the reference list is made automatically in FOT.</p>' +
      '<div class="row-actions"><button class="btn small" type="button" id="tsFindRefs">Find references</button></div>' +
      '<div id="tsFindStatus" class="status-msg" role="status" aria-live="polite"></div><div id="tsFindResults" class="item-list"></div>' +
      '<p class="hint">Chapter text goes only to Cloudflare AI (free; it does not train on your text); only the short search words go to PubMed / Europe PMC. Do not include patient details.</p>';
    editor.appendChild(panel);
    $('tsFindRefs').addEventListener('click', findReferences);
  }
  const metaKey = m => (m.pmid ? 'pmid:' + m.pmid : m.doi ? 'doi:' + String(m.doi).toLowerCase() : 'title:' + String(m.title || '').toLowerCase().slice(0, 80));
  // Thesis Brain: the team's source preferences (databases, years, preferred / avoided journals, Indian first).
  const brainSources = () => (g.OcuEdThesisBrain ? g.OcuEdThesisBrain.sources().catch(() => null) : Promise.resolve(null));
  async function rememberChapter() {
    const ed = edState(), p = project(), body = $('manualThesisChapterBody');
    if (!g.OcuEdThesisBrain) return typeof manualThesisNotice === 'function' && manualThesisNotice('error', 'Reload the page to use the Thesis Brain.');
    if (!ed || !ed.chapterId || !body) return typeof manualThesisNotice === 'function' && manualThesisNotice('error', 'Open a chapter first.');
    const ch = ed.chapters.find(c => c.id === ed.chapterId) || {}, name = String(ch.title || 'Chapter').replace(/\s*·\s*v\d+\s*$/i, '');
    if (!confirm('Save "' + name + '" to the Thesis Brain as an approved example? The AI will copy its style in future theses. Check that it has no patient names or hospital numbers.')) return;
    const tmp = document.createElement('div'); tmp.innerHTML = typeof manualThesisSanitizeHtml === 'function' ? manualThesisSanitizeHtml(body.innerHTML) : '';
    tmp.querySelectorAll('p,li,h2,h3,h4,tr,br').forEach(n => n.insertAdjacentText('afterend', '\n'));
    try {
      await g.OcuEdThesisBrain.remember(name + ' — ' + ((p && p.title) || 'thesis'), tmp.textContent, pid(), name);
      if (typeof manualThesisNotice === 'function') manualThesisNotice('success', '"' + name + '" saved to the Thesis Brain (Memory). Manage it in Thesis Studio → Thesis Brain.');
    } catch (e) { if (typeof manualThesisNotice === 'function') manualThesisNotice('error', e.message || errText(e)); }
  }
  async function literature(q, limit) {
    const pref = await brainSources();
    const data = await invoke('orie-literature', { action: 'search', query: { kind: 'topic', q: String(q).slice(0, 300), limit: Math.min(10, (limit || 5) + (pref && (pref.from_year || pref.avoid.length) ? 3 : 0)) }, providers: pref ? pref.databases : ['pubmed', 'europepmc'] });
    const groups = data.groups || (data.search && data.search.groups) || [];
    const list = groups.map(gr => {
      const best = gr.records.find(r => r.provider === 'pubmed') || gr.records[0]; const m = Object.assign({}, best.metadata);
      gr.records.forEach(r => { for (const k of ['doi', 'pmid', 'journal', 'year', 'volume', 'issue', 'pages', 'authors', 'abstract']) if ((!m[k] || (Array.isArray(m[k]) && !m[k].length)) && r.metadata[k]) m[k] = r.metadata[k]; });
      return m;
    }).filter(m => m.title);
    return (pref && g.OcuEdThesisBrain ? g.OcuEdThesisBrain.applySources(list, pref) : list).slice(0, limit ? limit : 3);
  }
  async function findReferences() {
    const st = $('tsFindStatus'), out = $('tsFindResults'), b = $('tsFindRefs'), ed = edState(), p = project();
    if (!pid() || !ed || !ed.chapterId) return say(st, 'error', 'Open a chapter first.');
    const blocks = chapterBlocks(); if (!blocks.length) return say(st, 'error', 'This chapter has no text yet.');
    const chapter = ed.chapters.find(c => c.id === ed.chapterId) || {};
    b.disabled = true; out.innerHTML = ''; say(st, 'info', 'Reading the chapter… (free AI, usually 10–40 seconds)');
    try {
      const paragraphs = blocks.map(el => el.textContent.replace(/\s+/g, ' ').trim());
      const r = await assist('citation_plan', { chapter_title: chapter.title || $('manualThesisChapterTitle').value, thesis_title: p && p.title, paragraphs });
      const items = (r.result && r.result.items) || [];
      say(st, 'info', items.length + ' sentence' + (items.length === 1 ? '' : 's') + ' need a source. Searching PubMed for real papers…');
      const rows = [];
      for (let i = 0; i < items.length; i++) {
        say(st, 'info', 'Searching PubMed ' + (i + 1) + ' of ' + items.length + '…');
        let papers = []; try { papers = await literature(items[i].query); } catch (e) { papers = []; }
        rows.push(Object.assign({}, items[i], { papers, el: blocks[items[i].paragraph], text: paragraphs[items[i].paragraph] }));
      }
      S.finder = { chapterId: ed.chapterId, rows };
      const Q = g.OcuEdManualThesisQuality;
      out.innerHTML = rows.map((row, i) => '<div class="item"><div style="flex:1;min-width:0"><div><strong>“' + E(row.sentence.length > 220 ? row.sentence.slice(0, 220) + '…' : row.sentence) + '”</strong></div><div class="muted">Search: ' + E(row.query) + '</div>' +
        (row.papers.length ? row.papers.map((m, j) => '<div class="item"><div style="flex:1;min-width:0"><div>' + E(Q && Q.vancouverFromMetadata ? Q.vancouverFromMetadata(m) : m.title) + '</div>' +
          (m.pmid ? '<a href="https://pubmed.ncbi.nlm.nih.gov/' + E(m.pmid) + '/" target="_blank" rel="noopener">Open in PubMed</a>' : m.doi ? '<a href="https://doi.org/' + E(m.doi) + '" target="_blank" rel="noopener">Open DOI</a>' : '') + '</div>' +
          '<button class="btn small ghost" type="button" data-ts-pick="' + i + ':' + j + '" aria-pressed="false">Use this paper</button></div>').join('')
          : '<p class="muted">No paper found for this search. Add one by hand in References, or rewrite the sentence.</p>') + '</div></div>').join('') +
        (rows.some(r2 => r2.papers.length) ? '<label class="check"><input type="checkbox" id="tsRefChecked" style="flex:none"> I opened the chosen papers and they support the sentences (title, authors and year checked against PubMed). Save them as verified.</label>' +
          '<div class="row-actions"><button class="btn small" type="button" id="tsAddRefs">Add chosen references and citations</button></div>' : '');
      if ($('tsAddRefs')) $('tsAddRefs').addEventListener('click', addPicked);
      out.querySelectorAll('[data-ts-pick]').forEach(btn => btn.addEventListener('click', () => {
        const on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false'); btn.className = 'btn small' + (on ? '' : ' ghost'); btn.textContent = on ? 'Selected ✓' : 'Use this paper';
      }));
      say(st, 'success', 'Choose “Use this paper” for the paper that supports each sentence, then tap “Add chosen references and citations”. Search results are not verification until you check them.');
    } catch (e) { say(st, 'error', e.message); }
    finally { b.disabled = false; }
  }
  function insertCitationAfter(el, sentence, ids, onlyNew) {
    // Find where the sentence ends in the element's text and put a citation marker there.
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const nodes = []; let raw = '';
    while (walker.nextNode()) { const n = walker.currentNode; if (n.parentNode && n.parentNode.closest && n.parentNode.closest('sup[data-manual-cite]')) continue; nodes.push({ n, start: raw.length }); raw += n.nodeValue; }
    let end = sentenceEnd(raw, sentence); if (end < 0) return false;
    const after = raw.slice(end); const p2 = after.match(/^[.!?;:]/); if (p2) end += 1;
    const hit = nodes.find(x => end >= x.start && end <= x.start + x.n.nodeValue.length); if (!hit) return false;
    const node = hit.n, offset = end - hit.start;
    const next = offset === node.nodeValue.length ? node.nextSibling : null;
    if (next && next.nodeType === 1 && next.matches && next.matches('sup[data-manual-cite]')) {
      if (onlyNew) return false;
      const merged = [...new Set(next.dataset.manualCite.split(',').concat(ids))]; next.dataset.manualCite = merged.join(','); return true;
    }
    const tail = node.splitText(offset);
    const sup = document.createElement('sup'); sup.dataset.manualCite = ids.join(','); sup.textContent = '?';
    tail.parentNode.insertBefore(sup, tail); return true;
  }
  async function saveReference(m, verified) {
    const Q = g.OcuEdManualThesisQuality, ini = Q && Q.initials ? Q.initials : (x => String(x || '').split(/\s+/).map(w => w[0] || '').join(''));
    const authors = (m.authors || []).filter(a => a && a.family).map(a => (a.family + ' ' + ini(a.given)).trim()).join(', ') || null;
    const row = { project_id: pid(), authors, title: m.title || null, journal: m.journal || null, pub_year: Number(m.year || m.online_year) || null, volume: m.volume || null, issue: m.issue || null, pages: m.pages || null,
      doi: m.doi || null, pmid: m.pmid ? String(m.pmid) : null, url: m.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + m.pmid + '/' : (m.doi ? 'https://doi.org/' + m.doi : null),
      vancouver_text: Q && Q.vancouverFromMetadata ? Q.vancouverFromMetadata(m) : String(m.title || ''),
      // 'auto': the record itself came from PubMed / Europe PMC, but nobody has read the paper yet. That is 'partially verified', never 'verified'.
      verification_status: verified === 'auto' ? 'partially_verified' : verified ? 'verified' : 'unverified',
      verification_note: verified === 'auto' ? 'Added automatically. The record was found in ' + (m.pmid ? 'PubMed (PMID ' + m.pmid + ')' : 'Europe PMC' + (m.doi ? ' (DOI ' + m.doi + ')' : '')) + '. Nobody has yet read the paper to confirm that it supports the sentence.' : verified ? 'Checked against ' + (m.pmid ? 'PubMed PMID ' + m.pmid : m.doi ? 'DOI ' + m.doi : 'the publisher record') + ' (title, authors, year) by the administrator when adding it from Find references.' : null };
    // Reuse the reference if this project already has the paper (same PMID, DOI or title).
    const existing = (Q && Q.references ? Q.references() : []).find(r => (row.pmid && r.pmid === row.pmid) || (row.doi && String(r.doi || '').toLowerCase() === row.doi.toLowerCase()) || (row.title && String(r.title || '').toLowerCase() === row.title.toLowerCase()));
    if (existing) return existing.id;
    const { data, error } = await client.from('manual_thesis_references').insert(row).select('id').single();
    if (!error) return data.id;
    if (error.code === '23505') {
      const q2 = client.from('manual_thesis_references').select('id').eq('project_id', pid());
      const { data: d2 } = await (row.pmid ? q2.eq('pmid', row.pmid) : q2.ilike('doi', row.doi || '')).limit(1);
      if (d2 && d2[0]) return d2[0].id;
    }
    throw new Error('A reference could not be saved. ' + errText(error));
  }
  async function addPicked() {
    const st = $('tsFindStatus'), b = $('tsAddRefs'), ed = edState(), F = S.finder;
    if (!F || !ed || ed.chapterId !== F.chapterId) return say(st, 'error', 'The chapter changed; tap Find references again.');
    const picks = [...document.querySelectorAll('[data-ts-pick][aria-pressed="true"]:not([disabled])')].map(x => x.dataset.tsPick.split(':').map(Number));
    if (!picks.length) return say(st, 'error', 'Choose “Use this paper” for at least one paper.');
    const verified = !!($('tsRefChecked') && $('tsRefChecked').checked);
    b.disabled = true; say(st, 'info', 'Saving references…');
    try {
      const byRow = new Map(); const saved = new Map();
      for (const [i, j] of picks) {
        const m = F.rows[i].papers[j]; const key = metaKey(m);
        if (!saved.has(key)) saved.set(key, await saveReference(m, verified));
        if (!byRow.has(i)) byRow.set(i, []); byRow.get(i).push(saved.get(key));
      }
      let placed = 0, missed = 0;
      byRow.forEach((ids, i) => {
        const row = F.rows[i];
        const el = row.el && row.el.isConnected && row.el.textContent.replace(/\s+/g, ' ').trim() === row.text ? row.el : chapterBlocks().find(x => x.textContent.replace(/\s+/g, ' ').includes(row.sentence));
        if (el && insertCitationAfter(el, row.sentence, ids)) placed++; else missed++;
      });
      if (placed) { ed.dirty = true; $('manualThesisChapterBody').dispatchEvent(new Event('input', { bubbles: true })); }
      const Q = g.OcuEdManualThesisQuality; if (Q && Q.reloadReferences) await Q.reloadReferences();
      say(st, missed ? 'info' : 'success', saved.size + ' reference' + (saved.size === 1 ? '' : 's') + ' saved' + (verified ? ' as verified' : ' as unverified') + '; ' + placed + ' citation' + (placed === 1 ? '' : 's') + ' placed in the text' + (missed ? '; ' + missed + ' sentence(s) changed since the search, so cite them by hand' : '') + '. Tap “Save revision” to keep the chapter. Numbers appear in FOT.');
      document.querySelectorAll('[data-ts-pick][aria-pressed="true"]').forEach(x => { x.disabled = true; x.textContent = 'Added ✓'; });
    } catch (e) { say(st, 'error', e.message); }
    finally { b.disabled = false; }
  }

  // ---------------------------------------------------------------- 4b. AI help for the sample-size calculator (Statistics page)
  const SS_LABEL = { sample_size_proportion: 'Single proportion', sample_size_mean: 'Single mean', sample_size_two_proportions: 'Two independent proportions', sample_size_two_means: 'Two independent means', sample_size_paired_mean: 'Paired mean difference (before–after)', sample_size_correlation: 'Correlation' };
  const SS_FIELD = { p: 'Expected proportion', precision: 'Absolute precision', sd: 'Standard deviation', difference: 'Minimum difference to detect', p1: 'Proportion, group 1', p2: 'Proportion, group 2', sd_difference: 'SD of the paired differences', r: 'Expected correlation' };
  function installSampleAi() {
    const form = $('statsSampleForm'); if (!form || $('tsSampleAi')) return;
    const box = document.createElement('div'); box.id = 'tsSampleAi';
    box.innerHTML = '<div class="field"><label for="tsSampleQuestion">AI help: describe the study (research question, design and main outcome)</label><textarea id="tsSampleQuestion" rows="3" maxlength="1200" placeholder="e.g. Change in IOP 1 hour after Nd:YAG capsulotomy compared with before the laser, prospective study"></textarea></div>' +
      '<div class="row-actions"><button class="btn small" type="button" id="tsSampleAiGo">AI: suggest method and values</button></div>' +
      '<div id="tsSampleAiStatus" class="status-msg" role="status" aria-live="polite"></div><div id="tsSampleAiOut" class="item-list"></div>' +
      '<p class="hint">The AI chooses the formula and takes expected values only from real PubMed / Europe PMC abstracts, quoted word for word; OcuEd does the calculation. The study description goes only to Cloudflare AI; only search words go to PubMed. Check each value against the paper before you use it.</p>';
    form.parentNode.insertBefore(box, form);
    $('tsSampleAiGo').addEventListener('click', sampleAi);
  }
  async function sampleAi() {
    const st = $('tsSampleAiStatus'), out = $('tsSampleAiOut'), b = $('tsSampleAiGo'), q = ($('tsSampleQuestion').value || '').trim();
    if (q.length < 10) return say(st, 'error', 'Describe the study first (research question, design and main outcome).');
    b.disabled = true; out.innerHTML = ''; say(st, 'info', 'Searching PubMed for earlier studies…');
    try {
      const papers = (await literature(q, 8)).filter(m => m.abstract);
      if (!papers.length) throw new Error('No published abstracts were found for this description. Try shorter, clearer words (disease, test, outcome).');
      const Q = g.OcuEdManualThesisQuality;
      const sources = papers.map(m => ({ citation: Q && Q.vancouverFromMetadata ? Q.vancouverFromMetadata(m) : m.title, doi: m.doi || null, pmid: m.pmid ? String(m.pmid) : null, abstract: String(m.abstract).slice(0, 900) }));
      say(st, 'info', 'Reading ' + sources.length + ' abstracts… (free AI, usually 10–40 seconds)');
      const r = await assist('sample_size_help', { question: q, sources });
      const x = r.result || {};
      const sel = $('statsSampleMethod'); sel.value = x.method; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(res => setTimeout(res, 50));
      const f = $('statsSampleForm'), set = (n, v) => { const el = f.elements[n]; if (el && v !== undefined && v !== null && v !== '') el.value = String(v); };
      (x.values || []).forEach(v => set(v.field, v.value));
      set('alpha', x.alpha); set('power', x.power); set('nonresponse', x.nonresponse); if (f.elements.design_effect && !f.elements.design_effect.value) f.elements.design_effect.value = '1';
      out.innerHTML = '<div class="item"><div style="flex:1;min-width:0"><strong>Method: ' + E(SS_LABEL[x.method] || x.method) + '</strong><div class="muted">' + E(x.why || '') + '</div></div></div>' +
        (x.values || []).map(v => '<div class="item"><div style="flex:1;min-width:0"><strong>' + E(SS_FIELD[v.field] || v.field) + ' = ' + E(v.value) + '</strong><div class="muted">“' + E(v.quote) + '” — ' + E(v.citation) + '</div></div></div>').join('') +
        ((x.missing || []).length || (x.needs_decision || []).length ? '<div class="item"><div style="flex:1;min-width:0"><strong>You decide</strong><div class="muted">' + E((x.missing || []).map(k => SS_FIELD[k] || k).join(', ')) + (x.needs_decision && x.needs_decision.length ? ' — ' + E(x.needs_decision.join(' ')) : '') + '</div></div></div>' : '') +
        '<div class="item"><div style="flex:1;min-width:0"><div class="muted">Confidence ' + E(x.alpha === '0.01' ? '99%' : x.alpha === '0.10' ? '90%' : '95%') + (x.power ? ', power ' + E(Math.round(Number(x.power) * 100)) + '%' : '') + ', non-response allowance ' + E(Math.round(Number(x.nonresponse) * 100)) + '% (usual values; change them if your guide prefers). Add the papers above to the thesis references.</div></div></div>';
      say(st, 'success', 'Calculator filled. Check the values, fill anything under “You decide”, then tap Calculate sample size. ' + (r.warnings || []).join(' '));
    } catch (e) { say(st, 'error', e.message); }
    finally { b.disabled = false; }
  }

  // ---------------------------------------------------------------- 4c. make the master chart on the website (Statistics page)
  // A simple grid: one row per patient. Kept as a draft on this device only; "Save as dataset" sends it through the
  // existing upload checks (de-identification, hash, validation). Patient values are never sent to any AI.
  const MC = { cols: ['study_code', 'age_years', 'sex', 'group', 'outcome'], rows: [] };
  const mcKey = () => 'ocued.masterchart.' + (($('statsProject') && $('statsProject').value) || 'none');
  function mcStore() { try { localStorage.setItem(mcKey(), JSON.stringify(MC)); } catch (_) { /* storage off: still works for this visit */ } }
  function mcLoad() {
    let d = null; try { d = JSON.parse(localStorage.getItem(mcKey()) || 'null'); } catch (_) { d = null; }
    if (d && Array.isArray(d.cols) && d.cols.length && Array.isArray(d.rows)) { MC.cols = d.cols.map(String); MC.rows = d.rows.map(r => MC.cols.map((_, i) => String((r || [])[i] ?? ''))); }
    else { MC.cols = ['study_code', 'age_years', 'sex', 'group', 'outcome']; MC.rows = []; }
  }
  const mcCode = n => 'S' + String(n).padStart(3, '0');
  function mcRender() {
    const box = $('tsMcGrid'); if (!box) return;
    const head = '<tr><th>#</th>' + MC.cols.map((c, i) => '<th><input data-mc-col="' + i + '" value="' + E(c) + '" aria-label="Column ' + (i + 1) + ' name"' + (i === 0 ? ' readonly' : '') + '>' + (i > 0 ? ' <button class="btn ghost small" type="button" data-mc-delcol="' + i + '" aria-label="Remove column ' + E(c) + '">×</button>' : '') + '</th>').join('') + '<th></th></tr>';
    const body = MC.rows.map((r, ri) => '<tr><td>' + (ri + 1) + '</td>' + r.map((v, ci) => '<td><input data-mc-r="' + ri + '" data-mc-c="' + ci + '" value="' + E(v) + '" aria-label="Row ' + (ri + 1) + ' ' + E(MC.cols[ci]) + '"></td>').join('') + '<td><button class="btn ghost small" type="button" data-mc-delrow="' + ri + '" aria-label="Remove row ' + (ri + 1) + '">×</button></td></tr>').join('');
    box.innerHTML = '<table class="stats-table" style="min-width:' + Math.max(480, 150 * MC.cols.length) + 'px"><thead>' + head + '</thead><tbody>' + (body || '<tr><td colspan="' + (MC.cols.length + 2) + '" class="muted">No patients yet. Tap “Add patient”.</td></tr>') + '</tbody></table>';
    $('tsMcCount').textContent = MC.rows.length + ' patient' + (MC.rows.length === 1 ? '' : 's') + ', ' + MC.cols.length + ' columns';
  }
  function mcAddRow(focus) {
    let n = MC.rows.length + 1; const used = new Set(MC.rows.map(r => r[0])); while (used.has(mcCode(n))) n++;
    MC.rows.push(MC.cols.map((_, i) => (i === 0 ? mcCode(n) : ''))); mcStore(); mcRender();
    if (focus) { const el = document.querySelector('#tsMcGrid input[data-mc-r="' + (MC.rows.length - 1) + '"][data-mc-c="1"]'); if (el) el.focus(); }
  }
  function mcColName(v) { return String(v || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50); }
  function installMasterChartGrid() {
    const form = $('statsUploadForm'); if (!form || $('tsMcPanel')) return;
    const panel = document.createElement('details'); panel.id = 'tsMcPanel'; panel.className = 'stats-paste-panel'; panel.open = true;
    panel.innerHTML = '<summary>Make the master chart here (no Excel needed)</summary>' +
      '<p class="hint">One row per patient. Use the study code (S001, S002…) instead of names, addresses or hospital numbers. The draft is kept on this device as you type; nothing is uploaded until you save. Patient values are never sent to any AI.</p>' +
      '<div class="row-actions"><button class="btn small" type="button" id="tsMcAddRow">Add patient</button><button class="btn ghost small" type="button" id="tsMcAddCol">Add column</button><button class="btn ghost small" type="button" id="tsMcFromProforma">Columns from Case Sheet Proforma</button></div>' +
      '<div id="tsMcStatus" class="status-msg" role="status" aria-live="polite"></div><p class="muted" id="tsMcCount"></p>' +
      '<div class="stats-table-wrap" id="tsMcGrid" tabindex="0" aria-label="Master chart grid (scroll sideways for more columns)"></div>' +
      '<div class="row-actions"><button class="btn" type="button" id="tsMcSave">Save as dataset</button><button class="btn ghost small" type="button" id="tsMcCsv">Download as CSV (Excel)</button><button class="btn ghost small" type="button" id="tsMcClear">Clear draft</button></div>';
    form.parentNode.insertBefore(panel, form);
    mcLoad(); mcRender();
    const st = $('tsMcStatus');
    $('statsProject') && $('statsProject').addEventListener('change', () => { mcLoad(); mcRender(); say(st, '', ''); });
    $('tsMcAddRow').addEventListener('click', () => mcAddRow(true));
    $('tsMcAddCol').addEventListener('click', () => { let n = MC.cols.length; while (MC.cols.includes('variable_' + n)) n++; MC.cols.push('variable_' + n); MC.rows.forEach(r => r.push('')); mcStore(); mcRender(); const el = document.querySelector('#tsMcGrid input[data-mc-col="' + (MC.cols.length - 1) + '"]'); if (el) { el.focus(); el.select(); } });
    $('tsMcFromProforma').addEventListener('click', async () => {
      try {
        const r = await proformaColumns(); if (r.error) return say(st, 'error', r.error);
        if (MC.rows.some(row => row.slice(1).some(v => String(v).trim())) && !confirm('Replace the columns? Values in columns that are not in the proforma will be removed.')) return;
        const old = MC.cols.slice(); MC.cols = r.cols; MC.rows = MC.rows.map(row => MC.cols.map(c => { const i = old.indexOf(c); return i >= 0 ? row[i] : ''; }));
        mcStore(); mcRender(); say(st, 'success', (MC.cols.length - 1) + ' columns taken from the Case Sheet Proforma. Names and hospital numbers are left out.');
      } catch (e) { say(st, 'error', errText(e)); }
    });
    const grid = $('tsMcGrid');
    grid.addEventListener('input', e => {
      const t = e.target; if (t.dataset.mcR !== undefined) { MC.rows[+t.dataset.mcR][+t.dataset.mcC] = t.value; mcStore(); }
    });
    grid.addEventListener('change', e => {
      const t = e.target; if (t.dataset.mcCol === undefined) return;
      const i = +t.dataset.mcCol, v = mcColName(t.value);
      if (!v || MC.cols.some((c, j) => j !== i && c === v)) { say(st, 'error', 'Each column needs a different, non-empty name.'); t.value = MC.cols[i]; return; }
      if (IDENTIFIER.test(t.value.trim()) || IDENTIFIER.test(v.replace(/_/g, ' '))) { say(st, 'error', '“' + t.value + '” would identify the patient. Use the study code column instead.'); t.value = MC.cols[i]; return; }
      MC.cols[i] = v; t.value = v; mcStore(); mcRender(); say(st, '', '');
    });
    grid.addEventListener('keydown', e => {
      const t = e.target; if (e.key !== 'Enter' || t.dataset.mcR === undefined) return; e.preventDefault();
      const r = +t.dataset.mcR + 1, c = t.dataset.mcC; if (r >= MC.rows.length) mcAddRow(false);
      const n = document.querySelector('#tsMcGrid input[data-mc-r="' + r + '"][data-mc-c="' + c + '"]'); if (n) n.focus();
    });
    grid.addEventListener('click', e => {
      const dr = e.target.closest('[data-mc-delrow]'), dc = e.target.closest('[data-mc-delcol]');
      if (dr) { const i = +dr.dataset.mcDelrow; if (MC.rows[i].slice(1).some(v => String(v).trim()) && !confirm('Remove patient ' + MC.rows[i][0] + '?')) return; MC.rows.splice(i, 1); mcStore(); mcRender(); }
      if (dc) { const i = +dc.dataset.mcDelcol; if (MC.rows.some(r => String(r[i]).trim()) && !confirm('Remove the column “' + MC.cols[i] + '” and its values?')) return; MC.cols.splice(i, 1); MC.rows.forEach(r => r.splice(i, 1)); mcStore(); mcRender(); }
    });
    const filled = () => MC.rows.filter(r => r.slice(1).some(v => String(v).trim()));
    const tsv = rows => [MC.cols, ...rows].map(r => r.map(v => { const x = String(v ?? '').replace(/\t/g, ' '); return /["\r\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join('\t')).join('\n');
    $('tsMcCsv').addEventListener('click', () => {
      const blob = new Blob(['\uFEFF' + [MC.cols, ...filled()].map(r => csvLine(r.map(String))).join('\r\n') + '\r\n'], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'master-chart.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('tsMcClear').addEventListener('click', () => { if (!confirm('Clear this draft master chart on this device?')) return; MC.rows = []; mcStore(); mcRender(); });
    $('tsMcSave').addEventListener('click', () => {
      const rows = filled();
      if (!$('statsProject').value) return say(st, 'error', 'Choose the project at the top of the page first.');
      if (!rows.length) return say(st, 'error', 'Add at least one patient with values.');
      const codes = rows.map(r => String(r[0]).trim()); const dup = codes.find((c, i) => !c || codes.indexOf(c) !== i);
      if (dup !== undefined) return say(st, 'error', dup ? 'The study code ' + dup + ' is used twice.' : 'Every patient needs a study code.');
      $('statsPasteGrid').value = tsv(rows);
      const name = form.elements.display_name; if (!name.value.trim()) name.value = 'Master chart (' + rows.length + ' patients, ' + new Date().toISOString().slice(0, 10) + ')';
      $('statsPreparePaste').click();
      say(st, 'success', 'Ready: ' + rows.length + ' patients. Now tick “I confirm … de-identified” below and press Upload master chart. Your draft stays here for corrections.');
      const box = form.elements.deidentified_attested; if (box) { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); box.focus(); }
    });
  }

  // ---------------------------------------------------------------- 5. front pages in FOT
  let decorating = false;
  async function decorateFot() {
    const host = $('manualThesisFotDocument'); if (!host || decorating) return;
    const inner = host.querySelector('.manual-thesis-fot-inner'); if (!inner || inner.dataset.tsDecorated) return;
    decorating = true;
    try {
      await loadSettings();
      if (!S.available) return;
      const s = S.settings; inner.dataset.tsDecorated = '1';
      if (!s.details.guide_name && !s.details.candidate && !s.rules.preset) return; // nothing entered yet: keep the existing cover
      const text = [...inner.querySelectorAll('.manual-thesis-fot-chapter')].map(x => x.textContent).join(' ');
      const fp = frontPages(s, project(), detectAbbreviations(text), E);
      const cover = inner.querySelector('.manual-thesis-fot-cover');
      if (cover && fp.hasTitle) cover.innerHTML = fp.titleHtml;
      const holder = document.createElement('div'); holder.innerHTML = fp.sections.join('');
      const after = cover ? cover.nextSibling : inner.firstChild;
      [...holder.children].forEach(sec => inner.insertBefore(sec, after));
    } finally { decorating = false; }
  }

  // Used by the simple view (assets/js/thesis-easy.js).
  g.OcuEdThesisTools = { assist, literature, saveReference, insertCitationAfter, loadSettings, saveSettings, decorateFot, DETAIL_FIELDS };

  // ---------------------------------------------------------------- install
  function install() {
    installChapterTools(); installFinder(); installSampleAi(); installMasterChartGrid();
    const detail = $('manualThesisProjectDetail');
    if (detail && !detail.dataset.tsObserved) {
      detail.dataset.tsObserved = '1';
      const check = () => { if (!detail.hidden && pid()) onProjectShown().catch(e => console.warn('Thesis Studio:', e)); };
      new MutationObserver(check).observe(detail, { attributes: true, attributeFilter: ['hidden'] });
      const title = $('manualThesisDetailTitle'); if (title) new MutationObserver(check).observe(title, { childList: true, characterData: true, subtree: true });
      check();
    }
    const fot = $('manualThesisFotDocument');
    if (fot && !fot.dataset.tsObserved) { fot.dataset.tsObserved = '1'; new MutationObserver(() => decorateFot().catch(e => console.warn('Thesis Studio FOT:', e))).observe(fot, { childList: true }); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  g.addEventListener && g.addEventListener('ocued:admin-ready', install);
  setTimeout(install, 1500);
})();
