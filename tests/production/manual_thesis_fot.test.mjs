// Manual Thesis FOT numbering: runs the real manualThesisFotRenumber() from index.html
// against a tiny fake DOM (no jsdom, no network). Guards against captions such as
// "Figure 3 — Figure 1 — Fundus photo" when chapters saved with per-chapter numbers are assembled.
// Usage: node tests/production/manual_thesis_fot.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const start = page.indexOf('function manualThesisFotRenumber(root)');
assert.ok(start > 0, 'manualThesisFotRenumber exists in index.html');
const end = page.indexOf('\nasync function manualThesisAssembleFot', start);
assert.ok(end > start, 'manualThesisFotRenumber is followed by manualThesisAssembleFot');
const fnSource = page.slice(start, end);

// Minimal DOM: <figure> with optional <figcaption>, <table> with optional <caption>.
const el = (tag, text, children = []) => ({
  tagName: tag.toUpperCase(), textContent: text ?? '', children,
  querySelector(sel) { return this.children.find(c => c.tagName === sel.toUpperCase()) || null; },
  prepend(child) { this.children.unshift(child); }
});
const figure = caption => el('figure', '', caption === undefined ? [] : [el('figcaption', caption)]);
const table = caption => el('table', '', caption === undefined ? [] : [el('caption', caption)]);
const root = items => ({
  querySelectorAll(sel) { return items.filter(i => i.tagName === sel.toUpperCase()); }
});

const ctx = { document: { createElement: tag => el(tag, '') } };
vm.runInNewContext(fnSource + '\nthis.renumber = manualThesisFotRenumber;', ctx);

// Arrays built inside the vm sandbox have a different prototype; compare plain copies.
const plain = v => JSON.parse(JSON.stringify(v));
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('PASS', name); };

check('figures from different chapters are renumbered once, not prefixed twice', () => {
  // Each chapter numbers its own figures from 1, so the assembled thesis sees repeated "Figure 1".
  const items = [figure('Figure 1 — Fundus photograph · Source: OPD'), figure('Figure 2 — OCT scan'), figure('Figure 1 — Slit-lamp view')];
  const out = ctx.renumber(root(items));
  assert.deepEqual(items.map(f => f.children[0].textContent),
    ['Figure 1 — Fundus photograph · Source: OPD', 'Figure 2 — OCT scan', 'Figure 3 — Slit-lamp view']);
  assert.deepEqual(plain(out.figures.map(f => f.label)), ['Fundus photograph · Source: OPD', 'OCT scan', 'Slit-lamp view']);
});

check('tables are renumbered once and missing captions are added', () => {
  const items = [table('Table 1 — Age distribution'), table(undefined), table('Table 1: Visual acuity')];
  const out = ctx.renumber(root(items));
  assert.deepEqual(items.map(t => t.children[0].textContent),
    ['Table 1 — Age distribution', 'Table 2 — Title required', 'Table 3 — Visual acuity']);
  assert.equal(out.tables.length, 3);
});

check('running the numbering twice gives the same captions (idempotent)', () => {
  const items = [figure('Figure 1 — A'), figure('Figure 1 — B'), table('Table 1 — C')];
  ctx.renumber(root(items));
  const first = items.map(i => i.children[0].textContent);
  ctx.renumber(root(items));
  assert.deepEqual(items.map(i => i.children[0].textContent), first);
});

check('captions without a number keep their text', () => {
  const items = [figure('Optic disc cupping'), figure(undefined)];
  const out = ctx.renumber(root(items));
  assert.equal(items[0].children[0].textContent, 'Figure 1 — Optic disc cupping');
  assert.equal(out.figures[1].label, 'Caption required');
});

console.log(`RESULT manual_thesis_fot: ${passed} passed, 0 failed`);
