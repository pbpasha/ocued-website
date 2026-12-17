import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../../.github/workflows/ocued-safe-checks.yml', import.meta.url), 'utf8');

test('safe CI is restricted to read-only repository permissions', () => {
  const permissions = workflow.match(/^permissions:\n((?:[ \t]+.*\n)+)/m)?.[1] ?? '';
  assert.match(permissions, /^  contents: read\s*$/m);
  assert.doesNotMatch(permissions, /write-all|\b(write|admin)\b/i);
});

test('safe CI has no secrets, credentials, or provider configuration', () => {
  assert.doesNotMatch(workflow, /\bsecrets\.[A-Z0-9_]+/i);
  assert.doesNotMatch(workflow, /SUPABASE_(URL|SERVICE_ROLE_KEY)|GEMINI_API_KEY|OPENAI_API_KEY/i);
});

test('safe CI uses only the standard Ubuntu hosted runner and a bounded timeout', () => {
  assert.match(workflow, /^    runs-on: ubuntu-24\.04$/m);
  assert.doesNotMatch(workflow, /runs-on:.*(larger|gpu|windows|macos|arm)/i);
  assert.match(workflow, /^    timeout-minutes: 20$/m);
});

test('safe CI remains a single test-only job with no deployment or artifact storage', () => {
  const lines = workflow.split('\n');
  const jobsIndex = lines.indexOf('jobs:');
  const jobNames = lines.slice(jobsIndex + 1)
    .filter(line => /^  [a-z0-9_-]+:\s*$/.test(line))
    .map(line => line.trim().slice(0, -1));
  assert.deepEqual(jobNames, ['safe-regression']);
  assert.doesNotMatch(workflow, /^\s*(?:run|uses):.*\b(?:deploy|wrangler)\b/im);
  assert.doesNotMatch(workflow, /^\s*run:.*supabase functions deploy/im);
  assert.doesNotMatch(workflow, /actions\/(upload-artifact|cache)@/i);
});

test('safe CI is concurrency-bounded and scheduled once per day', () => {
  assert.match(workflow, /^concurrency:\n  group: ocued-safe-checks-\$\{\{ github\.ref \}\}\n  cancel-in-progress: true$/m);
  assert.match(workflow, /^  schedule:\n    - cron: "17 2 \* \* \*"$/m);
});
