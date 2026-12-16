import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../assets/js/thesis-statistics.js', import.meta.url), 'utf8');
const document = { addEventListener() {}, getElementById() { return null; } };
const window = { __OcuEdStatsTest: true };
vm.runInNewContext(source, { window, document, console, URL, Blob, FormData, Date, Math, Number, String, Set, Map, Array, Object, JSON, RegExp, Error, Uint8Array });
const { analyse } = window.__OcuEdStatsTestApi;

test('Spearman detects a perfect positive monotonic association', () => {
  const out = analyse({ headers: ['x', 'y'], rows: [[1, 10], [2, 20], [3, 30], [4, 40]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' });
  assert.equal(out.results.n, 4);
  assert.equal(out.results.spearman_rho, 1);
  assert.equal(out.results.p_value_approximation, 0);
});

test('Spearman detects a perfect negative monotonic association', () => {
  const out = analyse({ headers: ['x', 'y'], rows: [[1, 40], [2, 30], [3, 20], [4, 10]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' });
  assert.equal(out.results.spearman_rho, -1);
});

test('Spearman uses average ranks for tied observations and reports ties', () => {
  const out = analyse({ headers: ['x', 'y'], rows: [[1, 1], [1, 2], [2, 2], [3, 4], [4, 5]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' });
  assert.equal(out.results.ties_in_x, true);
  assert.equal(out.results.ties_in_y, true);
  assert.ok(out.results.spearman_rho > 0.8 && out.results.spearman_rho <= 1);
  assert.ok(out.warnings.some(w => w.includes('tie-adjusted')));
});

test('Spearman excludes incomplete pairs and requires three complete observations', () => {
  const out = analyse({ headers: ['x', 'y'], rows: [[1, 1], [2, 2], [3, ''], [4, 4]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' });
  assert.equal(out.results.n, 3);
  assert.throws(() => analyse({ headers: ['x', 'y'], rows: [[1, 1], [2, ''], [3, '']] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' }), /at least three complete pairs/);
});

test('analysis report contains aggregate provenance, assumptions and interpretation but no raw rows', () => {
  const report = window.__OcuEdStatsTestApi.formatAnalysisReport({
    run_type: 'spearman_correlation',
    title: 'Association of two measures',
    variables: ['measure_a', 'measure_b'],
    dataset_sha256: 'abc123',
    parameters: { variable_a: 'measure_a', variable_b: 'measure_b' },
    results: { n: 12, spearman_rho: 0.8, p_value_approximation: 0.01 },
    warnings: ['Small sample approximation.'],
    assumptions: ['Independent observations.']
  }, 'Reviewed by administrator.', '2026-12-16T12:00:00.000Z');
  assert.match(report, /Dataset SHA-256: abc123/);
  assert.match(report, /spearman_rho/);
  assert.match(report, /Independent observations/);
  assert.match(report, /Reviewed by administrator/);
  assert.match(report, /Raw observations are not included/);
  assert.doesNotMatch(report, /patient_name|raw_patient_row/);
});

test('Spearman refuses a variable with no rank variation', () => {
  assert.throws(() => analyse({ headers: ['x', 'y'], rows: [[1, 4], [1, 3], [1, 2]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' }), /no rank variation/);
});
