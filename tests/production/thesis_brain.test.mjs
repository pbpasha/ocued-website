// Thesis Brain page helpers (assets/js/thesis-brain.js): source preferences and their effect on literature results.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../assets/js/thesis-brain.js', import.meta.url), 'utf8');
const sandbox = { __OcuEdThesisBrainTest: true };
vm.runInNewContext(source, sandbox);
const T = sandbox.OcuEdThesisBrainApi;
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('PASS ' + name); };

check('sources: defaults and cleaning', () => {
  const d = T.normSources(null);
  assert.deepEqual([...d.databases], ['pubmed', 'europepmc']); assert.equal(d.from_year, null); assert.equal(d.indian_first, false);
  const c = T.normSources({ databases: ['pubmed', 'scopus'], from_year: '2015', journals: 'Indian J Ophthalmol\n\n Ophthalmology ', avoid: ['Fake Journal'], topic_sources: 'x'.repeat(5000) });
  assert.deepEqual([...c.databases], ['pubmed']); assert.equal(c.from_year, 2015); assert.deepEqual([...c.journals], ['Indian J Ophthalmol', 'Ophthalmology']); assert.equal(c.topic_sources.length, 3000);
  assert.deepEqual([...T.normSources({ databases: [] }).databases], ['pubmed', 'europepmc']);
  assert.equal(T.normSources({ from_year: 1800 }).from_year, null);
});
check('sources: year filter, avoided journals, preferred journals first, Indian first', () => {
  const rs = [
    { title: 'Old trial', journal: 'Ophthalmology', year: 2009 },
    { title: 'Glaucoma in Chennai', journal: 'Indian J Ophthalmol', year: 2018 },
    { title: 'Big cohort', journal: 'Br J Ophthalmol', year: 2020 },
    { title: 'Bad paper', journal: 'Fake Journal of Eyes', year: 2021 },
    { title: 'US study', journal: 'Ophthalmology', year: 2019 },
  ];
  const out = T.applySources(rs, { from_year: 2015, avoid: ['fake journal'], journals: ['Ophthalmology', 'Br J Ophthalmol'] }).map(r => r.title);
  assert.deepEqual(out, ['US study', 'Big cohort', 'Glaucoma in Chennai']);
  const ind = T.applySources(rs, { indian_first: true }).map(r => r.title);
  assert.equal(ind[0], 'Glaucoma in Chennai'); assert.equal(ind.length, 5);
  assert.deepEqual(T.applySources(rs, null).map(r => r.title), rs.map(r => r.title), 'no preferences: order unchanged');
  assert.equal(T.applySources([{ title: 'No year', journal: 'X' }], { from_year: 2020 }).length, 1, 'records without a year are kept');
});
check('redaction and starter instructions', () => {
  assert.equal(T.redact('Mail a@b.com or call +91 98450 12345 today'), 'Mail [email removed] or call [phone removed] today');
  assert.ok(T.STARTER.length >= 5 && T.STARTER.every(x => x.title && x.content.length > 40 && ['writing', 'references', 'statistics', 'review', 'topics'].includes(x.scope)));
  assert.ok(T.STARTER.some(x => /never invent/i.test(x.content + x.title)));
});
check('page markup: sidebar link, page, script; only existing classes used', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(page, /<a href="#admin-thesis-brain" data-page="admin-thesis-brain"><span class="nav-text">Thesis Brain<\/span><\/a>/);
  assert.match(page, /<section class="page" id="admin-thesis-brain"/);
  assert.match(page, /'admin-guidelines', 'admin-conferences', 'admin-thesis-brain'[,\]]/);
  assert.match(page, /thesis-studio\.js\?v=\w+" defer><\/script>\n<script src="assets\/js\/thesis-brain\.js\?v=\w+" defer><\/script>/);
  const start = page.indexOf('<section class="page" id="admin-thesis-brain"'), end = page.indexOf('</section>', start);
  const html = page.slice(start, end) + source;
  const classes = new Set([...html.matchAll(/class="([a-z0-9 -]+)"/g)].flatMap(m => m[1].split(' ')).filter(Boolean));
  const rest = page.slice(0, start) + page.slice(end) + readFileSync(new URL('../../assets/css/orie.css', import.meta.url), 'utf8');
  const missing = [...classes].filter(c => !new RegExp('\\.' + c + '(?![\\w-])').test(rest) && !new RegExp('class="[^"]*\\b' + c + '\\b').test(rest));
  assert.deepEqual(missing, [], 'every class already exists elsewhere on the site');
});
console.log(`RESULT thesis_brain: ${passed} passed, 0 failed`);
