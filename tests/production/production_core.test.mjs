// Unit tests for the Thesis Production AI core and the thesis-ai-draft handler.
// Runs on Node >= 22.18 / 23.6 (built-in TypeScript type stripping): node tests/production/production_core.test.mjs
// These are UNIT tests with fakes. They do not call any AI provider and do not test database security
// (that is tests/rls/run_rls_tests.sh, against a real PostgreSQL).
import { STAGES, buildDraftPrompt, validateDraft, ProviderError, SYSTEM_PROMPT } from '../../supabase/functions/_shared/thesis_production.ts';
import { handleDraftRequest, publishableKey } from '../../supabase/functions/thesis-ai-draft/handler.ts';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail); }
}

// ---------- STAGES ----------
check('8 stages', STAGES.length === 8);
check('stage keys match migration 003', STAGES.map(s => s.key).join(',') ===
  'setup_protocol,question_objectives,literature_review,methodology,sample_size_statistics,results,discussion_conclusion,final_compilation');
check('positions 1..8', STAGES.every((s, i) => s.position === i + 1));

for (const st of STAGES) {
  const pr = buildDraftPrompt({ stageKey: st.key, projectTitle: 'T', verifiedReferences: [], approvedStages: [] });
  check(`stage ${st.position} (${st.key}) builds a prompt with its title and task`, pr.prompt.includes(`Stage ${st.position} of 8: ${st.title}`) && pr.prompt.includes(st.goal) && pr.system === SYSTEM_PROMPT);
}
check('results stage forbids inventing data', /never/i.test(STAGES.find(s => s.key === 'results').goal));

// ---------- prompt ----------
const ctx = {
  stageKey: 'literature_review', projectTitle: 'Outcomes of SICS in a rural camp',
  serviceType: 'full_thesis', requirements: 'University: XYZ. Format: Vancouver.',
  stageBrief: 'Focus on PCO rates', adminInstructions: 'Keep under 3000 words',
  approvedStages: [{ key: 'setup_protocol', title: 'setup protocol', content: 'Approved protocol text' }],
  verifiedReferences: [{ citation: 'Smith J. Cataract. Ophthalmology. 2020.', doi: '10.1016/j.ophtha.2020.01.001', pmid: '12345678', url: null }],
};
const p = buildDraftPrompt(ctx);
check('prompt uses system prompt', p.system === SYSTEM_PROMPT);
check('system prompt forbids invented references', /invent|fabricat/i.test(SYSTEM_PROMPT));
check('system prompt requires [citation needed]', SYSTEM_PROMPT.includes('[citation needed]'));
check('prompt names stage 3 of 8', p.prompt.includes('Stage 3 of 8'));
check('prompt includes verified reference DOI', p.prompt.includes('10.1016/j.ophtha.2020.01.001'));
check('prompt includes approved earlier stage', p.prompt.includes('Approved protocol text'));
check('prompt includes brief and instructions', p.prompt.includes('PCO rates') && p.prompt.includes('3000 words'));
const p0 = buildDraftPrompt({ ...ctx, verifiedReferences: [], approvedStages: [] });
check('no references -> instructs [citation needed]', p0.prompt.includes('None verified yet'));
check('unknown stage throws config ProviderError', (() => { try { buildDraftPrompt({ ...ctx, stageKey: 'nope' }); return false; } catch (e) { return e instanceof ProviderError && e.kind === 'config'; } })());
const huge = buildDraftPrompt({ ...ctx, approvedStages: Array.from({ length: 6 }, (_, i) => ({ key: 'k' + i, title: 't' + i, content: 'x'.repeat(50000) })) });
check('prompt is clipped (< 120k chars)', huge.prompt.length < 120000, String(huge.prompt.length));

// ---------- validation ----------
const v1 = validateDraft('Text [citation needed] and [data needed: VA] XX ??? <<fill>>\n## For the reviewer\n- none');
check('counts 5 placeholders', v1.placeholders === 5, JSON.stringify(v1));
check('validated is always false', v1.validated === false);
check('placeholders alone not checks_blocking (server blocks them)', v1.checks_blocking === false);
const v2 = validateDraft('See 10.1016/j.ophtha.2020.01.001 and 10.9999/fake.2021.5. PMID: 12345678, PMID 99999999.', ctx.verifiedReferences);
check('verified DOI accepted, unknown DOI flagged', v2.unlisted_dois.length === 1 && v2.unlisted_dois[0] === '10.9999/fake.2021.5', JSON.stringify(v2.unlisted_dois));
check('unknown PMID flagged', v2.unlisted_pmids.join() === '99999999');
check('unlisted DOI/PMID -> checks_blocking', v2.checks_blocking === true);
check('missing reviewer section noted', v2.checks.some(c => c.includes('For the reviewer')));
const v3 = validateDraft('Smith et al. (2020) found p < 0.05 in 45% (n = 120). ## For the reviewer');
check('author-year mention counted', v3.author_year_mentions >= 1);
check('statistical claims counted', v3.statistical_claims >= 3, String(v3.statistical_claims));
check('DOI case-insensitive match', validateDraft('10.1016/J.OPHTHA.2020.01.001.', ctx.verifiedReferences).unlisted_dois.length === 0);

// ---------- handler with fakes ----------
const STAGE_ID = '11111111-1111-4111-8111-111111111111';
const ORIE_OK = { data: [{ project_reference_id: 'pr1', citation: 'Ref A', doi: '10.1000/a', pmid: null, url: null, orie_reference_id: 'or1', decided_at: '2026-12-01T00:00:00Z' }], error: null };
function makeDb({ admin = true, stage = { id: STAGE_ID, stage_key: 'methodology', project_id: 'p1', inputs: { brief: 'brief text' }, status: 'drafting' }, insertError = null, orie = ORIE_OK } = {}) {
  const calls = { inserts: [], rpc: [], rpcArgs: [], tables: [] };
  const tables = {
    production_stages: [stage, { stage_key: 'setup_protocol', position: 1, approved_version_id: 'v1', status: 'approved', project_id: 'p1' }].filter(Boolean),
    production_projects: [{ id: 'p1', title: 'Project T', request_id: 'r1' }],
    thesis_requests: [{ id: 'r1', service_type: 'full_thesis', thesis_topic: 'T', requirements: 'req', full_name: 'Student Name', email: 'student@example.com', phone: '9999999999' }],
    production_versions: [{ id: 'v1', content: 'approved protocol' }],
    // Legacy note-only "verified" reference: must NEVER reach the AI (ORIE is the only source).
    production_references: [{ project_id: 'p1', citation: 'Legacy Ref L', doi: '10.1000/legacy', pmid: null, url: null, verification_status: 'verified' }],
  };
  const db = {
    calls,
    rpc: async (fn, args) => {
      calls.rpc.push(fn); calls.rpcArgs.push(args);
      if (fn === 'is_ocued_admin') return { data: admin, error: null };
      if (fn === 'orie_eligible_project_references') return typeof orie === 'function' ? orie(args) : orie;
      return { data: null, error: { message: 'nope' } };
    },
    from(table) {
      calls.tables.push(table);
      let rows = (tables[table] || []).slice(); let inserted = null;
      const q = {
        select() { return q; },
        eq(c, v) { rows = rows.filter(r => r[c] === v); return q; },
        in(c, vs) { rows = rows.filter(r => vs.includes(r[c])); return q; },
        order() { return q; },
        maybeSingle: async () => ({ data: rows[0] || null, error: null }),
        insert(obj) { inserted = obj; calls.inserts.push({ table, obj }); return q; },
        single: async () => insertError ? { data: null, error: insertError } : { data: { id: 'new-v', version_no: 2, validation: inserted.validation }, error: null },
        then(res, rej) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
      };
      return q;
    },
  };
  return db;
}
function makeProvider(impl) {
  const prov = { name: 'fake', calls: [], async generate(req) { prov.calls.push(req); return impl(req); } };
  return prov;
}
const okProvider = () => makeProvider(() => ({ text: 'Draft [citation needed]\n## For the reviewer\n- x', provider: 'fake', model: 'fake-1', stopReason: 'end_turn', usage: { input_tokens: 1, output_tokens: 2 } }));
// Most tests run with AI explicitly enabled by an administrator (OCUED_AI_PROVIDER) and the per-request opt-in;
// the "AI disabled by default" tests below remove them.
function env(vars = {}) { const m = { OCUED_ALLOWED_ORIGINS: 'https://ocued.example', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon-key', OCUED_AI_PROVIDER: 'fake', ...vars }; return { get: k => m[k] }; }
async function call({ method = 'POST', auth = 'Bearer tok', origin = 'https://ocued.example', body = { stage_id: STAGE_ID, ai_opt_in: true }, db = makeDb(), provider = okProvider(), envVars = {} } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth;
  if (origin) headers.origin = origin;
  const req = new Request('https://fn.example/thesis-ai-draft', { method, headers, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
  const clientArgs = [];
  const res = await handleDraftRequest(req, { env: env(envVars), createUserClient: (...a) => { clientArgs.push(a); return db; }, getProvider: () => provider, log: () => {} });
  let json = null; try { json = await res.clone().json(); } catch {}
  return { res, json, db, provider, clientArgs };
}

{
  const r = await call({ method: 'OPTIONS' });
  check('OPTIONS 204 with CORS for allowed origin', r.res.status === 204 && r.res.headers.get('access-control-allow-origin') === 'https://ocued.example');
}
{ const r = await call({ method: 'GET' }); check('GET -> 405', r.res.status === 405); }
{ const r = await call({ origin: 'https://evil.example' }); check('foreign origin -> 403, no CORS allow', r.res.status === 403 && !r.res.headers.get('access-control-allow-origin') && r.provider.calls.length === 0); }
{ const r = await call({ auth: null }); check('no auth -> 401, provider not called', r.res.status === 401 && r.provider.calls.length === 0); }
{ const r = await call({ db: makeDb({ admin: false }) }); check('non-admin -> 403, provider not called, nothing inserted', r.res.status === 403 && r.provider.calls.length === 0 && r.db.calls.inserts.length === 0); }
{ const r = await call({ body: '{bad' }); check('bad JSON -> 400', r.res.status === 400); }
{ const r = await call({ body: { stage_id: "x'; drop table" } }); check('non-UUID stage -> 400', r.res.status === 400 && r.provider.calls.length === 0); }
{ const r = await call({ db: makeDb({ stage: null }) }); check('missing stage -> 404', r.res.status === 404); }
{
  const db = makeDb({ stage: { id: STAGE_ID, stage_key: 'methodology', project_id: 'p1', inputs: {}, status: 'approved' } });
  const r = await call({ db }); check('approved stage without reopen -> 409, provider not called', r.res.status === 409 && r.provider.calls.length === 0);
  const r2 = await call({ db: makeDb({ stage: { id: STAGE_ID, stage_key: 'methodology', project_id: 'p1', inputs: {}, status: 'approved' } }), body: { stage_id: STAGE_ID, reopen: true, ai_opt_in: true } });
  check('approved stage with reopen:true -> 200', r2.res.status === 200);
}
{ const r = await call({ provider: makeProvider(() => { throw new ProviderError('ANTHROPIC_API_KEY is not set', 'config'); }) }); check('config error -> 503', r.res.status === 503 && r.json.kind === 'config'); }
// ---- AI is disabled by default and needs an explicit administrator opt-in ----
for (const v of [undefined, '', 'disabled', 'NONE', ' off ']) {
  const r = await call({ envVars: { OCUED_AI_PROVIDER: v } });
  check(`AI disabled (OCUED_AI_PROVIDER=${JSON.stringify(v)}) -> 503 kind disabled, provider never called, nothing read or saved`,
    r.res.status === 503 && r.json.kind === 'disabled' && r.provider.calls.length === 0 && r.db.calls.inserts.length === 0
    && r.db.calls.tables.length === 0 && r.db.calls.rpc.length === 1 && r.db.calls.rpc[0] === 'is_ocued_admin', JSON.stringify(r.json));
}
{
  let constructed = 0;
  const req = new Request('https://fn.example/thesis-ai-draft', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tok', origin: 'https://ocued.example' }, body: JSON.stringify({ stage_id: STAGE_ID, ai_opt_in: true }) });
  const res = await handleDraftRequest(req, { env: env({ OCUED_AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined }), createUserClient: () => makeDb(), getProvider: () => { constructed++; return okProvider(); }, log: () => {} });
  check('AI disabled by default: no provider is even constructed and no API key is needed', res.status === 503 && constructed === 0);
}
{ const r = await call({ db: makeDb({ admin: false }), envVars: { OCUED_AI_PROVIDER: undefined } }); check('AI disabled: a non-admin still gets 403 (no information about AI settings)', r.res.status === 403); }
for (const optIn of [undefined, false, 'true', 1]) {
  const body = optIn === undefined ? { stage_id: STAGE_ID } : { stage_id: STAGE_ID, ai_opt_in: optIn };
  const r = await call({ body });
  check(`AI enabled but no explicit opt-in (ai_opt_in=${JSON.stringify(optIn)}) -> 400 kind opt_in, provider never called, nothing saved`,
    r.res.status === 400 && r.json.kind === 'opt_in' && r.provider.calls.length === 0 && r.db.calls.inserts.length === 0);
}
{ const r = await call({ provider: makeProvider(() => { throw new ProviderError('declined', 'refused'); }) }); check('refusal -> 422, nothing saved', r.res.status === 422 && r.db.calls.inserts.length === 0); }
{ const r = await call({ provider: makeProvider(() => { throw new ProviderError('rate', 'upstream'); }) }); check('upstream -> 502', r.res.status === 502); }
{ const r = await call({ provider: makeProvider(() => { throw new Error('boom secret'); }) }); check('unknown error -> 502 without leaking message', r.res.status === 502 && !JSON.stringify(r.json).includes('secret')); }
{
  const r = await call({ body: { stage_id: STAGE_ID, instructions: 'Use STROBE', ai_opt_in: true } });
  check('success -> 200', r.res.status === 200, JSON.stringify(r.json));
  const ins = r.db.calls.inserts[0];
  check('inserted exactly one version', r.db.calls.inserts.length === 1 && ins.table === 'production_versions');
  check('inserted source=ai with provider/model', ins.obj.source === 'ai' && ins.obj.ai_provider === 'fake' && ins.obj.ai_model === 'fake-1');
  check('insert has no approval or created_by fields', !('status' in ins.obj) && !('created_by' in ins.obj) && !('approved' in ins.obj));
  check('validation stored, validated=false', ins.obj.validation.validated === false && ins.obj.validation.placeholders === 1);
  check('response says unapproved', /unapproved/i.test(r.json.note));
  const sent = r.provider.calls[0].prompt;
  check('prompt excludes student name/email/phone', !sent.includes('Student Name') && !sent.includes('student@example.com') && !sent.includes('9999999999'));
  check('prompt includes brief, instructions, approved stage, verified ref', sent.includes('brief text') && sent.includes('STROBE') && sent.includes('approved protocol') && sent.includes('10.1000/a'));
  check('admin checked before provider', r.db.calls.rpc[0] === 'is_ocued_admin');
}
{ const r = await call({ db: makeDb({ insertError: { message: 'rls' } }) }); check('insert failure -> 500', r.res.status === 500); }

// ---------- ORIE-only references (ORIE-RVP-001), fail closed ----------
{
  const r = await call();
  const sent = r.provider.calls[0].prompt;
  check('ORIE: eligible references come from orie_eligible_project_references for this project', r.db.calls.rpc.includes('orie_eligible_project_references')
    && JSON.stringify(r.db.calls.rpcArgs[r.db.calls.rpc.indexOf('orie_eligible_project_references')]) === JSON.stringify({ p_project_id: 'p1' }));
  check('ORIE: the legacy production_references table is never read', !r.db.calls.tables.includes('production_references'));
  check('ORIE: a legacy note-only verified reference never reaches the prompt', !sent.includes('Legacy Ref L') && !sent.includes('10.1000/legacy'));
  check('ORIE: the validation compares the draft against the ORIE list', r.db.calls.inserts[0].obj.validation.validated === false);
}
for (const [label, orie] of [
  ['RPC error (ORIE not installed / refused)', { data: null, error: { code: 'PGRST202', message: 'function not found' } }],
  ['malformed reply (not an array)', { data: { citation: 'x' }, error: null }],
  ['null reply', { data: null, error: null }],
]) {
  const r = await call({ db: makeDb({ orie }) });
  check(`ORIE fail closed: ${label} -> 503, provider not called, nothing saved, no legacy fallback`,
    r.res.status === 503 && r.json.kind === 'orie' && r.provider.calls.length === 0 && r.db.calls.inserts.length === 0 && !r.db.calls.tables.includes('production_references'));
}
{
  const r = await call({ db: makeDb({ orie: { data: [{ citation: 'No ORIE id', doi: '10.1000/noid' }, { citation: '', orie_reference_id: 'x' }, null, ORIE_OK.data[0]], error: null } }) });
  const sent = r.provider.calls[0].prompt;
  check('ORIE: rows without an ORIE reference id or citation are dropped', r.res.status === 200 && !sent.includes('10.1000/noid') && sent.includes('10.1000/a'));
}
{
  const r = await call({ db: makeDb({ orie: { data: [], error: null } }) });
  check('ORIE: no eligible references -> the draft is still generated with none (placeholders required)', r.res.status === 200 && !r.provider.calls[0].prompt.includes('10.1000/'));
}
{ const r = await call({ db: makeDb({ admin: false }) }); check('ORIE: non-admin is refused before the ORIE lookup', r.res.status === 403 && !r.db.calls.rpc.includes('orie_eligible_project_references')); }

{ const r = await call({ envVars: { OCUED_ALLOWED_ORIGINS: undefined } }); check('browser origin refused when OCUED_ALLOWED_ORIGINS unset (fail closed)', r.res.status === 403 && /not configured/.test(r.json.error) && r.provider.calls.length === 0); }
{ const r = await call({ origin: null, envVars: { OCUED_ALLOWED_ORIGINS: undefined } }); check('server-to-server call (no Origin) still needs admin JWT and works', r.res.status === 200); }
{ const r = await call({ envVars: { SUPABASE_ANON_KEY: undefined } }); check('missing Supabase key -> 503 config, no DB or AI call', r.res.status === 503 && r.json.kind === 'config' && r.clientArgs.length === 0 && r.provider.calls.length === 0); }
{ const r = await call(); check('user client gets caller JWT, project URL and publishable key (never a service key)', JSON.stringify(r.clientArgs[0]) === JSON.stringify(['Bearer tok', 'https://x.supabase.co', 'anon-key'])); }
{
  const e = o => ({ get: k => o[k] });
  check('publishableKey: legacy anon key first', publishableKey(e({ SUPABASE_ANON_KEY: 'a', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}' })) === 'a');
  check('publishableKey: SUPABASE_PUBLISHABLE_KEYS JSON default', publishableKey(e({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}' })) === 'sb_publishable_x');
  check('publishableKey: plain sb_publishable_ value', publishableKey(e({ SUPABASE_PUBLISHABLE_KEYS: 'sb_publishable_y' })) === 'sb_publishable_y');
  check('publishableKey: manual OCUED_SUPABASE_PUBLISHABLE_KEY fallback', publishableKey(e({ OCUED_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_z' })) === 'sb_publishable_z');
  check('publishableKey: never falls back to a service/secret key', publishableKey(e({ SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_s"}' })) === null);
}

console.log(`RESULT production_core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
