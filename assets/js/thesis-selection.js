/* OcuEd Thesis Selection workspace — administrator-only.
   Recommendations are authored and approved by a human administrator. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const emptyPico = () => ({population:'',intervention:'',comparison:'',outcome:''});
  const emptyTitles = () => [];
  const emptyFeasibility = () => ({clinical:'',sample_access:'',time:'',resources:'',ethics:''});
  let requests = [], cases = [], activeRequest = '';
  const status = (kind, message) => {
    const el=$('selectionStatus'); if(!el)return;
    el.className='status-msg is-'+kind; el.textContent=message;
  };
  const requestLabel = r => {
    const profile=(window.__selectionProfiles||{})[r.student_id]||{};
    return (profile.full_name||'Student')+' — '+(r.thesis_topic||r.requirements||'Untitled thesis request');
  };
  function renderQueue(){
    const q=$('selectionQueue'); if(!q)return;
    if(!requests.length){q.innerHTML='<div class="empty">No thesis requests are available yet.</div>';return;}
    q.innerHTML=requests.map(r=>{
      const c=cases.find(x=>x.request_id===r.id);
      const active=r.id===activeRequest;
      return '<button type="button" class="selection-queue-item '+(active?'active':'')+'" data-selection-open="'+esc(r.id)+'"><span><strong>'+esc(requestLabel(r))+'</strong><small>'+esc(r.status||'submitted')+' · '+(c?esc(c.decision.replace('_',' ')):'Not assessed')+'</small></span><span aria-hidden="true">›</span></button>';
    }).join('');
  }
  function setForm(c){
    const form=$('selectionForm'); if(!form)return;
    form.reset();
    const r=requests.find(x=>x.id===activeRequest);
    $('selectionRequestTitle').textContent=r?requestLabel(r):'Select a thesis request';
    $('selectionRequestMeta').textContent=r?'Request received '+(r.created_at?new Date(r.created_at).toLocaleDateString('en-IN'):''):'';
    const v=c||{};
    // Topic and requirements of the open request (no student name) for the optional AI help (assets/js/orie-assist.js).
    window.__OcuSelectionActive=r?{topic:r.thesis_topic||'',requirements:r.requirements||''}:null;
    form.elements.research_question.value=v.research_question||'';
    form.elements.proposed_titles.value=Array.isArray(v.proposed_titles)?v.proposed_titles.join('\n'):'';
    form.elements.literature_gap.value=v.literature_gap||'';
    form.elements.novelty_assessment.value=v.novelty_assessment||'';
    form.elements.inclusion_criteria.value=v.inclusion_criteria||'';
    form.elements.exclusion_criteria.value=v.exclusion_criteria||'';
    form.elements.statistical_analysis_plan.value=v.statistical_analysis_plan||'';
    const pico={...emptyPico(),...(v.pico||{})};
    Object.keys(pico).forEach(k=>{if(form.elements['pico_'+k])form.elements['pico_'+k].value=pico[k]||'';});
    const feas={...emptyFeasibility(),...(v.feasibility||{})};
    Object.keys(feas).forEach(k=>{if(form.elements['feas_'+k])form.elements['feas_'+k].value=feas[k]||'';});
    form.elements.objectives.value=Array.isArray(v.objectives)?v.objectives.join('\n'):'';
    form.elements.suggested_design.value=v.suggested_design||'';
    form.elements.study_population.value=v.study_population||'';
    form.elements.sample_size_notes.value=v.sample_size_notes||'';
    form.elements.recommendation.value=v.recommendation||'';
    form.elements.decision.value=v.decision||'draft';
    const publishButton=$('selectionPublish'); if(publishButton)publishButton.disabled=!c;
    $('selectionEditor').hidden=false;
    $('selectionEditorEmpty').hidden=true;
  }
  async function load(){
    if(!window.__OcuEdSelectionReady)return;
    if(!window.__OcuEdSelectionAdmin){status('error','Administrator access required.');return;}
    status('info','Loading thesis requests…');
    try{
      const [rq,cs,pr]=await Promise.all([
        client.from('thesis_requests').select('id,student_id,thesis_topic,requirements,status,created_at').order('created_at',{ascending:false}),
        client.from('thesis_selection_cases').select('*').order('updated_at',{ascending:false}),
        client.from('profiles').select('id,full_name')
      ]);
      if(rq.error)throw rq.error;if(cs.error)throw cs.error;if(pr.error)throw pr.error;
      requests=rq.data||[];cases=cs.data||[];
      window.__selectionProfiles=Object.fromEntries((pr.data||[]).map(p=>[p.id,p]));
      if(!activeRequest||!requests.some(r=>r.id===activeRequest))activeRequest=requests[0]?.id||'';
      renderQueue();
      const current=cases.find(c=>c.request_id===activeRequest);
      if(activeRequest)setForm(current);else { $('selectionEditor').hidden=true; $('selectionEditorEmpty').hidden=false; }
      status('success',requests.length+' request(s) loaded. Selection records are visible only to administrators.');
    }catch(e){console.error('Thesis selection load:',e);status('error','Could not load thesis selection records: '+(e.message||'Please check database setup.'));}
  }
  async function publishOutcome(){
    if(!window.__OcuEdSelectionReady||!window.__OcuEdSelectionAdmin){status('error','Administrator access required.');return;}
    if(!activeRequest){status('error','Select a thesis request first.');return;}
    const saved=cases.find(c=>c.request_id===activeRequest);
    if(!saved){status('error','Save the assessment before publishing a recommendation.');return;}
    const request=requests.find(r=>r.id===activeRequest);
    const labels={draft:'Assessment update',needs_revision:'Revision requested',recommended:'Recommended for supervisor review',deferred:'Deferred'};
    const decision=labels[saved.decision]||'Assessment update';
    const parts=[
      'Proposed title(s): '+((saved.proposed_titles||[]).join('; ')||'To be finalised'),
      'Research question: '+(saved.research_question||'Not specified'),
      'Literature gap and novelty: '+[saved.literature_gap,saved.novelty_assessment].filter(Boolean).join(' / '),
      'Proposed eligibility criteria: '+['Inclusion: '+(saved.inclusion_criteria||'To be defined'),'Exclusion: '+(saved.exclusion_criteria||'To be defined')].join('; '),
      'Statistical analysis planning: '+(saved.statistical_analysis_plan||'To be finalised with a statistician'),
      'Suggested study design: '+(saved.suggested_design||'To be discussed'),
      'Recommendation and next steps: '+(saved.recommendation||'Please contact OcuEd for the next steps.'),
      'This is an academic recommendation for discussion with your guide/supervisor. Final approval, feasibility, sample-size planning and ethics clearance remain subject to the appropriate institutional review.'
    ];
    if(!confirm('Publish this recommendation to the student now? Internal feasibility notes will remain private.'))return;
    const button=$('selectionPublish'); if(button){button.disabled=true;button.textContent='Publishing…';}
    try{
      const {error}=await client.from('thesis_updates').insert({
        request_id:activeRequest,stage:'intake',progress:0,
        title:'Thesis topic selection: '+decision,
        body:parts.join('\n\n'),visible_to_student:true
      });
      if(error)throw error;
      status('success','Recommendation published to the student. It is now visible under Thesis Update.');
    }catch(e){console.error('Thesis selection publish:',e);status('error','Could not publish recommendation: '+(e.message||'Please try again.'));}
    finally{if(button){button.disabled=false;button.textContent='Publish recommendation to student';}}
  }
  async function save(e){
    e.preventDefault();
    if(!window.__OcuEdSelectionReady||!window.__OcuEdSelectionAdmin){status('error','Administrator access required.');return;}
    if(!activeRequest){status('error','Select a thesis request first.');return;}
    const f=e.target.closest('form'), b=f.querySelector('button[type=submit]');
    const pico={},feasibility={};
    ['population','intervention','comparison','outcome'].forEach(k=>pico[k]=f.elements['pico_'+k].value.trim());
    ['clinical','sample_access','time','resources','ethics'].forEach(k=>feasibility[k]=f.elements['feas_'+k].value.trim());
    const payload={
      request_id:activeRequest,
      research_question:f.elements.research_question.value.trim(),
      proposed_titles:f.elements.proposed_titles.value.split('\n').map(x=>x.trim()).filter(Boolean),
      literature_gap:f.elements.literature_gap.value.trim(),
      novelty_assessment:f.elements.novelty_assessment.value.trim(),
      inclusion_criteria:f.elements.inclusion_criteria.value.trim(),
      exclusion_criteria:f.elements.exclusion_criteria.value.trim(),
      statistical_analysis_plan:f.elements.statistical_analysis_plan.value.trim(),
      pico,
      objectives:f.elements.objectives.value.split('\n').map(x=>x.trim()).filter(Boolean),
      suggested_design:f.elements.suggested_design.value.trim(),
      study_population:f.elements.study_population.value.trim(),
      feasibility,
      sample_size_notes:f.elements.sample_size_notes.value.trim(),
      recommendation:f.elements.recommendation.value.trim(),
      decision:f.elements.decision.value
    };
    b.disabled=true;b.textContent='Saving…';
    try{
      const {error}=await client.from('thesis_selection_cases').upsert(payload,{onConflict:'request_id'});
      if(error)throw error;
      status('success','Thesis selection assessment saved.');
      await load();
    }catch(e){console.error(e);status('error','Save failed: '+(e.message||'Please check migration 011 and administrator access.'));}
    finally{b.disabled=false;b.textContent='Save assessment';}
  }
  document.addEventListener('click',e=>{
    const btn=e.target.closest('[data-selection-open]');
    if(!btn)return;
    activeRequest=btn.dataset.selectionOpen;
    renderQueue();setForm(cases.find(c=>c.request_id===activeRequest));
  });
  document.addEventListener('submit',e=>{if(e.target?.id==='selectionForm')save(e);});
  document.addEventListener('click',e=>{if(e.target.closest('#selectionRefresh'))load();});
  document.addEventListener('click',e=>{if(e.target.closest('#selectionPublish'))publishOutcome();});
  window.initThesisSelection=load;
  window.resetThesisSelection=()=>{requests=[];cases=[];activeRequest='';window.__selectionProfiles={};if($('selectionQueue'))$('selectionQueue').innerHTML='';if($('selectionEditor'))$('selectionEditor').hidden=true;if($('selectionEditorEmpty'))$('selectionEditorEmpty').hidden=false;};
  window.addEventListener('ocued:auth-ready',()=>{window.__OcuEdSelectionReady=true;});
})();
