// Manual Thesis references, Vancouver citations and ORIE quality checks
// (assets/js/manual-thesis-quality.js) plus the chapter sanitizer from index.html.
// Simulated: runs the real code in a small DOM with no network or database.
// Usage: node tests/production/manual_thesis_quality.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument, Node } from '../lib/mini-dom.mjs';

const source = readFileSync(new URL('../../assets/js/manual-thesis-quality.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const ctx = { window: { __OcuEdQualityTest: true }, document: createDocument(''), console };
vm.runInNewContext(source, ctx);
const Q = ctx.window.OcuEdManualThesisQuality;
const plain = v => JSON.parse(JSON.stringify(v));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('PASS', name); };

const R1 = '11111111-1111-4111-8111-111111111111', R2 = '22222222-2222-4222-8222-222222222222', R3 = '33333333-3333-4333-8333-333333333333', R4 = '44444444-4444-4444-8444-444444444444';
const refs = [
  { id: R1, vancouver_text: 'Ref one. J A. 2020;1:1.', verification_status: 'verified' },
  { id: R2, vancouver_text: 'Ref two. J B. 2021;2:2.', verification_status: 'unverified' },
  { id: R3, vancouver_text: 'Ref three. J C. 2022;3:3.', verification_status: 'partially_verified', verification_note: 'DOI ok, pages differ' },
  { id: R4, vancouver_text: 'Ref four. J D. 2019;4:4.', verification_status: 'verified' }
];

check('Vancouver format from provider metadata, six authors then et al, nothing invented', () => {
  const v = Q.vancouverFromMetadata({ title: 'Central corneal thickness in glaucoma.', journal: 'Indian J Ophthalmol', year: '2021', volume: '69', issue: '3', pages: '512-8', doi: '10.4103/ijo.IJO_1_21',
    authors: [{ family: 'Rao', given: 'Asha K' }, { family: 'Shah', given: 'R' }, { family: 'Iyer', given: 'M' }, { family: 'Das', given: 'P' }, { family: 'Roy', given: 'S' }, { family: 'Sen', given: 'T' }, { family: 'Paul', given: 'Q' }] });
  assert.equal(v, 'Rao AK, Shah R, Iyer M, Das P, Roy S, Sen T, et al. Central corneal thickness in glaucoma. Indian J Ophthalmol. 2021;69(3):512-8. doi:10.4103/ijo.IJO_1_21');
  assert.equal(Q.vancouverFromMetadata({ title: 'Only a title' }), 'Only a title.');
});
check('citation labels compress ranges', () => {
  assert.equal(Q.citationLabel([1, 2, 3, 5]), '1–3,5');
  assert.equal(Q.citationLabel([4, 2]), '2,4');
  assert.equal(Q.citationLabel([7]), '7');
});

const SAMPLE = `<div class="manual-thesis-fot-inner"><div class="manual-thesis-fot-chapters">
<section class="manual-thesis-fot-chapter" data-manual-sort-order="0"><h1>INTRODUCTION</h1>
  <p>Glaucoma affects 3.5% of adults worldwide<sup data-manual-cite="${R2}">9</sup>. Earlier work agrees<sup data-manual-cite="${R1},${R2}">9</sup>.</p>
  <p>The prevalence in India is high. Opthalmology services are limited.</p>
  <h3>Orphan minor heading</h3><p>See Table 4 and Figure 1 for the the details.</p></section>
<section class="manual-thesis-fot-chapter" data-manual-sort-order="10"><h1>MATERIALS AND METHODS</h1><p>We studied n = 120 eyes of patients attending clinic over twelve months in the hospital department.</p></section>
<section class="manual-thesis-fot-chapter" data-manual-sort-order="20"><h1>RESULTS</h1><p>Of n = 118 eyes, 105% improved (p = 0.000) and p = 1.4 in another test.</p>
  <figure data-manual-placeholder="1"><p>[Figure placeholder: OCT]</p><figcaption>Figure 1 — OCT</figcaption></figure>
  <table><caption>Table 1 — Title to be completed</caption><tr><td>Enter data</td></tr></table></section>
<section class="manual-thesis-fot-chapter" data-manual-sort-order="30"><h1>DISCUSSION</h1><p>Our results agree with earlier reports<sup data-manual-cite="${R3}">9</sup>. Smith et al reported similar findings in 2019.</p>
  <p>We studied n equals many eyes of patients attending clinic over twelve months in the hospital department.</p></section>
<section class="manual-thesis-fot-chapter" data-manual-sort-order="40"><h1>REFERENCES</h1></section>
</div></div>`;

const doc = createDocument(SAMPLE).body;
const refsById = new Map(refs.map(r => [r.id, r]));
const citations = Q.numberCitations(doc, refsById);
check('citations are numbered in order of first appearance (Vancouver)', () => {
  assert.deepEqual(plain(citations.order), [R2, R1, R3]);
  const sups = doc.querySelectorAll('sup').map(s => s.textContent);
  assert.deepEqual(plain(sups), ['1', '1,2', '3']);
  assert.equal(citations.count, 3);
});
check('bibliography lists cited references in citation order', () => {
  const html = Q.bibliographyHtml(citations.order, refsById, esc);
  assert.equal(html, '<ol class="manual-thesis-bibliography"><li>Ref two. J B. 2021;2:2.</li><li>Ref one. J A. 2020;1:1.</li><li>Ref three. J C. 2022;3:3.</li></ol>');
});
check('unknown cited references are reported, not dropped silently', () => {
  const d = createDocument(`<p>x<sup data-manual-cite="${R1},99999999-9999-4999-8999-999999999999">0</sup></p>`).body;
  const c = Q.numberCitations(d, refsById);
  assert.deepEqual(plain(c.missing), ['99999999-9999-4999-8999-999999999999']);
  assert.equal(d.querySelector('sup').textContent, '1');
});

const chapters = [
  { id: 'c1', title: 'Introduction', content_html: '<p>x</p>', version_no: 2 },
  { id: 'c2', title: 'Materials and Methods', content_html: '<p>x</p>', version_no: 1 },
  { id: 'c3', title: 'Results', content_html: '<p>x</p>', version_no: 1 },
  { id: 'c4', title: 'Discussion', content_html: '<p>x</p>', version_no: 0 },
  { id: 'c5', title: 'References', content_html: '', version_no: 1 }
];
const report = Q.runQualityChecks({ doc, chapters, references: refs, citations, figures: [{ number: 1, label: 'OCT' }], tables: [{ number: 1, label: 'Title to be completed' }] });
const byId = Object.fromEntries(report.checks.map(c => [c.id, c]));
const items = id => plain(byId[id].items);

check('missing required sections are listed as warnings', () => {
  assert.equal(byId.structure.severity, 'warning');
  for (const s of ['aims and objectives', 'review of literature', 'conclusion', 'summary', 'annexures']) assert.ok(items('structure').includes('Missing section: ' + s), s);
  assert.ok(!items('structure').includes('Missing section: bibliography'));
});
check('unsaved chapters block approval; an empty References chapter does not', () => {
  assert.deepEqual(items('unsaved'), ['Discussion']);
  assert.equal(byId.empty.severity, 'pass');
});
check('heading hierarchy and repeated words are flagged', () => {
  assert.ok(items('headings')[0].includes('Orphan minor heading'));
  assert.ok(items('language').some(i => /repeated word "the the"/.test(i)));
  assert.ok(items('language').some(i => /"Opthalmology" → "ophthalmology"/.test(i)));
});
check('placeholder figures and template tables block approval', () => {
  assert.ok(items('figures').some(i => /Placeholder not yet replaced: Figure 1 — OCT/.test(i)));
  assert.ok(items('tables').some(i => /Table 1 has no title/.test(i)));
  assert.ok(items('tables').some(i => /template text/.test(i)));
  assert.equal(byId.figures.severity, 'blocking');
});
check('text referring to a table that does not exist blocks approval', () => {
  assert.deepEqual(items('cross-references'), ['Text refers to Table 4 but the thesis has 1 table(s)']);
});
check('unverified citations block approval; partially verified ones are warnings; uncited references are noted', () => {
  assert.deepEqual(items('citation-unverified'), ['Ref two. J B. 2021;2:2.']);
  assert.equal(byId['citation-unverified'].severity, 'blocking');
  assert.deepEqual(items('citation-partial'), ['Ref three. J C. 2022;3:3. — DOI ok, pages differ']);
  assert.deepEqual(items('uncited'), ['Ref four. J D. 2019;4:4.']);
});
check('statements that may need a citation are found; cited sentences are not', () => {
  const n = items('needs-citation');
  assert.ok(n.some(i => /The prevalence in India is high/.test(i)), 'uncited prevalence claim');
  assert.ok(n.some(i => /Smith et al reported similar findings in 2019/.test(i)), 'uncited et al / year claim');
  assert.ok(!n.some(i => /3\.5% of adults/.test(i)), 'cited percentage is not flagged');
  assert.ok(!n.some(i => /Our results agree/.test(i)), 'cited sentence is not flagged');
});
check('impossible statistics and sample-size mismatch are flagged', () => {
  const s = items('statistics');
  assert.ok(s.includes('Impossible p-value: "p = 1.4"'));
  assert.ok(s.includes('Report "p = 0.000" as p < 0.001'));
  assert.ok(s.includes('Percentage over 100: "105%"'));
  assert.ok(s.some(i => /n = 120\) does not appear in Results \(n = 118\)/.test(i)));
});
check('plagiarism is reported as unavailable, never as a result', () => {
  assert.equal(byId.plagiarism.severity, 'unavailable');
  assert.match(byId.plagiarism.note, /no licensed comparison database/);
  assert.match(byId.repetition.note, /not a plagiarism check/);
});
check('blocking total counts every must-fix item', () => {
  const expected = report.checks.filter(c => c.severity === 'blocking').reduce((n, c) => n + c.count, 0);
  assert.equal(report.blocking, expected);
  assert.ok(report.blocking >= 6);
});
check('a clean thesis has no blocking issues', () => {
  const clean = createDocument(`<div><section class="manual-thesis-fot-chapter"><h1>INTRODUCTION</h1><p>Glaucoma is common<sup data-manual-cite="${R1}">1</sup>. As shown in Figure 1, the disc is cupped.</p>
    <figure><img src="x"><figcaption>Figure 1 — Optic disc · Source: OPD</figcaption></figure></section></div>`).body;
  const c = Q.numberCitations(clean, refsById);
  const r = Q.runQualityChecks({ doc: clean, chapters: [{ id: 'a', title: 'Introduction', content_html: '<p>x</p>', version_no: 1 }], references: [refs[0]], citations: c, figures: [{ number: 1, label: 'Optic disc · Source: OPD' }], tables: [] });
  assert.equal(r.blocking, 0, JSON.stringify(r.checks.filter(x => x.severity === 'blocking')));
});

check('approved statistics tables are copied exactly, with provenance', () => {
  const html = Q.statisticsTableHtml({ title: 'Age distribution', columns_data: [{ label: 'Age' }, { label: 'Eyes, n (%)' }], rows_data: [['40–50', '12 (30.0)'], ['51–60', '28 (70.0)']],
    footnotes: 'Percentages of eyes.', source_note: 'Master chart v2', reviewed_at: '2026-12-15T10:00:00Z' }, esc);
  assert.equal(html, '<table><caption>Table 1 — Age distribution</caption><thead><tr><th>Age</th><th>Eyes, n (%)</th></tr></thead><tbody><tr><td>40–50</td><td>12 (30.0)</td></tr><tr><td>51–60</td><td>28 (70.0)</td></tr></tbody></table><p>Percentages of eyes. Source: Master chart v2 (Approved Statistical Analysis table, approved 2026-12-15.)</p>');
});
check('approved statistical results keep every stored value unchanged and name the test', () => {
  const html = Q.statisticsRunHtml({ title: 'IOP before and after', run_type: 'paired_t', variables: ['iop_pre', 'iop_post'], dataset_sha256: 'ab'.repeat(32),
    results: { n: 40, mean_difference: 2.3456, ci: { lower: 1.1, upper: 3.6 }, p_value: 0.0004, admin_interpretation: 'IOP fell after treatment.' } }, esc);
  for (const cell of ['<td>N</td><td>40</td>', '<td>Mean difference</td><td>2.3456</td>', '<td>CI — Lower</td><td>1.1</td>', '<td>CI — Upper</td><td>3.6</td>', '<td>P value</td><td>0.0004</td>']) assert.ok(html.includes(cell), cell);
  assert.ok(html.includes('<p>IOP fell after treatment.</p>'));
  assert.ok(html.includes('Paired t of iop_pre, iop_post; dataset fingerprint abababababab'));
});

// The chapter sanitizer in index.html keeps citations and placeholders but nothing unsafe.
const start = page.indexOf('function manualThesisSanitizeHtml(input) {');
const end = page.indexOf('\nfunction manualThesisRenumberElements', start);
const sanitizerSource = page.slice(start, end);
const sctx = { Node, safeUrl: u => /^https?:\/\//i.test(u) ? u : null,
  DOMParser: class { parseFromString(html) { return createDocument(html); } } };
vm.runInNewContext(sanitizerSource + '\nthis.sanitize = manualThesisSanitizeHtml;', sctx);
check('sanitizer keeps citation markers and figure placeholders', () => {
  const out = sctx.sanitize(`<p>a<sup data-manual-cite="${R1},${R2}">1</sup></p><figure data-manual-placeholder="1"><p>[x]</p><figcaption>Figure 1 — x</figcaption></figure>`);
  assert.match(out, new RegExp(`<sup data-manual-cite="${R1},${R2}">1</sup>`));
  assert.match(out, /<figure data-manual-placeholder="1">/);
});
check('sanitizer removes scripts, event handlers and malformed markers', () => {
  const out = sctx.sanitize(`<p onclick="x()">a<script>alert(1)</script><sup data-manual-cite="x onload=1" onmouseover="y()">1</sup></p><figure data-manual-placeholder="javascript:1"></figure><img src="https://evil">`);
  assert.doesNotMatch(out, /script|onclick|onmouseover|onload|javascript|evil/i);
  assert.match(out, /<sup>1<\/sup>/);
});

console.log(`RESULT manual_thesis_quality: ${passed} passed, 0 failed`);
