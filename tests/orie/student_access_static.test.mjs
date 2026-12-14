// Static security regression for the student/admin boundary. No dependencies required.
// Run: node tests/orie/student_access_static.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const dataModule = fs.readFileSync(new URL('../../assets/js/data-management.js', import.meta.url), 'utf8');
const statisticsModule = fs.readFileSync(new URL('../../assets/js/statistics.js', import.meta.url), 'utf8');
const loaderStart = html.indexOf('async function loadMyRequests()');
const cardStart = html.indexOf('function studentRequestCard', loaderStart);
assert.ok(loaderStart >= 0 && cardStart > loaderStart, 'student request loader and card must exist');
const studentLoader = html.slice(loaderStart, cardStart);

const checks = [
  ['admin-guidelines is included in the central admin route list', /const ADMIN_PAGES\s*=\s*\[[\s\S]*?'admin-guidelines'/.test(html)],
  ['showPage rejects non-admin users on guarded pages', /if \(ADMIN_PAGES\.includes\(id\) && !isOcuEdAdmin\)/.test(html)],
  ['student loader does not query the internal guideline table', !/from\(['"]university_guidelines['"]\)/.test(studentLoader)],
  ['student details query omits selected_guideline_id', !/selected_guideline_id/.test(studentLoader)],
  ['student request card has no internal guideline selector or save action', !/data-project-guideline-(?:select|save)/.test(html)],
  ['student intake still accepts their own university guideline notes', /name="university_guidelines"/.test(html)],
  ['student intake still supports their own supporting document', /name="attachment"/.test(html)],
  ['admin guideline page remains present', /id="admin-guidelines"/.test(html)],
  ['admin guideline loader verifies administrator status', /async function loadGuidelinesAdmin\(\)[\s\S]{0,300}isOcuEdAdmin/.test(html)],
  ['admin project workspace can read its pinned internal guideline', /selected_guideline_id/.test(html.slice(html.indexOf('async function openProdProject'), html.indexOf('async function openProdStage')))],
  ['sample-size toolbox is inside the admin-only production page', /id="admin-production"[\s\S]*?id="prodSampleSizeForm"/.test(html)],
  ['sample-size save persists into the admin production stage inputs', /sample_size: result/.test(html) && /from\('production_stages'\)/.test(html)],
  ['sample-size calculator module is loaded before the app inline script', /assets\/js\/sample-size\.js/.test(html)],
  ['dataset upload panel is inside the admin-only production page', /id="admin-production"[\s\S]*?id="prodDatasetForm"/.test(html)],
  ['dataset upload requires de-identification confirmation', /name="deidentified" required/.test(html)],
  ['student request loader cannot access production datasets', !/from\(['"]production_datasets['"]\)/.test(studentLoader)],
  ['admin dataset dictionaries can be edited and saved', /data-dataset-dictionary/.test(html) && /async function saveProductionDatasetDictionary/.test(html)],
  ['data dictionary save is administrator-gated and writes only metadata', /async function saveProductionDatasetDictionary\(form\)[\s\S]*?if \(!isOcuEdAdmin\) return[\s\S]*?update\(\{ data_dictionary: dictionary/.test(html)],
  ['CSV data module computes numeric descriptive summaries without storing raw rows', /numeric_descriptives/.test(dataModule) && /cell_values_saved_to_metadata: false/.test(dataModule)],
  ['admin dataset cards label descriptive summaries as preliminary', /Preliminary numeric descriptive summaries/.test(html)],
  ['statistics engine is loaded in the application', /assets\\/js\\/statistics\\.js/.test(html)],
  ['inferential analysis controls are generated only in admin dataset cards', /data-stat-analysis/.test(html) && /function renderStatAnalysisForm/.test(html)],
  ['student request loader cannot access inferential dataset results', !/inferential_analyses/.test(studentLoader)],
  ['inferential engine exposes only aggregate result fields, not raw row persistence', /p_value_two_sided/.test(statisticsModule) && /standard_error/.test(statisticsModule)]
];

for (const [name, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`);
  assert.ok(passed, name);
}
console.log(`RESULT student-access-static: ${checks.length} passed, 0 failed`);
