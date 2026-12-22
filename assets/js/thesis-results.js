/* OcuEd: Results chapter from a master chart (admin only, runs in the browser, no AI).
 * plan()  reads the column headings and decides what each column is (age, sex, eye, category, visual acuity,
 *         one measurement, or the same measurement at several visits).
 * build() turns that plan into tables, graph data and one factual sentence per table.
 * Every number comes from the uploaded rows. The tests are those of thesis-statistics.js (OcuStatsEngine).
 * Names, hospital numbers and other identifiers are never used. */
(function () {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const missing = v => ['', 'na', 'n/a', 'nil', 'null', 'none', '.', '-', '--', 'nan'].includes(String(v ?? '').trim().toLowerCase());
  const toNumber = v => { if (missing(v)) return null; const m = String(v).trim().replace(/,(?=\d{3}\b)/g, '').match(/^(-?\d+(?:\.\d+)?)\s*(?:[a-zA-Zµμ%²]+(?:\/[a-zA-Zµμ]+²?2?)?\.?)?$/); return m ? Number(m[1]) : null; };
  const words = h => String(h || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_\-.,:;/]+/g, ' ').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/\s+/g, ' ').trim();
  const f1 = n => n.toFixed(1), f2 = n => n.toFixed(2);
  const fp = p => p < 0.001 ? '<0.001' : p.toFixed(3);
  const pText = p => p < 0.001 ? 'p < 0.001' : 'p = ' + p.toFixed(3);
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  const UNIT = /\(\s*(µm|μm|um|microns?|mm ?hg|cells?\s*\/\s*mm ?[2²]?|mm|cm|%|years?|yrs?|mj|minutes?|mins?|d|dioptres?|diopters?|days?|months?|weeks?|kg|mg\/dl)\s*\)/i;
  const KNOWN = [
    [/\b(cct|central corneal thickness|pachymetry)\b/, 'Central corneal thickness', 'µm'],
    [/\b(ecd|ecc|endothelial cell (density|count)|endothelial count|cell density)\b/, 'Endothelial cell density', 'cells/mm²'],
    [/\b(iop|intra ?ocular pressure)\b/, 'Intraocular pressure', 'mmHg'],
    [/\b(cv|coefficient of variation)\b/, 'Coefficient of variation', '%'],
    [/\b(hex|hexagonality)\b/, 'Hexagonality', '%'],
  ];
  const SKIP = [
    [/\b(name|address|phone|mobile|contact|uhid|mrd|mrn|aadhaa?r|abha|email|e mail|dob|date of birth|(ip|op|ipd|opd|hospital|registration|reg) ?(no|number|id)?)\b/, 'identifies the patient'],
    [/^(s|sl|sr|serial) ?(no|number)?$/, 'serial number'],
    [/\bdate\b/, 'date'],
  ];
  const isCode = w => /\b(code|study id|patient id|case id|subject id|case no|patient no|study no)\b/.test(w) || /^(id|patient|case)$/.test(w);

  // The visit named in a heading, e.g. "CCT day 1", "ECD_8_weeks", "IOP after 1 hour", "Pre-op CCT".
  function timeOf(header) {
    let w = words(String(header).replace(UNIT, ' ')).replace(/\b(\d+) (st|nd|rd|th)\b/g, '$1'), m;
    const unit = (n, u, days) => ({ order: n * days, label: (u === 'day' ? 'Day ' + n : n + ' ' + u + (n === 1 ? '' : 's')) });
    const take = (re, fn) => { m = w.match(re); if (!m) return null; const t = fn(m); w = w.replace(re, ' '); return t; };
    const t = take(/\bimmediate(ly)?\b/, () => ({ order: 0.001, label: 'Immediately after' })) ||
      take(/\b(\d+) (hours?|hrs?|h)\b/, x => unit(+x[1], 'hour', 1 / 24)) ||
      take(/\b(?:day|pod|d) (\d+)\b/, x => unit(+x[1], 'day', 1)) || take(/\b(\d+) (?:days?|d)\b/, x => unit(+x[1], 'day', 1)) ||
      take(/\b(\d+) (?:weeks?|wks?|w)\b/, x => unit(+x[1], 'week', 7)) || take(/\b(?:weeks?|wks?|w) (\d+)\b/, x => unit(+x[1], 'week', 7)) ||
      take(/\b(\d+) (?:months?|mths?|mo)\b/, x => unit(+x[1], 'month', 30)) || take(/\b(?:months?|mths?) (\d+)\b/, x => unit(+x[1], 'month', 30)) ||
      take(/\b(pre ?op(erative(ly)?)?|pre|before|baseline|initial)\b/, () => ({ order: -1, label: 'Before' })) ||
      take(/\b(post ?op(erative(ly)?)?|post|after|final)\b/, () => ({ order: 1e6, label: 'After' }));
    const base = w.replace(/\((.*?)\)/g, ' $1 ').replace(/\b(pre|post|op|operative|operatively|preoperative|postoperative|before|after|at|on|the|of|surgery|sics|laser|procedure|treatment|follow|up|visit|value|reading|um|µm|mmhg|mm hg|cells mm 2|cells mm²|cells mm)\b/g, ' ').replace(/\s+/g, ' ').trim();
    return { time: t, base };
  }
  function nameOf(base, header) {
    for (const [re, name, unit] of KNOWN) if (re.test(base)) return { name, unit };
    const u = String(header).match(UNIT);
    return { name: cap(base || words(header)), unit: u ? u[1].replace(/^um$|^microns?$/i, 'µm') : '' };
  }
  const VA = /^(?:[1-6]|20)\s*\/\s*\d+(?:\.\d+)?\s*p?(?:\s*\(?p\)?)?$|^(?:cf|fc|hm|pl|npl|lp|nlp|cfcf|hmcf)\b/i;
  const VA_BANDS = ['6/6 – 6/18', '<6/18 – 6/60', '<6/60 – 3/60', '<3/60'];
  function vaBand(v) {
    const m = String(v).match(/(\d+)\s*\/\s*(\d+(?:\.\d+)?)/); const d = m ? Number(m[1]) / Number(m[2]) : 0;
    return VA_BANDS[d >= 6 / 18 - 1e-9 ? 0 : d >= 0.1 - 1e-9 ? 1 : d >= 0.05 - 1e-9 ? 2 : 3];
  }
  const tidySex = v => /^m(ale)?$/i.test(v) ? 'Male' : /^f(emale)?$/i.test(v) ? 'Female' : cap(String(v).trim());
  const tidyEye = v => /^(re|r|od|right|right eye)$/i.test(v) ? 'Right eye' : /^(le|l|os|left|left eye)$/i.test(v) ? 'Left eye' : /^(be|ou|both|both eyes)$/i.test(v) ? 'Both eyes' : cap(String(v).trim());
  const tidyAny = v => /^y(es)?$/i.test(v) ? 'Yes' : /^n(o)?$/i.test(v) ? 'No' : cap(String(v).trim());

  function plan(headers, rows) {
    const cols = headers.map((h, i) => ({ h: String(h), i, w: words(h), v: rows.map(r => r[i]) }));
    const out = { n: rows.length, codeCol: null, repeatedPatients: 0, singles: [], series: [], skipped: [], notes: [] };
    const timed = new Map();
    for (const c of cols) {
      const have = c.v.filter(x => !missing(x)).map(x => String(x).trim());
      if (isCode(c.w)) { if (out.codeCol === null) { out.codeCol = c.i; out.repeatedPatients = have.length - new Set(have).size; } continue; }
      const skip = SKIP.find(([re]) => re.test(c.w)); if (skip) { out.skipped.push({ h: c.h, why: skip[1] }); continue; }
      if (!have.length) { out.skipped.push({ h: c.h, why: 'empty column' }); continue; }
      const nums = c.v.map(toNumber), okNum = nums.filter(x => x !== null).length, uniq = new Set(have.map(x => x.toLowerCase())).size;
      const { time, base } = timeOf(c.h), nm = nameOf(base, c.h);
      const item = { h: c.h, i: c.i, time, base, name: nm.name, unit: nm.unit };
      if (have.filter(x => VA.test(x)).length >= have.length * 0.8) { out.singles.push(Object.assign(item, { kind: 'va' })); continue; }
      const numeric = okNum >= have.length * 0.8;
      if (numeric && okNum < have.length) out.notes.push((have.length - okNum) + ' value(s) in “' + c.h + '” could not be read as numbers and were left out.');
      if (/^age\b/.test(c.w) && numeric) { out.singles.unshift(Object.assign(item, { kind: 'age' })); continue; }
      if (/^(sex|gender)\b/.test(c.w)) { out.singles.push(Object.assign(item, { kind: 'cat', name: 'Gender', tidy: tidySex })); continue; }
      if (/^((study|operated|affected) )?(eye|laterality|side)\b/.test(c.w) && uniq <= 6) { out.singles.push(Object.assign(item, { kind: 'cat', name: 'Laterality', tidy: tidyEye })); continue; }
      if (numeric && time) { const k = nm.name.toLowerCase(); if (!timed.has(k)) timed.set(k, []); timed.get(k).push(item); continue; }
      if (numeric && uniq > 6) { out.singles.push(Object.assign(item, { kind: 'num' })); continue; }
      if (uniq <= 12) { out.singles.push(Object.assign(item, { kind: 'cat', name: item.name + (time ? ' (' + time.label.toLowerCase() + ')' : ''), tidy: tidyAny })); continue; }
      out.skipped.push({ h: c.h, why: 'free text' });
    }
    for (const items of timed.values()) {
      const seen = new Set(), list = items.sort((a, b) => a.time.order - b.time.order).filter(x => !seen.has(x.time.order) && seen.add(x.time.order));
      items.filter(x => !list.includes(x)).forEach(x => out.skipped.push({ h: x.h, why: 'same visit as another column' }));
      if (list.length > 1) out.series.push({ name: list[0].name, unit: list[0].unit, visits: list.slice(0, 6), ecd: /endothelial cell density/i.test(list[0].name) });
      else out.singles.push(Object.assign(list[0], { kind: 'num', name: list[0].name + ' (' + list[0].time.label.toLowerCase() + ')' }));
    }
    const rank = { age: 0, cat: 1, va: 2, num: 3 };
    const catRank = s => s.name === 'Gender' ? 0 : s.name === 'Laterality' ? 1 : 2;
    out.singles.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.kind === 'cat' ? catRank(a) - catRank(b) : 0) || a.i - b.i);
    return out;
  }

  const table = (title, head, body) => '<table><caption>' + esc(title) + '</caption><thead><tr>' + head.map(x => '<th>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>' + body.map(r => '<tr>' + r.map(x => '<td>' + esc(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  function freq(title, label, cats, n, what) {
    const top = cats.reduce((a, b) => b[1] > a[1] ? b : a), tie = cats.filter(c => c[1] === top[1]).length > 1;
    return { title, html: table(title + ' (n = ' + n + ')', [label, 'n', 'Percentage'], cats.map(([k, c]) => [k, String(c), f1(100 * c / n)]).concat([['Total', String(n), '100.0']])),
      text: tie && cats.length > 1 ? cats.filter(c => c[1] === top[1]).map(c => c[0]).join(' and ') + ' were equally common, with ' + top[1] + ' of ' + n + ' (' + f1(100 * top[1] / n) + '%) each.' : 'The most common ' + what + ' was ' + top[0] + ', with ' + top[1] + ' of ' + n + ' (' + f1(100 * top[1] / n) + '%).',
      chart: { type: cats.length <= 2 ? 'pie' : 'bar', title, cats, n, xLabel: label, oneColour: true, subtitle: 'n = ' + n } };
  }
  const stat = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return { m, sd: a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : 0 }; };

  function build(headers, rows, engine, given) {
    const p = given || plan(headers, rows), sections = [], notes = p.notes.slice();
    const col = i => rows.map(r => r[i]);
    if (p.repeatedPatients) notes.push('Some study codes appear more than once (' + p.repeatedPatients + ' extra rows), so the p values allow for two eyes of the same patient.');
    for (const s of p.singles) {
      const raw = col(s.i);
      if (s.kind === 'age') {
        const a = raw.map(toNumber).filter(x => x !== null), st = stat(a), lo = Math.floor((Math.min(...a) - 1) / 10) * 10, cats = [];
        for (let d = lo; d < Math.max(...a); d += 10) { const c = a.filter(x => x > d && x <= d + 10).length; if (c || cats.length) cats.push([(d + 1) + '–' + (d + 10), c]); }
        while (cats.length && !cats[cats.length - 1][1]) cats.pop();
        const r = freq('Age distribution of the study population', 'Age (years)', cats, a.length, 'age group'); r.chart.type = 'bar';
        r.text = 'The mean age was ' + f2(st.m) + ' ± ' + f2(st.sd) + ' years (range ' + Math.min(...a) + '–' + Math.max(...a) + '). ' + r.text; sections.push(r);
      } else if (s.kind === 'cat') {
        const m = new Map(); raw.filter(x => !missing(x)).forEach(x => { const v = s.tidy(String(x).trim()), k = v.toLowerCase(); m.set(k, [m.has(k) ? m.get(k)[0] : v, (m.has(k) ? m.get(k)[1] : 0) + 1]); });
        const cats = [...m.values()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })); if (s.name === 'Gender') cats.sort((a, b) => (a[0] === 'Male' ? -1 : b[0] === 'Male' ? 1 : 0));
        const n = cats.reduce((x, c) => x + c[1], 0);
        sections.push(freq(s.name === 'Gender' ? 'Gender distribution of the study population' : s.name === 'Laterality' ? 'Laterality of the study eye' : 'Distribution of ' + s.name.toLowerCase(), s.name, cats, n, s.name === 'Gender' ? 'gender' : s.name === 'Laterality' ? 'side' : 'category'));
      } else if (s.kind === 'va') {
        const v = raw.filter(x => !missing(x)), cats = VA_BANDS.map(b => [b, v.filter(x => vaBand(x) === b).length]);
        const nm = /bcva|best/.test(s.base) ? 'Best corrected visual acuity' : /ucva|uncorrected/.test(s.base) ? 'Uncorrected visual acuity' : 'Visual acuity';
        const r = freq(nm + (s.time ? ' – ' + s.time.label.toLowerCase() : ''), 'Visual acuity', cats, v.length, 'range of visual acuity'); r.chart.type = 'bar'; sections.push(r);
      }
    }
    for (const s of p.series) {
      const names = s.visits.map((_, i) => 't' + i), key = 'patient';
      const clean = rows.map(r => s.visits.map(v => toNumber(r[v.i]))), full = clean.map((r, i) => [r, p.codeCol === null ? '' : rows[i][p.codeCol]]).filter(([r]) => r.every(x => x !== null));
      if (full.length < 3) { notes.push('“' + s.name + '” needs at least 3 patients with every visit filled in; it was left out.'); continue; }
      const parsed = { headers: names.concat(key), rows: full.map(([r, c], i) => r.map(String).concat(missing(c) ? 'row' + i : String(c))) };
      const st = names.map((_, j) => stat(full.map(([r]) => r[j]))), k = names.length, twoEyes = new Set(parsed.rows.map(r => r[k])).size < full.length;
      const base = s.visits[0].time.label, unit = s.unit ? ' (' + s.unit + ')' : '';
      const pairs = names.slice(1).map((nm, j) => {
        const vars = { variable_a: nm, variable_b: names[0] }; if (twoEyes) vars.cluster_id = key;
        const r = engine.analyse(parsed, 'paired_t', vars).results; return { diff: r.mean_difference, p: Math.min(1, r.p_value * (k - 1)), j: j + 1 };
      });
      const loss = s.ecd ? names.map((_, j) => stat(full.map(([r]) => 100 * (r[0] - r[j]) / r[0])).m) : null;
      const head = ['Visit', 'Mean ± SD' + unit, 'Change from ' + base.toLowerCase()].concat(loss ? ['Cell loss (%)'] : []).concat(['p value']);
      const body = s.visits.map((v, j) => [v.time.label, f2(st[j].m) + ' ± ' + f2(st[j].sd), j ? (pairs[j - 1].diff > 0 ? '+' : '') + f2(pairs[j - 1].diff) : '–'].concat(loss ? [j ? f2(loss[j]) : '–'] : []).concat([j ? fp(pairs[j - 1].p) : '–']));
      const title = 'Mean ' + s.name.toLowerCase() + ' at different intervals', last = k - 1;
      let text = 'Mean ' + s.name.toLowerCase() + ' was ' + f2(st[0].m) + ' ± ' + f2(st[0].sd) + (s.unit ? ' ' + s.unit : '') + ' ' + phrase(s.visits[0]) + ' and ' + f2(st[last].m) + ' ± ' + f2(st[last].sd) + (s.unit ? ' ' + s.unit : '') + ' ' + phrase(s.visits[last]) + '.';
      if (loss) text += ' The mean ' + (loss[last] >= 0 ? 'endothelial cell loss' : 'gain in cell count') + ' ' + phrase(s.visits[last]) + ' was ' + f2(Math.abs(loss[last])) + '%.';
      const sig = pairs.filter(x => x.p < 0.05), non = pairs.filter(x => x.p >= 0.05), at = l => l.map(x => phrase(s.visits[x.j]) + ' (' + pText(x.p) + ')').join(', ');
      if (sig.length) text += ' The difference from the first reading was statistically significant ' + at(sig) + '.';
      if (non.length) text += ' It was not statistically significant ' + at(non) + '.';
      if (!twoEyes && k > 2) { const fr = engine.analyse(parsed, 'friedman', Object.fromEntries(names.map((nm, i) => ['measure_' + (i + 1), nm]))).results; if (Number.isFinite(fr.p_value)) text += ' The overall change across visits was tested with the Friedman test (χ² = ' + f2(fr.chi_square) + ', ' + pText(fr.p_value) + ').'; }
      text += ' p values are from the paired t-test' + (k > 2 ? ' with Bonferroni adjustment' : '') + (twoEyes ? ', allowing for two eyes of the same patient' : '') + '.';
      if (full.length < rows.length) text += ' ' + (rows.length - full.length) + ' of ' + rows.length + ' records without every visit were excluded from this analysis.';
      sections.push({ title, html: table(title + ' (n = ' + full.length + ')', head, body), text, chart: { type: 'line', title, points: s.visits.map((v, j) => ({ label: v.time.label, mean: st[j].m, sd: st[j].sd })), n: full.length, yLabel: s.name + unit, subtitle: 'Mean ± SD, n = ' + full.length } });
    }
    const nums = p.singles.filter(s => s.kind === 'num');
    if (nums.length) {
      const body = nums.map(s => { const a = col(s.i).map(toNumber).filter(x => x !== null), st = stat(a); return [s.name + (s.unit ? ' (' + s.unit + ')' : ''), String(a.length), f2(st.m) + ' ± ' + f2(st.sd), Math.min(...a) + ' – ' + Math.max(...a)]; });
      sections.push({ title: 'Other measurements', html: table('Other measurements', ['Measurement', 'n', 'Mean ± SD', 'Range'], body), text: '', chart: null });
    }
    return { sections, notes, skipped: p.skipped, n: rows.length };
  }
  function phrase(v) { const l = v.time.label; return /^(Before|After|Immediately)/.test(l) ? l.toLowerCase() : /^Day/.test(l) ? 'on ' + l.toLowerCase() : 'at ' + l; }

  g.OcuEdThesisResults = { plan, build, timeOf, toNumber, vaBand, words };
})();
