// OcuEd Data Management — CSV structural inspection only.
// Cell values are processed in-memory in the administrator's browser and are never returned
// in the metadata summary. This is not a clinical-data validation or outlier-detection engine.
(function (root) {
  const MAX_ROWS = 100000;
  const MAX_COLUMNS = 250;
  const SENSITIVE_HEADERS = new Set([
    'name','fullname','patientname','participantname','subjectname','patientidentifier','participantidentifier','patientrecordnumber','recordnumber','mrn','uhid','hospitalid','hospitalnumber','hospitalrecordnumber','patientid','participantid','subjectid',
    'phone','mobile','contact','contactnumber','email','emailaddress','address','residentialaddress','dob','dateofbirth','birthdate','aadhaar','aadhar',
    'passport','nationalid'
  ]);

  function parseCsv(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('The CSV file is empty.');
    text = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += ch;
      } else if (ch === '"' && field.length === 0) {
        quoted = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(v => v.trim() !== '')) rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
    if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
    row.push(field);
    if (row.some(v => v.trim() !== '')) rows.push(row);
    if (rows.length < 2) throw new Error('The CSV must contain a header row and at least one data row.');

    const headers = rows[0].map(v => v.trim());
    if (headers.some(v => !v)) throw new Error('Every CSV column must have a non-empty header.');
    if (headers.length > MAX_COLUMNS) throw new Error('The CSV exceeds the 250-column safety limit.');
    const normalized = headers.map(v => v.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (new Set(normalized).size !== normalized.length) throw new Error('The CSV contains duplicate column headers. Rename them so each variable is unique.');
    const sensitive = headers.filter(h => SENSITIVE_HEADERS.has(h.toLowerCase().replace(/[^a-z0-9]/g, '')));
    if (sensitive.length) throw new Error('Potential direct identifiers found in column headers: ' + sensitive.join(', ') + '. Remove or rename these fields to de-identified study variables before upload.');
    const data = rows.slice(1);
    if (data.length > MAX_ROWS) throw new Error('The CSV exceeds the 100,000-row safety limit.');
    for (let i = 0; i < data.length; i++) {
      if (data[i].length !== headers.length) throw new Error('Row ' + (i + 2) + ' has ' + data[i].length + ' cells; expected ' + headers.length + '. Correct the CSV structure and retry.');
    }
    return { headers, data };
  }

  function summarizeCsv(text) {
    const { headers, data } = parseCsv(text);
    const dictionary = headers.map((name, index) => {
      const values = data.map(row => String(row[index] ?? '').trim());
      const present = values.filter(v => v !== '');
      const numeric = present.map(Number);
      const isNumeric = present.length > 0 && numeric.every(Number.isFinite);
      const unique = new Set(present);
      const normalizedName = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const isIdentifier = /(^id$|(?:^|[_\\s-])id$|(?:^|[_\\s-])(code|serial_no|record_no|record_number|case_no|case_number)$)/i.test(name.trim())
        || /^(serial|record|case)(id|no|number)$/.test(normalizedName);
      const inferredType = isIdentifier ? 'identifier' : isNumeric ? 'numeric'
        : unique.size <= Math.min(20, Math.max(5, Math.ceil(present.length * 0.1))) ? 'categorical' : 'text';
      const entry = {
        name,
        label: name.replace(/[_-]+/g, ' '),
        inferred_type: inferredType,
        analysis_type: inferredType,
        unit: '',
        missing_count: values.length - present.length,
        missing_percent: Number(((values.length - present.length) / Math.max(1, values.length) * 100).toFixed(2)),
        distinct_count: unique.size
      };
      if (isNumeric && numeric.length) {
        entry.minimum = numeric.reduce((min, value) => Math.min(min, value), Infinity);
        entry.maximum = numeric.reduce((max, value) => Math.max(max, value), -Infinity);
      }
      return entry;
    });
    const missingCells = dictionary.reduce((sum, item) => sum + item.missing_count, 0);
    const rowsWithMissing = data.filter(row => row.some(v => String(v ?? '').trim() === '')).length;
    const quantile = (sorted, p) => {
      if (!sorted.length) return null;
      const position = (sorted.length - 1) * p;
      const lower = Math.floor(position), upper = Math.ceil(position);
      return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
    };
    const numericDescriptives = dictionary.flatMap((item, index) => {
      if (item.analysis_type !== 'numeric') return [];
      const values = data.map(row => String(row[index] ?? '').trim()).filter(v => v !== '').map(Number);
      if (!values.length) return [];
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const variance = values.length > 1
        ? values.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / (values.length - 1)
        : null;
      const sorted = values.slice().sort((a, b) => a - b);
      const q1 = quantile(sorted, 0.25), q3 = quantile(sorted, 0.75);
      const iqr = q3 - q1;
      const lowerFence = q1 - 1.5 * iqr, upperFence = q3 + 1.5 * iqr;
      const outlierCount = values.filter(value => value < lowerFence || value > upperFence).length;
      const round = value => value == null ? null : Number(value.toFixed(3));
      return [{
        variable: item.name, n: values.length, missing_count: item.missing_count,
        mean: round(mean), standard_deviation: variance == null ? null : round(Math.sqrt(variance)),
        median: round(quantile(sorted, 0.5)), q1: round(q1),
        q3: round(q3), minimum: round(sorted[0]), maximum: round(sorted[sorted.length - 1]),
        iqr_lower_fence: round(lowerFence), iqr_upper_fence: round(upperFence),
        tukey_iqr_flag_count: outlierCount
      }];
    });
    return {
      row_count: data.length,
      column_count: headers.length,
      data_dictionary: dictionary,
      validation_report: {
        parser: 'ocued-csv-structural-v1',
        structural_check: 'passed',
        missing_cells: missingCells,
        rows_with_missing: rowsWithMissing,
        rows_checked: data.length,
        columns_checked: headers.length,
        numeric_descriptives: numericDescriptives,
        cell_values_saved_to_metadata: false,
        limitations: [
          'Structural and missingness summary only; not clinical validation.',
          'Numeric descriptive summaries only; no inferential tests, p-values or confidence intervals.',
          'No outlier detection, range validation or statistical analysis has been performed.',
          'Direct identifiers in cell values or free-text fields require manual review.'
        ]
      }
    };
  }

  async function sha256(file) {
    if (!root.crypto || !root.crypto.subtle) throw new Error('Secure SHA-256 hashing is unavailable in this browser session. Use the secure OcuEd site and try again.');
    const bytes = await file.arrayBuffer();
    const digest = await root.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }

  const api = { parseCsv, summarizeCsv, sha256, MAX_ROWS, MAX_COLUMNS };
  root.OcuDataManagement = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
