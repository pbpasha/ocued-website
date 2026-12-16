/* OcuEd Thesis Production — Images & Illustrations.
   Admin-only asset intake, private file versions, rights metadata and human approval. */
(() => {
  'use strict';
  const BUCKET='ocued-thesis-figures', MAX=20*1024*1024;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeHttps=v=>{try{const u=new URL(String(v||''));return u.protocol==='https:'?u.href:'';}catch{return '';}};
  const link=(url,label)=>{const u=safeHttps(url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':'';};
  let projects=[],assets=[],activeProject='',editing=null,busy=false;
  const status=(kind,msg)=>{const e=$('illStatus');if(e){e.className='status-msg'+(kind?' is-'+kind:'');e.textContent=msg||'';}};
  const labels={draft:'Draft',pending_review:'Pending review',approved:'Approved',changes_requested:'Changes requested',rejected:'Rejected'};
  const kinds={clinical_image:'Clinical image',diagram:'Diagram',illustration:'Illustration',graph:'Graph',bar_chart:'Bar chart',pie_chart:'Pie chart',flowchart:'Flowchart',table_image:'Table image',other:'Other'};
  function resetForm(){
    const f=$('illForm');if(!f)return;
    f.reset();f.elements.asset_id.value='';f.elements.item_type.disabled=false;editing=null;
    $('illFormTitle').textContent='Add a figure or table';
    $('illSave').textContent='Save asset';
    $('illFileHint').textContent='PNG, JPEG or WebP · maximum 20 MB. Upload a de-identified, rights-cleared file only.';
  }
  async function load(){
    if(!window.__OcuEdIllustrationReady||!window.__OcuEdIllustrationAdmin){status('error','Administrator access required.');return;}
    status('info','Loading production projects…');
    try{
      await fetchAdminCore();
      const {data,error}=await client.from('production_projects').select('id,request_id,title,status').order('created_at',{ascending:false});
      if(error)throw error;
      const eligible=new Set((adminData.requests||[]).filter(r=>PROD_ELIGIBLE.includes(r.status)).map(r=>r.id));
      projects=(data||[]).filter(p=>eligible.has(p.request_id));
      const sel=$('illProject'),want=sel.value;
      sel.innerHTML='<option value="">Select a production project</option>'+projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.title||'Untitled project')+'</option>').join('');
      activeProject=projects.some(p=>p.id===want)?want:(projects[0]?.id||'');
      sel.value=activeProject;
      if(activeProject)await loadAssets();else{$('illList').innerHTML='<div class="empty">No active production projects yet. Accept a thesis request and create its project first.</div>';status('success','No active production projects found.');}
    }catch(e){console.error('Images & Illustrations load:',e);status('error','Could not load production projects: '+(e.message||'Check administrator access and migration 012.'));}
  }
  async function loadAssets(){
    if(!activeProject)return;
    status('info','Loading figure and table library…');
    const {data,error}=await client.from('production_illustrations').select('*').eq('project_id',activeProject).order('item_type').order('sequence_no');
    if(error)throw error;
    assets=data||[];
    const ids=assets.map(a=>a.id);
    const versions=ids.length?await client.from('production_illustration_versions').select('id,illustration_id,version_no,storage_path,mime_type,file_size,sha256,change_note,created_at').in('illustration_id',ids).order('version_no',{ascending:false}):{data:[],error:null};
    if(versions.error)throw versions.error;
    const latest=new Map();
    for(const v of versions.data||[])if(!latest.has(v.illustration_id))latest.set(v.illustration_id,v);
    for(const a of assets){
      const v=latest.get(a.id);
      if(v){const signed=await client.storage.from(BUCKET).createSignedUrl(v.storage_path,600);a._version=v;a._preview=signed.error?'':signed.data?.signedUrl||'';}
    }
    render();
    status('success',assets.length+' asset(s) loaded. Private files are visible only to OcuEd administrators.');
  }
  function render(){
    const root=$('illList');if(!root)return;
    if(!assets.length){root.innerHTML='<div class="empty">No figures or tables added to this project yet.</div>';return;}
    root.innerHTML=assets.map(a=>{
      const label=(a.item_type==='table'?'Table ':'Figure ')+a.sequence_no;
      const version=a._version;
      const review=a.status==='pending_review'
        ?'<button class="btn small" type="button" data-ill-review="approved" data-ill-id="'+esc(a.id)+'">Approve</button><button class="btn small ghost" type="button" data-ill-review="changes_requested" data-ill-id="'+esc(a.id)+'">Request changes</button>'
        :(['draft','changes_requested','rejected'].includes(a.status)?'<button class="btn small ghost" type="button" data-ill-review="pending_review" data-ill-id="'+esc(a.id)+'">Submit for review</button>':'');
      return '<article class="panel ill-card"><div class="ill-card-head"><div><span class="muted">'+esc(label)+' · '+esc(kinds[a.asset_kind]||a.asset_kind)+'</span><h3>'+esc(a.title)+'</h3><span class="ill-status '+(a.status==='approved'?'approved':a.status==='pending_review'?'review':'draft')+'">'+esc(labels[a.status]||a.status)+'</span></div><div class="ill-card-actions"><button class="btn small ghost" type="button" data-ill-edit="'+esc(a.id)+'">Edit / replace</button>'+review+'</div></div>'+
        (a._preview?'<img class="ill-preview" src="'+esc(a._preview)+'" alt="'+esc(a.alt_text||a.title)+'">':'<div class="ill-no-preview">No current file uploaded</div>')+
        '<p><strong>Caption:</strong> '+esc(a.caption||'Not added')+'</p>'+(a.legend?'<p><strong>Legend:</strong> '+esc(a.legend)+'</p>':'')+
        '<p class="muted"><strong>Rights:</strong> '+esc(a.rights_status.replaceAll('_',' '))+' · '+esc(a.source_type.replaceAll('_',' '))+' · Version '+esc(version?.version_no||0)+'</p>'+
        (a.source_url?'<p>'+link(a.source_url,'Source record')+'</p>':'')+(a.rights_evidence_url?'<p>'+link(a.rights_evidence_url,'Rights evidence')+'</p>':'')+
        (a.source_citation?'<p class="muted">'+esc(a.source_citation)+'</p>':'')+
        ((a.asset_kind==='clinical_image'||a.source_type==='patient_image')?'<p class="muted">De-identified: '+(a.deidentified?'Yes':'No')+' · Consent: '+esc(a.consent_status)+' · '+esc(a.consent_notes||'')+'</p>':'')+
        '<p class="muted"><strong>Rights notes:</strong> '+esc(a.rights_notes||'Not recorded')+'</p>' +
        (a.review_notes?'<p class="notice">Review note: '+esc(a.review_notes)+'</p>':'')+
        (version?.change_note?'<p class="muted">Latest version note: '+esc(version.change_note)+'</p>':'')+
        '</article>';
    }).join('');
  }
  function payload(f){
    const v=n=>String(f.elements[n]?.value||'').trim();
    return {project_id:activeProject,item_type:v('item_type'),asset_kind:v('asset_kind'),title:v('title'),caption:v('caption'),legend:v('legend'),
      // A caption is a safe fallback for accessibility text; admins can add a more specific description later.
      alt_text:v('alt_text')||v('caption'),
      source_type:v('source_type'),source_url:safeHttps(v('source_url'))||null,source_citation:v('source_citation')||null,
      rights_status:v('rights_status'),rights_notes:v('rights_notes')||'Rights review pending. Not approved for thesis use.',rights_evidence_url:safeHttps(v('rights_evidence_url'))||null,
      patient_identifiable:false,deidentified:f.elements.deidentified.checked,consent_status:v('consent_status'),consent_notes:v('consent_notes')||null};
  }
  async function uploadVersion(id,projectId,file,changeNote){
    if(!file)return;
    const types={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
    if(!types[file.type])throw new Error('Only PNG, JPEG and WebP files are accepted.');
    if(file.size<1||file.size>MAX)throw new Error('The file must be smaller than 20 MB.');
    if(!crypto?.randomUUID||!crypto?.subtle)throw new Error('This browser does not support secure file versioning.');
    const path=projectId+'/'+id+'/'+crypto.randomUUID()+'.'+types[file.type];
    const {error:upError}=await client.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false,cacheControl:'3600'});
    if(upError)throw upError;
    let hash=null;
    try{const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());hash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}catch{}
    const {error:verError}=await client.from('production_illustration_versions').insert({illustration_id:id,storage_path:path,mime_type:file.type,file_size:file.size,sha256:hash,change_note:changeNote||null});
    if(verError)throw verError;
  }
  async function save(e){
    e.preventDefault();if(busy)return;
    if(!window.__OcuEdIllustrationAdmin||!activeProject){status('error','Select a project and sign in as an administrator.');return;}
    const f=e.target.closest('form'),file=f.elements.file.files[0],id=f.elements.asset_id.value;
    const data=payload(f);
    if(!data.title||data.title.length<3) return status('error','Enter an asset title.');
    if(!data.caption||data.caption.length<5) return status('error','Add a caption before saving.');
    // Rights documentation can be completed during review; a draft can be saved first.
    if(data.asset_kind==='clinical_image'&&(!data.deidentified||!['documented','not_applicable'].includes(data.consent_status)||String(data.consent_notes||'').trim().length<10))
      return status('error','Clinical images must be de-identified and include consent documentation or a recorded not-applicable rationale.');
    if(data.source_type==='patient_image'&&data.consent_status!=='documented')
      return status('error','Patient clinical images require documented consent.');
    if(!id&&!file)return status('error','Choose an image file for the new asset.');
    busy=true;$('illSave').disabled=true;$('illSave').textContent='Saving…';
    try{
      let assetId=id;
      if(id){
        delete data.project_id; delete data.item_type;
        const {error}=await client.from('production_illustrations').update(data).eq('id',id);
        if(error)throw error;
      }else{
        const {data:created,error}=await client.from('production_illustrations').insert(data).select('id').single();
        if(error)throw error;assetId=created.id;
      }
      if(file)await uploadVersion(assetId,activeProject,file,f.elements.change_note.value.trim());
      resetForm();await loadAssets();
      status('success',file?'Asset saved and a new immutable file version uploaded. Any previous approval has been reset.':'Asset details saved. Any previous approval has been reset if reviewed metadata changed.');
    }catch(err){console.error('Illustration save:',err);status('error','Save failed: '+(err.message||'Check migration 012 and the private storage bucket.'));}
    finally{busy=false;$('illSave').disabled=false;$('illSave').textContent='Save asset';}
  }
  async function review(id,next){
    const a=assets.find(x=>x.id===id);if(!a)return;
    let notes='';
    if(next==='approved'){
      if(a.rights_status==='unknown'||String(a.rights_notes||'').startsWith('Rights review pending.'))
        return status('error','Complete source and usage-rights details in Advanced before approving this asset.');
      if((a.asset_kind==='clinical_image'||a.source_type==='patient_image')&&(!a.deidentified||!['documented','not_applicable'].includes(a.consent_status)||String(a.consent_notes||'').trim().length<10))
        return status('error','Complete patient de-identification and consent details before approving this clinical image.');
      notes=prompt('Review notes: confirm caption, clinical accuracy, source/licence, patient privacy and figure placement (minimum 10 characters).','');
      if(notes===null)return;
      if(notes.trim().length<10){status('error','Approval notes must contain at least 10 characters.');return;}
      if(!confirm('Approve this figure/table for the final thesis assembly?'))return;
    }else if(next==='changes_requested'||next==='rejected'){
      notes=prompt('Explain the required changes or rejection (minimum 10 characters).','');
      if(notes===null)return;
      if(notes.trim().length<10){status('error','Review notes must contain at least 10 characters.');return;}
    }else if(next==='pending_review'&&!confirm('Submit this item for human review?'))return;
    const {error}=await client.rpc('prod_illustration_set_status',{p_id:id,p_status:next,p_notes:notes||null,p_attest:next==='approved'});
    if(error){status('error',error.message||'Review action failed.');return;}
    await loadAssets();
    status('success','Illustration status updated: '+(labels[next]||next)+'.');
  }
  function edit(id){
    const a=assets.find(x=>x.id===id);if(!a)return;
    const f=$('illForm');f.reset();editing=a;f.elements.asset_id.value=a.id;f.elements.item_type.disabled=true;
    for(const k of ['item_type','asset_kind','title','caption','legend','alt_text','source_type','source_url','source_citation','rights_status','rights_notes','rights_evidence_url','consent_status','consent_notes'])
      if(f.elements[k])f.elements[k].value=a[k]||'';
    f.elements.deidentified.checked=!!a.deidentified;
    $('illFormTitle').textContent='Edit / replace '+(a.item_type==='table'?'Table ':'Figure ')+a.sequence_no;
    $('illSave').textContent='Save changes';
    $('illFileHint').textContent='Optional: upload a replacement PNG, JPEG or WebP. This creates a new immutable version and resets approval.';
    $('illForm').scrollIntoView({behavior:'smooth',block:'start'});
  }
  document.addEventListener('submit',e=>{if(e.target?.id==='illForm')save(e);});
  document.addEventListener('change',e=>{
    if(e.target?.id==='illProject'){activeProject=e.target.value;resetForm();loadAssets().catch(err=>status('error',err.message));}
  });
  document.addEventListener('click',e=>{
    const editBtn=e.target.closest('[data-ill-edit]');if(editBtn){edit(editBtn.dataset.illEdit);return;}
    const reviewBtn=e.target.closest('[data-ill-review]');if(reviewBtn)review(reviewBtn.dataset.illId,reviewBtn.dataset.illReview);
    if(e.target.closest('#illClear'))resetForm();
    if(e.target.closest('#illRefresh'))loadAssets().catch(err=>status('error',err.message));
  });
  window.initThesisIllustrations=load;
  window.resetThesisIllustrations=()=>{projects=[];assets=[];activeProject='';editing=null;busy=false;resetForm();if($('illProject'))$('illProject').innerHTML='<option value="">Select a production project</option>';if($('illList'))$('illList').innerHTML='';status(null,'');};
})();
