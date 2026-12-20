import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../../assets/js/intelligence.js', import.meta.url), 'utf8');

for (const id of ['ocuedIntelligencePanel','intelligenceRefresh','intelligenceRequests','intelligenceStudents','intelligenceProjects','intelligencePayments','intelligenceStatus']) {
  assert.match(html, new RegExp('id="' + id + '"'), 'missing Intelligence UI element: ' + id);
}
assert.match(html, /assets\/js\/intelligence\.js\?v=20261220a/);
assert.match(html, /window\.OcuEdIntelligence\.init\(client, \(\) => isOcuEdAdmin\)/);
assert.match(js, /if \(!client \|\| !isAdmin\)/, 'admin guard must run before queries');
assert.match(js, /select\('id', \{ count: 'exact', head: true \}\)/, 'only aggregate head counts should be queried');
assert.doesNotMatch(js, /\.insert\(|\.update\(|\.upsert\(|\.delete\(/, 'dashboard must not mutate data');
assert.doesNotMatch(js, /service_role|SUPABASE_SERVICE_ROLE|fetch\(/i, 'dashboard must not use privileged credentials or external fetch');
assert.match(html, /secure authenticated status feed has not yet been connected here/, 'Guardian health must not be represented as live until a secure feed exists');
console.log('OcuEd Intelligence UI safety checks passed.');
