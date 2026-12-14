/* OcuEd Thesis Production — Tables & Statistics.
   Admin-only structured tables and human-reviewed statistical reporting.
   Numeric data pasted into the descriptive helper stays in the browser and is not saved. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels={draft:'Draft',pending_review:'Pending review',approved:'Approved',changes_requested:'Changes requested',rejected:'Rejected'};
  let projects=[],tables=[],analyses=[],activeProject='',busy=false;
  const status=(kind,msg)=>{const e=$('tsStatus');if(e){e.className='status-msg'+(kind?' is-'+kind:'');e.textContent=msg||'';}};
  function clearTable(){const f=$('tsTableForm');if(!f)return;f.reset();f.elements.table_id.value='';$('tsTableFormTitle').textContent='Create a thesis table';$('tsTableSave').textContent='Save table';}
  function clearAnalysis(){const f=$('tsAnalysisForm');if(!f)return;f.reset();f.elements.analysis_id.value='';$('tsAnalysisFormTitle').textContent='Record statistical analysis';$('tsAnalysisSave').textContent='Save analysis';$('tsDescriptiveSummary').textContent='Paste de-identified numeric values to calculate descriptive statistics locally.';}
  function switchTab(tab){
    document.querySelectorAll('[data-ts-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tsTab===tab));
    $('tsTablesPanel').hidden=tab!=='tables';$('tsStatsPanel').hidden=tab!=='stats';
  }
  async function load(){
    if(!window.__OcuEdTablesReady||!window.__OcuEdTablesAdmin){status('error','Administrator access required.');return;}
    status('info','Loading production projects…');
    try{
      await fetchAdminCore();
      const {data,error}=await client.from('production_projects').select('id,request_id,title,status').order('created_at',{ascending:false});
      if(error)throw error;
      const eligible=new Set((adminData.requests||[]).filter(r=>PROD_ELIGIBLE.includes(r.status)).map(r=>r.id));
      projects=(data||[]).filter(p=>eligible.has(p.request_id));
      const sel=$('tsProject'),want=sel.value;
      sel.innerHTML='<option value="">Select a production project</option>'+projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.title||'Untitled project')+'</option>').join('');
      activeProject=projects.some(p=>p.id===want)?want:(projects[0]?.id||'');sel.value=activeProject;
      if(activeProject)await loadItems();
      else{$('tsTablesList').innerHTML='<div class="empty">No active production projects yet. Accept a thesis request and create its project first.</div>';$('tsStatsList').innerHTML='';status('success','No active production projects found.');}
    }catch(e){console.error('Tables & Statistics:',e);status('error','Could not load projects: '+(e.message||'Check migration 013 and administrator access.'));}
  }
  async function loadItems(){
    if(!activeProject)return;
    status('info','Loading tables and statistical analyses…');
    const [t,a]=await Promise.all([
      client.from('production_research_tables').select('*').eq('project_id',activeProject).order('table_no'),
      client.from('production_statistical_analyses').select('*').eq('project_id',activeProject).order('analysis_no')
    ]);
    if(t.error||a.error)throw t.error||a.error;
    tables=t.data||[];analyses=a.data||[];renderTables();renderAnalyses();
    status('success',tables.length+' table(s) and '+analyses.length+' analysis record(s) loaded. Approval is required before final thesis use.');
  }
  function tableHtml(t){
    const cols=t.columns_data||[],rows=t.rows_data||[];
    return '<div class="ts-table-wrap"><table class="ts-preview"><thead><tr>'+cols.map(c=>'<th>'+esc(c.label)+'</th>').join('')+'</tr></thead><tbody>'+
      rows.slice(0,12).map(r=>'<tr>'+cols.map((c,i)=>'<td>'+esc(r[i]??'')+'</td>').join('')+'</tr>').join('')+
      '</tbody></table></div>'+(rows.length>12?'<p class="muted">Previewing 12 of '+rows.length+' rows.</p>':'');
  }
  function cardActions(type,item){
    const id=esc(item.id),pending=item.status==='pending_review';
    const review=pending
      ?'<button class="btn small" type="button" data-ts-review="'+type+'" data-ts-id="'+id+'" data-ts-next="approved">Approve</button><button class="btn small ghost" type="button" data-ts-review="'+type+'" data-ts-id="'+id+'" data-ts-next="changes_requested">Request changes</button>'
      :(['draft','changes_requested','rejected'].includes(item.status)?'<button class="btn small ghost" type="button" data-ts-review="'+type+'" data-ts-id="'+id+'" data-ts-next="pending_review">Submit for review</button>':'');
    return '<div class="row-actions"><button class="btn small ghost" type="button" data-ts-edit="'+type+'" data-ts-id="'+id+'">Edit</button>'+review+'</div>';
  }
  function renderTables(){
    const root=$('tsTablesList');if(!root)return;
    if(!tables.length){root.innerHTML='<div class="empty">No thesis tables created for this project yet.</div>';return;}
    root.innerHTML=tables.map(t=>'<article class="panel ts-card"><div class="ts-card-head"><div><span class="muted">Table '+esc(t.table_no)+'</span><h3>'+esc(t.title)+'</h3><span class="ts-status '+(t.status==='approved'?'approved':t.status==='pending_review'?'review':'')+'">'+esc(labels[t.status]||t.status)+'</span></div>'+cardActions('table',t)+'</div>'+
      (t.purpose?'<p><strong>Purpose:</strong> '+esc(t.purpose)+'</p>':'')+tableHtml(t)+(t.footnotes?'<p><strong>Footnotes:</strong> '+esc(t.footnotes)+'</p>':'')+(t.source_note?'<p class="muted"><strong>Source:</strong> '+esc(t.source_note)+'</p>':'')+
      (t.review_notes?'<p class="notice">Review note: '+esc(t.review_notes)+'</p>':'')+'</article>').join('');
  }
  function renderAnalyses(){
    const root=$('tsStatsList');if(!root)return;
    if(!analyses.length){root.innerHTML='<div class="empty">No statistical analysis records for this project yet.</div>';return;}
    root.innerHTML=analyses.map(a=>'<article class="panel ts-card"><div class="ts-card-head"><div><span class="muted">Analysis '+esc(a.analysis_no)+' · '+esc(a.test_name.replaceAll('_',' '))+'</span><h3>'+esc(a.title)+'</h3><span class="ts-status '+(a.status==='approved'?'approved':a.status==='pending_review'?'review':'')+'">'+esc(labels[a.status]||a.status)+'</span></div>'+cardActions('analysis',a)+'</div>'+
      '<p><strong>Objective:</strong> '+esc(a.objective)+'</p><p><strong>Method:</strong> '+esc(a.method_notes)+'</p>'+
      '<p><strong>Results:</strong> '+esc(a.result_summary)+'</p><p><strong>Interpretation:</strong> '+esc(a.interpretation)+'</p>'+
      '<p class="muted">'+(a.p_value!==null&&a.p_value!==undefined?'p = '+esc(a.p_value):'p-value not recorded')+(a.test_statistic?' · Statistic: '+esc(a.test_statistic):'')+(a.degrees_freedom?' · df: '+esc(a.degrees_freedom):'')+(a.effect_size?' · Effect size: '+esc(a.effect_size):'')+'</p>'+
      (a.assumptions?'<p><strong>Assumptions:</strong> '+esc(a.assumptions)+'</p>':'')+(a.limitations?'<p><strong>Limitations:</strong> '+esc(a.limitations)+'</p>':'')+
      (a.review_notes?'<p class="notice">Review note: '+esc(a.review_notes)+'</p>':'')+'</article>').join('');
  }
  function parseTable(text){
    const lines=String(text||'').replace(/\r/g,'').split('\n').filter(x=>x.trim()!=='');
    if(lines.length<2)throw new Error('Paste a header row and at least one data row from Excel.');
    const headers=lines[0].split('\t').map(x=>x.trim());
    if(headers.length<2||headers.length>30||headers.some(x=>!x))throw new Error('Use 2–30 non-empty column headings.');
    if(lines.length>1001)throw new Error('A table can contain at most 1,000 data rows.');
    const rows=lines.slice(1).map((line,i)=>{const cells=line.split('\t');if(cells.length!==headers.length)throw new Error('Row '+(i+2)+' has '+cells.length+' cells; expected '+headers.length+'.');return cells.map(x=>x.trim());});
    return {columns_data:headers.map((label,i)=>({key:'c'+(i+1),label})),rows_data:rows};
  }
  function tablePayload(f){
    const parsed=parseTable(f.elements.pasted_table.value);
    return {project_id:activeProject,title:f.elements.title.value.trim(),purpose:f.elements.purpose.value.trim(),
      ...parsed,footnotes:f.elements.footnotes.value.trim(),source_note:f.elements.source_note.value.trim()};
  }
  function analysisPayload(f){
    const v=n=>String(f.elements[n]?.value||'').trim(),num=n=>v(n)===''?null:Number(v(n));
    const p=num('p_value'),lo=num('ci_lower'),hi=num('ci_upper');
    if(p!==null&&(!Number.isFinite(p)||p<0||p>1))throw new Error('p-value must be between 0 and 1.');
    if(lo!==null&&!Number.isFinite(lo)||hi!==null&&!Number.isFinite(hi))throw new Error('Confidence interval values must be numeric.');
    if(lo!==null&&hi!==null&&lo>hi)throw new Error('Confidence interval lower limit cannot exceed upper limit.');
    return {project_id:activeProject,title:v('title'),objective:v('objective'),test_name:v('test_name'),
      variables:v('variables').split('\n').map(x=>x.trim()).filter(Boolean).map(name=>({name})),
      data_source_notes:v('data_source_notes'),method_notes:v('method_notes'),test_statistic:v('test_statistic')||null,
      degrees_freedom:v('degrees_freedom')||null,p_value:p,ci_lower:lo,ci_upper:hi,effect_size:v('effect_size')||null,
      result_summary:v('result_summary'),interpretation:v('interpretation'),assumptions:v('assumptions'),limitations:v('limitations')};
  }
  async function saveTable(e){
    e.preventDefault();if(busy)return;
    if(!window.__OcuEdTablesAdmin||!activeProject)return status('error','Select a project and sign in as an administrator.');
    const f=e.currentTarget,id=f.elements.table_id.value;
    try{
      const data=tablePayload(f);if(data.title.length<3)throw new Error('Enter a descriptive table title.');
      busy=true;$('tsTableSave').disabled=true;$('tsTableSave').textContent='Saving…';
      if(id){delete data.project_id;const {error}=await client.from('production_research_tables').update(data).eq('id',id);if(error)throw error;}
      else{data.id=crypto.randomUUID();const {error}=await client.from('production_research_tables').insert(data);if(error)throw error;}
      clearTable();await loadItems();status('success','Table saved. Any previous approval was reset after editing.');
    }catch(err){status('error','Table not saved: '+(err.message||'Check migration 013.'));}
    finally{busy=false;$('tsTableSave').disabled=false;$('tsTableSave').textContent='Save table';}
  }
  async function saveAnalysis(e){
    e.preventDefault();if(busy)return;
    if(!window.__OcuEdTablesAdmin||!activeProject)return status('error','Select a project and sign in as an administrator.');
    const f=e.currentTarget,id=f.elements.analysis_id.value;
    try{
      const data=analysisPayload(f);
      for(const key of ['title','objective','data_source_notes','method_notes','result_summary','interpretation'])if(data[key].length<5)throw new Error('Complete all required analysis fields.');
      busy=true;$('tsAnalysisSave').disabled=true;$('tsAnalysisSave').textContent='Saving…';
      if(id){delete data.project_id;const {error}=await client.from('production_statistical_analyses').update(data).eq('id',id);if(error)throw error;}
      else{data.id=crypto.randomUUID();const {error}=await client.from('production_statistical_analyses').insert(data);if(error)throw error;}
      clearAnalysis();await loadItems();status('success','Analysis saved. Any previous approval was reset after editing.');
    }catch(err){status('error','Analysis not saved: '+(err.message||'Check migration 013.'));}
    finally{busy=false;$('tsAnalysisSave').disabled=false;$('tsAnalysisSave').textContent='Save analysis';}
  }
  function editTable(id){
    const t=tables.find(x=>x.id===id);if(!t)return;const f=$('tsTableForm');clearTable();
    f.elements.table_id.value=t.id;f.elements.title.value=t.title;f.elements.purpose.value=t.purpose||'';
    f.elements.pasted_table.value=[(t.columns_data||[]).map(c=>c.label).join('\t'),...(t.rows_data||[]).map(r=>r.join('\t'))].join('\n');
    f.elements.footnotes.value=t.footnotes||'';f.elements.source_note.value=t.source_note||'';
    $('tsTableFormTitle').textContent='Edit Table '+t.table_no;$('tsTableSave').textContent='Save changes';
    $('tsTablesPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }
  function editAnalysis(id){
    const a=analyses.find(x=>x.id===id);if(!a)return;const f=$('tsAnalysisForm');clearAnalysis();
    f.elements.analysis_id.value=a.id;
    for(const k of ['title','objective','test_name','data_source_notes','method_notes','test_statistic','degrees_freedom','p_value','ci_lower','ci_upper','effect_size','result_summary','interpretation','assumptions','limitations'])f.elements[k].value=a[k]??'';
    f.elements.variables.value=(a.variables||[]).map(x=>x.name||'').join('\n');
    $('tsAnalysisFormTitle').textContent='Edit Analysis '+a.analysis_no;$('tsAnalysisSave').textContent='Save changes';
    $('tsStatsPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function review(type,id,next){
    const notes=next==='pending_review'?'':prompt(next==='approved'?'Review notes: confirm dataset suitability, test selection, assumptions, calculations, interpretation and limitations (minimum 10 characters).':'Explain the required changes or rejection (minimum 10 characters).','');
    if(notes===null)return;
    if(next==='approved'&&(!notes||notes.trim().length<10)){status('error','Approval notes must contain at least 10 characters.');return;}
    if(next!=='pending_review'&&(!notes||notes.trim().length<10)){status('error','Review notes must contain at least 10 characters.');return;}
    if(!confirm(next==='pending_review'?'Submit this item for human review?':next==='approved'?'Approve this item for final thesis use?':'Record this review decision?'))return;
    const fn=type==='table'?'prod_research_table_set_status':'prod_stat_analysis_set_status';
    const {error}=await client.rpc(fn,{p_id:id,p_status:next,p_notes:notes||null,p_attest:next==='approved'});
    if(error){status('error',error.message||'Review action failed.');return;}
    await loadItems();status('success','Review status updated: '+(labels[next]||next)+'.');
  }
  function calculateDescriptive(){
    const raw=$('tsRawValues').value.trim(),vals=raw.split(/[\s,;]+/).filter(Boolean).map(Number);
    if(!vals.length||vals.some(x=>!Number.isFinite(x)))return status('error','Enter only numeric values separated by commas, spaces or new lines.');
    if(vals.length>10000)return status('error','The browser-only helper accepts up to 10,000 values at a time.');
    const sorted=[...vals].sort((a,b)=>a-b),n=vals.length,mean=vals.reduce((a,b)=>a+b,0)/n;
    const median=n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2;
    const sd=n>1?Math.sqrt(vals.reduce((a,b)=>a+(b-mean)**2,0)/(n-1)):null;
    const fmt=x=>Number(x.toFixed(4)).toString();
    const summary='n = '+n+'; mean = '+fmt(mean)+(sd===null?'':'; SD = '+fmt(sd))+'; median = '+fmt(median)+'; range = '+fmt(sorted[0])+'–'+fmt(sorted[n-1])+'.';
    $('tsDescriptiveSummary').textContent=summary;
    const f=$('tsAnalysisForm');if(f.elements.test_name.value==='descriptive'){
      f.elements.result_summary.value=summary;
      if(!f.elements.method_notes.value.trim())f.elements.method_notes.value='Descriptive statistics calculated in the browser from the pasted numeric values. Sample standard deviation (n−1 denominator).';
    }
    status('success','Descriptive summary calculated locally. The pasted raw values were not uploaded or saved.');
  }
  document.addEventListener('submit',e=>{if(e.target?.id==='tsTableForm')saveTable(e);if(e.target?.id==='tsAnalysisForm')saveAnalysis(e);});
  document.addEventListener('change',e=>{if(e.target?.id==='tsProject'){activeProject=e.target.value;clearTable();clearAnalysis();loadItems().catch(err=>status('error',err.message));}});
  document.addEventListener('click',e=>{
    const tab=e.target.closest('[data-ts-tab]');if(tab){switchTab(tab.dataset.tsTab);return;}
    const edit=e.target.closest('[data-ts-edit]');if(edit){edit.dataset.tsEdit==='table'?editTable(edit.dataset.tsId):editAnalysis(edit.dataset.tsId);return;}
    const rev=e.target.closest('[data-ts-review]');if(rev){review(rev.dataset.tsReview,rev.dataset.tsId,rev.dataset.tsNext);return;}
    if(e.target.closest('#tsTableClear'))clearTable();
    if(e.target.closest('#tsAnalysisClear'))clearAnalysis();
    if(e.target.closest('#tsCalculate'))calculateDescriptive();
    if(e.target.closest('#tsRefresh'))loadItems().catch(err=>status('error',err.message));
  });
  window.initThesisTablesStatistics=load;
  window.resetThesisTablesStatistics=()=>{projects=[];tables=[];analyses=[];activeProject='';busy=false;clearTable();clearAnalysis();if($('tsProject'))$('tsProject').innerHTML='<option value="">Select a production project</option>';if($('tsTablesList'))$('tsTablesList').innerHTML='';if($('tsStatsList'))$('tsStatsList').innerHTML='';status(null,'');};
})();
