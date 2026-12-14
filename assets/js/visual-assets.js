/* OcuEd Thesis Images & Illustrations — admin-only metadata and rights register.
   Image binaries are not uploaded here; use an HTTPS image URL and record provenance/rights. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const https = value => { try { const u=new URL(String(value||'')); return u.protocol==='https:'?u.href:''; } catch { return ''; } };
  const TYPES = {original_illustration:'Original illustration',clinical_image:'Clinical image',anatomical_diagram:'Anatomical diagram',flowchart:'Flowchart',graph:'Graph',table_figure:'Table / figure',external_reference:'External reference'};
  const RIGHTS = {created_by_ocued:'Created by OcuEd',public_domain:'Public domain',cc_by:'Creative Commons CC BY',cc_by_sa:'Creative Commons CC BY-SA',permission_obtained:'Permission obtained',educational_use_only:'Educational use only',unknown:'Not yet confirmed'};
  let assets=[],projects=[],activeId='';
  let filter='all',query='';
  const state=(kind,msg)=>{const el=$('visualAssetStatus');if(el){el.className='status-msg'+(kind?' is-'+kind:'');el.textContent=msg||'';}};
  function resetForm(){const f=$('visualAssetForm');if(f)f.reset();activeId='';$('visualAssetId').value='';$('visualAssetFormTitle').textContent='Add an image or illustration';$('visualAssetSave').textContent='Save draft';$('visualAssetStatusField').value='draft';}
  function projectOptions(selected=''){return '<option value="">General library (not linked to a thesis)</option>'+projects.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===selected?'selected':'')+'>'+esc(p.title)+'</option>').join('');}
  async function load(){
    if(!window.__OcuEdVisualReady||!window.__OcuEdVisualAdmin){state('error','Administrator access required.');return;}
    state('info','Loading image and illustration register…');
    try{
      const [a,p]=await Promise.all([
        client.from('production_visual_assets').select('id,project_id,title,asset_type,asset_url,caption,alt_text,source_title,source_url,attribution,usage_rights,rights_evidence_url,status,placement_note,created_at,updated_at').order('updated_at',{ascending:false}).limit(500),
        client.from('production_projects').select('id,title,status').order('created_at',{ascending:false}).limit(300)
      ]);
      if(a.error||p.error)throw a.error||p.error;
      assets=a.data||[];projects=p.data||[];
      $('visualAssetProject').innerHTML=projectOptions($('visualAssetProject').value);
      render();
      state('success',assets.length+' asset record(s) loaded. Only approved records should be considered for final thesis placement.');
    }catch(e){console.error('Visual asset register:',e);state('error','Could not load the visual asset register: '+(e.message||'Check migration 012 and administrator access.'));}
  }
  function matches(a){
    const q=query.trim().toLowerCase();
    const hay=[a.title,a.caption,a.alt_text,a.source_title,a.attribution,a.placement_note,a.asset_type,a.usage_rights].join(' ').toLowerCase();
    return (!q||hay.includes(q))&&(filter==='all'||a.status===filter);
  }
  function render(){
    const root=$('visualAssetList');if(!root)return;
    const list=assets.filter(matches);
    $('visualAssetCount').textContent=list.length+' of '+assets.length+' asset(s)';
    if(!list.length){root.innerHTML='<div class="empty">'+(assets.length?'No assets match this search or filter.':'No assets added yet. Start by registering an original illustration or a properly licensed source image.')+'</div>';return;}
    root.innerHTML=list.map(a=>{
      const url=https(a.asset_url),project=projects.find(p=>p.id===a.project_id);
      const preview=url?'<img class="visual-asset-thumb" src="'+esc(url)+'" alt="'+esc(a.alt_text||'Preview of '+a.title)+'" loading="lazy" referrerpolicy="no-referrer">':'<div class="visual-asset-thumb visual-asset-missing">Preview unavailable</div>';
      return '<article class="panel visual-asset-card"><div class="visual-asset-row">'+preview+'<div class="visual-asset-meta"><div class="visual-asset-top"><h3>'+esc(a.title)+'</h3><span class="verified-outcome '+(a.status==='approved'?'ok':a.status==='archived'?'':'warn')+'">'+esc(a.status.replace('_',' '))+'</span></div><p class="muted">'+esc(TYPES[a.asset_type]||a.asset_type)+' · '+esc(RIGHTS[a.usage_rights]||a.usage_rights)+'</p><p>'+esc(a.caption||'No caption added yet.')+'</p><small>Alt text: '+esc(a.alt_text||'Missing')+'</small><small>Project: '+esc(project?.title||'General library')+'</small><small>Source: '+esc(a.source_title||'Not recorded')+'</small><small>Attribution: '+esc(a.attribution||'Not recorded')+'</small><div class="row-actions">'+(url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Open image</a>':'')+' <button type="button" class="btn ghost small" data-visual-edit="'+esc(a.id)+'">Edit</button></div></div></div></article>';
    }).join('');
  }
  function edit(id){
    const a=assets.find(x=>x.id===id);if(!a)return;
    activeId=id;$('visualAssetId').value=id;
    for(const k of ['project_id','title','asset_type','asset_url','caption','alt_text','source_title','source_url','attribution','usage_rights','rights_evidence_url','status','placement_note']){
      const el=$('visualAsset_'+k);if(el)el.value=a[k]??'';
    }
    $('visualAssetProject').value=a.project_id||'';
    $('visualAssetFormTitle').textContent='Edit: '+a.title;
    $('visualAssetSave').textContent='Save changes';
    $('visualAssetEditor').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function save(event){
    event.preventDefault();
    if(!window.__OcuEdVisualReady||!window.__OcuEdVisualAdmin){state('error','Administrator access required.');return;}
    const get=id=>$(id)?.value?.trim()||'';
    const assetUrl=https(get('visualAsset_asset_url'));
    const sourceUrl=https(get('visualAsset_source_url'));
    const rightsUrl=https(get('visualAsset_rights_evidence_url'));
    if(!assetUrl){state('error','Enter a valid HTTPS image URL.');return;}
    if(get('visualAsset_source_url')&&!sourceUrl){state('error','Source URL must use HTTPS.');return;}
    if(get('visualAsset_rights_evidence_url')&&!rightsUrl){state('error','Rights evidence URL must use HTTPS.');return;}
    const payload={
      project_id:get('visualAssetProject')||null,
      title:get('visualAsset_title'),asset_type:get('visualAsset_asset_type'),asset_url:assetUrl,
      caption:get('visualAsset_caption'),alt_text:get('visualAsset_alt_text'),
      source_title:get('visualAsset_source_title'),source_url:sourceUrl||null,
      attribution:get('visualAsset_attribution'),usage_rights:get('visualAsset_usage_rights'),
      rights_evidence_url:rightsUrl||null,status:get('visualAsset_status'),placement_note:get('visualAsset_placement_note')
    };
    if(!payload.title||!payload.caption||!payload.alt_text){state('error','Add a title, caption and descriptive alt text.');return;}
    if(payload.status==='approved'&&payload.usage_rights==='unknown'){state('error','Confirm usage rights before approval.');return;}
    $('visualAssetSave').disabled=true;state('info','Saving asset record…');
    try{
      const result=activeId?await client.from('production_visual_assets').update(payload).eq('id',activeId).select('id').single()
        :await client.from('production_visual_assets').insert(payload).select('id').single();
      if(result.error)throw result.error;
      resetForm();await load();state('success','Asset record saved.');
    }catch(e){console.error(e);state('error',e.message||'Could not save asset. Check the rights fields and database migration.');}
    finally{$('visualAssetSave').disabled=false;}
  }
  document.addEventListener('submit',e=>{if(e.target?.id==='visualAssetForm')save(e);});
  document.addEventListener('click',e=>{
    const editButton=e.target.closest('[data-visual-edit]');
    if(editButton){edit(editButton.dataset.visualEdit);return;}
    if(e.target.closest('#visualAssetRefresh'))load();
    if(e.target.closest('#visualAssetNew')){resetForm();$('visualAssetEditor').scrollIntoView({behavior:'smooth',block:'start'});}
    if(e.target.closest('#visualAssetCancel'))resetForm();
  });
  document.addEventListener('input',e=>{if(e.target?.id==='visualAssetSearch'){query=e.target.value;render();}});
  document.addEventListener('change',e=>{if(e.target?.id==='visualAssetFilter'){filter=e.target.value;render();}});
  window.initVisualAssets=load;
  window.resetVisualAssets=()=>{assets=[];projects=[];query='';filter='all';resetForm();if($('visualAssetList'))$('visualAssetList').innerHTML='';if($('visualAssetCount'))$('visualAssetCount').textContent='';if($('visualAssetSearch'))$('visualAssetSearch').value='';if($('visualAssetFilter'))$('visualAssetFilter').value='all';};
})();
