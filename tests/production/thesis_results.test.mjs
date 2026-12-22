// One-tap Results chapter: column recognition and numbers, checked against hand-worked and SciPy values.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
let ok = 0, bad = 0; const check = (c, n, d = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || !d ? '' : ' — ' + JSON.stringify(d))); };
const read = f => readFileSync(new URL('../../assets/js/' + f, import.meta.url), 'utf8');
const el = () => ({ addEventListener() {}, style: {}, classList: { add() {}, remove() {}, toggle() {} } });
const w = { addEventListener() {} }; const doc = { getElementById: () => null, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, createElement: el, readyState: 'complete' };
const ctx = vm.createContext({ window: w, document: doc, console, setTimeout, crypto, URL, Blob, TextDecoder, globalThis: w }); w.window = w; w.document = doc;
vm.runInContext(read('thesis-statistics.js'), ctx); vm.runInContext(read('thesis-results.js'), ctx);
const R = w.OcuEdThesisResults, engine = w.OcuStatsEngine;
const t = h => { const x = R.timeOf(h); return [x.time && x.time.label, x.base]; };
for (const [h, label, base] of [['CCT day 1', 'Day 1', 'cct'], ['ECD_8_weeks', '8 weeks', 'ecd'], ['IOP after 1 hour', '1 hour', 'iop'], ['Pre-op CCT', 'Before', 'cct'], ['CCT before surgery (µm)', 'Before', 'cct'], ['cct_1st_week', '1 week', 'cct'], ['IOP 1wk', '1 week', 'iop'], ['CCT POD1', 'Day 1', 'cct'], ['ECD 3 months post op', '3 months', 'ecd']])
  check(t(h)[0] === label && t(h)[1] === base, 'visit read from "' + h + '"', t(h));
check(R.toNumber('16 mmHg') === 16 && R.toNumber('2,450') === 2450 && R.toNumber('6/18') === null && R.toNumber('') === null, 'numbers with units and commas are read; acuity is not a number');
check(R.vaBand('6/9p') === '6/6 – 6/18' && R.vaBand('6/60') === '<6/18 – 6/60' && R.vaBand('3/60') === '<6/60 – 3/60' && R.vaBand('CF 1m') === '<3/60', 'visual acuity bands');
const H = ['Sl No', 'Patient Name', 'Study code', 'Age', 'Sex', 'Eye', 'Cataract type', 'BCVA before', 'CCT before', 'CCT day 1', 'CCT 8 weeks', 'ECD before', 'ECD 8 weeks', 'Remarks'];
const rows = [
  ['1', 'Private A', 'S1', '61', 'M', 'RE', 'Nuclear', '6/60', '520', '560 um', '522', '2500', '2250', 'x1'], ['2', 'Private B', 'S2', '55', 'f', 'LE', 'nuclear', 'CF 2m', '530', '575', '531', '2600', '2288', 'x2'],
  ['3', 'Private C', 'S3', '70', 'Male', 'od', 'Cortical', '6/36', '510', '548', '515', '2400', '2160', 'x3'], ['4', 'Private D', 'S4', '66', 'F', 'OS', 'Mixed', '6/24', '540', '590', '541', '2700', '2430', 'x4'],
  ['5', 'Private E', 'S5', '48', 'M', 'RE', 'Nuclear', '3/60', '525', '570', '', '2550', '2295', 'x5']];
const out = R.build(H, rows, engine), all = out.sections.map(s => s.html + s.text).join('\n');
check(!/Private/.test(all) && !out.skipped.some(s => s.h === 'Study code') && out.skipped.some(s => s.h === 'Patient Name'), 'patient names never reach the chapter');
check(/<td>Male<\/td><td>3<\/td><td>60\.0<\/td>/.test(all) && /<td>Right eye<\/td><td>3<\/td>/.test(all) && /<td>Nuclear<\/td><td>3<\/td>/.test(all), 'M/Male, RE/od and capital letters are counted together');
check(/mean age was 60\.00 ± 8\.75 years \(range 48–70\)/.test(all), 'mean age and SD', all.match(/mean age[^.]*\.[^.]*\.[^.]*/)?.[0]);
const cct = out.sections.find(s => /central corneal/.test(s.title));
check(/525\.00 ± 12\.91/.test(cct.html) && /568\.25 ± 18\.23/.test(cct.html) && /\+43\.25/.test(cct.html) && /\(n = 4\)/.test(cct.html) && /1 of 5 records/.test(cct.text), 'CCT: complete cases, means and change', cct);
const pr = engine.analyse({ headers: ['a', 'b'], rows: [['560', '520'], ['575', '530'], ['548', '510'], ['590', '540']] }, 'paired_t', { variable_a: 'a', variable_b: 'b' }).results;
check(cct.html.includes('<td>' + (Math.min(1, pr.p_value * 2) < 0.001 ? '&lt;0.001' : Math.min(1, pr.p_value * 2).toFixed(3)) + '</td>'), 'p value is the paired t-test with Bonferroni adjustment', cct.html);
const ecd = out.sections.find(s => /endothelial/.test(s.title)); check(/cell loss at 8 weeks was 10\.40%/.test(ecd.text) && /<td>10\.40<\/td>/.test(ecd.html), 'endothelial cell loss (mean of each eye)', ecd.text);
const two = R.build(['Study code', 'IOP before', 'IOP after'], [['A', '14', '16'], ['A', '15', '18'], ['B', '13', '14'], ['C', '16', '19'], ['D', '15', '15']], engine);
check(two.notes.some(n => /two eyes/.test(n)) && /allowing for two eyes/.test(two.sections[0].text), 'two eyes of one patient are allowed for');
check(!R.build(['Eye <img onerror=1>', 'IOP before', 'IOP after'], [['<b>RE</b>', '1', '2'], ['RE', '2', '4'], ['LE', '3', '5']], engine).sections.some(s => /<b>|<img/.test(s.html)), 'text from the file is escaped');
console.log('RESULT thesis_results: ' + ok + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
