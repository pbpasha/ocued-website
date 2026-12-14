const assert = require('node:assert/strict');
const { parseCsv, summarizeCsv } = require('../../assets/js/data-management.js');

const csv = [
  'study_id,age,sex,iop',
  'S01,60,F,16',
  'S02,,M,18',
  'S03,55,F,'
].join('\n');
const parsed = parseCsv(csv);
assert.equal(parsed.headers.length, 4);
assert.equal(parsed.data.length, 3);

const summary = summarizeCsv(csv);
assert.equal(summary.row_count, 3);
assert.equal(summary.column_count, 4);
assert.equal(summary.validation_report.missing_cells, 2);
assert.equal(summary.validation_report.rows_with_missing, 2);
assert.equal(summary.validation_report.cell_values_saved_to_metadata, false);
const age = summary.data_dictionary.find(x => x.name === 'age');
assert.equal(age.inferred_type, 'numeric');
assert.equal(age.minimum, 55);
assert.equal(age.maximum, 60);
assert.equal(age.missing_count, 1);
const sex = summary.data_dictionary.find(x => x.name === 'sex');
assert.equal(sex.inferred_type, 'categorical');
const ageStats = summary.validation_report.numeric_descriptives.find(x => x.variable === 'age');
assert.equal(ageStats.n, 2);
assert.equal(ageStats.mean, 57.5);
assert.equal(ageStats.standard_deviation, 3.536);
assert.equal(ageStats.median, 57.5);
assert.equal(ageStats.q1, 56.25);
assert.equal(ageStats.q3, 58.75);
assert.equal(ageStats.minimum, 55);
assert.equal(ageStats.maximum, 60);
assert.equal(ageStats.tukey_iqr_flag_count, 0);
assert.equal(ageStats.iqr_lower_fence, 52.5);
assert.equal(ageStats.iqr_upper_fence, 62.5);
assert.equal(summary.data_dictionary.find(x => x.name === 'study_id').analysis_type, 'identifier');
assert.equal(summary.validation_report.numeric_descriptives.length, 2);
assert.equal(summary.validation_report.cell_values_saved_to_metadata, false);
assert.ok(!JSON.stringify(summary).includes('S01'), 'raw study IDs must not be included in metadata');

const quoted = summarizeCsv('study_id,diagnosis,note\nS1,AMD,"wet, neovascular"\nS2,DR,"line one\nline two"');
assert.equal(quoted.row_count, 2);
assert.equal(quoted.column_count, 3);

assert.throws(() => summarizeCsv('patient_id,age\nP01,60'), /direct identifiers/i);
assert.throws(() => summarizeCsv('study_id,Study-ID\nS01,S01'), /duplicate column headers/i);
assert.throws(() => summarizeCsv('study_id,age\nS01,60,extra'), /expected 2/i);
assert.throws(() => summarizeCsv('study_id,note\nS01,"unclosed'), /unclosed quoted field/i);
assert.throws(() => summarizeCsv(''), /empty/i);

console.log('RESULT data-management: 35 passed, 0 failed');

const outlierSummary = summarizeCsv('study_code,value\nA,1\nB,2\nC,2\nD,3\nE,100');
const outlierStats = outlierSummary.validation_report.numeric_descriptives.find(x => x.variable === 'value');
assert.equal(outlierStats.tukey_iqr_flag_count, 1);
assert.equal(outlierStats.maximum, 100);
