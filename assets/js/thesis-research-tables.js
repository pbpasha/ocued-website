/* OcuEd Thesis Tables — admin-only table builder for aggregate thesis results. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const status=(kind,msg)=>{const e=$('tsTableStatus');if(e){e.className='status-msg'+(kind?' is-'+kind:'');e.textContent=msg||'';}};
  const labels={draft:'Draft',pending_review:'Pending review',approved:'Approved',changes_requested:'Changes requested',rejected:'Rejected'};
  let tables=[],busy=false;
  function parsePaste(text){
    const lines=String(text||'').replace(/\r/g,'').split('\n').filter(x=>x.trim()!=='');
    if(lines.length<2)throw new Error('Paste a heading row and at least one data row from Excel.');
    const headers=lines[0].split('\t').map(x=>x.trim());
    if(headers.length<2||headers.length>30||headers.some(x=>!x))throw new Error('Use 2–30 non-empty column headings.');
    if(lines.length>1001)throw new Error('A table can contain at most 1,000 data rows.');
    const lower=headers.map(x=>x.toLowerCase());if(new Set(lower).size!==lower.length)throw new Error('Column headings must be unique.');
    const rows=lines.slice(1).map((line,i)=>{const cells=line.split('\t');if(cells.length!==headers.length)throw new Error('Row '+(i+2)+' has '+cells.length+' cells; expected '+headers.length+'.');return cells.map(x=>x.trim());});
    return {columns_data:headers.map((label,i)=>({key:'c'+(i+1),label})),rows_data:rows};
  }
  function clear(){
    const f=$('tsTableForm');if(!f)return;f.reset();f.elements.table_id.value='';
    $('tsTableFormTitle').textContent='Create a thesis table';$('tsTableSave').textContent='Save table';
  }
  async function load(){
    if(!window.__OcuEdTablesReady||!window.__OcuEdTablesAdmin){status('error','Administrator access required.');return;}
    const projectId=$('statsProject')?.value;
    if(!projectId){$('tsTablesList').innerHTML='<div class="empty">Select a production project above.</div>';return;}
    status('info','Loading thesis tables…');
    try{
      const {data,error}=await client.from('production_research_tables').select('*').eq('project_id',projectId).order('table_no');
      if(error)throw error;tables=data||[];render();
      status('success',tables.length+' thesis table(s) loaded. Tables require human approval before final thesis use.');
    }catch(e){console.error(e);status('error','Could not load thesis tables: '+(e.message||'Check migration 014.'));}
  }
  function render(){
    const root=$('tsTablesList');if(!root)return;
    if(!tables.length){root.innerHTML='<div class="empty">No thesis tables created for this project yet.</div>';return;}
    root.innerHTML=tables.map(t=>{
      const cols=t.columns_data||[],rows=t.rows_data||[];
      const table='<div class="ts-table-wrap"><table class="stats-table"><thead><tr>'+cols.map(c=>'<th>'+esc(c.label)+'</th>').join('')+'</tr></thead><tbody>'+
        rows.slice(0,15).map(r=>'<tr>'+cols.map((c,i)=>'<td>'+esc(r[i]??'')+'</td>').join('')+'</tr>').join('')+
        '</tbody></table></div>'+(rows.length>15?'<p class="hint">Previewing 15 of '+rows.length+' rows.</p>':'');
      const actions=t.status==='pending_review'
        ?'<button class="btn small" type="button" data-ts-table-review="approved" data-ts-table-id="'+esc(t.id)+'">Approve</button><button class="btn small ghost" type="button" data-ts-table-review="changes_requested" data-ts-table-id="'+esc(t.id)+'">Request changes</button>'
        :(['draft','changes_requested','rejected'].includes(t.status)?'<button class="btn small ghost" type="button" data-ts-table-review="pending_review" data-ts-table-id="'+esc(t.id)+'">Submit for review</button>':'');
      return '<article class="panel ts-card"><div class="ts-card-head"><div><span class="muted">Table '+esc(t.table_no)+'</span><h3>'+esc(t.title)+'</h3><span class="ts-status '+(t.status==='approved'?'approved':t.status==='pending_review'?'review':'')+'">'+esc(labels[t.status]||t.status)+'</span></div><div class="row-actions"><button class="btn small ghost" type="button" data-ts-table-edit="'+esc(t.id)+'">Edit</button>'+actions+'</div></div>'+
        (t.purpose?'<p><strong>Purpose:</strong> '+esc(t.purpose)+'</p>':'')+table+
        (t.footnotes?'<p><strong>Footnotes:</strong> '+esc(t.footnotes)+'</p>':'')+(t.source_note?'<p class="muted"><strong>Source:</strong> '+esc(t.source_note)+'</p>':'')+
        (t.review_notes?'<p class="notice">Review note: '+esc(t.review_notes)+'</p>':'')+'</article>';
    }).join('');
  }
  async function save(e){
    e.preventDefault();if(busy)return;
    if(!window.__OcuEdTablesAdmin)return status('error','Administrator access required.');
    const projectId=$('statsProject').value;if(!projectId)return status('error','Select a production project.');
    const f=e.currentTarget,id=f.elements.table_id.value;
    try{
      const parsed=parsePaste(f.elements.pasted_table.value),payload={project_id:projectId,title:f.elements.title.value.trim(),
        purpose:f.elements.purpose.value.trim(),...parsed,footnotes:f.elements.footnotes.value.trim(),source_note:f.elements.source_note.value.trim(),aggregate_attested:f.elements.aggregate_attest.checked};
      if(payload.title.length<3)throw new Error('Enter a descriptive table title.');
      busy=true;$('tsTableSave').disabled=true;$('tsTableSave').textContent='Saving…';
      if(id){delete payload.project_id;const {error}=await client.from('production_research_tables').update(payload).eq('id',id);if(error)throw error;}
      else{if(!crypto?.randomUUID)throw new Error('Secure table IDs are unavailable in this browser.');payload.id=crypto.randomUUID();const {error}=await client.from('production_research_tables').insert(payload);if(error)throw error;}
      clear();await load();status('success','Table saved. Editing a reviewed table resets its approval.');
    }catch(e){status('error','Table not saved: '+(e.message||'Check migration 014.'));}
    finally{busy=false;$('tsTableSave').disabled=false;$('tsTableSave').textContent='Save table';}
  }
  function edit(id){
    const t=tables.find(x=>x.id===id);if(!t)return;const f=$('tsTableForm');clear();
    f.elements.table_id.value=t.id;f.elements.title.value=t.title;f.elements.purpose.value=t.purpose||'';
    f.elements.pasted_table.value=[(t.columns_data||[]).map(c=>c.label).join('\t'),...(t.rows_data||[]).map(r=>r.join('\t'))].join('\n');
    f.elements.footnotes.value=t.footnotes||'';f.elements.source_note.value=t.source_note||'';f.elements.aggregate_attest.checked=!!t.aggregate_attested;
    $('tsTableFormTitle').textContent='Edit Table '+t.table_no;$('tsTableSave').textContent='Save changes';
    $('researchTablesPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function review(id,next){
    let notes='';
    if(next==='approved'){
      notes=prompt('Review notes: verify values, totals, units, denominators, source and consistency with approved analysis (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return status('error','Approval notes must contain at least 10 characters.');
      if(!confirm('Approve this table for final thesis use?'))return;
    }else if(next==='changes_requested'||next==='rejected'){
      notes=prompt('Explain the required correction or rejection (minimum 10 characters).','');
      if(notes===null)return;if(notes.trim().length<10)return status('error','Review notes must contain at least 10 characters.');
    }else if(!confirm('Submit this table for human review?'))return;
    const {error}=await client.rpc('prod_research_table_set_status',{p_id:id,p_status:next,p_notes:notes||null,p_attest:next==='approved'});
    if(error){status('error',error.message||'Review action failed.');return;}
    await load();status('success','Table status updated: '+(labels[next]||next)+'.');
  }
  document.addEventListener('submit',e=>{if(e.target?.id==='tsTableForm')save(e);});
  document.addEventListener('change',e=>{if(e.target?.id==='statsProject')load();});
  document.addEventListener('click',e=>{
    const section=e.target.closest('[data-ts-section]');if(section){const tab=section.dataset.tsSection;document.querySelectorAll('[data-ts-section]').forEach(b=>{b.classList.toggle('active',b===section);b.setAttribute('aria-selected',b===section?'true':'false');});$('statsEnginePanel').hidden=tab!=='engine';$('researchTablesPanel').hidden=tab!=='tables';return;}
    const editBtn=e.target.closest('[data-ts-table-edit]');if(editBtn){edit(editBtn.dataset.tsTableEdit);return;}
    const reviewBtn=e.target.closest('[data-ts-table-review]');if(reviewBtn)review(reviewBtn.dataset.tsTableId,reviewBtn.dataset.tsTableReview);
    if(e.target.closest('#tsTableClear'))clear();
    if(e.target.closest('#tsTableRefresh')||e.target.closest('#statsRefresh'))load();
  });
  window.initThesisResearchTables=load;
  window.resetThesisResearchTables=()=>{tables=[];busy=false;clear();if($('tsTablesList'))$('tsTablesList').innerHTML='';if($('tsTableStatus'))status(null,'');};
})();
