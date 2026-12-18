// Thesis Studio (assets/js/thesis-studio.js): pure helpers, run in Node without a browser.
// Run: node tests/production/thesis_studio.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../assets/js/thesis-studio.js', import.meta.url), 'utf8');
const ctx = { window: { __OcuEdThesisStudioTest: true }, console };
vm.runInNewContext(source, ctx);
const T = ctx.window.OcuEdThesisStudio;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('PASS ' + name); };

check('settings are cleaned: unknown keys dropped, numbers range-checked, lists trimmed', () => {
  const s = T.normalizeSettings({ details: { guide_name: '  Dr A  ', evil: 'x' }, rules: { page_size: 'A5', font_size_pt: 40, line_spacing: '1.5', margin_left_in: '1.5', front_pages: 'Title page\n\nDeclaration by the candidate\n', preset: 'rguhs' }, stats_project_id: 'not-a-uuid' });
  assert.equal(s.details.guide_name, 'Dr A'); assert.equal(s.details.evil, undefined);
  assert.equal(s.rules.page_size, ''); assert.equal(s.rules.font_size_pt, null); assert.equal(s.rules.line_spacing, 1.5); assert.equal(s.rules.margin_left_in, 1.5);
  assert.deepEqual([...s.rules.front_pages], ['Title page', 'Declaration by the candidate']); assert.equal(s.stats_project_id, null);
  assert.equal(T.normalizeSettings({ stats_project_id: '0b9e5a8e-1111-4222-8333-944455556666' }).stats_project_id, '0b9e5a8e-1111-4222-8333-944455556666');
});
check('layout: nothing changes until rules are set; A4 and margins in twips-ready form', () => {
  assert.equal(T.layoutFrom(T.normalizeSettings({}).rules), null);
  const L = T.layoutFrom(T.normalizeSettings({ rules: T.PRESETS.rguhs }).rules);
  assert.equal(L.page, 'A4'); assert.equal(L.widthTwips, 11906); assert.equal(L.heightTwips, 16838); assert.equal(L.left, 1.5); assert.equal(L.line, 1.5); assert.equal(L.font, 'Times New Roman');
  assert.equal(T.layoutFrom({ font: 'Arial"; color:red', font_size_pt: 12 }).font, 'Times New Roman', 'unsafe font names are not passed to Word or print');
});
check('abbreviations written as “Full term (ABBR)” are found', () => {
  const a = T.detectAbbreviations('Raised intraocular pressure (IOP) after Nd-YAG laser. Posterior capsular opacification (PCO) is common. Best corrected visual acuity (BCVA) improved. In (2019) nothing.');
  const m = Object.fromEntries(a.map(x => [x.abbr, x.full]));
  assert.equal(m.IOP, 'intraocular pressure'); assert.equal(m.PCO, 'Posterior capsular opacification'); assert.equal(m.BCVA, 'Best corrected visual acuity');
  assert.equal(m['2019'], undefined);
  assert.deepEqual([...T.manualAbbreviations('IOP – Intraocular pressure\nmJ - milli Joules\nnonsense').map(x => x.abbr)], ['IOP', 'mJ']);
});
check('front pages follow the rules order; signatures and dates are left blank; text is escaped', () => {
  const s = T.normalizeSettings({ details: { candidate: 'Dr <b>X</b>', guide_name: 'Dr G', guide_designation: 'Associate Professor', institution: 'ABC Medical College', place: 'Hubballi', university_full: 'Rajiv Gandhi University of Health Sciences, Karnataka', degree_full: 'Master of Surgery in Ophthalmology', hod_name: 'Dr H', principal_name: 'Dr P' },
    rules: { front_pages: ['Title page', 'Declaration by the candidate', 'Certificate by the guide', 'Endorsement by the HOD', 'Endorsement by the Principal', 'Copyright', 'Acknowledgement', 'List of abbreviations'] } });
  const fp = T.frontPages(s, { title: 'Study of IOP spike after Nd-YAG capsulotomy' }, [{ abbr: 'IOP', full: 'Intraocular pressure' }], esc);
  assert.deepEqual([...fp.sections.map(x => x.match(/data-ts-front="(\w+)"/)[1])], ['declaration', 'guide', 'hod', 'principal', 'copyright', 'acknowledgement', 'abbreviations']);
  assert.ok(fp.titleHtml.includes('“STUDY OF IOP SPIKE AFTER ND-YAG CAPSULOTOMY”') && fp.titleHtml.includes('MASTER OF SURGERY IN OPHTHALMOLOGY'));
  assert.ok(fp.sections[0].includes('Dr &lt;b&gt;X&lt;/b&gt;') && !fp.sections[0].includes('<b>X</b>'), 'names are escaped');
  assert.ok(fp.sections[0].includes('<p>Date:</p>') && fp.sections[1].includes('Seal and signature of the guide'), 'blank date and signature lines');
  assert.ok(fp.sections[6].includes('<td>IOP</td><td>Intraocular pressure</td>'));
  assert.ok(!fp.sections.some(x => /co-guide/i.test(x)), 'no co-guide page without a co-guide');
  assert.ok(fp.sections.every(x => x.includes('class="manual-thesis-fot-front"')), 'each page starts on a new page in Word and PDF');
});
check('set up chapters: only the missing ones, in the rules order, matching common alternative titles', () => {
  const plan = [...T.chapterPlan(T.normalizeSettings({ rules: T.PRESETS.rguhs }).rules, ['Introduction', 'References', 'Methodology', 'Aims and objectives of the study', 'Observations and Results'])];
  assert.deepEqual(plan, ['Abstract', 'Review of Literature', 'Discussion', 'Conclusion', 'Summary', 'Written Informed Consent Form', 'Case Sheet Proforma', 'Annexures']);
  assert.deepEqual([...T.chapterPlan({ chapters: ['Introduction', 'Results'] }, ['introduction'])], ['Results']);
});
check('citations go after the right sentence even with extra spaces', () => {
  const raw = 'PCO is the most common late complication  of cataract surgery. It is treated with Nd:YAG laser.';
  const end = T.sentenceEnd(raw, 'PCO is the most common late complication of cataract surgery');
  assert.equal(raw.slice(0, end), 'PCO is the most common late complication  of cataract surgery');
  assert.equal(T.sentenceEnd(raw, 'Not in the paragraph at all'), -1);
});
check('master chart template from the Case Sheet Proforma leaves out names, addresses and hospital numbers', () => {
  const cols = T.masterChartColumns('Name :\nAge :\nSex :\nAddress :\nOP NO :\nBest corrected visual acuity :\nIOP :\nEnergy of each spot :\nIOP after 1 hour :\nIOP after 1 day :\nPhone number :');
  assert.deepEqual([...cols], ['study_code', 'age', 'sex', 'best_corrected_visual_acuity', 'iop', 'energy_of_each_spot', 'iop_after_1_hour', 'iop_after_1_day']);
  assert.equal(T.csvLine(['a', 'b,c', 'd"e']), 'a,"b,c","d""e"');
});
check('page markup: script loaded after the FOT editor; only existing classes used', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(page, /manual-thesis-fot-editor\.js\?v=\w+" defer><\/script>\n<script src="assets\/js\/thesis-studio\.js\?v=\w+" defer><\/script>/);
  const classes = new Set([...source.matchAll(/class(?:Name)?\s*=\s*['"]([a-z0-9 -]+)['"]/g)].flatMap(m => m[1].split(' ')).concat([...source.matchAll(/class="([a-z0-9 -]+)"/g)].flatMap(m => m[1].split(' '))).filter(Boolean));
  const css = page + readFileSync(new URL('../../assets/css/orie.css', import.meta.url), 'utf8');
  const missing = [...classes].filter(c => !new RegExp('\\.' + c + '(?![\\w-])').test(css) && !new RegExp('class="[^"]*\\b' + c + '\\b').test(page) && !['active', 'manual-thesis-fot-front'].includes(c));
  assert.deepEqual(missing, [], 'every class used already exists in the site styles');
});
console.log(`RESULT thesis_studio: ${passed} passed, 0 failed`);
