/* OcuEd Tables & Statistics — admin-only, client-side analysis.
   Raw CSV files remain in a private bucket. Only hashes, dictionary metadata and aggregate outputs
   are stored in public database tables. Statistical tests are explicitly selected by an admin. */
(() => {
  'use strict';
  const BUCKET='ocued-thesis-datasets',MAX_BYTES=20*1024*1024,MAX_ROWS=100000,MAX_COLS=250;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const missing=v=>['','na','n/a','null','none','.','nan'].includes(String(v??'').trim().toLowerCase());
  const safeNumber=v=>{if(missing(v))return null;const n=Number(String(v).trim());return Number.isFinite(n)?n:null;};
  let projects=[],datasets=[],dictionary=[],selectedDataset=null,parsedCache=null,currentResult=null,busy=false,researchTables=[],editingResearchTableId='',previewPage=0;
  const PREVIEW_PAGE_SIZE=50;
  const status=(kind,msg)=>{const e=$('statsStatus');if(e){e.className='status-msg'+(kind?' is-'+kind:'');e.textContent=msg||'';}};
  const runStatus={draft:'Draft',pending_review:'Pending review',approved:'Approved',changes_requested:'Changes requested',rejected:'Rejected'};
  const methods={
    descriptive_numeric:'Descriptive statistics (numeric)',
    frequency:'Frequency table (categorical)',
    welch_t:'Welch independent-samples t-test',
    paired_t:'Paired t-test',
    bland_altman:'Bland–Altman analysis (method agreement)',
    pearson_correlation:'Pearson correlation',
    spearman_correlation:'Spearman rank correlation',
    chi_square:'Pearson chi-square',
    fisher_exact:'Fisher exact (2×2)',
    mann_whitney_u:'Mann–Whitney U (independent groups)',
    one_way_anova:'One-way ANOVA (3+ independent groups)',
    kruskal_wallis:'Kruskal–Wallis (3+ independent groups)',
    mcnemar:'McNemar exact test (paired binary data)',
    cohens_kappa:'Cohen kappa (two categorical raters)',
    icc_absolute_agreement:'ICC(2,1) absolute agreement',
    roc_auc:'ROC curve / AUC (binary outcome)',
    wilcoxon_signed_rank:'Wilcoxon signed-rank (paired data)',
    sample_size_proportion:'Single proportion',
    sample_size_mean:'Single mean',
    sample_size_two_proportions:'Two independent proportions',
    sample_size_two_means:'Two independent means',
    sample_size_paired_mean:'Paired mean difference',
    sample_size_correlation:'Correlation'
  };
  function normalizedHeaderName(header){
    return String(header||'').trim().replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase()
      .replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
  }
  function isPseudonymousCodeHeader(header){
    return /^(?:study|subject|participant|case|record|patient|cluster)_code$/.test(normalizedHeaderName(header));
  }
  function directIdentifierHeaders(headers){
    const tokens=new Set(['id','patient','subject','record','case','mrn','uhid','name','phone','mobile','email','address','dob','passport','ssn','aadhaar','aadhar','abha','healthid','contact']);
    const compound=/^(?:dateofbirth|birthdate|patientnumber|subjectnumber|recordnumber|casenumber|hospitalnumber|hospitalid)$/;
    return headers.filter(header=>{
      const normalized=normalizedHeaderName(header),compact=normalized.replace(/_/g,'');
      if(isPseudonymousCodeHeader(header))return false;
      return compound.test(compact)||normalized.split('_').some(token=>tokens.has(token))
        ||/(patient|subject|record|case|hospital)(?:id|number|no)$/.test(compact)
        ||/(?:mrn|uhid|aadhaar|aadhar|abha|healthid)/.test(compact);
    });
  }
  function parseCsv(text){
    text=String(text||'').replace(/^\uFEFF/,'');
    const rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){
        if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}
        else if(c==='"')quoted=false;
        else cell+=c;
      }else if(c==='"'&&cell==='')quoted=true;
      else if(c===','){row.push(cell);cell='';}
      else if(c==='\n'||c==='\r'){
        if(c==='\r'&&text[i+1]==='\n')i++;
        row.push(cell);cell='';
        if(row.some(v=>!missing(v)))rows.push(row);
        row=[];
        if(rows.length>MAX_ROWS+1)throw new Error('CSV exceeds 100,000 data rows.');
      }else cell+=c;
    }
    if(quoted)throw new Error('CSV contains an unclosed quoted field.');
    if(cell.length||row.length){row.push(cell);if(row.some(v=>!missing(v)))rows.push(row);}
    if(rows.length<2)throw new Error('CSV needs a header row and at least one data row.');
    const headers=rows.shift().map(h=>String(h).trim());
    if(!headers.length||headers.length>MAX_COLS)throw new Error('CSV must contain between 1 and 250 variables.');
    if(headers.some(h=>!h))throw new Error('Every column must have a non-empty header.');
    const lower=headers.map(h=>h.toLowerCase());
    if(new Set(lower).size!==lower.length)throw new Error('Duplicate column names found. Rename duplicates in the master chart first.');
    if(rows.length>MAX_ROWS)throw new Error('CSV exceeds 100,000 data rows.');
    for(let i=0;i<rows.length;i++)if(rows[i].length!==headers.length)throw new Error('Row '+(i+2)+' has '+rows[i].length+' cells; expected '+headers.length+'.');
    return {headers,rows};
  }
  function parsePastedMasterChart(text){
    const source=String(text||'').replace(/^\uFEFF/,'');
    if(source.length>20*1024*1024)throw new Error('Pasted data exceeds the 20 MB limit.');
    const rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<source.length;i++){
      const c=source[i];
      if(quoted){
        if(c==='"'&&source[i+1]==='"'){cell+='"';i++;}
        else if(c==='"')quoted=false;
        else cell+=c;
      }else if(c==='"'&&cell==='')quoted=true;
      else if(c==='\t'){row.push(cell);cell='';}
      else if(c==='\n'||c==='\r'){
        if(c==='\r'&&source[i+1]==='\n')i++;
        row.push(cell);cell='';
        if(row.some(value=>String(value).trim()!==''))rows.push(row);
        row=[];
        if(rows.length>MAX_ROWS+1)throw new Error('Pasted data exceeds 100,000 rows.');
      }else cell+=c;
    }
    if(quoted)throw new Error('Pasted data contains an unclosed quoted cell.');
    if(cell.length||row.length){row.push(cell);if(row.some(value=>String(value).trim()!==''))rows.push(row);}
    if(rows.length<2)throw new Error('Paste a heading row and at least one data row.');
    const headers=rows.shift().map(value=>String(value).trim());
    if(!headers.length||headers.length>MAX_COLS||headers.some(value=>!value))throw new Error('Use between 1 and 250 non-empty column headings.');
    if(new Set(headers.map(value=>value.toLowerCase())).size!==headers.length)throw new Error('Duplicate column headings are not allowed.');
    for(let i=0;i<rows.length;i++){
      if(rows[i].length!==headers.length)throw new Error('Pasted row '+(i+2)+' has '+rows[i].length+' cells; expected '+headers.length+'.');
      if(rows[i].some(value=>value.length>20000))throw new Error('A pasted cell exceeds the 20,000-character limit.');
    }
    if(rows.length>MAX_ROWS)throw new Error('Pasted data exceeds 100,000 rows.');
    return {headers,rows};
  }
  function csvFromRows(headers,rows){
    const quote=value=>{const s=String(value??'');return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
    return [headers,...rows].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
  }
  function preparePastedUpload(){
    try{
      const parsed=parsePastedMasterChart($('statsPasteGrid').value);
      if(typeof DataTransfer==='undefined'||typeof File==='undefined')throw new Error('This browser cannot prepare a local file from pasted data. Use Download template and upload a CSV instead.');
      const file=new File([csvFromRows(parsed.headers,parsed.rows)],'pasted-master-chart.csv',{type:'text/csv'});
      const transfer=new DataTransfer();transfer.items.add(file);
      $('statsUploadForm').elements.file.files=transfer.files;
      if(!$('statsUploadForm').elements.display_name.value.trim())$('statsUploadForm').elements.display_name.value='Pasted master chart';
      status('success','Prepared '+parsed.rows.length+' rows and '+parsed.headers.length+' variables. Review the upload form, confirm de-identification and press Upload CSV.');
    }catch(err){status('error',err.message||'Could not prepare pasted data.');}
  }
  function downloadMasterChartTemplate(){
    const headers=['study_code','age_years','sex','group','outcome'];
    const blob=new Blob([csvFromRows(headers,[])],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download='ocued-master-chart-template.csv';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
    status('success','Blank CSV template downloaded. Replace the example headings with your study variables and add data rows.');
  }
  function detectType(values){
    const v=values.filter(x=>!missing(x)).map(x=>String(x).trim());
    if(!v.length)return 'text';
    const nums=v.map(safeNumber);
    if(nums.every(x=>x!==null))return 'numeric';
    if(v.every(x=>/^(true|false|yes|no)$/i.test(x)))return 'boolean';
    if(v.every(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))))return 'date';
    const unique=new Set(v).size;
    if(unique<=20||unique/v.length<=0.15)return 'categorical';
    return 'text';
  }
  function labelFor(h){return String(h).replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
  function dictionaryFrom(parsed){
    return parsed.headers.map((name,i)=>{
      const vals=parsed.rows.map(r=>r[i]),present=vals.filter(v=>!missing(v)),type=detectType(vals);
      const nums=type==='numeric'?present.map(safeNumber).filter(v=>v!==null):[];
      const unique=new Set(present.map(v=>String(v).trim())).size;
      const normalizedName=normalizedHeaderName(name);
      const identifier=/(^id$|_id$|mrn|uhid|patient|serial|name|record)/i.test(name)
        ||/^(?:study|subject|participant|case|record|patient|cluster)_code$/.test(normalizedName);
      return {variable_name:name,display_label:labelFor(name),data_type:type,
        role:identifier?'identifier':'covariate',unit:'',
        expected_min:null,expected_max:null,
        observed_min:nums.length?nums.reduce((a,b)=>Math.min(a,b),Infinity):null,
        observed_max:nums.length?nums.reduce((a,b)=>Math.max(a,b),-Infinity):null,
        missing_count:vals.length-present.length,out_of_range_count:0,invalid_count:0,unique_count:unique,
        validation_status:'needs_review',
        validation_notes:(vals.length-present.length)+' missing value(s); '+unique+' distinct non-missing value(s).'};
    });
  }
  async function sha256(file){
    if(!crypto?.subtle)throw new Error('Secure SHA-256 is not available in this browser.');
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  function uuid(){if(!crypto?.randomUUID)throw new Error('Secure file identifiers are not available in this browser.');return crypto.randomUUID();}
  async function load(){
    if(!window.__OcuEdTablesReady||!window.__OcuEdTablesAdmin){status('error','Administrator access required.');return;}
    status('info','Loading production projects…');sampleFields();
    try{
      await fetchAdminCore();
      const {data,error}=await client.from('production_projects').select('id,request_id,title,status').order('created_at',{ascending:false});
      if(error)throw error;
      const eligible=new Set((adminData.requests||[]).filter(r=>PROD_ELIGIBLE.includes(r.status)).map(r=>r.id));
      projects=(data||[]).filter(p=>eligible.has(p.request_id));
      const sel=$('statsProject'),prev=sel.value;
      sel.innerHTML='<option value="">Select a production project</option>'+projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.title||'Untitled project')+'</option>').join('');
      sel.value=projects.some(p=>p.id===prev)?prev:(projects[0]?.id||'');
      if(sel.value){await loadDatasets();await loadResearchTables();}else{$('statsDatasetList').innerHTML='<div class="empty">No active production projects yet.</div>';$('tsTablesList').innerHTML='<div class="empty">No active production projects yet.</div>';status('success','No active production projects found.');}
    }catch(e){console.error(e);status('error','Could not load statistics workspace: '+(e.message||'Check migration 013 and administrator access.'));}
  }
  async function loadDatasets(){
    const projectId=$('statsProject').value;
    selectedDataset=null;dictionary=[];parsedCache=null;currentResult=null;previewPage=0;$('statsPreviewData').disabled=true;$('statsDataPreview').innerHTML='<p class="muted">Select a dataset to preview its verified rows.</p>';$('statsSaveRun').disabled=true;$('statsSaveSample').disabled=true;$('statsAnalysisOutput').innerHTML='';$('statsSampleOutput').innerHTML='';
    if(!projectId){$('statsDatasetList').innerHTML='<div class="empty">Select a production project.</div>';return;}
    const {data,error}=await client.from('production_datasets').select('*').eq('project_id',projectId).order('created_at',{ascending:false});
    if(error)throw error;
    datasets=data||[];
    $('statsDatasetList').innerHTML=datasets.length?datasets.map(d=>'<button type="button" class="stats-dataset '+(d.id===selectedDataset?.id?'active':'')+'" data-stats-dataset="'+esc(d.id)+'"><strong>'+esc(d.display_name)+'</strong><small>'+esc(d.row_count)+' rows · '+esc(d.column_count)+' variables · '+esc(d.status)+'</small></button>').join(''):'<div class="empty">No dataset uploaded for this project yet.</div>';
    if(datasets.length)await selectDataset(datasets[0].id);
    await loadHistory();
  }
  async function selectDataset(id){
    const d=datasets.find(x=>x.id===id);if(!d)return;
    selectedDataset=d;parsedCache=null;currentResult=null;previewPage=0;$('statsPreviewData').disabled=false;$('statsDataPreview').innerHTML='<p class="muted">Select “Preview master chart” to inspect the verified CSV values.</p>';$('statsSaveRun').disabled=true;$('statsSaveSample').disabled=true;$('statsAnalysisOutput').innerHTML='';$('statsSampleOutput').innerHTML='';
    const {data,error}=await client.from('production_dataset_variables').select('*').eq('dataset_id',id).order('variable_name');
    if(error)throw error;
    dictionary=data||[];
    renderDataset();renderDictionary();renderDatasetList();
    await renderAnalysisFields();
    await loadHistory();
  }
  function renderDatasetList(){
    $('statsDatasetList').innerHTML=datasets.map(d=>'<button type="button" class="stats-dataset '+(d.id===selectedDataset?.id?'active':'')+'" data-stats-dataset="'+esc(d.id)+'"><strong>'+esc(d.display_name)+'</strong><small>'+esc(d.row_count)+' rows · '+esc(d.column_count)+' variables · '+esc(d.status)+'</small></button>').join('');
  }
  function renderDataset(){
    const d=selectedDataset;if(!d)return;
    $('statsDatasetMeta').innerHTML='<strong>'+esc(d.display_name)+'</strong><span>'+esc(d.row_count)+' rows · '+esc(d.column_count)+' variables · '+esc((d.file_size/1024/1024).toFixed(2))+' MB</span><span>SHA-256: <code>'+esc(d.sha256)+'</code></span><span>Status: '+esc(d.status)+'</span>';
    $('statsValidate').disabled=d.status!=='uploaded';
    $('statsValidate').textContent=d.status==='validated'?'Dataset validated':(d.status==='archived'?'Dataset archived':'Validate dictionary');
    $('statsValidate').disabled=d.status!=='uploaded';
    $('statsPreviewData').disabled=false;
    $('statsDownload').disabled=false;
  }
  function previewSlice(parsed,page){
    const totalPages=Math.max(1,Math.ceil(parsed.rows.length/PREVIEW_PAGE_SIZE));
    const current=Math.min(Math.max(0,Number.isInteger(Number(page))?Number(page):0),totalPages-1);
    const start=current*PREVIEW_PAGE_SIZE;
    return {page:current,totalPages,start,end:Math.min(start+PREVIEW_PAGE_SIZE,parsed.rows.length),rows:parsed.rows.slice(start,start+PREVIEW_PAGE_SIZE)};
  }
  function renderDataPreview(parsed,page=0){
    const root=$('statsDataPreview');if(!root||!parsed)return;
    const view=previewSlice(parsed,page);previewPage=view.page;renderRecordAuditControls(parsed);
    const head='<thead><tr><th scope="col">Source row</th>'+parsed.headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead>';
    const body=view.rows.map((row,i)=>'<tr><th scope="row">'+(view.start+i+2)+'</th>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('');
    root.innerHTML='<div class="stats-preview-toolbar"><span>'+view.start+'–'+view.end+' of '+parsed.rows.length+' data rows · '+parsed.headers.length+' variables</span><span>Page '+(view.page+1)+' of '+view.totalPages+'</span></div>'+
      '<div class="stats-table-wrap" tabindex="0" aria-label="Scrollable master chart preview"><table class="stats-table">'+head+'<tbody>'+body+'</tbody></table></div>'+
      '<div class="row-actions"><button class="btn ghost small" type="button" data-stats-preview-page="'+(view.page-1)+'" '+(view.page===0?'disabled':'')+'>Previous 50</button><button class="btn ghost small" type="button" data-stats-preview-page="'+(view.page+1)+'" '+(view.page>=view.totalPages-1?'disabled':'')+'>Next 50</button></div>'+
      '<p class="hint">Read-only preview from the private CSV. Values are verified against the saved SHA-256 hash and are not copied into database records.</p>';
  }
  function renderDictionary(){
    const root=$('statsDictionary');if(!root)return;
    if(!dictionary.length){root.innerHTML='<div class="empty">No data dictionary found. Re-upload the CSV to generate variable metadata.</div>';return;}
    root.innerHTML='<div class="stats-table-wrap"><table class="stats-table"><thead><tr><th>CSV column</th><th>Label</th><th>Type</th><th>Role</th><th>Unit</th><th>Expected range</th><th>Missing</th><th>Invalid</th><th>Out of range</th><th>Observed range</th><th>Review</th></tr></thead><tbody>'+
      dictionary.map(v=>'<tr data-var-row="'+esc(v.id)+'"><td><code>'+esc(v.variable_name)+'</code></td><td><input data-var-field="display_label" value="'+esc(v.display_label)+'" maxlength="200"></td>'+
      '<td><select data-var-field="data_type">'+['numeric','categorical','date','text','identifier','boolean'].map(x=>'<option value="'+x+'" '+(v.data_type===x?'selected':'')+'>'+x+'</option>').join('')+'</select></td>'+
      '<td><select data-var-field="role">'+['outcome','exposure','covariate','identifier','ignore'].map(x=>'<option value="'+x+'" '+(v.role===x?'selected':'')+'>'+x+'</option>').join('')+'</select></td>'+
      '<td><input data-var-field="unit" value="'+esc(v.unit||'')+'" maxlength="100"></td>'+
      '<td><div class="range-inputs"><input data-var-field="expected_min" type="number" step="any" placeholder="Min" value="'+esc(v.expected_min??'')+'"><input data-var-field="expected_max" type="number" step="any" placeholder="Max" value="'+esc(v.expected_max??'')+'"></div></td>'+
      '<td>'+esc(v.missing_count)+' / '+esc(selectedDataset.row_count)+'</td><td>'+esc(v.invalid_count||0)+'</td><td>'+esc(v.out_of_range_count||0)+'</td><td>'+esc(v.observed_min??'—')+' to '+esc(v.observed_max??'—')+'</td>'+
      '<td><select data-var-field="validation_status">'+['needs_review','reviewed','excluded'].map(x=>'<option value="'+x+'" '+(v.validation_status===x?'selected':'')+'>'+x.replace('_',' ')+'</option>').join('')+'</select><input data-var-field="validation_notes" value="'+esc(v.validation_notes||'')+'" placeholder="Review note" maxlength="2000"></td></tr>').join('')+
      '</tbody></table></div><p class="hint">Only variable definitions and aggregate quality counts are saved. No sample patient values are stored in the database.</p>';
  }
  async function saveDictionary(){
    if(!selectedDataset)return;if(selectedDataset.status==='archived')throw new Error('Archived datasets are read-only.');
    const parsed=await getData();
    const rows=[...document.querySelectorAll('[data-var-row]')],updates=[];
    for(const row of rows){
      const id=row.dataset.varRow,v=dictionary.find(x=>x.id===id),value=field=>row.querySelector('[data-var-field="'+field+'"]')?.value??'';
      const min=value('expected_min')===''?null:Number(value('expected_min')),max=value('expected_max')===''?null:Number(value('expected_max'));
      if(min!==null&&max!==null&&min>max)throw new Error('Expected minimum cannot exceed expected maximum for '+v.variable_name+'.');
      const note=value('validation_notes').trim();
      const colIndex=parsed.headers.indexOf(v.variable_name),rawValues=parsed.rows.map(r=>r[colIndex]);
      const numericValues=value('data_type')==='numeric'?rawValues.filter(x=>!missing(x)).map(safeNumber):[];
      const invalidCount=value('data_type')==='numeric'?numericValues.filter(x=>x===null).length:0;
      const validNums=numericValues.filter(x=>x!==null);
      const observedMin=validNums.length?validNums.reduce((a,b)=>Math.min(a,b),Infinity):null;
      const observedMax=validNums.length?validNums.reduce((a,b)=>Math.max(a,b),-Infinity):null;
      const outOfRange=value('data_type')==='numeric'&&(min!==null||max!==null)?validNums.filter(x=>(min!==null&&x<min)||(max!==null&&x>max)).length:0;
      if(value('validation_status')==='reviewed'&&(outOfRange>0||invalidCount>0)&&!note)throw new Error('Explain '+invalidCount+' invalid and '+outOfRange+' out-of-range value(s) for '+v.variable_name+'.');
      updates.push({id,dataset_id:selectedDataset.id,display_label:value('display_label').trim(),data_type:value('data_type'),role:value('role'),unit:value('unit').trim(),expected_min:min,expected_max:max,observed_min:observedMin,observed_max:observedMax,out_of_range_count:outOfRange,invalid_count:invalidCount,validation_status:value('validation_status'),validation_notes:note});
    }
    for(const u of updates){const {id,dataset_id,...payload}=u;const {error}=await client.from('production_dataset_variables').update(payload).eq('id',id);if(error)throw error;}
    const {data,error}=await client.from('production_dataset_variables').select('*').eq('dataset_id',selectedDataset.id).order('variable_name');
    if(error)throw error;dictionary=data||[];
    const ds=await client.from('production_datasets').select('*').eq('id',selectedDataset.id).single();if(ds.error)throw ds.error;selectedDataset=ds.data;currentResult=null;$('statsSaveRun').disabled=true;$('statsAnalysisOutput').innerHTML='';
    renderDataset();renderDictionary();renderDatasetList();await renderAnalysisFields();
    status('success','Data dictionary saved. Review every variable before validating the dataset.');
  }
  function validateDictionaryForAnalysis(variables,expectedCount){
    if(!Array.isArray(variables)||variables.length!==expectedCount)throw new Error('The data dictionary is incomplete. Reload the dataset and review every column.');
    const names=variables.map(v=>String(v.variable_name||'').trim().toLowerCase());
    if(names.some(name=>!name)||new Set(names).size!==names.length)throw new Error('The data dictionary contains blank or duplicate variable names.');
    const pending=variables.filter(v=>!['reviewed','excluded'].includes(v.validation_status));
    if(pending.length)throw new Error('Review every variable before validation. Still pending: '+pending.map(v=>v.variable_name).join(', '));
    const invalid=variables.filter(v=>v.validation_status==='reviewed'&&((Number(v.invalid_count)||0)>0||(Number(v.out_of_range_count)||0)>0)&&!String(v.validation_notes||'').trim());
    if(invalid.length)throw new Error('Add review notes for invalid or out-of-range values: '+invalid.map(v=>v.variable_name).join(', '));
    const eligible=variables.filter(v=>v.validation_status==='reviewed'&&!['identifier','ignore'].includes(v.role));
    if(!eligible.length)throw new Error('At least one reviewed analysis variable is required.');
    return {reviewed:eligible.length,excluded:variables.length-eligible.length};
  }
  async function validateDataset(){
    if(!selectedDataset)return;
    currentResult=null;$('statsSaveRun').disabled=true;$('statsAnalysisOutput').innerHTML='';
    await getData();
    const summary=validateDictionaryForAnalysis(dictionary,selectedDataset.column_count);
    const {error}=await client.rpc('prod_dataset_set_status',{p_id:selectedDataset.id,p_status:'validated'});
    if(error)throw error;
    const {data, error:readError}=await client.from('production_datasets').select('*').eq('id',selectedDataset.id).single();
    if(readError)throw readError;selectedDataset=data;renderDataset();renderDatasetList();await renderAnalysisFields();
    status('success','Dataset validated after file-integrity and dictionary review. '+summary.reviewed+' analysis variable(s) reviewed; '+summary.excluded+' excluded.');
  }
  async function uploadDataset(e){
    e.preventDefault();if(busy)return;
    if(!window.__OcuEdTablesAdmin)return status('error','Administrator access required.');
    const projectId=$('statsProject').value,file=$('statsUploadForm').elements.file.files[0];
    const attested=$('statsUploadForm').elements.deidentified_attested.checked;
    const displayName=$('statsUploadForm').elements.display_name.value.trim();
    if(!projectId)return status('error','Select a production project.');
    if(!displayName)return status('error','Enter a neutral dataset label; the original filename is not stored.');
    if(!file)return status('error','Choose a CSV master chart.');
    if(!attested)return status('error','Confirm that the CSV is de-identified and contains no direct patient identifiers.');
    if(!/\.csv$/i.test(file.name))return status('error','Only CSV files are accepted.');
    if(file.size<1||file.size>MAX_BYTES)return status('error','CSV must be smaller than 20 MB.');
    busy=true;$('statsUpload').disabled=true;$('statsUpload').textContent='Validating and uploading…';
    try{
      const text=await file.text(),parsed=parseCsv(text);
      const directIds=directIdentifierHeaders(parsed.headers);
      if(directIds.length)throw new Error('Remove direct-identifier columns before upload: '+directIds.join(', '));
      const dict=dictionaryFrom(parsed),hash=await sha256(file);
      const project=projects.find(p=>p.id===projectId);
      const datasetId=uuid(),fileId=uuid(),path=projectId+'/'+datasetId+'/'+fileId+'.csv';
      const {error:upError}=await client.storage.from(BUCKET).upload(path,file,{contentType:'text/csv',upsert:false,cacheControl:'3600'});
      if(upError)throw upError;
      const {error:dbError}=await client.from('production_datasets').insert({
        id:datasetId,project_id:projectId,display_name:displayName,
        storage_path:path,sha256:hash,file_size:file.size,row_count:parsed.rows.length,column_count:parsed.headers.length,deidentified_attested:true
      });
      if(dbError)throw dbError;
      const variableRows=dict.map(v=>({...v,id:uuid(),dataset_id:datasetId}));
      const {error:varError}=await client.from('production_dataset_variables').insert(variableRows);
      if(varError)throw varError;
      $('statsUploadForm').reset();
      await loadDatasets();await selectDataset(datasetId);
      status('success','CSV stored privately and validated locally. '+parsed.rows.length+' rows and '+parsed.headers.length+' variables indexed; raw observations remain in the private file only.');
    }catch(err){console.error('Dataset upload:',err);status('error','Upload failed: '+(err.message||'Check the private storage bucket and migration 013.'));}
    finally{busy=false;$('statsUpload').disabled=false;$('statsUpload').textContent='Upload CSV';}
  }
  async function getData(){
    if(!selectedDataset)throw new Error('Select a dataset first.');
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(selectedDataset.storage_path,600);
    if(error)throw error;
    const response=await fetch(data.signedUrl);if(!response.ok)throw new Error('Private CSV download failed.');
    const buffer=await response.arrayBuffer(),digest=await crypto.subtle.digest('SHA-256',buffer);
    const hash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer),parsed=parseCsv(text);
    if(hash!==selectedDataset.sha256)throw new Error('CSV SHA-256 does not match the validated dataset. Do not analyse this file.');
    if(parsed.rows.length!==selectedDataset.row_count||parsed.headers.length!==selectedDataset.column_count)throw new Error('CSV row/column counts differ from the validated source metadata.');
    parsedCache=parsed;return parsed;
  }
  function tableStatus(kind,msg){const e=$('tsTableStatus');if(e){e.className='status-msg'+(kind?' is-'+kind:'');e.textContent=msg||'';}}
  function clearResearchTableForm(){
    const f=$('tsTableForm');if(!f)return;f.reset();f.elements.table_id.value='';
    editingResearchTableId='';$('tsTableFormTitle').textContent='Create a thesis table';$('tsTableSave').textContent='Save table';$('tsTableClear').textContent='Clear form';
  }
  function parsePastedTable(text){
    const lines=String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim()!=='');
    if(lines.length<2)throw new Error('Paste a header row and at least one aggregate data row.');
    const headers=lines[0].split('\t').map(x=>x.trim());
    if(headers.length<2||headers.length>30)throw new Error('A thesis table needs between 2 and 30 columns.');
    if(headers.some(x=>!x))throw new Error('Every table column needs a heading.');
    if(new Set(headers.map(x=>x.toLowerCase())).size!==headers.length)throw new Error('Duplicate table column headings are not allowed.');
    const rows=lines.slice(1).map((line,i)=>{
      const cells=line.split('\t').map(x=>x.trim());
      if(cells.length!==headers.length)throw new Error('Table row '+(i+2)+' has '+cells.length+' cells; expected '+headers.length+'.');
      if(cells.some(x=>x.length>2000))throw new Error('A table cell exceeds the 2,000-character limit.');
      return cells;
    });
    if(rows.length>1000)throw new Error('A thesis table cannot exceed 1,000 data rows.');
    return {columns:headers.map((label,i)=>({key:'c'+(i+1),label})),rows};
  }
  function researchTablePreview(t){
    const cols=Array.isArray(t.columns_data)?t.columns_data:[],rows=Array.isArray(t.rows_data)?t.rows_data:[];
    return '<div class="ts-table-wrap"><table class="ts-preview"><thead><tr>'+cols.map(c=>'<th>'+esc(c.label||c.key||'')+'</th>').join('')+'</tr></thead><tbody>'+
      rows.slice(0,12).map(r=>'<tr>'+cols.map((_,i)=>'<td>'+esc(r[i]??'')+'</td>').join('')+'</tr>').join('')+
      '</tbody></table></div>'+(rows.length>12?'<p class="hint">Previewing 12 of '+rows.length+' rows.</p>':'');
  }
  async function loadResearchTables(){
    const projectId=$('statsProject').value;if(!projectId){researchTables=[];$('tsTablesList').innerHTML='<div class="empty">Select a production project to view thesis tables.</div>';return;}
    const {data,error}=await client.from('production_research_tables').select('*').eq('project_id',projectId).order('table_no',{ascending:true});
    if(error)throw error;researchTables=data||[];renderResearchTables();
  }
  function renderResearchTables(){
    const root=$('tsTablesList');if(!root)return;
    if(!researchTables.length){root.innerHTML='<div class="empty">No thesis tables have been created for this project.</div>';return;}
    root.innerHTML=researchTables.map(t=>{
      let actions='';
      if(['draft','changes_requested'].includes(t.status))actions='<button class="btn small" type="button" data-ts-table-review="pending_review" data-ts-table-id="'+esc(t.id)+'">Submit for review</button>';
      else if(t.status==='pending_review')actions='<button class="btn small" type="button" data-ts-table-review="approved" data-ts-table-id="'+esc(t.id)+'">Approve</button><button class="btn small ghost" type="button" data-ts-table-review="changes_requested" data-ts-table-id="'+esc(t.id)+'">Request changes</button><button class="btn small ghost" type="button" data-ts-table-review="rejected" data-ts-table-id="'+esc(t.id)+'">Reject</button>';
      actions+='<button class="btn small ghost" type="button" data-ts-table-edit="'+esc(t.id)+'">Edit</button>';
      const statusClass=t.status==='approved'?'approved':t.status==='pending_review'?'review':'';
      return '<article class="ts-card"><div class="ts-card-head"><div><strong>Table '+esc(t.table_no)+'. '+esc(t.title)+'</strong><p class="muted">'+esc(t.purpose||'')+'</p></div><span class="ts-status '+statusClass+'">'+esc(t.status.replace('_',' '))+'</span></div>'+
        researchTablePreview(t)+(t.footnotes?'<p class="hint"><strong>Footnotes:</strong> '+esc(t.footnotes)+'</p>':'')+(t.source_note?'<p class="hint"><strong>Source:</strong> '+esc(t.source_note)+'</p>':'')+
        (t.review_notes?'<p class="hint"><strong>Review note:</strong> '+esc(t.review_notes)+'</p>':'')+
        '<div class="row-actions">'+actions+'</div></article>';
    }).join('');
  }
  async function saveResearchTable(e){
    e.preventDefault();const f=e.currentTarget,projectId=$('statsProject').value;
    if(!window.__OcuEdTablesAdmin)return tableStatus('error','Administrator access required.');
    if(!projectId)return tableStatus('error','Select a production project first.');
    if(!f.elements.aggregate_attest.checked)return tableStatus('error','Confirm that the table contains aggregate results only.');
    let parsed;try{parsed=parsePastedTable(f.elements.pasted_table.value);}catch(err){return tableStatus('error',err.message);}
    const title=f.elements.title.value.trim();if(title.length<3)return tableStatus('error','Enter a clear table title.');
    const payload={title,purpose:f.elements.purpose.value.trim(),columns_data:parsed.columns,rows_data:parsed.rows,
      footnotes:f.elements.footnotes.value.trim(),source_note:f.elements.source_note.value.trim(),aggregate_attested:true};
    const id=f.elements.table_id.value;
    const result=id
      ?await client.from('production_research_tables').update(payload).eq('id',id)
      :await client.from('production_research_tables').insert({id:uuid(),project_id:projectId,...payload});
    if(result.error)throw result.error;
    clearResearchTableForm();await loadResearchTables();
    tableStatus('success',id?'Table updated. Previous approval was reset; submit it for review again.':'Table saved. Its number was assigned automatically.');
  }
  function editResearchTable(id){
    const t=researchTables.find(x=>x.id===id);if(!t)return;
    const f=$('tsTableForm');f.elements.table_id.value=t.id;f.elements.title.value=t.title;
    f.elements.purpose.value=t.purpose||'';f.elements.pasted_table.value=[(t.columns_data||[]).map(c=>c.label).join('\t'),...(t.rows_data||[]).map(r=>r.join('\t'))].join('\n');
    f.elements.footnotes.value=t.footnotes||'';f.elements.source_note.value=t.source_note||'';f.elements.aggregate_attest.checked=false;
    editingResearchTableId=t.id;$('tsTableFormTitle').textContent='Edit Table '+t.table_no;$('tsTableSave').textContent='Save changes';
    $('tsTableClear').textContent='Cancel edit';$('tsTableFormTitle').scrollIntoView({behavior:'smooth',block:'center'});
    tableStatus('info','Editing this table will return it to draft when saved.');
  }
  async function reviewResearchTable(id,next){
    let notes='';
    if(next==='approved'){
      notes=prompt('Review notes: verify headings, units, denominators, calculations, footnotes and source (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return tableStatus('error','Approval notes must contain at least 10 characters.');
      if(!confirm('Approve this table for possible final thesis assembly?'))return;
    }else if(next==='changes_requested'||next==='rejected'){
      notes=prompt('Explain the required correction or rejection (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return tableStatus('error','Review notes must contain at least 10 characters.');
    }else if(!confirm('Submit this aggregate table for human review?'))return;
    const {error}=await client.rpc('prod_research_table_set_status',{p_id:id,p_status:next,p_notes:notes||null,p_attest:next==='approved'});
    if(error)throw error;await loadResearchTables();tableStatus('success','Table status updated: '+next.replace('_',' ')+'.');
  }
  function auditMasterChart(parsed,participantKey,eyeKey=''){
    if(!parsed||!Array.isArray(parsed.headers)||!Array.isArray(parsed.rows))throw new Error('A parsed master chart is required.');
    const participantIndex=parsed.headers.indexOf(participantKey);
    if(participantIndex<0)throw new Error('Select a valid participant / cluster key.');
    const eyeIndex=eyeKey?parsed.headers.indexOf(eyeKey):-1;
    if(eyeKey&&eyeIndex<0)throw new Error('Select a valid eye / laterality column.');
    const counts=new Map(),pairCounts=new Map();
    let missingParticipantRows=0,missingEyeRows=0,unrecognisedEyeRows=0;
    const canonicalEye=value=>{
      const v=String(value??'').trim().toLowerCase().replace(/[._ -]+/g,'');
      if(['l','left','os','lefteye'].includes(v))return 'left';
      if(['r','right','od','righteye'].includes(v))return 'right';
      return '';
    };
    for(const row of parsed.rows){
      const participant=String(row[participantIndex]??'').trim();
      if(missing(participant)){missingParticipantRows++;continue;}
      counts.set(participant,(counts.get(participant)||0)+1);
      if(eyeIndex>=0){
        const eye=String(row[eyeIndex]??'').trim();
        if(missing(eye)){missingEyeRows++;continue;}
        const normalized=canonicalEye(eye);
        if(!normalized){unrecognisedEyeRows++;continue;}
        const key=participant+'\\u0000'+normalized;
        pairCounts.set(key,(pairCounts.get(key)||0)+1);
      }
    }
    let participantsWithOneRow=0,participantsWithTwoRows=0,participantsWithMoreThanTwoRows=0;
    for(const n of counts.values()){
      if(n===1)participantsWithOneRow++;
      else if(n===2)participantsWithTwoRows++;
      else if(n>2)participantsWithMoreThanTwoRows++;
    }
    const duplicateParticipantEyeRows=[...pairCounts.values()].reduce((sum,n)=>sum+Math.max(0,n-1),0);
    return {
      total_rows:parsed.rows.length,
      participants:counts.size,
      missing_participant_rows:missingParticipantRows,
      participants_with_one_row:participantsWithOneRow,
      participants_with_two_rows:participantsWithTwoRows,
      participants_with_more_than_two_rows:participantsWithMoreThanTwoRows,
      eye_column_checked:eyeIndex>=0,
      missing_eye_rows:eyeIndex>=0?missingEyeRows:null,
      unrecognised_eye_rows:eyeIndex>=0?unrecognisedEyeRows:null,
      duplicate_participant_eye_rows:eyeIndex>=0?duplicateParticipantEyeRows:null
    };
  }
  function renderRecordAuditControls(parsed){
    const root=$('statsRecordAuditControls'),participant=$('statsAuditParticipantKey'),eye=$('statsAuditEyeKey');
    if(!root||!participant||!eye)return;
    const previousParticipant=participant.value,previousEye=eye.value;
    const candidate=suggestedClusterKey(dictionary,parsed.rows.length);
    participant.innerHTML='<option value="">Select participant key</option>'+parsed.headers.map(h=>'<option value="'+esc(h)+'">'+esc(h)+'</option>').join('');
    participant.value=parsed.headers.includes(previousParticipant)?previousParticipant:(candidate||'');
    const eyeCandidate=parsed.headers.find(h=>/(?:^|_)(?:eye|laterality|side)(?:_|$)/i.test(normalizedHeaderName(h)))||'';
    eye.innerHTML='<option value="">Not available</option>'+parsed.headers.map(h=>'<option value="'+esc(h)+'">'+esc(h)+'</option>').join('');
    eye.value=parsed.headers.includes(previousEye)?previousEye:eyeCandidate;
    root.hidden=false;
    $('statsRecordAudit').innerHTML='<p class="muted">Choose the participant key and run the audit.</p>';
  }
  function runRecordAudit(){
    const parsed=parsedCache;if(!parsed)throw new Error('Load the verified master chart preview first.');
    const participantKey=$('statsAuditParticipantKey').value,eyeKey=$('statsAuditEyeKey').value;
    const r=auditMasterChart(parsed,participantKey,eyeKey);
    const rows=[
      ['Data rows',r.total_rows],['Unique participants',r.participants],['Rows missing participant key',r.missing_participant_rows],
      ['Participants with 1 row',r.participants_with_one_row],['Participants with 2 rows',r.participants_with_two_rows],
      ['Participants with more than 2 rows',r.participants_with_more_than_two_rows]
    ];
    if(r.eye_column_checked)rows.push(['Rows missing eye/laterality',r.missing_eye_rows],['Rows with unrecognised eye labels',r.unrecognised_eye_rows],['Duplicate participant–eye rows',r.duplicate_participant_eye_rows]);
    $('statsRecordAudit').innerHTML='<div class="stats-table-wrap"><table class="stats-table"><tbody>'+rows.map(([label,value])=>'<tr><th scope="row">'+esc(label)+'</th><td>'+esc(value)+'</td></tr>').join('')+'</tbody></table></div>'+
      '<p class="hint">'+(r.missing_participant_rows||r.missing_eye_rows||r.unrecognised_eye_rows||r.duplicate_participant_eye_rows?'Review the flagged counts and correct the source chart before analysis.':'No missing participant keys or duplicate participant–eye records were detected in the selected fields.')+
      ' This is a structural check, not a clinical or statistical validation. The audit is calculated locally and is not saved.</p>';
  }
  function suggestedClusterKey(vars,rowCount){
    const repeated=vars.filter(v=>isPseudonymousCodeHeader(v.variable_name)&&Number(v.unique_count)>=2&&Number(v.unique_count)<Number(rowCount));
    return repeated.length===1?repeated[0].variable_name:'';
  }
  function variablesOf(type){
    return dictionary.filter(v=>(!type||(type==='categorical'?['categorical','boolean'].includes(v.data_type):v.data_type===type))&&!['identifier','ignore'].includes(v.role)&&v.validation_status!=='excluded'&&(type!=='categorical'||v.unique_count<=50));
  }
  async function renderAnalysisFields(){
    const root=$('statsAnalysisFields');if(!root)return;
    if(!selectedDataset||selectedDataset.status!=='validated'){root.innerHTML='<p class="hint">Validate the data dictionary before running statistical analyses.</p>';return;}
    const method=$('statsAnalysisType').value;
    const nums=variablesOf('numeric'),cats=variablesOf('categorical');
    const options=arr=>arr.map(v=>'<option value="'+esc(v.variable_name)+'">'+esc(v.display_label)+' ('+esc(v.variable_name)+')</option>').join('');
    const select=(name,label,arr)=>'<div class="field"><label>'+label+'</label><select name="'+name+'">'+options(arr)+'</select></div>';
    const clusterVars=dictionary.filter(v=>v.validation_status==='reviewed'&&v.role==='identifier'&&!['identifier','ignore'].includes(v.data_type));
    const repeatedClusterVars=clusterVars.filter(v=>Number(v.unique_count)>=2&&Number(v.unique_count)<Number(selectedDataset.row_count));
    const suggestedCluster=suggestedClusterKey(clusterVars,selectedDataset.row_count);
    const clusterOptions='<option value="" '+(suggestedCluster?'':'selected')+'>'+(suggestedCluster?'No cluster key (override suggestion)':'No cluster key supplied')+'</option>'+clusterVars.map(v=>'<option value="'+esc(v.variable_name)+'" '+(v.variable_name===suggestedCluster?'selected':'')+'>'+esc(v.display_label)+' ('+esc(v.variable_name)+')</option>').join('');
    const clusterSuggestionHint=suggestedCluster
      ?'One reviewed identifier repeats across dataset rows and has been preselected. Confirm that it identifies participants, not individual eyes or visits.'
      :repeatedClusterVars.length>1
        ?'Several reviewed identifiers repeat across rows. Choose the de-identified participant-level key; do not select an eye-level identifier.'
        :'Choose a de-identified participant code when both eyes or repeated observations belong to one participant.';
    if(method==='descriptive_numeric'&&nums.length)root.innerHTML=select('variable','Numeric variable',nums);
    else if(method==='frequency'&&cats.length)root.innerHTML=select('variable','Categorical variable',cats);
    else if((method==='welch_t'||method==='mann_whitney_u'||method==='one_way_anova'||method==='kruskal_wallis')&&nums.length&&cats.length)root.innerHTML=select('outcome','Numeric outcome',nums)+select('group','Grouping variable',cats);
    else if(method==='mcnemar'&&cats.length>=2)root.innerHTML=select('variable_a','Paired binary measure A',cats)+select('variable_b','Paired binary measure B',cats)+'<p class="hint">Each row must represent one participant measured twice. Both variables must use the same two category labels. Discordant pairs are tested with a two-sided exact binomial test.</p>';
    else if(method==='cohens_kappa'&&cats.length>=2)root.innerHTML=select('variable_a','Rater / method A',cats)+select('variable_b','Rater / method B',cats)+'<p class="hint">Each row must be one independently sampled subject rated by both methods. Both variables must use the same category set. This is unweighted Cohen kappa.</p>';
    else if(method==='icc_absolute_agreement'&&nums.length>=2)root.innerHTML=select('variable_a','Rater / method A (numeric)',nums)+select('variable_b','Rater / method B (numeric)',nums)+'<p class="hint">Two-way random-effects, absolute-agreement, single-measure ICC(2,1). Each row must be one independent subject with both ratings. Missing pairs are excluded; clustered/repeated eyes need a suitable multilevel model.</p>';
    else if(method==='roc_auc'&&nums.length&&cats.length)root.innerHTML=select('outcome','Numeric test / predictor',nums)+select('group','Binary reference outcome',cats)+'<div class="field"><label for="statsRocPositive">Positive outcome category (exact label)</label><input id="statsRocPositive" name="positive_label" maxlength="100" required placeholder="Enter the positive category exactly"></div><p class="hint">Higher test values are treated as more positive. The best threshold is selected by Youden index on this dataset; validate it in an independent sample before clinical use.</p>';
    else if((method==='paired_t'||method==='wilcoxon_signed_rank')&&nums.length>=2){
      const clusterSelect='<div class="field"><label>Patient / cluster key (recommended when multiple rows or eyes belong to one participant)</label><select name="cluster_id">'+clusterOptions+'</select><p class="hint">'+clusterSuggestionHint+' Paired t-test applies cluster-robust standard errors. Wilcoxon refuses repeated complete pairs within a cluster; prepare one paired summary per participant. The key is used locally and is never saved with results.</p></div>';
      root.innerHTML=select('variable_a','Paired measure A',nums)+select('variable_b','Paired measure B',nums)+clusterSelect;
    }
    else if(method==='bland_altman'&&nums.length>=2){
      const clusterSelect='<div class="field"><label>Patient / cluster key (recommended for two-eye studies)</label><select name="cluster_id">'+clusterOptions+'</select><p class="hint">'+clusterSuggestionHint+' When repeated pairs are present, the engine estimates within- and between-participant variance components using a one-way random-intercept method-of-moments model. The key is used locally and is not saved.</p></div>';
      root.innerHTML=select('variable_a','Measurement method A',nums)+select('variable_b','Measurement method B',nums)+clusterSelect+'<p class="hint">With a cluster key and repeated rows per participant, limits of agreement account for within- and between-participant variation. Review the model warnings and obtain statistical review for confirmatory use.</p>';
    }
    else if((method==='pearson_correlation'||method==='spearman_correlation')&&nums.length>=2)root.innerHTML=select('variable_a','Numeric variable X',nums)+select('variable_b','Numeric variable Y',nums);
    else if((method==='chi_square'||method==='fisher_exact')&&cats.length>=2)root.innerHTML=select('variable_a','Categorical variable A',cats)+select('variable_b','Categorical variable B',cats);
    else root.innerHTML='<p class="hint">No eligible reviewed variables are available for this method. Check the data dictionary or choose another test. Test selection is manual; the system will not choose a test automatically.</p>';
  }
  function mean(a){return a.reduce((s,x)=>s+x,0)/a.length;}
  function variance(a){if(a.length<2)return 0;const m=mean(a);return a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1);}
  function quantile(a,q){const x=[...a].sort((p,n)=>p-n),pos=(x.length-1)*q,lo=Math.floor(pos),hi=Math.ceil(pos);return x[lo]+(x[hi]-x[lo])*(pos-lo);}
  function logGamma(z){
    const p=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-0.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
    if(z<0.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-logGamma(1-z);
    z-=1;let x=0.99999999999980993;for(let i=0;i<p.length;i++)x+=p[i]/(z+i+1);
    const t=z+p.length-0.5;return 0.5*Math.log(2*Math.PI)+(z+0.5)*Math.log(t)-t+Math.log(x);
  }
  function betaCf(a,b,x){
    const qab=a+b,qap=a+1,qam=a-1;let c=1,d=1-qab*x/qap;if(Math.abs(d)<1e-30)d=1e-30;d=1/d;let h=d;
    for(let m=1;m<=200;m++){const m2=2*m;let aa=m*(b-m)*x/((qam+m2)*(a+m2));d=1+aa*d;if(Math.abs(d)<1e-30)d=1e-30;c=1+aa/c;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;h*=d*c;aa=-(a+m)*(qab+m)*x/((a+m2)*(qap+m2));d=1+aa*d;if(Math.abs(d)<1e-30)d=1e-30;c=1+aa/c;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;const del=d*c;h*=del;if(Math.abs(del-1)<3e-12)break;}
    return h;
  }
  function regBeta(x,a,b){
    if(x<=0)return 0;if(x>=1)return 1;
    const bt=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));
    return x<(a+1)/(a+b+2)?bt*betaCf(a,b,x)/a:1-bt*betaCf(b,a,1-x)/b;
  }
  function tP(t,df){if(df<=0)return NaN;return regBeta(df/(df+t*t),df/2,0.5);}
  function gammaQ(a,x){
    if(x<=0)return 1;
    const gln=logGamma(a),eps=3e-12,fpmin=1e-30;
    if(x<a+1){let ap=a,sum=1/a,del=sum;for(let n=1;n<=500;n++){ap++;del*=x/ap;sum+=del;if(Math.abs(del)<Math.abs(sum)*eps)break;}return Math.max(0,Math.min(1,1-sum*Math.exp(-x+a*Math.log(x)-gln)));}
    let b=x+1-a,c=1/fpmin,d=1/b,h=d;
    for(let i=1;i<=500;i++){const an=-i*(i-a);b+=2;d=an*d+b;if(Math.abs(d)<fpmin)d=fpmin;c=b+an/c;if(Math.abs(c)<fpmin)c=fpmin;d=1/d;const del=d*c;h*=del;if(Math.abs(del-1)<eps)break;}
    return Math.max(0,Math.min(1,Math.exp(-x+a*Math.log(x)-gln)*h));
  }
  function chiP(x,df){return gammaQ(df/2,x/2);}
  function logChoose(n,k){if(k<0||k>n)return -Infinity;return logGamma(n+1)-logGamma(k+1)-logGamma(n-k+1);}
  function erf(x){
    const sign=x<0?-1:1,z=Math.abs(x),t=1/(1+0.3275911*z);
    const y=1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-z*z);
    return sign*y;
  }
  function normalCdf(z){return 0.5*(1+erf(z/Math.SQRT2));}
  function rankValues(values){
    const sorted=values.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v),ranks=new Array(values.length),ties=[];
    for(let i=0;i<sorted.length;){
      let j=i+1;while(j<sorted.length&&sorted[j].v===sorted[i].v)j++;
      const rank=((i+1)+j)/2;for(let k=i;k<j;k++)ranks[sorted[k].i]=rank;
      if(j-i>1)ties.push(j-i);i=j;
    }
    return {ranks,ties};
  }
  function fisher(a,b,c,d){
    const r1=a+b,r2=c+d,c1=a+c,n=r1+r2;
    const lo=Math.max(0,c1-r2),hi=Math.min(r1,c1);
    const lp=logChoose(r1,a)+logChoose(r2,c)-logChoose(n,c1);
    const obs=Math.exp(lp);let p=0;
    for(let x=lo;x<=hi;x++){const pr=Math.exp(logChoose(r1,x)+logChoose(r2,c1-x)-logChoose(n,c1));if(pr<=obs+1e-12)p+=pr;}
    return {p_value:Math.min(1,p),odds_ratio:(b*c===0?null:(a*d)/(b*c)),table:[[a,b],[c,d]]};
  }
  function analyse(parsed,method,vars){
    const headers=parsed.headers,index=n=>headers.indexOf(n),col=n=>parsed.rows.map(r=>r[index(n)]);
    if(method==='descriptive_numeric'){
      const raw=col(vars.variable),nums=raw.map(safeNumber).filter(x=>x!==null);if(!nums.length)throw new Error('No numeric observations remain after missing-value exclusions.');
      const hist=[];if(nums.length){const min=nums.reduce((a,b)=>Math.min(a,b),Infinity),max=nums.reduce((a,b)=>Math.max(a,b),-Infinity),bins=10,width=(max-min||1)/bins;for(let i=0;i<bins;i++)hist.push({label:(min+i*width).toFixed(2),count:0});nums.forEach(x=>{const k=Math.min(bins-1,Math.floor((x-min)/width));hist[k].count++;});}
      return {results:{n:nums.length,missing:raw.length-nums.length,mean:mean(nums),sd:Math.sqrt(variance(nums)),median:quantile(nums,.5),q1:quantile(nums,.25),q3:quantile(nums,.75),min:nums.reduce((a,b)=>Math.min(a,b),Infinity),max:nums.reduce((a,b)=>Math.max(a,b),-Infinity),histogram:hist},
        warnings:nums.length<30?['Small sample: inspect distribution and assumptions.']:[],assumptions:['Complete-case analysis for the selected variable.','Observations are assumed to be independent.'],variables:[vars.variable]};
    }
    if(method==='frequency'){
      const raw=col(vars.variable),vals=raw.filter(x=>!missing(x)).map(x=>String(x).trim());if(!vals.length)throw new Error('No non-missing categories remain.');const counts={};vals.forEach(x=>counts[x]=(counts[x]||0)+1);
      let entries=Object.entries(counts).sort((a,b)=>b[1]-a[1]),warnings=[];if(entries.length>100){const rest=entries.slice(99).reduce((n,x)=>n+x[1],0);entries=entries.slice(0,99);entries.push(['Other categories',rest]);warnings.push('Only the 99 most frequent categories are shown; remaining categories are grouped as Other.');}
      const table=entries.map(([category,n])=>({category,n,percent:100*n/vals.length}));
      return {results:{n:vals.length,missing:raw.length-vals.length,table},warnings,assumptions:['Percentages use non-missing observations only.'],variables:[vars.variable]};
    }
    if(method==='welch_t'){
      const y=col(vars.outcome),g=col(vars.group),levels=[...new Set(g.filter(x=>!missing(x)).map(x=>String(x).trim()))];
      if(levels.length!==2)throw new Error('Welch t-test requires exactly two observed groups; found '+levels.length+'.');
      const a=[],b=[];for(let i=0;i<y.length;i++){const n=safeNumber(y[i]);if(n===null||missing(g[i]))continue;if(String(g[i]).trim()===levels[0])a.push(n);else if(String(g[i]).trim()===levels[1])b.push(n);}
      if(a.length<2||b.length<2)throw new Error('Each group needs at least two complete observations.');
      const va=variance(a),vb=variance(b),se=Math.sqrt(va/a.length+vb/b.length);if(se===0)throw new Error('Welch t-test is undefined because both groups have zero variance.');const t=(mean(a)-mean(b))/se;
      const df=(va/a.length+vb/b.length)**2/((va/a.length)**2/(a.length-1)+(vb/b.length)**2/(b.length-1));
      return {results:{groups:[{label:levels[0],n:a.length,mean:mean(a),sd:Math.sqrt(va)},{label:levels[1],n:b.length,mean:mean(b),sd:Math.sqrt(vb)}],mean_difference:mean(a)-mean(b),t,df,p_value:tP(t,df)},
        warnings:['Normality and outlier assumptions are not tested automatically.'],assumptions:['Welch independent-samples t-test; unequal variances allowed.','Independent observations.','Complete-case analysis.'],variables:[vars.outcome,vars.group]};
    }
    if(method==='bland_altman'){
      const a=col(vars.variable_a),b=col(vars.variable_b),differences=[],averages=[],clusters=[];
      const clusterColumn=vars.cluster_id?col(vars.cluster_id):null;
      for(let i=0;i<a.length;i++){
        const x=safeNumber(a[i]),y=safeNumber(b[i]);
        if(x===null||y===null)continue;
        differences.push(x-y);averages.push((x+y)/2);
        if(clusterColumn){
          if(missing(clusterColumn[i]))throw new Error('A complete Bland–Altman pair has no patient/cluster key at source row '+(i+2)+'.');
          clusters.push(String(clusterColumn[i]).trim());
        }
      }
      if(differences.length<2)throw new Error('Bland–Altman analysis requires at least two complete paired measurements.');
      const bias=mean(differences),sd=Math.sqrt(variance(differences));
      const nClusters=clusterColumn?new Set(clusters).size:null;
      if(clusterColumn&&nClusters<2)throw new Error('Cluster audit requires at least two distinct patient/cluster keys.');
      const clusterRows=[];
      if(clusterColumn){
        const byCluster=new Map();
        for(let i=0;i<differences.length;i++){
          const id=clusters[i];
          if(!byCluster.has(id))byCluster.set(id,[]);
          byCluster.get(id).push(differences[i]);
        }
        clusterRows.push(...byCluster.values());
      }
      const repeatedClusters=clusterColumn?clusterRows.filter(rows=>rows.length>1).length:0;
      let agreementSd=sd,betweenSubjectVariance=null,withinSubjectVariance=null,agreementMethod='conventional';
      if(clusterColumn&&repeatedClusters>0){
        const n=differences.length,g=nClusters,withinDf=n-g;
        if(withinDf<1)throw new Error('Repeated-measures Bland–Altman requires at least one residual degree of freedom within patient clusters.');
        const withinSse=clusterRows.reduce((total,rows)=>{const m=mean(rows);return total+rows.reduce((sum,value)=>sum+(value-m)**2,0);},0);
        const msWithin=withinSse/withinDf;
        const msBetween=clusterRows.reduce((total,rows)=>{const delta=mean(rows)-bias;return total+rows.length*delta*delta;},0)/(g-1);
        const k=(n-clusterRows.reduce((total,rows)=>total+rows.length*rows.length,0)/n)/(g-1);
        if(!(k>0))throw new Error('Repeated-measures Bland–Altman variance components cannot be estimated from this cluster structure.');
        withinSubjectVariance=Math.max(0,msWithin);
        betweenSubjectVariance=Math.max(0,(msBetween-msWithin)/k);
        agreementSd=Math.sqrt(withinSubjectVariance+betweenSubjectVariance);
        agreementMethod='repeated_measures_random_intercept_mom';
      }
      const lower=bias-1.96*agreementSd,upper=bias+1.96*agreementSd;
      const warnings=['The 95% limits are point estimates; confidence intervals around the limits are not calculated.','Inspect the difference-versus-average plot for proportional bias and heteroscedasticity; this engine does not perform that visual assessment automatically.','Normality of paired differences is not tested automatically.'];
      if(agreementMethod==='repeated_measures_random_intercept_mom')warnings.push('Repeated-measures limits use a one-way random-intercept method-of-moments variance decomposition. Small cluster counts and unbalanced cluster sizes can make variance estimates unstable; obtain specialist statistical review for confirmatory inference.');
      else if(clusterColumn)warnings.push('A patient/cluster key was supplied and no repeated pairs were detected; conventional limits are descriptive.');
      else warnings.push('Rows are assumed independent. If both eyes or repeated measurements belong to one participant, supply a de-identified patient/cluster key to use repeated-measures limits.');
      return {results:{n_pairs:differences.length,...(clusterColumn?{n_clusters:nClusters,clusters_with_repeated_pairs:repeatedClusters}:{}),mean_of_method_averages:mean(averages),mean_difference_method_a_minus_b:bias,sd_of_differences:sd,agreement_method:agreementMethod,...(agreementMethod==='repeated_measures_random_intercept_mom'?{within_subject_sd:Math.sqrt(withinSubjectVariance),between_subject_sd:Math.sqrt(betweenSubjectVariance),total_agreement_sd:agreementSd}:{}),lower_95_percent_limit_of_agreement:lower,upper_95_percent_limit_of_agreement:upper},
        warnings,assumptions:['Each row contains correctly matched measurements from method A and method B.','Differences are calculated as method A minus method B; reverse the selected variables to reverse the sign.','For repeated observations, limits use bias ± 1.96 × square root of the within-subject and between-subject difference variance components from a one-way random-intercept method-of-moments model. The model assumes a common within-participant residual variance and conditionally independent residuals.','Complete pairs only.',...(clusterColumn?['The de-identified patient/cluster key is used locally to estimate repeated-measures variance components and is not persisted in aggregate output.']:['Rows are assumed independent.'])],variables:[vars.variable_a,vars.variable_b,...(clusterColumn?[vars.cluster_id]:[])]};
    }
    if(method==='paired_t'){
      const a=col(vars.variable_a),b=col(vars.variable_b),diff=[],clusters=[];
      const clusterColumn=vars.cluster_id?col(vars.cluster_id):null;
      for(let i=0;i<a.length;i++){
        const x=safeNumber(a[i]),y=safeNumber(b[i]);
        if(x===null||y===null)continue;
        diff.push(x-y);
        if(clusterColumn){
          if(missing(clusterColumn[i]))throw new Error('A complete paired measurement has no patient/cluster key at source row '+(i+2)+'.');
          clusters.push(String(clusterColumn[i]).trim());
        }
      }
      if(diff.length<2)throw new Error('At least two complete pairs are required.');
      const differenceMean=mean(diff),sd=Math.sqrt(variance(diff));
      if(clusterColumn){
        const ids=[...new Set(clusters)],g=ids.length;
        if(g<2)throw new Error('Cluster-adjusted paired t-test requires at least two distinct patient/cluster keys.');
        const sums=new Map(ids.map(id=>[id,0]));
        diff.forEach((value,i)=>sums.set(clusters[i],sums.get(clusters[i])+value-differenceMean));
        const meat=[...sums.values()].reduce((total,value)=>total+value*value,0);
        const varianceMean=(g/(g-1))*meat/(diff.length*diff.length);
        const se=Math.sqrt(varianceMean),df=g-1;
        const t=se===0?(differenceMean===0?0:Math.sign(differenceMean)*Infinity):differenceMean/se;
        return {results:{n_pairs:diff.length,n_clusters:g,mean_difference:differenceMean,sd_difference:sd,cluster_robust_se:se,t,df,p_value:tP(t,df)},
          warnings:['Cluster-robust CR1 standard error uses the number of distinct patient/cluster keys for degrees of freedom.','Small numbers of clusters can make sandwich inference unreliable; interpret cautiously.','Normality of paired differences is not tested automatically.'],
          assumptions:['Paired measures are matched within each row.','Rows sharing a patient/cluster key are treated as correlated clusters.','Complete pairs only.'],variables:[vars.variable_a,vars.variable_b,vars.cluster_id]};
      }
      const df=diff.length-1,t=sd===0?(differenceMean===0?0:Math.sign(differenceMean)*Infinity):differenceMean/(sd/Math.sqrt(diff.length));
      return {results:{n_pairs:diff.length,mean_difference:differenceMean,sd_difference:sd,t,df,p_value:tP(t,df)},
        warnings:['Normality of paired differences is not tested automatically.'],assumptions:['Paired observations are correctly matched by row.','Complete pairs only.','No patient-level clustering adjustment was applied; use a reviewed de-identified cluster key if multiple rows belong to one participant.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='mann_whitney_u'){
      const y=col(vars.outcome),g=col(vars.group),levels=[...new Set(g.filter(x=>!missing(x)).map(x=>String(x).trim()))];
      if(levels.length!==2)throw new Error('Mann–Whitney U requires exactly two observed groups.');
      const values=[],labels=[];
      for(let i=0;i<y.length;i++){const n=safeNumber(y[i]);if(n!==null&&!missing(g[i])){values.push(n);labels.push(String(g[i]).trim());}}
      const n1=labels.filter(x=>x===levels[0]).length,n2=labels.filter(x=>x===levels[1]).length;
      if(n1<2||n2<2)throw new Error('Each independent group needs at least two complete observations.');
      const ranked=rankValues(values);let r1=0;
      ranked.ranks.forEach((rank,i)=>{if(labels[i]===levels[0])r1+=rank;});
      const u1=r1-n1*(n1+1)/2,u2=n1*n2-u1,N=n1+n2;
      const tieSum=ranked.ties.reduce((sum,t)=>sum+t*t*t-t,0);
      const variance=n1*n2/12*(N+1-tieSum/(N*(N-1)));
      if(variance<=0)throw new Error('Mann–Whitney variance is zero; the groups contain no rank information.');
      const delta=u1-n1*n2/2,z=(delta-Math.sign(delta)*0.5)/Math.sqrt(variance);
      const a=values.filter((_,i)=>labels[i]===levels[0]),b=values.filter((_,i)=>labels[i]===levels[1]);
      return {results:{groups:[{label:levels[0],n:n1,median:quantile(a,.5)},{label:levels[1],n:n2,median:quantile(b,.5)}],u1,u2,u:Math.min(u1,u2),z,p_value:Math.min(1,2*(1-normalCdf(Math.abs(z))))},
        warnings:[N<20?'Small sample: p-value uses a normal approximation, not an exact distribution.':'P-value uses a tie-corrected normal approximation.'],
        assumptions:['Independent groups.','Ordinal or continuous outcome.','Similar distribution shapes are needed to interpret this as a median comparison.','Complete-case analysis.'],variables:[vars.outcome,vars.group]};
    }
    if(method==='wilcoxon_signed_rank'){
      const a=col(vars.variable_a),b=col(vars.variable_b),diff=[],pairedClusters=[];let zeroPairs=0,missingPairs=0;
      const clusterColumn=vars.cluster_id?col(vars.cluster_id):null;
      for(let i=0;i<a.length;i++){
        const x=safeNumber(a[i]),y=safeNumber(b[i]);
        if(x===null||y===null){missingPairs++;continue;}
        if(clusterColumn){
          if(missing(clusterColumn[i]))throw new Error('A complete paired measurement has no patient/cluster key at source row '+(i+2)+'.');
          pairedClusters.push(String(clusterColumn[i]).trim());
        }
        if(x===y)zeroPairs++;else diff.push(x-y);
      }
      if(clusterColumn&&new Set(pairedClusters).size!==pairedClusters.length)
        throw new Error('Wilcoxon signed-rank requires one complete paired record per independent patient/cluster. Repeated eyes or observations were found for the selected key; prepare one patient-level paired summary per participant or use the cluster-adjusted paired t-test when appropriate.');
      if(diff.length<2)throw new Error('At least two non-zero complete paired differences are required.');
      const ranked=rankValues(diff.map(Math.abs));let wPositive=0,wNegative=0;
      ranked.ranks.forEach((rank,i)=>{if(diff[i]>0)wPositive+=rank;else wNegative+=rank;});
      const n=diff.length,tieSum=ranked.ties.reduce((sum,t)=>sum+t*t*t-t,0),mu=n*(n+1)/4;
      const variance=n*(n+1)*(2*n+1)/24-tieSum/48;
      if(variance<=0)throw new Error('Wilcoxon variance is zero; no rank information is available.');
      const delta=wPositive-mu,z=(delta-Math.sign(delta)*0.5)/Math.sqrt(variance);
      return {results:{n_nonzero_pairs:n,n_zero_differences:zeroPairs,n_missing_pairs:missingPairs,w_positive:wPositive,w_negative:wNegative,w:Math.min(wPositive,wNegative),z,p_value:Math.min(1,2*(1-normalCdf(Math.abs(z))))},
        warnings:[n<20?'Small sample: p-value uses a normal approximation, not an exact distribution.':'P-value uses a tie-corrected normal approximation.'],
        assumptions:['Paired observations are correctly matched by row.','Each selected patient/cluster key contributes at most one complete pair; without a key, rows are assumed independent.','Distribution of paired differences is approximately symmetric.','Zero differences are excluded.'],variables:[vars.variable_a,vars.variable_b,...(vars.cluster_id?[vars.cluster_id]:[])]};
    }
    if(method==='pearson_correlation'){
      const a=col(vars.variable_a),b=col(vars.variable_b),pairs=[];
      for(let i=0;i<a.length;i++){const x=safeNumber(a[i]),y=safeNumber(b[i]);if(x!==null&&y!==null)pairs.push([x,y]);}
      if(pairs.length<3)throw new Error('At least three complete pairs are required.');
      const xs=pairs.map(x=>x[0]),ys=pairs.map(x=>x[1]),mx=mean(xs),my=mean(ys);
      const cov=pairs.reduce((s,p)=>s+(p[0]-mx)*(p[1]-my),0),den=Math.sqrt(xs.reduce((s,x)=>s+(x-mx)**2,0)*ys.reduce((s,y)=>s+(y-my)**2,0));
      const r=cov/den;if(!Number.isFinite(r))throw new Error('Correlation is undefined because one variable has zero variance.');
      const t=Math.abs(r)===1?Infinity:r*Math.sqrt((pairs.length-2)/(1-r*r));
      return {results:{n:pairs.length,pearson_r:r,t,df:pairs.length-2,p_value:Math.abs(r)===1?0:tP(t,pairs.length-2)},
        warnings:['Linearity and influential outliers are not assessed automatically.'],assumptions:['Continuous variables with an approximately linear relationship.','Independent observations.','Complete pairs only.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='spearman_correlation'){
      const a=col(vars.variable_a),b=col(vars.variable_b),pairs=[];
      for(let i=0;i<a.length;i++){const x=safeNumber(a[i]),y=safeNumber(b[i]);if(x!==null&&y!==null)pairs.push([x,y]);}
      if(pairs.length<3)throw new Error('Spearman correlation requires at least three complete pairs.');
      const rx=rankValues(pairs.map(pair=>pair[0])).ranks,ry=rankValues(pairs.map(pair=>pair[1])).ranks;
      const mx=mean(rx),my=mean(ry),cov=rx.reduce((sum,value,i)=>sum+(value-mx)*(ry[i]-my),0);
      const den=Math.sqrt(rx.reduce((sum,value)=>sum+(value-mx)**2,0)*ry.reduce((sum,value)=>sum+(value-my)**2,0));
      if(!(den>0))throw new Error('Spearman correlation is undefined because one variable has no rank variation.');
      const rho=Math.max(-1,Math.min(1,cov/den)),df=pairs.length-2;
      const t=Math.abs(rho)===1?Infinity:rho*Math.sqrt(df/(1-rho*rho));
      const tiesX=rankValues(pairs.map(pair=>pair[0])).ties.length>0,tiesY=rankValues(pairs.map(pair=>pair[1])).ties.length>0;
      return {results:{n:pairs.length,spearman_rho:rho,t_approximation:t,df,p_value_approximation:Math.abs(rho)===1?0:tP(t,df),ties_in_x:tiesX,ties_in_y:tiesY},
        warnings:['P-value is a two-sided large-sample t approximation; use an exact/permutation method for small samples.','Tied observations receive average ranks; the p-value approximation is not an exact tie-adjusted test.','Monotonicity, influential observations and clustering are not assessed automatically.'],
        assumptions:['Ordinal or continuous variables with a monotonic association.','Independent observations.','Complete pairs only.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='roc_auc'){
      const scores=col(vars.outcome),labels=col(vars.group),positive=String(vars.positive_label||'').trim();
      if(!positive)throw new Error('Enter the exact positive outcome category.');
      const levels=[...new Set(labels.filter(value=>!missing(value)).map(value=>String(value).trim()))];
      if(levels.length!==2||!levels.includes(positive))throw new Error('The reference outcome must have exactly two observed categories and the positive label must match one of them.');
      const negatives=levels.find(level=>level!==positive),pairs=[];
      for(let i=0;i<scores.length;i++){const score=safeNumber(scores[i]);if(score!==null&&!missing(labels[i]))pairs.push({score,positive:String(labels[i]).trim()===positive});}
      const pos=pairs.filter(pair=>pair.positive).map(pair=>pair.score),neg=pairs.filter(pair=>!pair.positive).map(pair=>pair.score);
      if(pos.length<1||neg.length<1)throw new Error('ROC analysis requires at least one complete positive and one complete negative observation.');
      const ranked=rankValues(pairs.map(pair=>pair.score));let positiveRankSum=0;
      ranked.ranks.forEach((rank,i)=>{if(pairs[i].positive)positiveRankSum+=rank;});
      const auc=(positiveRankSum-pos.length*(pos.length+1)/2)/(pos.length*neg.length);
      const unique=[...new Set(pairs.map(pair=>pair.score))].sort((x,y)=>x-y);
      const thresholds=[unique[0]-Math.max(1,Math.abs(unique[0]))*1e-12,...unique.slice(1).map((value,i)=>(unique[i]+value)/2),unique[unique.length-1]+Math.max(1,Math.abs(unique[unique.length-1]))*1e-12];
      let best=null;
      for(const threshold of thresholds){
        const tp=pos.filter(value=>value>=threshold).length,tn=neg.filter(value=>value<threshold).length;
        const sensitivity=tp/pos.length,specificity=tn/neg.length,youden=sensitivity+specificity-1;
        if(!best||youden>best.youden+1e-12||(Math.abs(youden-best.youden)<=1e-12&&specificity>best.specificity))best={threshold,sensitivity,specificity,youden,tp,tn};
      }
      return {results:{n_complete:pairs.length,n_positive:pos.length,n_negative:neg.length,positive_category:positive,negative_category:negatives,auc,auc_interpretation:'Probability that a randomly selected positive case has a higher test score than a randomly selected negative case (ties count as one-half).',youden_threshold:best.threshold,sensitivity_at_youden:best.sensitivity,specificity_at_youden:best.specificity,youden_index:best.youden,true_positive:best.tp,true_negative:best.tn},
        warnings:['Higher test values are assumed to indicate the positive category; reverse the score direction before analysis if the clinical test is lower-is-positive.','The Youden threshold is selected and evaluated on the same dataset, so sensitivity and specificity may be optimistic. Validate the threshold in an independent sample.','No confidence intervals, partial AUC, calibration or clustered ROC analysis is calculated.'],
        assumptions:['Binary reference standard with a prespecified positive category.','Independent observations.','Numeric test variable; complete cases only.'],variables:[vars.outcome,vars.group]};
    }
    if(method==='icc_absolute_agreement'){
      const a=col(vars.variable_a),b=col(vars.variable_b),pairs=[];
      for(let i=0;i<a.length;i++){const x=safeNumber(a[i]),y=safeNumber(b[i]);if(x!==null&&y!==null)pairs.push([x,y]);}
      if(pairs.length<3)throw new Error('ICC(2,1) requires at least three complete paired subjects.');
      const n=pairs.length,k=2,all=pairs.flat(),grand=mean(all),rowMeans=pairs.map(pair=>mean(pair)),columnMeans=[mean(pairs.map(pair=>pair[0])),mean(pairs.map(pair=>pair[1]))];
      const ssRows=k*rowMeans.reduce((sum,value)=>sum+(value-grand)**2,0);
      const ssColumns=n*columnMeans.reduce((sum,value)=>sum+(value-grand)**2,0);
      let ssError=0;
      pairs.forEach((pair,i)=>pair.forEach((value,j)=>{ssError+=(value-rowMeans[i]-columnMeans[j]+grand)**2;}));
      const msRows=ssRows/(n-1),msColumns=ssColumns/(k-1),msError=ssError/((n-1)*(k-1));
      const denominator=msRows+(k-1)*msError+k*(msColumns-msError)/n;
      if(Math.abs(denominator)<1e-12)throw new Error('ICC(2,1) is undefined because the variance-component denominator is zero.');
      const icc=(msRows-msError)/denominator;
      return {results:{n_subjects:n,raters:k,icc_2_1_absolute_agreement:icc,mean_rater_a:columnMeans[0],mean_rater_b:columnMeans[1],ms_subjects:msRows,ms_raters:msColumns,ms_error:msError},
        warnings:['This is a single-measure, two-way random-effects absolute-agreement ICC(2,1); do not report it as a consistency ICC.','Confidence interval and F-test are not calculated.','Rows are assumed independent subjects. If both eyes or repeated observations belong to one participant, use a validated multilevel ICC method instead.'],
        assumptions:['Two raters/methods measure the same subjects.','Subjects are independent and representative of the intended population.','Complete paired numeric measurements only.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='cohens_kappa'){
      const a=col(vars.variable_a),b=col(vars.variable_b),pairs=[];
      for(let i=0;i<a.length;i++)if(!missing(a[i])&&!missing(b[i]))pairs.push([String(a[i]).trim(),String(b[i]).trim()]);
      if(pairs.length<2)throw new Error('Cohen kappa requires at least two complete paired ratings.');
      const levels=[...new Set(pairs.flat())],levelsA=new Set(pairs.map(pair=>pair[0])),levelsB=new Set(pairs.map(pair=>pair[1]));
      if(levels.length<2||levelsA.size!==levelsB.size||levels.some(level=>!levelsA.has(level)||!levelsB.has(level)))throw new Error('Cohen kappa requires both raters to use the same observed category set.');
      if(levels.length>20)throw new Error('Cohen kappa is limited to 20 categories; combine categories only with a documented rationale.');
      const table=levels.map(()=>levels.map(()=>0));
      pairs.forEach(([x,y])=>table[levels.indexOf(x)][levels.indexOf(y)]++);
      const n=pairs.length,rowTotals=table.map(row=>row.reduce((sum,value)=>sum+value,0)),columnTotals=levels.map((_,j)=>table.reduce((sum,row)=>sum+row[j],0));
      const observed=table.reduce((sum,row,i)=>sum+row[i],0)/n;
      const expected=rowTotals.reduce((sum,total,i)=>sum+total*columnTotals[i],0)/(n*n);
      if(Math.abs(1-expected)<1e-12)throw new Error('Cohen kappa is undefined because expected agreement equals 1.');
      const kappa=(observed-expected)/(1-expected);
      return {results:{n,rows:levels,columns:levels,table,observed_agreement:observed,expected_agreement:expected,cohens_kappa:kappa},
        warnings:['Unweighted Cohen kappa treats all disagreements equally; consider weighted kappa for ordinal categories.','Confidence intervals and significance tests are not calculated.','The two ratings must be paired for the same subjects; subjects should be independent.'],
        assumptions:['Two raters or methods classify the same independent subjects.','Both raters use the same mutually exclusive category set.','Complete paired ratings only.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='mcnemar'){
      const a=col(vars.variable_a),b=col(vars.variable_b),pairs=[];
      for(let i=0;i<a.length;i++)if(!missing(a[i])&&!missing(b[i]))pairs.push([String(a[i]).trim(),String(b[i]).trim()]);
      if(pairs.length<2)throw new Error('McNemar test requires at least two complete paired observations.');
      const levelsA=[...new Set(pairs.map(pair=>pair[0]))],levelsB=[...new Set(pairs.map(pair=>pair[1]))];
      if(levelsA.length!==2||levelsB.length!==2||levelsA.some(x=>!levelsB.includes(x)))throw new Error('McNemar requires exactly the same two observed category labels in both paired variables.');
      const first=levelsA[0],second=levelsA[1];let bothFirst=0,aFirstBSecond=0,aSecondBFirst=0,bothSecond=0;
      pairs.forEach(([x,y])=>{if(x===first&&y===first)bothFirst++;else if(x===first&&y===second)aFirstBSecond++;else if(x===second&&y===first)aSecondBFirst++;else bothSecond++;});
      const discordant=aFirstBSecond+aSecondBFirst;if(!discordant)throw new Error('McNemar test is undefined because there are no discordant pairs.');
      const smaller=Math.min(aFirstBSecond,aSecondBFirst),logObserved=logChoose(discordant,smaller)-discordant*Math.log(2);let exact=0;
      for(let k=0;k<=discordant;k++){const lp=logChoose(discordant,k)-discordant*Math.log(2);if(lp<=logObserved+1e-12)exact+=Math.exp(lp);}
      const statistic=(Math.abs(aFirstBSecond-aSecondBFirst)-1)**2/discordant;
      return {results:{n_pairs:pairs.length,category_first:first,category_second:second,both_first:bothFirst,a_first_b_second:aFirstBSecond,a_second_b_first:aSecondBFirst,both_second:bothSecond,discordant_pairs:discordant,mcnemar_chi_square_cc:statistic,p_value_exact_two_sided:Math.min(1,exact)},
        warnings:['Exact two-sided binomial p-value is reported; the continuity-corrected chi-square statistic is descriptive.','Rows must be independent participants with correctly matched paired measurements.'],
        assumptions:['Paired binary/categorical outcome with the same two categories at both measurements.','Each participant contributes one pair only.','Complete pairs only.'],variables:[vars.variable_a,vars.variable_b]};
    }
    if(method==='one_way_anova'||method==='kruskal_wallis'){
      const y=col(vars.outcome),g=col(vars.group),groups=new Map();
      for(let i=0;i<y.length;i++){const value=safeNumber(y[i]);if(value===null||missing(g[i]))continue;const label=String(g[i]).trim();if(!groups.has(label))groups.set(label,[]);groups.get(label).push(value);}
      const entries=[...groups.entries()];if(entries.length<3)throw new Error((method==='one_way_anova'?'One-way ANOVA':'Kruskal–Wallis')+' requires at least three observed independent groups.');
      if(entries.some(([,values])=>values.length<2))throw new Error('Each group needs at least two complete observations.');
      const groupSummary=entries.map(([label,values])=>({label,n:values.length,mean:mean(values),sd:Math.sqrt(variance(values)),median:quantile(values,.5)}));
      const all=entries.flatMap(([,values])=>values),N=all.length,k=entries.length,grand=mean(all);
      if(method==='one_way_anova'){
        const ssBetween=entries.reduce((sum,[,values])=>sum+values.length*(mean(values)-grand)**2,0);
        const ssWithin=entries.reduce((sum,[,values])=>sum+values.reduce((v,x)=>v+(x-mean(values))**2,0),0);
        const dfBetween=k-1,dfWithin=N-k,msBetween=ssBetween/dfBetween,msWithin=ssWithin/dfWithin;
        if(!(msWithin>0))throw new Error('ANOVA residual variance is zero; the F statistic is undefined.');
        const f=msBetween/msWithin,p=regBeta(dfWithin/(dfWithin+dfBetween*f),dfWithin/2,dfBetween/2);
        return {results:{groups:groupSummary,n_total:N,ss_between:ssBetween,ss_within:ssWithin,df_between:dfBetween,df_within:dfWithin,mean_square_between:msBetween,mean_square_within:msWithin,f_statistic:f,p_value:p,eta_squared:ssBetween/(ssBetween+ssWithin)},
          warnings:['ANOVA assumes independent observations, approximately normal residuals and homogeneity of variance; these assumptions are not tested automatically.','An overall significant result does not identify which groups differ; use a prespecified, multiplicity-adjusted post-hoc procedure.'],
          assumptions:['One-way fixed-effects ANOVA.','Independent observations.','Approximately normal within-group residuals.','Homogeneity of group variances.','Complete-case analysis.'],variables:[vars.outcome,vars.group]};
      }
      const ranked=rankValues(all),rankSums=new Map(entries.map(([label])=>[label,0]));let offset=0;
      entries.forEach(([label,values])=>{for(let i=0;i<values.length;i++)rankSums.set(label,rankSums.get(label)+ranked.ranks[offset+i]);offset+=values.length;});
      let h=12/(N*(N+1))*entries.reduce((sum,[label,values])=>sum+rankSums.get(label)**2/values.length,0)-3*(N+1);
      const tieCorrection=1-ranked.ties.reduce((sum,t)=>sum+(t**3-t),0)/(N**3-N);
      if(!(tieCorrection>0))throw new Error('Kruskal–Wallis tie correction is undefined because all observations are tied.');
      h=Math.max(0,h/tieCorrection);
      return {results:{groups:groupSummary,n_total:N,h_statistic:h,df:k-1,p_value_chi_square_approximation:chiP(h,k-1),tie_correction:tieCorrection},
        warnings:['P-value uses a chi-square approximation; small samples may require an exact or permutation method.','An overall significant result does not identify which groups differ; use a prespecified, multiplicity-adjusted post-hoc procedure.','Interpretation as a median comparison requires similarly shaped group distributions.'],
        assumptions:['Independent observations.','Ordinal or continuous outcome.','Complete-case analysis.','Distribution shapes should be similar for a location/median interpretation.'],variables:[vars.outcome,vars.group]};
    }
    if(method==='chi_square'||method==='fisher_exact'){
      const a=col(vars.variable_a),b=col(vars.variable_b),ra=[...new Set(a.filter(x=>!missing(x)).map(x=>String(x).trim()))],cb=[...new Set(b.filter(x=>!missing(x)).map(x=>String(x).trim()))];
      if(method==='fisher_exact'&&(ra.length!==2||cb.length!==2))throw new Error('Fisher exact requires a 2×2 table with exactly two categories in each variable.');
      if(ra.length<2||cb.length<2)throw new Error('Both categorical variables need at least two observed categories.');
      if(method==='chi_square'&&(ra.length>10||cb.length>10))throw new Error('Chi-square output is limited to 10 categories per variable; combine categories only with a documented rationale.');
      const table=ra.map(()=>cb.map(()=>0));let n=0;
      for(let i=0;i<a.length;i++){if(missing(a[i])||missing(b[i]))continue;table[ra.indexOf(String(a[i]).trim())][cb.indexOf(String(b[i]).trim())]++;n++;}
      if(n===0)throw new Error('No complete observations remain for the selected contingency table.');
      const rt=table.map(row=>row.reduce((s,x)=>s+x,0)),ct=cb.map((_,j)=>table.reduce((s,row)=>s+row[j],0));
      if(rt.some(x=>x===0)||ct.some(x=>x===0))throw new Error('Each selected category must have at least one complete observation.');
      if(method==='fisher_exact'){const [x,y]=table;const f=fisher(x[0],x[1],y[0],y[1]);return {results:{n,rows:ra,columns:cb,...f},warnings:[],assumptions:['Two-sided Fisher exact test for a 2×2 table.','Complete-case analysis.'],variables:[vars.variable_a,vars.variable_b]};}
      let chi=0,low=0;
      for(let i=0;i<ra.length;i++)for(let j=0;j<cb.length;j++){const e=rt[i]*ct[j]/n;if(e<5)low++;chi+=(table[i][j]-e)**2/e;}
      const df=(ra.length-1)*(cb.length-1),cramer=Math.sqrt(chi/(n*Math.min(ra.length-1,cb.length-1)));
      return {results:{n,rows:ra,columns:cb,table,chi_square:chi,df,p_value:chiP(chi,df),cramers_v:cramer,expected_cells_below_5:low},
        warnings:low?low+' expected cell(s) are below 5; consider Fisher exact for a 2×2 table or a justified alternative.':[],assumptions:['Independent observations.','Expected cell counts should be inspected.','Complete-case analysis.'],variables:[vars.variable_a,vars.variable_b]};
    }
    throw new Error('Unsupported analysis type.');
  }
  function chartMarkup(results){
    const data=results.histogram||(Array.isArray(results.table)&&results.table.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&('n'in x||'count'in x))?results.table:null);
    if(!data?.length)return '';
    const max=Math.max(...data.map(x=>x.n??x.count),1);
    const bars='<div class="stats-bars">'+data.map(x=>'<div class="stats-bar-row"><span>'+esc(x.category??x.label)+'</span><div class="stats-bar-track"><i style="width:'+Math.max(1,100*(x.n??x.count)/max)+'%"></i></div><b>'+(x.n??x.count)+'</b></div>').join('')+'</div>';
    if(!results.table||!results.table.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&'percent'in x))return bars;
    const palette=['#0B2D4D','#00A79D','#08A0E9','#6B7C93','#D79B35','#7B61A8','#3D8B70','#C66A6A'];let start=0,stops=[];
    data.forEach((x,i)=>{const end=start+Number(x.percent||0);stops.push(palette[i%palette.length]+' '+start+'% '+end+'%');start=end;});
    return '<div class="stats-chart-pair"><div class="stats-pie" style="background:conic-gradient('+stops.join(',')+')"></div>'+bars+'</div>';
  }
  function formatAnalysisReport(result,interpretation='',generatedAt=new Date().toISOString()){
    const lines=[
      'OcuEd Statistical Analysis Report',
      'Generated: '+generatedAt,
      'Method: '+(methods[result.run_type]||result.run_type||'Not specified'),
      'Title: '+(result.title||'Untitled analysis'),
      'Variables: '+(Array.isArray(result.variables)?result.variables.join(', '):'Not specified'),
      'Dataset SHA-256: '+(result.dataset_sha256||'Not attached (sample-size calculation or unsaved dataset)'),
      '',
      'Parameters',
      JSON.stringify(result.parameters||{},null,2),
      '',
      'Aggregate results',
      JSON.stringify(result.results||{},null,2),
      '',
      'Warnings',
      (result.warnings||[]).length?(result.warnings||[]).map((value,i)=>(i+1)+'. '+value).join('\n'):'None recorded',
      '',
      'Assumptions',
      (result.assumptions||[]).length?(result.assumptions||[]).map((value,i)=>(i+1)+'. '+value).join('\n'):'None recorded',
      '',
      'Administrator interpretation',
      String(interpretation||'Not entered'),
      '',
      'Data handling: this report contains aggregate outputs and analysis metadata only. Raw observations are not included.',
      'Review note: verify the selected method, assumptions, exclusions and calculations before academic use.'
    ];
    return lines.join('\n')+'\n';
  }
  function downloadAnalysisReport(){
    if(!currentResult)throw new Error('Run an analysis or calculate a sample size before downloading a report.');
    const content=formatAnalysisReport(currentResult,$('statsInterpretation')?.value||'');
    const blob=new Blob([content],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    link.href=url;link.download='ocued-statistical-analysis-'+stamp+'.txt';
    document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
  }
  function renderResult(result){
    currentResult=result;
    const root=$('statsAnalysisOutput');
    let detailed='';
    if(Array.isArray(result.results.table)&&result.results.table.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&'category'in x)){
      detailed='<div class="stats-table-wrap"><table class="stats-table"><thead><tr><th>Category</th><th>Count</th><th>Percent</th></tr></thead><tbody>'+result.results.table.map(x=>'<tr><td>'+esc(x.category)+'</td><td>'+esc(x.n)+'</td><td>'+esc(Number(x.percent.toFixed(2)))+'%</td></tr>').join('')+'</tbody></table></div>';
    }else if(Array.isArray(result.results.table)&&result.results.table.every(Array.isArray)&&result.results.rows&&result.results.columns){
      detailed='<div class="stats-table-wrap"><table class="stats-table"><thead><tr><th>Category</th>'+result.results.columns.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+result.results.table.map((row,i)=>'<tr><th>'+esc(result.results.rows[i])+'</th>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    }else if(Array.isArray(result.results.groups)){
      const hasMeanSd=result.results.groups.every(x=>Number.isFinite(x.mean)&&Number.isFinite(x.sd));
      const measureHead=hasMeanSd?'<th>Mean</th><th>SD</th>':'<th>Median</th>';
      const measureCells=x=>hasMeanSd?'<td>'+esc(x.mean.toFixed(4))+'</td><td>'+esc(x.sd.toFixed(4))+'</td>':'<td>'+esc(Number.isFinite(x.median)?x.median.toFixed(4):'—')+'</td>';
      detailed='<div class="stats-table-wrap"><table class="stats-table"><thead><tr><th>Group</th><th>n</th>'+measureHead+'</tr></thead><tbody>'+result.results.groups.map(x=>'<tr><td>'+esc(x.label)+'</td><td>'+esc(x.n)+'</td>'+measureCells(x)+'</tr>').join('')+'</tbody></table></div>';
    }
    const resultRows=Object.entries(result.results).filter(([k,v])=>!Array.isArray(v)&&!(v&&typeof v==='object')).map(([k,v])=>'<tr><th>'+esc(k.replaceAll('_',' '))+'</th><td>'+esc(typeof v==='number'?Number(v.toPrecision(6)):v)+'</td></tr>').join('');
    root.innerHTML='<div class="stats-result-head"><strong>'+esc(methods[result.run_type]||result.run_type)+'</strong><span>'+esc(result.title)+'</span></div>'+
      (resultRows?'<div class="stats-table-wrap"><table class="stats-table"><tbody>'+resultRows+'</tbody></table></div>':'')+detailed+
      '<pre>'+esc(JSON.stringify(result.results,null,2))+'</pre>'+chartMarkup(result.results)+
      '<p class="hint">Warnings: '+esc((result.warnings||[]).join(' · ')||'None recorded')+'</p>'+
      '<p class="hint">Assumptions: '+esc((result.assumptions||[]).join(' · '))+'</p>';
    $('statsSaveRun').disabled=false;$('statsSaveSample').disabled=true;if($('statsDownloadReport'))$('statsDownloadReport').disabled=false;
  }
  async function runAnalysis(e){
    e.preventDefault();if(!selectedDataset||selectedDataset.status!=='validated')return status('error','Validate the dataset first.');
    try{
      const parsed=await getData(),f=e.currentTarget,vars={};
      for(const [k,v] of new FormData(f).entries())vars[k]=v;
      const method=$('statsAnalysisType').value;
      const out=analyse(parsed,method,vars);
      renderResult({run_type:method,title:methods[method],variables:out.variables,parameters:vars,results:out.results,warnings:Array.isArray(out.warnings)?out.warnings:(out.warnings?[out.warnings]:[]),assumptions:out.assumptions,dataset_sha256:selectedDataset.sha256});
      status('success','Analysis calculated in memory. No raw patient observations were sent to the database.');
    }catch(err){console.error(err);status('error',err.message||'Analysis failed.');}
  }
  async function saveAnalysis(){
    if(!currentResult||!selectedDataset)return;
    const interpretation=$('statsInterpretation').value.trim();
    const result={...currentResult.results,admin_interpretation:interpretation};
    const {error}=await client.from('production_statistics_runs').insert({
      id:uuid(),project_id:selectedDataset.project_id,dataset_id:selectedDataset.id,run_type:currentResult.run_type,
      title:currentResult.title,variables:currentResult.variables,parameters:currentResult.parameters,
      results:result,warnings:currentResult.warnings,assumptions:currentResult.assumptions,dataset_sha256:selectedDataset.sha256
    });
    if(error)throw error;
    $('statsSaveRun').disabled=true;await loadHistory();status('success','Aggregate analysis output saved and linked to the dataset SHA-256. Raw observations were not saved to the database.');
  }
  function zAlpha(alpha){return ({'0.10':1.644854,'0.05':1.959964,'0.01':2.575829})[alpha];}
  function zPower(power){return ({'0.80':0.841621,'0.90':1.281552,'0.95':1.644854})[power];}
  function sampleFields(){
    const method=$('statsSampleMethod').value,common='<div class="field"><label>Confidence level</label><select name="alpha"><option value="">Select confidence</option><option value="0.10">90%</option><option value="0.05">95%</option><option value="0.01">99%</option></select></div>'+
      '<div class="field"><label>Design effect</label><input name="design_effect" type="number" min="1" step="any" placeholder="Enter design effect"></div>'+
      '<div class="field"><label>Expected non-response (decimal, 0–0.9)</label><input name="nonresponse" type="number" min="0" max="0.9" step="any" placeholder="e.g. 0.10"></div>';
    const power='<div class="field"><label>Power</label><select name="power"><option value="">Select power</option><option value="0.80">80%</option><option value="0.90">90%</option><option value="0.95">95%</option></select></div>';
    const fields={
      sample_size_proportion:'<div class="field"><label>Expected proportion (0–1)</label><input name="p" type="number" min="0.0001" max="0.9999" step="any"></div><div class="field"><label>Absolute precision (d)</label><input name="precision" type="number" min="0.0001" max="1" step="any"></div>',
      sample_size_mean:'<div class="field"><label>Expected standard deviation</label><input name="sd" type="number" min="0.0001" step="any"></div><div class="field"><label>Absolute precision</label><input name="precision" type="number" min="0.0001" step="any"></div>',
      sample_size_two_proportions:'<div class="field"><label>Expected proportion group 1</label><input name="p1" type="number" min="0.0001" max="0.9999" step="any"></div><div class="field"><label>Expected proportion group 2</label><input name="p2" type="number" min="0.0001" max="0.9999" step="any"></div>'+power,
      sample_size_two_means:'<div class="field"><label>Common standard deviation</label><input name="sd" type="number" min="0.0001" step="any"></div><div class="field"><label>Minimum detectable difference</label><input name="difference" type="number" min="0.0001" step="any"></div>'+power,
      sample_size_paired_mean:'<div class="field"><label>SD of paired differences</label><input name="sd_difference" type="number" min="0.0001" step="any"></div><div class="field"><label>Minimum detectable mean difference</label><input name="difference" type="number" min="0.0001" step="any"></div>'+power,
      sample_size_correlation:'<div class="field"><label>Expected correlation (r, -1 to 1; not 0)</label><input name="r" type="number" min="-0.99" max="0.99" step="any"></div>'+power
    };
    $('statsSampleFields').innerHTML=(fields[method]||'')+common;
  }
  function calculateSample(e){
    e.preventDefault();const method=$('statsSampleMethod').value,f=e.currentTarget,fd=new FormData(f),v={};for(const [k,x] of fd.entries())v[k]=x;
    const num=k=>{const n=Number(v[k]);if(v[k]===''||!Number.isFinite(n))throw new Error('Enter a valid '+k.replaceAll('_',' ')+'.');return n;};
    const alpha=v.alpha,zA=zAlpha(alpha);if(!zA)throw new Error('Select the confidence level.');
    let base,perGroup=false,formula='',assumptions=[];
    if(method==='sample_size_proportion'){
      const p=num('p'),d=num('precision');if(p<=0||p>=1||d<=0||d>1)throw new Error('Proportion must be 0–1 and precision must be greater than 0.');
      base=zA*zA*p*(1-p)/(d*d);formula='n = Z² × p(1−p) / d²';assumptions=['Single population proportion','Specified expected proportion and absolute precision'];
    }else if(method==='sample_size_mean'){
      const sd=num('sd'),d=num('precision');if(sd<=0||d<=0)throw new Error('SD and precision must be greater than 0.');
      base=zA*zA*sd*sd/(d*d);formula='n = Z² × SD² / d²';assumptions=['Single population mean','Specified SD and absolute precision'];
    }else{
      const power=v.power,zB=zPower(power);if(!zB)throw new Error('Select statistical power.');
      if(method==='sample_size_two_proportions'){
        const p1=num('p1'),p2=num('p2');if(p1<=0||p1>=1||p2<=0||p2>=1||p1===p2)throw new Error('Enter two different proportions between 0 and 1.');
        const p=(p1+p2)/2;base=Math.pow(zA*Math.sqrt(2*p*(1-p))+zB*Math.sqrt(p1*(1-p1)+p2*(1-p2)),2)/Math.pow(p1-p2,2);perGroup=true;formula='n/group = [Zα√(2p̄(1−p̄)) + Zβ√(p₁(1−p₁)+p₂(1−p₂))]² / (p₁−p₂)²';assumptions=['Two independent proportions','Equal group allocation','Two-sided alpha'];
      }else if(method==='sample_size_two_means'){
        const sd=num('sd'),d=num('difference');if(sd<=0||d<=0)throw new Error('SD and difference must be greater than 0.');
        base=2*Math.pow(zA+zB,2)*sd*sd/(d*d);perGroup=true;formula='n/group = 2 × (Zα + Zβ)² × SD² / Δ²';assumptions=['Two independent means','Equal group allocation','Common SD'];
      }else if(method==='sample_size_paired_mean'){
        const sd=num('sd_difference'),d=num('difference');if(sd<=0||d<=0)throw new Error('SD of differences and detectable difference must be greater than 0.');
        base=Math.pow(zA+zB,2)*sd*sd/(d*d);formula='n pairs = (Zα + Zβ)² × SDdiff² / Δ²';assumptions=['Paired observations','SD refers to within-pair differences'];
      }else{
        const r=num('r');if(r===0||Math.abs(r)>=1)throw new Error('Expected correlation must be non-zero and between −1 and 1.');
        base=Math.pow(zA+zB,2)/Math.pow(0.5*Math.log((1+r)/(1-r)),2)+3;formula='n = (Zα + Zβ)² / atanh(r)² + 3';assumptions=['Pearson correlation','Fisher z transformation'];
      }
    }
    const de=num('design_effect'),nr=num('nonresponse');if(de<1||nr<0||nr>=0.9)throw new Error('Design effect must be ≥1 and non-response must be between 0 and 0.9.');
    const adjusted=Math.ceil(base*de/(1-nr)),baseN=Math.ceil(base);
    const result={base_n:baseN,adjusted_n:adjusted,design_effect:de,nonresponse:nr,per_group:perGroup,formula,confidence_level:1-Number(alpha),power:v.power?Number(v.power):null};
    currentResult={run_type:method,title:methods[method],variables:[],parameters:v,results:result,warnings:[],assumptions};
    $('statsSaveSample').disabled=false;$('statsSaveRun').disabled=true;
    $('statsSampleOutput').innerHTML='<div class="stats-sample-result"><strong>'+(perGroup?'Required per group: ':'Required sample size: ')+adjusted+'</strong><span>Unadjusted: '+baseN+' · Design effect: '+de+' · Non-response: '+(nr*100)+'%</span><code>'+esc(formula)+'</code></div>';
    $('statsSaveSample').disabled=false;if($('statsDownloadReport'))$('statsDownloadReport').disabled=false;
  }
  async function saveSample(){
    if(!currentResult||!currentResult.run_type.startsWith('sample_size_'))return;
    const projectId=$('statsProject').value;if(!projectId)throw new Error('Select a production project.');
    const {error}=await client.from('production_statistics_runs').insert({id:uuid(),project_id:projectId,dataset_id:null,
      run_type:currentResult.run_type,title:currentResult.title,variables:[],parameters:currentResult.parameters,
      results:currentResult.results,warnings:currentResult.warnings,assumptions:currentResult.assumptions,dataset_sha256:null});
    if(error)throw error;$('statsSaveSample').disabled=true;await loadHistory();status('success','Sample-size calculation saved with its explicit assumptions and inputs.');
  }
  async function downloadDataset(){
    if(!selectedDataset)return;
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(selectedDataset.storage_path,600);
    if(error)throw error;window.open(data.signedUrl,'_blank','noopener');
  }
  async function loadHistory(){
    const projectId=$('statsProject').value;if(!projectId)return;
    const {data,error}=await client.from('production_statistics_runs').select('*').eq('project_id',projectId).order('created_at',{ascending:false}).limit(100);
    if(error)throw error;
    const root=$('statsHistory');
    root.innerHTML=(data||[]).length?(data||[]).map(r=>{
      const review=r.review_status==='pending_review'
        ?'<button class="btn small" type="button" data-stat-review="approved" data-stat-id="'+esc(r.id)+'">Approve</button><button class="btn small ghost" type="button" data-stat-review="changes_requested" data-stat-id="'+esc(r.id)+'">Request changes</button>'
        :(['draft','changes_requested'].includes(r.review_status)?'<button class="btn small ghost" type="button" data-stat-review="pending_review" data-stat-id="'+esc(r.id)+'">Submit for review</button>':'');
      return '<article class="stats-history-item"><div><strong>'+esc(r.title)+'</strong><small>'+esc(methods[r.run_type]||r.run_type)+' · '+esc(runStatus[r.review_status]||r.review_status)+' · '+esc(new Date(r.created_at).toLocaleString('en-IN'))+'</small><p class="muted">'+(r.dataset_sha256?'Dataset SHA-256: '+esc(r.dataset_sha256):'Sample-size calculation; no dataset attached')+'</p><details><summary>View saved aggregate output</summary><pre>'+esc(JSON.stringify(r.results,null,2))+'</pre><p class="hint">Warnings: '+esc((r.warnings||[]).join(' · ')||'None')+'</p><p class="hint">Assumptions: '+esc((r.assumptions||[]).join(' · '))+'</p></details>'+(r.review_notes?'<p class="hint">Review note: '+esc(r.review_notes)+'</p>':'')+'</div><div>'+review+'</div></article>';
    }).join(''):'<div class="empty">No saved statistical outputs for this project yet.</div>';
  }
  async function reviewRun(id,next){
    let notes='';
    if(next==='approved'){
      notes=prompt('Review notes: confirm data hash, test choice, assumptions, exclusions and calculations (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return status('error','Approval notes must contain at least 10 characters.');
      if(!confirm('Approve this statistical output for thesis assembly?'))return;
    }else if(next==='changes_requested'||next==='rejected'){
      notes=prompt('Explain the required correction or rejection (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return status('error','Review notes must contain at least 10 characters.');
    }else if(!confirm('Submit this output for human review?'))return;
    const {error}=await client.rpc('prod_statistics_review',{p_id:id,p_status:next,p_notes:notes||null,p_attest:next==='approved'});
    if(error)throw error;await loadHistory();status('success','Statistical output status updated: '+runStatus[next]+'.');
  }
  document.addEventListener('submit',e=>{
    if(e.target?.id==='statsUploadForm')uploadDataset(e);
    if(e.target?.id==='statsDictionaryForm'){e.preventDefault();saveDictionary().catch(err=>status('error',err.message));}
    if(e.target?.id==='statsAnalysisForm')runAnalysis(e);
    if(e.target?.id==='tsTableForm')saveResearchTable(e).catch(err=>tableStatus('error',err.message));
    if(e.target?.id==='statsSampleForm')calculateSample(e);
  });
  document.addEventListener('change',e=>{
    if(e.target?.id==='statsProject')loadDatasets().then(loadResearchTables).catch(err=>status('error',err.message));
    if(e.target?.id==='statsAnalysisType')renderAnalysisFields();
    if(e.target?.id==='statsSampleMethod')sampleFields();
    if(e.target?.id==='statsDataset')selectDataset(e.target.value).catch(err=>status('error',err.message));
  });
  document.addEventListener('click',e=>{
    const ds=e.target.closest('[data-stats-dataset]');if(ds){selectDataset(ds.dataset.statsDataset).catch(err=>status('error',err.message));return;}
    const rv=e.target.closest('[data-stat-review]');if(rv)reviewRun(rv.dataset.statId,rv.dataset.statReview).catch(err=>status('error',err.message));
    if(e.target.closest('#statsValidate'))validateDataset().catch(err=>status('error',err.message));
    if(e.target.closest('#statsPreviewData'))getData().then(parsed=>{renderDataPreview(parsed,0);status('success','Verified master chart preview loaded.');}).catch(err=>status('error',err.message));
    if(e.target.closest('#statsAuditRecords')){try{runRecordAudit();status('success','Record integrity audit completed locally.');}catch(err){status('error',err.message);}}
    if(e.target.closest('#statsPreparePaste'))preparePastedUpload();
    if(e.target.closest('#statsDownloadTemplate'))downloadMasterChartTemplate();
    const previewPageButton=e.target.closest('[data-stats-preview-page]');if(previewPageButton&&!previewPageButton.disabled){if(parsedCache)renderDataPreview(parsedCache,Number(previewPageButton.dataset.statsPreviewPage));else getData().then(parsed=>renderDataPreview(parsed,Number(previewPageButton.dataset.statsPreviewPage))).catch(err=>status('error',err.message));}
    if(e.target.closest('#statsSaveRun'))saveAnalysis().catch(err=>status('error',err.message));
    if(e.target.closest('#statsDownloadReport')){try{downloadAnalysisReport();status('success','Aggregate statistical report downloaded. Raw observations are not included.');}catch(err){status('error',err.message);}}
    if(e.target.closest('#statsSaveSample'))saveSample().catch(err=>status('error',err.message));
    if(e.target.closest('#statsDownload'))downloadDataset().catch(err=>status('error',err.message));
    if(e.target.closest('#statsRefresh'))load().catch(err=>status('error',err.message));
    if(e.target.closest('#tsTableClear'))clearResearchTableForm();
    if(e.target.closest('#tsTableRefresh'))loadResearchTables().catch(err=>tableStatus('error',err.message));
    const edit=e.target.closest('[data-ts-table-edit]');if(edit)editResearchTable(edit.dataset.tsTableEdit);
    const review=e.target.closest('[data-ts-table-review]');if(review)reviewResearchTable(review.dataset.tsTableId,review.dataset.tsTableReview).catch(err=>tableStatus('error',err.message));
    const tab=e.target.closest('[data-ts-section]');if(tab){
      const section=tab.dataset.tsSection;
      document.querySelectorAll('[data-ts-section]').forEach(x=>{const active=x===tab;x.classList.toggle('active',active);x.setAttribute('aria-selected',active?'true':'false');});
      $('statsEnginePanel').hidden=section!=='engine';$('researchTablesPanel').hidden=section!=='tables';
      if(section==='tables')loadResearchTables().catch(err=>tableStatus('error',err.message));
    }
  });
  if(window.__OcuEdStatsTest===true)window.__OcuEdStatsTestApi={parseCsv,analyse,renderResult,formatAnalysisReport,directIdentifierHeaders,previewSlice,parsePastedMasterChart,csvFromRows,validateDictionaryForAnalysis,dictionaryFrom,suggestedClusterKey,auditMasterChart};
  window.initThesisTablesStatistics=load;
  window.resetThesisTablesStatistics=()=>{projects=[];datasets=[];dictionary=[];selectedDataset=null;parsedCache=null;currentResult=null;busy=false;researchTables=[];editingResearchTableId='';if($('statsSaveRun'))$('statsSaveRun').disabled=true;if($('statsSaveSample'))$('statsSaveSample').disabled=true;if($('statsDownloadReport'))$('statsDownloadReport').disabled=true;
    if($('statsProject'))$('statsProject').innerHTML='<option value="">Select a production project</option>';if($('statsPreviewData'))$('statsPreviewData').disabled=true;if($('statsDataPreview'))$('statsDataPreview').innerHTML='';previewPage=0;
    if($('statsDatasetList'))$('statsDatasetList').innerHTML='';if($('statsDictionary'))$('statsDictionary').innerHTML='';
    if($('statsHistory'))$('statsHistory').innerHTML='';if($('tsTablesList'))$('tsTablesList').innerHTML='';if($('statsAnalysisOutput'))$('statsAnalysisOutput').innerHTML='';
    if($('statsSampleOutput'))$('statsSampleOutput').innerHTML='';if($('statsStatus'))status(null,'');if($('tsTableStatus'))tableStatus(null,'');if($('tsTableForm'))clearResearchTableForm();if($('statsEnginePanel'))$('statsEnginePanel').hidden=false;if($('researchTablesPanel'))$('researchTablesPanel').hidden=true;document.querySelectorAll('[data-ts-section]').forEach((x,i)=>{x.classList.toggle('active',i===0);x.setAttribute('aria-selected',i===0?'true':'false');});};
  window.__OcuEdStatsCsv={parseCsv,detectType};
})();
