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
assert.doesNotMatch(js, /service_role|SUPABASE_SERVICE_ROLE/i, 'dashboard must not use privileged credentials');
assert.match(js, /fetch\('https:\/\/ocued-autopublisher\\.eeyeboizz\\.workers\\.dev\\/guardian\\/status'/, 'the only external request must be the public read-only Guardian status feed');
for (const id of ['guardianHealth','guardianWebsite','guardianSupabase','guardianWebsiteTime','guardianSupabaseTime','guardianStatus']) {
  assert.match(html, new RegExp('id="' + id + '"'), 'missing Guardian UI element: ' + id);
}
assert.match(js, /https:\/\/ocued-autopublisher\.eeyeboizz\.workers\.dev\/guardian\/status/);
assert.match(js, /credentials: 'omit'/, 'Guardian status request must not send user credentials');
assert.match(js, /cache: 'no-store'/, 'Guardian status must not be cached');
assert.match(js, /Checks run every 15 minutes/);
console.log('OcuEd Intelligence UI safety checks passed.');
