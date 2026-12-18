import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const pageSource = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
assert.match(pageSource, /id="ocued-form-layout-fix"/, 'responsive form layout safeguards are present');
assert.match(pageSource, /writing-mode:\s*horizontal-tb/, 'form controls retain horizontal text direction');
assert.match(pageSource, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/, 'form grids use shrink-safe columns');
assert.match(pageSource, /\.field,\.admin-form label\{min-width:0;max-width:100%\}/, 'form fields can shrink without collapsing text controls');
const source = readFileSync(new URL('../../assets/js/thesis-statistics.js', import.meta.url), 'utf8');
const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, { id, innerHTML: '', disabled: false, className: '', textContent: '' });
  return elements.get(id);
};
const document = {
  getElementById: element,
  addEventListener() {},
  querySelectorAll() { return []; }
};
const window = { __OcuEdStatsTest: true };
vm.runInNewContext(source, { window, document, console, crypto: { subtle: {} } });
const api = window.__OcuEdStatsTestApi;
assert.ok(api, 'test-only statistics API is available when explicitly enabled');
assert.equal(api.suggestedClusterKey([{ variable_name: 'study_code', unique_count: 100 }], 200), 'study_code',
  'a single reviewed participant code repeated across bilateral-eye rows is preselected');
assert.equal(api.suggestedClusterKey([
  { variable_name: 'study_code', unique_count: 100 },
  { variable_name: 'patient_code', unique_count: 100 }
], 200), '',
'do not silently choose when multiple repeated identifiers could be the participant key');
assert.equal(api.suggestedClusterKey([{ variable_name: 'eye_code', unique_count: 200 }], 200), '',
  'do not suggest an eye-level key that is unique for every row');
assert.equal(api.suggestedClusterKey([{ variable_name: 'eye_code', unique_count: 100 }], 200), '',
  'do not auto-suggest a repeated eye-level key as a participant identifier');
assert.equal(api.suggestedClusterKey([{ variable_name: 'invalid_key', unique_count: 1 }], 200), '',
  'do not suggest a key with fewer than two distinct participants');

const blockedHeaders = ['patient_id','record_id','subject_id','MRN','UHID','patient_name','phone_number','date_of_birth','email_address','case_no','aadhar_number','patientid','recordid','subjectId','hospitalid','patientNumber','ABHAID'];
assert.deepEqual(Array.from(api.directIdentifierHeaders(blockedHeaders)), blockedHeaders);
assert.deepEqual(Array.from(api.directIdentifierHeaders(['age_years','iop_mmHg','group','visual_acuity'])), []);
const pseudonymousCodes = ['study_code','subject_code','participant_code','case_code','record_code','patient_code','cluster_code','Subject Code','participantCode'];
assert.deepEqual(Array.from(api.directIdentifierHeaders(pseudonymousCodes)), [], 'explicit pseudonymous code headers are not mistaken for direct identifiers');
assert.deepEqual(Array.from(api.directIdentifierHeaders(['patient_id','subject_number','record_no','MRN'])), ['patient_id','subject_number','record_no','MRN'], 'direct identifiers remain blocked');
const autoRoles = api.dictionaryFrom({ headers: ['study_code','subject-code','participantCode','case code','record_code','patient_code','cluster_code','age_years','iop_mmHg','group'], rows: [['S001','U001','P001','C001','R001','PT001','CL001','42','18','A'],['S002','U002','P002','C002','R002','PT002','CL002','35','21','B']] });
for (const name of ['study_code','subject-code','participantCode','case code','record_code','patient_code','cluster_code']) {
  assert.equal(autoRoles.find(v => v.variable_name === name).role, 'identifier', name+' defaults to identifier role');
}
assert.equal(autoRoles.find(v => v.variable_name === 'age_years').role, 'covariate');
console.log('PASS statistics privacy: patient IDs, names, contact details and direct identifiers are rejected');

assert.match(pageSource, /id="statsPreviewData"/, 'master chart preview control is present');
const previewRows = Array.from({ length: 105 }, (_, i) => ['R' + (i + 1), String(i + 1)]);
const preview = api.previewSlice({ headers: ['record_code', 'age'], rows: previewRows }, 2);
assert.equal(preview.page, 2);
assert.equal(preview.totalPages, 3);
assert.equal(preview.start, 100);
assert.equal(preview.end, 105);
assert.equal(preview.rows.length, 5);
assert.equal(api.previewSlice({ headers: ['x'], rows: previewRows }, 99).page, 2);
console.log('PASS master chart preview: 50-row pagination bounds and final partial page are correct');

const pasted = api.parsePastedMasterChart('study_code\tage\tsex\tvalue\nS001\t42\tF\t12.5\nS002\t35\tM\t"13,2"');
assert.deepEqual(Array.from(pasted.headers), ['study_code', 'age', 'sex', 'value']);
assert.equal(pasted.rows.length, 2);
assert.match(api.csvFromRows(pasted.headers, pasted.rows), /"13,2"/);
assert.throws(() => api.parsePastedMasterChart('age\tage\n42\tF'), /Duplicate column headings/);
assert.throws(() => api.parsePastedMasterChart('age\tsex\n42'), /expected 2/);
const quotedPasted = api.parsePastedMasterChart('code\tnote\nA1\t"line one\nline two"');
assert.equal(quotedPasted.rows[0][1], 'line one\nline two');
console.log('PASS master chart data entry: Excel tab-paste validation and CSV quoting are correct');

const reviewedDictionary = [
  { variable_name: 'age', validation_status: 'reviewed', role: 'covariate', invalid_count: 0, out_of_range_count: 0 },
  { variable_name: 'sex', validation_status: 'reviewed', role: 'exposure', invalid_count: 0, out_of_range_count: 0 },
  { variable_name: 'study_code', validation_status: 'excluded', role: 'identifier', invalid_count: 0, out_of_range_count: 0 }
];
assert.deepEqual(
  JSON.parse(JSON.stringify(api.validateDictionaryForAnalysis(reviewedDictionary, 3))),
  { reviewed: 2, excluded: 1 }
);
assert.throws(() => api.validateDictionaryForAnalysis(reviewedDictionary.slice(0, 2), 3), /dictionary is incomplete/);
assert.throws(() => api.validateDictionaryForAnalysis([{ ...reviewedDictionary[0], validation_status: 'needs_review' }, ...reviewedDictionary.slice(1)], 3), /Review every variable/);
assert.throws(() => api.validateDictionaryForAnalysis([{ ...reviewedDictionary[0], invalid_count: 2 }, ...reviewedDictionary.slice(1)], 3), /Add review notes/);
assert.throws(() => api.validateDictionaryForAnalysis(reviewedDictionary.map(v => ({ ...v, validation_status: 'excluded' })), 3), /At least one reviewed analysis variable/);
console.log('PASS master chart validation: source integrity, complete dictionary review, exclusions and documented exceptions are enforced');



const parsed = api.parseCsv('group,value\nA,1\nA,2\nA,3\nB,4\nB,5\nB,6\n');
const mw = api.analyse(parsed, 'mann_whitney_u', { outcome: 'value', group: 'group' });
assert.equal(mw.results.groups[0].median, 2);
assert.equal(mw.results.groups[1].median, 5);
assert.equal(mw.results.u, 0);
assert.ok(mw.results.p_value > 0 && mw.results.p_value < 1);


const clusteredPairs = api.parseCsv('study_code,before,after\nS001,5,4\nS001,7,5\nS002,9,7\nS002,12,8\n');
const clustered = api.analyse(clusteredPairs, 'paired_t', { variable_a: 'before', variable_b: 'after', cluster_id: 'study_code' });
assert.equal(clustered.results.n_pairs, 4);
assert.equal(clustered.results.n_clusters, 2);
assert.ok(Math.abs(clustered.results.mean_difference - 2.25) < 1e-12);
assert.ok(Math.abs(clustered.results.cluster_robust_se - 0.75) < 1e-12);
assert.equal(clustered.results.df, 1);
assert.match(clustered.assumptions.join(' '), /correlated clusters/);
assert.throws(
  () => api.analyse(api.parseCsv('study_code,before,after\n,5,4\nS001,7,5\n'), 'paired_t', { variable_a: 'before', variable_b: 'after', cluster_id: 'study_code' }),
  /no patient\/cluster key/
);
console.log('PASS eye-level pairing: clustered paired t-test retains row pairs and uses patient-cluster robust standard errors');

const agreement = api.analyse(api.parseCsv('method_a,method_b\n10,9\n12,11\n14,13\n16,14\n'), 'bland_altman', { variable_a: 'method_a', variable_b: 'method_b' });
assert.equal(agreement.results.n_pairs, 4);
assert.ok(Math.abs(agreement.results.mean_difference_method_a_minus_b - 1.25) < 1e-12);
assert.ok(Math.abs(agreement.results.sd_of_differences - 0.5) < 1e-12);
assert.ok(Math.abs(agreement.results.lower_95_percent_limit_of_agreement - 0.27) < 1e-12);
assert.ok(Math.abs(agreement.results.upper_95_percent_limit_of_agreement - 2.23) < 1e-12);
assert.match(agreement.assumptions.join(' '), /Rows are assumed independent/);
const bilateral = api.analyse(api.parseCsv('study_code,method_a,method_b\nS001,10,9\nS001,12,11\nS002,14,13\nS002,16,14\n'), 'bland_altman', { variable_a: 'method_a', variable_b: 'method_b', cluster_id: 'study_code' });
assert.equal(bilateral.results.n_pairs, 4);
assert.equal(bilateral.results.n_clusters, 2);
assert.equal(bilateral.results.clusters_with_repeated_pairs, 2);
assert.ok(bilateral.variables.includes('study_code'));
assert.equal(bilateral.results.agreement_method, 'repeated_measures_random_intercept_mom');
assert.ok(Math.abs(bilateral.results.within_subject_sd - 0.5) < 1e-12);
assert.ok(Math.abs(bilateral.results.between_subject_sd) < 1e-12);
assert.match(bilateral.warnings.join(' '), /random-intercept method-of-moments/);
const separatedClusters = api.analyse(api.parseCsv('study_code,a,b\nS001,10,9\nS001,12,9\nS002,15,10\nS002,17,10\n'), 'bland_altman', { variable_a: 'a', variable_b: 'b', cluster_id: 'study_code' });
assert.equal(separatedClusters.results.agreement_method, 'repeated_measures_random_intercept_mom');
assert.ok(separatedClusters.results.between_subject_sd > 0);
assert.ok(separatedClusters.results.total_agreement_sd > separatedClusters.results.within_subject_sd);
assert.ok(separatedClusters.results.lower_95_percent_limit_of_agreement < separatedClusters.results.mean_difference_method_a_minus_b);
assert.ok(separatedClusters.results.upper_95_percent_limit_of_agreement > separatedClusters.results.mean_difference_method_a_minus_b);
assert.throws(
  () => api.analyse(api.parseCsv('study_code,a,b\n,10,9\nS001,12,11\n'), 'bland_altman', { variable_a: 'a', variable_b: 'b', cluster_id: 'study_code' }),
  /no patient\/cluster key/
);
assert.match(source, /Patient \/ cluster key \(recommended for two-eye studies\)/);
console.log('PASS repeated-measures Bland–Altman: cluster counts and within-/between-subject variance components produce clustered limits of agreement');
assert.throws(() => api.analyse(api.parseCsv('a,b\n1,1\n'), 'bland_altman', { variable_a: 'a', variable_b: 'b' }), /at least two complete paired measurements/);
assert.match(source, /bland_altman:'Bland–Altman analysis/);
console.log('PASS Bland–Altman: paired bias, sample SD, 95% limits of agreement and minimum-pair validation');

const paired = api.parseCsv('before,after\n5,4\n7,5\n9,8\n12,8\n');
const wx = api.analyse(paired, 'wilcoxon_signed_rank', { variable_a: 'before', variable_b: 'after' });
assert.equal(wx.results.n_nonzero_pairs, 4);
assert.equal(wx.results.n_zero_differences, 0);
assert.equal(wx.results.w, 0);
assert.ok(wx.results.p_value > 0 && wx.results.p_value < 1);
assert.throws(
  () => api.analyse(api.parseCsv('study_code,before,after\nS001,5,4\nS001,7,5\nS002,9,8\nS003,12,8\n'), 'wilcoxon_signed_rank', { variable_a: 'before', variable_b: 'after', cluster_id: 'study_code' }),
  /one complete paired record per independent patient\/cluster/
);
assert.throws(
  () => api.analyse(api.parseCsv('study_code,before,after\nS001,5,4\nS002,7,5\n,9,8\n'), 'wilcoxon_signed_rank', { variable_a: 'before', variable_b: 'after', cluster_id: 'study_code' }),
  /no patient\/cluster key/
);
const clusteredWx = api.analyse(api.parseCsv('study_code,before,after\nS001,5,4\nS002,7,5\nS003,9,8\nS004,12,8\n'), 'wilcoxon_signed_rank', { variable_a: 'before', variable_b: 'after', cluster_id: 'study_code' });
assert.equal(clusteredWx.results.n_nonzero_pairs, 4);
assert.ok(clusteredWx.variables.includes('study_code'));
assert.match(clusteredWx.assumptions.join(' '), /at most one complete pair/);
assert.match(source, /Patient \/ cluster key \(recommended when multiple rows or eyes belong to one participant\)/);


api.renderResult({
  run_type: 'mann_whitney_u',
  title: 'Mann–Whitney U (independent groups)',
  results: mw.results,
  warnings: mw.warnings,
  assumptions: mw.assumptions
});
const html = element('statsAnalysisOutput').innerHTML;
assert.match(html, /<th>Median<\/th>/);
assert.doesNotMatch(html, /<th>Mean<\/th>|<th>SD<\/th>/);
assert.match(html, /2\.0000/);
assert.match(html, /5\.0000/);
assert.equal(element('statsSaveRun').disabled, false);

console.log('PASS statistics UI: Mann–Whitney groups render medians without mean/SD errors');
console.log('PASS statistics math: Mann–Whitney U and tie-corrected Wilcoxon execute with finite p-values');

assert.throws(
  () => api.analyse(api.parseCsv('group,outcome\nA,X\nA,Y\nB,\nB,\n'), 'chi_square', { variable_a: 'group', variable_b: 'outcome' }),
  /Each selected category must have at least one complete observation/
);
assert.throws(
  () => api.analyse(api.parseCsv('group,outcome\nA,\nB,\n,X\n,Y\n'), 'chi_square', { variable_a: 'group', variable_b: 'outcome' }),
  /No complete observations remain/
);
console.log('PASS contingency analysis: empty complete-case margins and zero complete observations are rejected safely');


const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
assert.match(page, /function renderApprovedResearchHandoff/);
assert.ok(page.includes(".from('production_research_tables')") && page.includes(".eq('status', 'approved')"));
assert.ok(page.includes(".from('production_statistics_runs')") && page.includes(".eq('review_status', 'approved')"));
assert.match(page, /data-prod-insert-output/);
assert.match(page, /insertApprovedResearchOutput/);
console.log('PASS thesis handoff: final compilation imports only human-approved aggregate tables and statistical outputs');

assert.equal((page.match(/assets\/js\/thesis-statistics\.js/g) || []).length, 1,
  'the statistics workspace must load exactly once');
assert.doesNotMatch(page, /<script[^>]+assets\/js\/thesis-research-tables\.js/,
  'the legacy duplicate table module must not be loaded alongside the statistics workspace');
console.log('PASS statistics integration: only one thesis table event-handler module is loaded');
assert.doesNotMatch(page, /initThesisResearchTables/,
  'the admin route must not initialize the removed duplicate table module');

const bilateralRows = { headers: ['study_code','eye','age'], rows: [] };
for (let i=1;i<=100;i++) bilateralRows.rows.push(['S'+String(i).padStart(3,'0'),'L','40'],['S'+String(i).padStart(3,'0'),'R','40']);
const integrity = api.auditMasterChart(bilateralRows,'study_code','eye');
assert.equal(integrity.total_rows,200);
assert.equal(integrity.participants,100);
assert.equal(integrity.participants_with_two_rows,100);
assert.equal(integrity.participants_with_one_row,0);
assert.equal(integrity.missing_participant_rows,0);
assert.equal(integrity.duplicate_participant_eye_rows,0);
assert.equal(integrity.unrecognised_eye_rows,0);
assert.equal(Object.keys(integrity).some(k=>/patient|study_code|identifier_values/i.test(k)),false,
  'integrity audit returns aggregate counts only and never returns participant identifiers');
const flawedIntegrity = api.auditMasterChart({
  headers:['participant_code','laterality'],
  rows:[['P1','L'],['P1','Left'],['P1','R'],['P2','?'],['','R'],['P3','']]
},'participant_code','laterality');
assert.equal(flawedIntegrity.participants,3);
assert.equal(flawedIntegrity.missing_participant_rows,1);
assert.equal(flawedIntegrity.missing_eye_rows,1);
assert.equal(flawedIntegrity.unrecognised_eye_rows,1);
assert.equal(flawedIntegrity.duplicate_participant_eye_rows,1);
assert.throws(()=>api.auditMasterChart({headers:['age'],rows:[['40'] ]},'study_code',''),/valid participant/);
assert.throws(()=>api.auditMasterChart({headers:['study_code'],rows:[['P1']]},'study_code','eye'),/valid eye/);
assert.match(pageSource,/id="statsRecordAuditControls"/);
assert.match(pageSource,/id="statsAuditRecords"/);
console.log('PASS master chart integrity audit: bilateral 100-patient/200-eye structure, duplicate laterality, missing keys and unknown eye labels are checked locally');

// ---- Thesis Studio additions (migration 043): multi-group and repeated-measures tests, checked against SciPy.
{
  const near = (x, y, tol, msg) => assert.ok(Math.abs(x - y) < tol, msg + ' (got ' + x + ', expected ' + y + ')');
  const g = 'group,iop\n' + [[15.8,17.6,16.4,18.0,17.2].map(v => 'low,' + v), [15.9,18.1,16.6,19.0,18.4,17.7].map(v => 'mid,' + v), [16.2,24.2,20.7,22.5,23.9].map(v => 'high,' + v)].flat().join('\n') + '\n';
  const groups = api.parseCsv(g);
  const an = api.analyse(groups, 'one_way_anova', { outcome: 'iop', group: 'group' });
  near(an.results.F, 7.473962449031196, 1e-9, 'one-way ANOVA F matches scipy.stats.f_oneway');
  near(an.results.p_value, 0.0069081156723307625, 1e-9, 'one-way ANOVA p matches scipy');
  assert.equal(an.results.pairwise.length, 3, 'ANOVA gives three Bonferroni-adjusted pairwise comparisons');
  assert.ok(an.results.pairwise.every(x => x.p_adjusted >= x.p_value), 'Bonferroni p is never smaller than the raw p');
  const kw = api.analyse(groups, 'kruskal_wallis', { outcome: 'iop', group: 'group' });
  near(kw.results.H, 5.205882352941181, 1e-9, 'Kruskal–Wallis H matches scipy.stats.kruskal');
  near(kw.results.p_value, 0.07405544745148226, 1e-9, 'Kruskal–Wallis p matches scipy');
  assert.throws(() => api.analyse(api.parseCsv('group,iop\nA,1\nA,2\nB,3\n'), 'one_way_anova', { outcome: 'iop', group: 'group' }), /at least two complete/);
  const t = [[15,16,14,17,15,16,18,15],[19,20,17,21,18,19,22,18],[17,18,15,19,16,17,20,17],[15,16,14,17,15,16,18,16]];
  const rep = api.parseCsv('iop_before,iop_1h,iop_1d,iop_1w\n' + t[0].map((_, i) => t.map(c => c[i]).join(',')).join('\n') + '\n,20,18,16\n');
  const fr = api.analyse(rep, 'friedman', { measure_1: 'iop_before', measure_2: 'iop_1h', measure_3: 'iop_1d', measure_4: 'iop_1w', measure_5: '', measure_6: '' });
  near(fr.results.chi_square, 23.712328767123275, 1e-9, 'Friedman chi-square matches scipy.stats.friedmanchisquare (tie-corrected)');
  near(fr.results.p_value, 2.868378865687394e-05, 1e-12, 'Friedman p matches scipy');
  assert.equal(fr.results.n_complete, 8, 'rows missing a time point are excluded');
  assert.equal(fr.results.rows_excluded, 1, 'excluded rows are counted');
  near(fr.results.pairwise[0].p_value, 3.318513175117344e-07, 1e-12, 'paired comparison with baseline matches scipy.stats.ttest_rel');
  near(fr.results.pairwise[0].p_adjusted, Math.min(1, 3.318513175117344e-07 * 3), 1e-12, 'baseline comparisons are Bonferroni-adjusted for 3 comparisons');
  assert.throws(() => api.analyse(rep, 'friedman', { measure_1: 'iop_before', measure_2: 'iop_before' }), /different variable/);
  // Methods paragraph with the workings, like the reference thesis.
  const w = api.sampleMethodsText('sample_size_paired_mean', { sd_difference: '0.5', difference: '0.27', alpha: '0.05', power: '0.80' },
    { zA: 1.959964, zB: 0.841621, alpha: '0.05', base: 26.92, baseN: 27, adjusted: 30, de: 1, nr: 0.1, perGroup: false, formula: 'n pairs = (Zα + Zβ)² × SDdiff² / Δ²' });
  assert.match(w.text, /SDdiff = 0\.5/); assert.match(w.text, /Δ = 0\.27/); assert.match(w.text, /80% power/); assert.match(w.text, /10% non-response/); assert.match(w.text, /required sample size is 30/);
  assert.match(w.reference, /Chow SC/);
  assert.match(pageSource, /<option value="friedman">/, 'the new tests are offered on the Statistics page');
  console.log('PASS Thesis Studio statistics: ANOVA, Kruskal–Wallis and Friedman match SciPy; Methods paragraph shows the workings');
}
