/* OcuEd Images & Illustrations — admin-only thesis figure workflow. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const BUCKET = 'orie-thesis-figures';
  const TYPES = {clinical_photo:'Clinical photograph',fundus:'Fundus image',oct:'OCT image',slit_lamp:'Slit-lamp image',visual_field:'Visual field',chart:'Chart / graph',diagram:'Diagram',illustration:'Illustration',other:'Other'};
  const ORIGINS = {original:'Original work / project data',adapted:'Adapted from another source',reproduced:'Reproduced with permission',ai_generated:'AI-generated'};
  let projects = [], stages = [], figures = [], projectId = '', busy = false, token = 0, signed = new Map();
  const status = (kind,msg) => { const el=$('figureNotice'); if(el){el.className='status-msg'+(kind?' is-'+kind:'');el.textContent=msg||'';} };
  const formStatus = (kind,msg) => { const el=$('figureFormStatus'); if(el){el.className='status-msg'+(kind?' is-'+kind:'');el.textContent=msg||'';} };
  const fmt = v => { if(!v)return '—'; const d=new Date(v); return Number.isNaN(d.getTime())?'—':d.toLocaleString('en-IN',{dateStyle:'medium'}); };
  const safeUrl = v => { try { const u=new URL(String(v||'')); return u.protocol==='https:'?u.href:''; } catch { return ''; } };
  function ready(){ return !!(window.__OcuEdFiguresReady && window.__OcuEdFiguresAdmin); }
  async function imageUrl(path){
    if(signed.has(path)) return signed.get(path);
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(path,300);
    if(error) throw error;
    signed.set(path,data.signedUrl); return data.signedUrl;
  }
  function renderStageOptions(){\n    $('figureStage').innerHTML='<option value="">Not linked to a chapter stage</option>'+stages.filter(s=>s.project_id===projectId).map(s=>'<option value="'+esc(s.id)+'">'+esc((s.position+'. '+s.stage_key.replaceAll('_',' ')))+'</option>').join('');\n  }\n  function renderProjects(){
    const sel=$('figureProject');
    sel.innerHTML='<option value="">Select a thesis project</option>'+projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.title)+'</option>').join('');
    if(projectId && projects.some(p=>p.id===projectId)) sel.value=projectId; renderStageOptions();
  }
  async function loadProjects(){
    if(!ready()){status('error','Administrator access required.');return;}
    status('info','Loading thesis projects…');
    const {data,error}=await client.from('production_projects').select('id,title,created_at').order('created_at',{ascending:false});
    if(error) throw error;
    projects=data||[];\n    const stageResult=await client.from('production_stages').select('id,project_id,stage_key,position').order('position',{ascending:true});\n    if(stageResult.error) throw stageResult.error; stages=stageResult.data||[]; renderProjects();
    if(!projects.length){$('figureList').innerHTML='<div class="empty">Start a thesis project in Thesis Production first. Figures are stored inside that project.</div>';status(null);return;}
    if(projectId && projects.some(p=>p.id===projectId)) await loadFigures(); else {projectId=projects[0].id;renderProjects();await loadFigures();}
    status(null);
  }
  async function loadFigures(){
    const current=++token;
    if(!projectId){$('figureList').innerHTML='<div class="empty">Select a project to see its figures.</div>';return;}
    const {data,error}=await client.from('production_figures')
      .select('id,project_id,stage_id,title,figure_type,origin_type,asset_path,caption,alt_text,chapter_label,source_url,source_citation,license_details,ai_disclosure,patient_consent_confirmed,deidentified_confirmed,status,figure_number,approved_at,created_at')
      .eq('project_id',projectId).order('created_at',{ascending:false});
    if(error) throw error;
    if(current!==token)return;
    figures=data||[]; await renderFigures();
  }
  async function renderFigures(){
    const list=$('figureList');
    if(!figures.length){list.innerHTML='<div class="empty">No figures yet. Add the first image, chart or illustration below.</div>';return;}
    const cards=await Promise.all(figures.map(async f=>{
      let src=''; try{src=await imageUrl(f.asset_path);}catch(_){}
      const badge=f.status==='approved'?'Approved':f.status==='rejected'?'Rejected':'Draft';
      const block=f.status==='approved' ? 'Figure '+f.figure_number+'. '+f.caption+'\n[Insert approved figure: '+f.title+']\nAlt text: '+f.alt_text : '';
      return '<article class="item figure-item"><div class="figure-preview">'+(src?'<img src="'+esc(src)+'" alt="'+esc(f.alt_text)+'">':'<div class="empty">Preview unavailable — refresh to retry.</div>')+'</div><div class="item-head"><h3>'+esc(f.title)+'</h3><span class="st '+(f.status==='approved'?'st-approved':'')+'">'+esc(badge)+'</span></div><div class="meta">'+esc(TYPES[f.figure_type]||f.figure_type)+' · '+esc(ORIGINS[f.origin_type]||f.origin_type)+' · '+(f.figure_number?'Figure '+f.figure_number:'Not numbered')+'</div><p class="pre">'+esc(f.caption)+'</p><div class="meta">'+esc(f.chapter_label||'No chapter selected')+' · Added '+esc(fmt(f.created_at))+'</div>'+(f.source_url?'<p class="meta">Source: <a href="'+esc(safeUrl(f.source_url))+'" target="_blank" rel="noopener noreferrer">Open source</a></p>':'')+(f.license_details?'<p class="meta">Rights: '+esc(f.license_details)+'</p>':'')+(f.figure_type==='clinical_photo'?'<p class="meta">Consent: confirmed · De-identification: confirmed</p>':'')+'<div class="row-actions">'+(f.status==='draft'?'<button class="btn small" type="button" data-figure-approve="'+esc(f.id)+'">Approve &amp; number</button>':'')+(block?'<button class="btn small ghost" type="button" data-figure-copy="'+esc(f.id)+'">Copy thesis figure block</button>':'')+'</div></article>';
    }));
    list.innerHTML=cards.join('');
  }
  function resetForm(){ $('figureForm').reset(); $('figureId').value=''; $('figureConsent').checked=false; $('figureDeidentified').checked=false; $('figureAiDisclosure').value=''; $('figureSourceUrl').value=''; $('figureSourceCitation').value=''; $('figureLicense').value=''; $('figureFile').value=''; $('figureStage').value=''; $('figureStage').innerHTML='<option value="">Not linked to a chapter stage</option>'+[...document.querySelectorAll('#figureStage option[data-stage]')].map(o=>o.outerHTML).join(''); }
  function updateConditional(){
    const clinical=['clinical_photo','fundus','oct','slit_lamp','visual_field'].includes($('figureType').value);
    $('figureClinicalChecks').hidden=!clinical;
    const origin=$('figureOrigin').value;
    $('figureRightsField').hidden=origin==='original';
    $('figureAiField').hidden=origin!=='ai_generated';
    $('figureSourceField').hidden=origin==='original';\n    $('figureCitationField').hidden=origin==='original';
  }
  async function saveFigure(){
    if(busy)return; busy=true; const btn=$('figureSave');btn.disabled=true;
    try{
      if(!ready())throw new Error('Administrator access required.');
      const file=$('figureFile').files[0];
      if(!file)throw new Error('Choose an image file.');
      if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Use a JPG, PNG or WebP image.');
      if(file.size>15*1024*1024)throw new Error('Image must be 15 MB or smaller.');
      if(['clinical_photo','fundus','oct','slit_lamp','visual_field'].includes($('figureType').value) && (!$('figureConsent').checked || !$('figureDeidentified').checked))throw new Error('Clinical photos require both consent and de-identification confirmation.');
      const origin=$('figureOrigin').value;
      if(origin!=='original' && !$('figureLicense').value.trim())throw new Error('Enter the licence or written permission details.');\n      if(['adapted','reproduced'].includes(origin) && !$('figureSourceCitation').value.trim())throw new Error('Enter the original source citation.');
      if(origin==='ai_generated' && !$('figureAiDisclosure').value.trim())throw new Error('Disclose the AI tool and its role.');
      const id=crypto.randomUUID(), ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp', path=projectId+'/'+id+'.'+ext;
      formStatus('info','Uploading privately…');
      const up=await client.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});
      if(up.error)throw up.error;
      const payload={project_id:projectId,stage_id:$('figureStage').value||null,title:$('figureTitle').value.trim(),figure_type:$('figureType').value,origin_type:origin,asset_path:path,caption:$('figureCaption').value.trim(),alt_text:$('figureAlt').value.trim(),chapter_label:$('figureChapter').value.trim(),source_url:$('figureSourceUrl').value.trim()||null,source_citation:$('figureSourceCitation').value.trim()||null,license_details:$('figureLicense').value.trim(),ai_disclosure:$('figureAiDisclosure').value.trim()||null,patient_consent_confirmed:$('figureConsent').checked,deidentified_confirmed:$('figureDeidentified').checked};
      const {error}=await client.from('production_figures').insert(payload);
      if(error){await client.storage.from(BUCKET).remove([path]);throw error;}
      signed.delete(path);resetForm();updateConditional();formStatus('success','Figure saved as a draft. Review its source, rights and clinical-image safeguards before approval.');
      await loadFigures();
    }catch(e){formStatus('error',e.message||'Unable to save figure.');}
    finally{busy=false;btn.disabled=false;}
  }
  async function approve(id){
    if(busy)return;busy=true;
    try{
      const {data,error}=await client.rpc('prod_figure_approve',{p_figure_id:id});
      if(error)throw error;
      formStatus('success','Approved and numbered as Figure '+data+'.');
      await loadFigures();
    }catch(e){formStatus('error',e.message||'Unable to approve figure.');}
    finally{busy=false;}
  }
  async function copyBlock(id){
    const f=figures.find(x=>x.id===id); if(!f||f.status!=='approved')return;
    const text='[Insert approved figure: '+f.title+']\nFigure '+f.figure_number+'. '+f.caption+'\nAlt text: '+f.alt_text;
    try{await navigator.clipboard.writeText(text);formStatus('success','Figure block copied. Paste it into the relevant thesis stage.');}
    catch(_){formStatus('error','Clipboard access is unavailable in this browser.');}
  }
  function init(){
    if(!ready()){status('error','Administrator access required.');return;}
    $('figureRefresh').addEventListener('click',()=>loadProjects().catch(e=>status('error',e.message)));
    $('figureProject').addEventListener('change',e=>{projectId=e.target.value;renderStageOptions();loadFigures().catch(err=>status('error',err.message));});
    $('figureForm').addEventListener('submit',e=>{e.preventDefault();saveFigure();});
    $('figureType').addEventListener('change',updateConditional);
    $('figureOrigin').addEventListener('change',updateConditional);
    $('figureList').addEventListener('click',e=>{
      const approveBtn=e.target.closest('[data-figure-approve]');if(approveBtn){approve(approveBtn.dataset.figureApprove);return;}
      const copyBtn=e.target.closest('[data-figure-copy]');if(copyBtn)copyBlock(copyBtn.dataset.figureCopy);
    });
    updateConditional();loadProjects().catch(e=>status('error',e.message||'Unable to load figures.'));
  }
  window.initThesisFigures=init;
  window.resetThesisFigures=()=>{token++;projects=[];stages=[];figures=[];projectId='';signed.clear();if($('figureList'))$('figureList').innerHTML='';if($('figureForm'))$('figureForm').reset();status(null);formStatus(null);};
})();
