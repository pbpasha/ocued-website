// FOT direct editing: revision comparison helpers and static wiring checks. No network, no AI.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createDocument } from '../lib/mini-dom.mjs';

const require = createRequire(import.meta.url);
const api = require('../../assets/js/manual-thesis-fot-editor.js');
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name); } };
const doc = createDocument('');

// diffTokens
{
  const d = api.diffTokens(['a', 'b', 'c'], ['a', 'x', 'c']);
  ok(JSON.stringify(d) === JSON.stringify([{ op: 'same', value: ['a'] }, { op: 'del', value: ['b'] }, { op: 'ins', value: ['x'] }, { op: 'same', value: ['c'] }]), 'diffTokens finds one replacement');
  ok(api.diffTokens([], []).length === 0, 'diffTokens of two empty lists is empty');
  const big = api.diffTokens(Array(3000).fill('a'), Array(3000).fill('b'), 1000);
  ok(big.length === 2 && big[0].op === 'del' && big[1].op === 'ins', 'diffTokens falls back to one replacement when too large');
}

// blocksFromHtml
{
  const b = api.blocksFromHtml('<h2>Aim</h2><p>To analyse RNFL.</p><ul><li>One</li><li>Two</li></ul><table><caption>Table 1 — Age</caption><tr><th>Mean</th><td>32</td></tr></table><figure><img data-manual-asset-id="x"><figcaption>Figure 1 — OCT</figcaption></figure>', doc);
  ok(b[0] === 'Aim' && b[1] === 'To analyse RNFL.', 'headings and paragraphs become blocks');
  ok(b.includes('One') && b.includes('Two'), 'list items become blocks');
  ok(b.includes('[Table] Table 1 — Age') && b.includes('Mean | 32'), 'table caption and rows become blocks');
  ok(b.includes('[Figure] Figure 1 — OCT'), 'figure caption becomes a block');
}

// compareHtml
{
  const r = api.compareHtml('<p>The mean age was 32 years.</p><p>Removed paragraph.</p>', '<p>The mean age was 34 years.</p><p>New paragraph.</p><p>Extra.</p>', doc);
  ok(r.changed === 2 && r.added === 1 && r.removed === 0, 'compare counts changed and added blocks');
  ok(/<del>32<\/del>/.test(r.rows[0].html) && /<ins>34<\/ins>/.test(r.rows[0].html), 'compare marks the changed word inside a paragraph');
  const same = api.compareHtml('<p>Same</p>', '<p>Same</p>', doc);
  ok(same.rows.every(x => x.op === 'same') && same.changed === 0, 'identical versions show no differences');
  const x = api.compareHtml('<p>a</p>', '<p>&lt;script&gt;</p>', doc);
  ok(!/<script>/.test(x.rows.map(r => r.html).join('')), 'compare output is escaped');
}

// wiring
{
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../../assets/js/manual-thesis-fot-editor.js', import.meta.url), 'utf8');
  ok(/<script src="assets\/js\/manual-thesis-fot-editor\.js(\?v=[\w.-]+)?" defer><\/script>/.test(html), 'index.html loads the FOT editor');
  ok(html.indexOf('manual-thesis-quality.js') < html.indexOf('manual-thesis-fot-editor.js'), 'FOT editor loads after the quality module');
  ok(js.includes("client.rpc('manual_thesis_save_chapter'") && !/\.delete\(\)/.test(js) && !/\.remove\(\[/.test(js), 'FOT saves through the revisioned RPC and never deletes');
  ok(js.includes('manualThesisSanitizeHtml(body.innerHTML)'), 'FOT sanitizes content before saving');
  ok(/version_no !== c\.version_no/.test(js), 'FOT refuses to overwrite a chapter changed elsewhere');
  ok(!/fetch\(|XMLHttpRequest|api\.openai|anthropic/i.test(js), 'FOT editor calls no external or AI service');
}

console.log(`\nFOT editor: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
