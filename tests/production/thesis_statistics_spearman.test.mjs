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

test('McNemar reports exact two-sided binomial p-value for discordant pairs', () => {
  const out = analyse({ headers: ['before', 'after'], rows: [
    ['No', 'No'], ['No', 'No'], ['Yes', 'Yes'], ['No', 'Yes'], ['No', 'Yes'], ['No', 'Yes'], ['No', 'Yes'], ['No', 'Yes'], ['Yes', 'No']
  ] }, 'mcnemar', { variable_a: 'before', variable_b: 'after' });
  assert.equal(out.results.discordant_pairs, 6);
  assert.equal(out.results.a_first_b_second, 5);
  assert.equal(out.results.a_second_b_first, 1);
  assert.ok(Math.abs(out.results.p_value_exact_two_sided - 0.21875) < 1e-10);
});

test('McNemar refuses non-binary or mismatched category labels', () => {
  assert.throws(() => analyse({ headers: ['a', 'b'], rows: [['No','No'],['Yes','Yes'],['Maybe','No']] }, 'mcnemar', { variable_a: 'a', variable_b: 'b' }), /same two observed category labels/);
});

test('one-way ANOVA compares three independent groups', () => {
  const out = analyse({ headers: ['value', 'group'], rows: [
    [1,'A'],[2,'A'],[3,'A'],[2,'B'],[3,'B'],[4,'B'],[5,'C'],[6,'C'],[7,'C']
  ] }, 'one_way_anova', { outcome: 'value', group: 'group' });
  assert.equal(out.results.df_between, 2);
  assert.equal(out.results.df_within, 6);
  assert.ok(out.results.f_statistic > 0);
  assert.ok(out.results.p_value >= 0 && out.results.p_value <= 1);
  assert.equal(out.results.groups.length, 3);
});

test('Kruskal-Wallis compares three independent groups and applies tie correction', () => {
  const out = analyse({ headers: ['value', 'group'], rows: [
    [1,'A'],[2,'A'],[2,'A'],[2,'B'],[3,'B'],[4,'B'],[5,'C'],[6,'C'],[6,'C']
  ] }, 'kruskal_wallis', { outcome: 'value', group: 'group' });
  assert.equal(out.results.df, 2);
  assert.ok(out.results.h_statistic >= 0);
  assert.ok(out.results.tie_correction > 0 && out.results.tie_correction <= 1);
  assert.ok(out.results.p_value_chi_square_approximation >= 0 && out.results.p_value_chi_square_approximation <= 1);
});

test('ANOVA and Kruskal-Wallis refuse fewer than three groups', () => {
  const parsed = { headers: ['value', 'group'], rows: [[1,'A'],[2,'A'],[3,'B'],[4,'B']] };
  assert.throws(() => analyse(parsed, 'one_way_anova', { outcome: 'value', group: 'group' }), /at least three observed independent groups/);
  assert.throws(() => analyse(parsed, 'kruskal_wallis', { outcome: 'value', group: 'group' }), /at least three observed independent groups/);
});

test('Cohen kappa reports observed and expected agreement', () => {
  const out = analyse({ headers: ['rater_a', 'rater_b'], rows: [
    ['Yes','Yes'],['Yes','Yes'],['No','No'],['No','No'],['Yes','No'],['No','Yes']
  ] }, 'cohens_kappa', { variable_a: 'rater_a', variable_b: 'rater_b' });
  assert.equal(out.results.n, 6);
  assert.equal(out.results.observed_agreement, 4 / 6);
  assert.equal(out.results.expected_agreement, 0.5);
  assert.ok(Math.abs(out.results.cohens_kappa - 1 / 3) < 1e-10);
});

test('Cohen kappa refuses mismatched category sets', () => {
  assert.throws(() => analyse({ headers: ['a','b'], rows: [['Yes','Yes'],['No','No'],['Maybe','Yes']] }, 'cohens_kappa', { variable_a: 'a', variable_b: 'b' }), /same observed category set/);
});

test('ICC(2,1) computes two-way random absolute agreement', () => {
  const out = analyse({ headers: ['method_a', 'method_b'], rows: [[1,2],[2,3],[3,4],[4,5]] }, 'icc_absolute_agreement', { variable_a: 'method_a', variable_b: 'method_b' });
  assert.equal(out.results.n_subjects, 4);
  assert.equal(out.results.raters, 2);
  assert.ok(Math.abs(out.results.icc_2_1_absolute_agreement - (10 / 13)) < 1e-10);
  assert.ok(out.warnings.some(w => w.includes('absolute-agreement ICC(2,1)')));
});

test('ICC(2,1) requires at least three complete paired subjects', () => {
  assert.throws(() => analyse({ headers: ['a','b'], rows: [[1,2],[2,3]] }, 'icc_absolute_agreement', { variable_a: 'a', variable_b: 'b' }), /at least three complete paired subjects/);
});

test('ROC calculates AUC and Youden sensitivity/specificity with explicit positive label', () => {
  const out = analyse({ headers: ['score', 'status'], rows: [
    [1,'Negative'],[2,'Negative'],[8,'Positive'],[9,'Positive']
  ] }, 'roc_auc', { outcome: 'score', group: 'status', positive_label: 'Positive' });
  assert.equal(out.results.auc, 1);
  assert.equal(out.results.n_positive, 2);
  assert.equal(out.results.n_negative, 2);
  assert.equal(out.results.sensitivity_at_youden, 1);
  assert.equal(out.results.specificity_at_youden, 1);
});

test('ROC requires an explicit valid positive category', () => {
  const parsed = { headers: ['score', 'status'], rows: [[1,'No'],[2,'No'],[8,'Yes'],[9,'Yes']] };
  assert.throws(() => analyse(parsed, 'roc_auc', { outcome: 'score', group: 'status' }), /exact positive outcome category/);
  assert.throws(() => analyse(parsed, 'roc_auc', { outcome: 'score', group: 'status', positive_label: 'Maybe' }), /positive label must match/);
});

test('Spearman refuses a variable with no rank variation', () => {
  assert.throws(() => analyse({ headers: ['x', 'y'], rows: [[1, 4], [1, 3], [1, 2]] }, 'spearman_correlation', { variable_a: 'x', variable_b: 'y' }), /no rank variation/);
});
