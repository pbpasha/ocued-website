/* OcuEd Verified Publications — read-only admin view of ORIE-RVP-001 decisions.
   A current_outcome of VERIFIED is not enough: eligibility is rechecked by the database RPC. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const https = value => { try { const u=new URL(String(value||'')); return u.protocol==='https:'?u.href:''; } catch { return ''; } };
  const link = (url,label) => { const u=https(url); return u ? '<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>' : ''; };
  let rows=[], filter='all', query='';
  const state = (kind,msg) => { const el=$('verifiedPubStatus'); if(el){el.className='status-msg'+(kind?' is-'+kind:'');el.textContent=msg||'';} };
  const fmt = value => { if(!value)return '—'; const d=new Date(value); return Number.isNaN(d.getTime())?'—':d.toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}); };
  const outcomeLabel = r => r.eligible ? 'Eligible now' : (r.reason || 'Eligibility could not be confirmed');
  async function load(){
    if(!window.__OcuEdVerifiedReady || !window.__OcuEdVerifiedAdmin){state('error','Administrator access required.');return;}
    state('info','Loading ORIE-verified publication records…');
    try{
      const {data:refs,error}=await client.from('orie_references')
        .select('id,original_citation,normalized_citation,current_outcome,publication_id,origin,ai_generated,created_at')
        .not('publication_id','is',null).eq('current_outcome','VERIFIED')
        .order('created_at',{ascending:false}).limit(500);
      if(error)throw error;
      const sourceRefs=refs||[];
      const checks=[];
      for(let i=0;i<sourceRefs.length;i+=10){
        const batch=sourceRefs.slice(i,i+10);
        const results=await Promise.all(batch.map(async r=>{
          const result=await client.rpc('orie_reference_status',{p_reference_id:r.id});
          if(result.error)return {...r,eligible:false,reason:'Status recheck unavailable: '+(result.error.message||'RPC error'),status_error:true};
          return {...r,...(result.data||{}),eligible:result.data?.eligible===true};
        }));
        checks.push(...results);
      }
      const pubIds=[...new Set(checks.map(r=>r.publication_id).filter(Boolean))];
      const [pubRes,linkRes,noticeRes]=pubIds.length?await Promise.all([
        client.from('orie_publications').select('id,doi,pmid,pmcid,title,first_author,journal,year,conflicts').in('id',pubIds),
        client.from('orie_publication_records').select('publication_id,source_record_id,matched_by').in('publication_id',pubIds),
        client.from('orie_integrity_notices').select('publication_id,notice_type,notice_url,notice_date,details,source,recorded_at').in('publication_id',pubIds).order('recorded_at',{ascending:false})
      ]):[{data:[],error:null},{data:[],error:null},{data:[],error:null}];
      if(pubRes.error||linkRes.error||noticeRes.error)throw pubRes.error||linkRes.error||noticeRes.error;
      const sourceIds=[...new Set((linkRes.data||[]).map(x=>x.source_record_id))];
      const srcRes=sourceIds.length?await client.from('orie_source_records').select('id,provider,provider_record_id,source_url,retrieved_at').in('id',sourceIds):{data:[],error:null};
      if(srcRes.error)throw srcRes.error;
      const pubs=new Map((pubRes.data||[]).map(p=>[p.id,p]));
      const sources=new Map((srcRes.data||[]).map(x=>[x.id,x]));
      const links=new Map();
      for(const x of linkRes.data||[]){if(!links.has(x.publication_id))links.set(x.publication_id,[]);links.get(x.publication_id).push({...x,source:sources.get(x.source_record_id)});}
      const notices=new Map();
      for(const x of noticeRes.data||[]){if(!notices.has(x.publication_id))notices.set(x.publication_id,[]);notices.get(x.publication_id).push(x);}
      const byPub=new Map();
      for(const r of checks){if(!r.publication_id)continue;if(!byPub.has(r.publication_id))byPub.set(r.publication_id,[]);byPub.get(r.publication_id).push(r);}
      rows=[...byPub.entries()].map(([id,publicationRefs])=>({id,publication:pubs.get(id)||{id},refs:publicationRefs,sources:links.get(id)||[],notices:notices.get(id)||[]}))
        .sort((a,b)=>Number(b.refs.some(r=>r.eligible))-Number(a.refs.some(r=>r.eligible)));
      render();
      const eligible=checks.filter(r=>r.eligible).length;
      state('success',rows.length+' publication record(s) found · '+eligible+' reference(s) currently eligible under ORIE-RVP-001. Eligibility is rechecked against the live decision, freshness and integrity rules.');
    }catch(e){console.error('Verified Publications:',e);state('error','Could not load verified publications: '+(e.message||'Check ORIE migrations and administrator access.'));}
  }
  function render(){
    const root=$('verifiedPubList');if(!root)return;
    const q=query.trim().toLowerCase();
    const shown=rows.filter(row=>{
      const p=row.publication;
      const hay=[p.title,p.first_author,p.journal,p.doi,p.pmid,p.year,...row.refs.map(r=>r.original_citation)].join(' ').toLowerCase();
      const matches=!q||hay.includes(q);
      const eligible=row.refs.some(r=>r.eligible);
      return matches&&(filter==='all'||(filter==='eligible'&&eligible)||(filter==='recheck'&&!eligible));
    });
    $('verifiedPubCount').textContent=shown.length+' publication record(s)';
    if(!shown.length){root.innerHTML='<div class="empty">'+(rows.length?'No records match this filter.':'No ORIE references with a VERIFIED decision were found yet. Complete the Reference Verification Queue first.')+'</div>';return;}
    root.innerHTML=shown.map(row=>{
      const p=row.publication, conflicts=p.conflicts&&Object.keys(p.conflicts).length;
      const refs=row.refs.map(r=>'<div class="verified-ref"><div><span class="verified-outcome '+(r.eligible?'ok':'warn')+'">'+esc(r.eligible?'Eligible now':'Not eligible now')+'</span> <span class="muted">'+esc(r.protocol_version||'')+'</span></div><p>'+esc(r.original_citation)+'</p><small>Decision: '+esc(fmt(r.decided_at))+(r.publisher_checked?' · Publisher record checked':' · Publisher check not confirmed')+'</small>'+(r.reason?'<p class="hint">'+esc(r.reason)+'</p>':'')+'</div>').join('');
      const src=row.sources.map(x=>x.source?'<li><strong>'+esc(x.source.provider)+'</strong> · '+esc(x.matched_by)+' · '+link(x.source.source_url,'Open source record')+' <span class="muted">('+esc(fmt(x.source.retrieved_at))+')</span></li>':'').join('');
      const notices=row.notices.map(n=>'<li><strong>'+esc(n.notice_type.replaceAll('_',' '))+'</strong> · '+esc(n.details)+' · '+link(n.notice_url,'Notice source')+'</li>').join('');
      const idLinks=[p.doi?link('https://doi.org/'+encodeURIComponent(p.doi),'DOI '+p.doi):'',p.pmid?link('https://pubmed.ncbi.nlm.nih.gov/'+encodeURIComponent(p.pmid)+'/','PMID '+p.pmid):'',p.pmcid?esc(p.pmcid):''].filter(Boolean).join(' · ');
      return '<article class="panel verified-pub-card"><div class="verified-pub-head"><div><h3>'+esc(p.title||'Title not agreed between sources')+'</h3><p class="muted">'+esc([p.first_author,p.journal,p.year].filter(Boolean).join(' · ')||'Author / journal details unavailable')+'</p><p class="verified-ids">'+idLinks+'</p></div><span class="verified-outcome '+(row.refs.some(r=>r.eligible)?'ok':'warn')+'">'+(row.refs.some(r=>r.eligible)?'Eligible now':'Needs recheck')+'</span></div>'+
        (conflicts?'<div class="notice">Sources disagree on one or more metadata fields. Review source conflicts in ORIE before citing.</div>':'')+
        '<h4>ORIE reference decisions</h4>'+refs+
        '<details><summary>Source provenance ('+row.sources.length+')</summary><ul>'+src+'</ul></details>'+
        (notices?'<div class="notice"><strong>Integrity notices</strong><ul>'+notices+'</ul></div>':'')+
        '</article>';
    }).join('');
  }
  document.addEventListener('input',e=>{if(e.target?.id==='verifiedPubSearch'){query=e.target.value;render();}});
  document.addEventListener('change',e=>{if(e.target?.id==='verifiedPubFilter'){filter=e.target.value;render();}});
  document.addEventListener('click',e=>{if(e.target.closest('#verifiedPubRefresh'))load();});
  window.initVerifiedPublications=load;
  window.resetVerifiedPublications=()=>{rows=[];query='';filter='all';if($('verifiedPubList'))$('verifiedPubList').innerHTML='';if($('verifiedPubCount'))$('verifiedPubCount').textContent='';if($('verifiedPubSearch'))$('verifiedPubSearch').value='';if($('verifiedPubFilter'))$('verifiedPubFilter').value='all';};
})();
