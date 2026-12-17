import { readFileSync } from 'node:fs';
// ORIE AI Council (supabase/functions/_shared/orie/ai.ts + orie-ai handler) with FAKE providers and a FAKE
// database: no network, no keys, no cost. Run: node --no-warnings tests/orie/orie_ai.test.mjs
import {
  aiEnabled, publicDataPolicyEnabled, providerConfigs, providerConfig, generate, speak, parseJsonLoose, normalizeDeck, normalizeReview, normalizeIdeas,
  cleanPresentationInput, cleanSources, redactPersonal, presentationDraftPrompt, presentationSynthesisPrompt, presentationReviewPrompt,
  pickRoles, AiError, COUNCIL_RULES, PROVIDER_HOST,
} from '../../supabase/functions/_shared/orie/ai.ts';
import { handleOrieAi, dailyLimit } from '../../supabase/functions/orie-ai/handler.ts';

let pass = 0, fail = 0;
const check = (ok, name, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + detail : ''}`); };
const env = o => ({ get: k => o[k] });
const KEYS = {
  ORIE_AI_ENABLED: 'on', ORIE_AI_PUBLIC_DATA_ONLY: 'on', ORIE_GEMINI_API_KEY: 'AIzaFAKEKEY1234567890', ORIE_GROQ_API_KEY: 'gsk_FAKEKEY1234567890',
  ORIE_OPENROUTER_API_KEY: 'sk-or-FAKEKEY1234567890', ORIE_OPENROUTER_MODEL: 'meta-llama/llama-3.3-70b-instruct:free',
  ORIE_CLOUDFLARE_AI_TOKEN: 'cfFAKETOKEN1234567890', ORIE_CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', OCUED_ALLOWED_ORIGINS: 'https://ocued.test',
};
const DECK = { title: 'Diabetic retinopathy screening', subtitle: 'For residents', slides: [
  { layout: 'title', title: 'Diabetic retinopathy screening', bullets: [] },
  { layout: 'bullets', title: 'Why screen', bullets: ['Leading cause of preventable blindness [S1]', 'AI grading sensitivity 87% [S9]'], notes: 'Talk.', sources: ['S1', 'S9'] },
  { layout: 'bullets', title: 'Numbers', bullets: ['Prevalence is 18% in India'], sources: [] },
] };
function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null }); return handler(url, init, calls.length); };
  f.calls = calls; return f;
}
const jsonRes = (status, obj, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });
const geminiOk = text => jsonRes(200, { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 } });
const openaiOk = text => jsonRes(200, { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 6 } });
const cfOk = text => jsonRes(200, { success: true, result: { response: text } });

const deploymentBundle = readFileSync(new URL('../../deploy/orie/edge-functions/orie-ai/index.ts', import.meta.url), 'utf8');
const handlerSource = readFileSync(new URL('../../supabase/functions/orie-ai/handler.ts', import.meta.url), 'utf8');
check(deploymentBundle.includes('ORIE_AI_PUBLIC_DATA_ONLY') && deploymentBundle.includes('public_data_only') && deploymentBundle.includes('PDF-extracted document text is not sent'), 'generated deployment bundle contains the same public-data and PDF-text guards as source');
check(deploymentBundle.includes('External thesis assistance is temporarily blocked') && handlerSource.includes('External thesis assistance is temporarily blocked'), 'source and deployment bundle both block legacy thesis-assist provider calls');

console.log('Configuration and zero-cost guards');
{
  check(!aiEnabled(env({})) && !aiEnabled(env({ ORIE_AI_ENABLED: 'yes' })) && aiEnabled(env({ ORIE_AI_ENABLED: 'ON' })), 'AI is off unless ORIE_AI_ENABLED=on');
  check(!publicDataPolicyEnabled(env({})) && publicDataPolicyEnabled(env({ ORIE_AI_PUBLIC_DATA_ONLY: 'ON' })), 'external data policy is off unless explicitly enabled');
  const cfgs = providerConfigs(env(KEYS));
  check(cfgs.length === 4 && cfgs.every(c => c.configured), 'all four free providers configured with keys', JSON.stringify(cfgs));
  check(!JSON.stringify(cfgs).includes('FAKE'), 'provider status never contains key values');
  const paid = providerConfig(env({ ...KEYS, ORIE_OPENROUTER_MODEL: 'openai/gpt-5' }), 'openrouter');
  check(!paid.configured && /:free/.test(paid.problem), 'OpenRouter model without ":free" is refused (zero cost)');
  const noModel = providerConfig(env({ ...KEYS, ORIE_OPENROUTER_MODEL: '' }), 'openrouter');
  check(!noModel.configured, 'OpenRouter needs an explicit :free model');
  const badAcct = providerConfig(env({ ...KEYS, ORIE_CLOUDFLARE_ACCOUNT_ID: 'nope' }), 'workers_ai');
  check(!badAcct.configured, 'Workers AI needs a valid account id');
  const none = providerConfigs(env({ ORIE_AI_ENABLED: 'on' }));
  check(none.every(c => !c.configured && /No API key/.test(c.problem)), 'no keys -> no provider usable');
}

console.log('Provider requests');
{
  const f = fakeFetch(url => url.includes('googleapis') ? geminiOk('{"a":1}') : url.includes('cloudflare') ? cfOk('{"a":1}') : openaiOk('{"a":1}'));
  const deps = { fetch: f };
  const req = { system: 'S', user: 'U', maxTokens: 99999, json: true };
  const g = await generate(env(KEYS), 'gemini', req, deps);
  const c0 = f.calls[0];
  check(g.text === '{"a":1}' && c0.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent'), 'Gemini: official endpoint and default free model');
  check(!c0.url.includes('key=') && c0.init.headers['x-goog-api-key'] === KEYS.ORIE_GEMINI_API_KEY, 'Gemini: key sent in a header, never in the URL');
  check(c0.body.generationConfig.maxOutputTokens === 4096, 'output tokens are capped at 4096');
  check(c0.init.redirect === 'manual' && c0.init.method === 'POST', 'redirects are not followed');
  await generate(env(KEYS), 'groq', req, deps);
  check(f.calls[1].url === 'https://api.groq.com/openai/v1/chat/completions' && f.calls[1].init.headers.Authorization === 'Bearer ' + KEYS.ORIE_GROQ_API_KEY && f.calls[1].body.response_format.type === 'json_object', 'Groq: OpenAI-compatible endpoint, JSON mode');
  await generate(env(KEYS), 'openrouter', req, deps);
  check(f.calls[2].url === 'https://openrouter.ai/api/v1/chat/completions' && f.calls[2].body.model.endsWith(':free'), 'OpenRouter: only the :free model is requested');
  await generate(env(KEYS), 'workers_ai', req, deps);
  check(f.calls[3].url === 'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/run/@cf/meta/llama-3.1-8b-instruct', 'Workers AI: account REST endpoint');
  let err = null;
  try { await generate(env({ ...KEYS, ORIE_OPENROUTER_MODEL: 'openai/gpt-5' }), 'openrouter', req, deps); } catch (e) { err = e; }
  check(err instanceof AiError && err.kind === 'config' && f.calls.length === 4, 'a paid OpenRouter model is refused before any request');
  // provider errors
  const cases = [
    [jsonRes(429, { error: { message: 'Resource exhausted' } }, { 'retry-after': '30' }), 'quota'],
    [jsonRes(402, { error: { message: 'Payment required' } }), 'refused'],
    [jsonRes(401, {}), 'config'],
    [jsonRes(400, { error: { message: 'You exceeded your current quota' } }), 'quota'],
    [jsonRes(500, {}), 'upstream'],
    [new Response('', { status: 302, headers: { location: 'https://evil.example/' } }), 'upstream'],
    [new Response('not json', { status: 200 }), 'upstream'],
  ];
  for (const [res, kind] of cases) {
    let e2 = null;
    try { await generate(env(KEYS), 'groq', req, { fetch: async () => res }); } catch (e) { e2 = e; }
    check(e2 instanceof AiError && e2.kind === kind && !/FAKE/.test(e2.message), `HTTP ${res.status} -> ${kind}, no key in the message`, e2 && e2.kind);
  }
  let e3 = null;
  try { await generate(env(KEYS), 'groq', req, { fetch: async () => { throw new Error('boom'); } }); } catch (e) { e3 = e; }
  check(e3 && e3.kind === 'upstream', 'network failure -> upstream');
  let e4 = null;
  try { await generate(env(KEYS), 'groq', req, { fetch: f, resolve: async () => ['10.0.0.5'] }); } catch (e) { e4 = e; }
  check(e4 && e4.kind === 'config', 'a provider resolving to a private address is refused');
  let e5 = null;
  try { await generate(env(KEYS), 'gemini', req, { fetch: async () => jsonRes(200, { promptFeedback: { blockReason: 'SAFETY' } }) }); } catch (e) { e5 = e; }
  check(e5 && e5.kind === 'refused', 'Gemini safety block -> refused');
  let e6 = null;
  try { await generate(env(KEYS), 'workers_ai', req, { fetch: async () => jsonRes(200, { success: false, errors: [{ message: 'daily free allocation of neurons exceeded' }] }) }); } catch (e) { e6 = e; }
  check(e6 && e6.kind === 'quota', 'Workers AI neuron limit -> quota');
  check(Object.values(PROVIDER_HOST).length === 4, 'exactly four allowed AI hosts');
  // TTS
  const tts = await speak(env(KEYS), 'Hello residents', { fetch: async () => jsonRes(200, { success: true, result: { audio: 'A'.repeat(400) } }) });
  check(tts.audioBase64.length === 400 && tts.mime === 'audio/mpeg', 'free narration through Workers AI returns audio');
}

console.log('Parsing, normalisation and integrity');
{
  check(parseJsonLoose('```json\n{"x":2}\n```').x === 2 && parseJsonLoose('Here you go: {"x":3} hope it helps').x === 3, 'JSON is read from fenced or chatty answers');
  let e = null; try { parseJsonLoose('no json'); } catch (x) { e = x; }
  check(e && e.kind === 'bad_output', 'non-JSON answer -> bad_output');
  const n = normalizeDeck(DECK, ['S1', 'S2']);
  check(n.deck.slides.length === 3 && n.deck.slides[1].sources.join() === 'S1', 'unknown cited sources are removed');
  check(!n.deck.slides[1].bullets[1].includes('[S9]') && n.deck.slides[1].bullets[0].includes('[S1]'), 'in-text citations to unknown sources are stripped');
  check(n.warnings.some(w => /Slide 2: cited unknown/.test(w)) && n.warnings.some(w => /Slide 3: contains numbers without a source/.test(w)), 'warnings: fake source, unsourced number', JSON.stringify(n.warnings));
  check(normalizeDeck({ slides: [{ layout: 'hack', title: 'x'.repeat(500), bullets: Array(20).fill('b') }] }, []).deck.slides[0].layout === 'bullets', 'unknown layouts and oversized fields are clamped');
  let e2 = null; try { normalizeDeck({ slides: [] }, []); } catch (x) { e2 = x; }
  check(e2 && e2.kind === 'bad_output', 'a deck without slides is refused');
  const r = normalizeReview({ overall: 'ok', issues: [{ slide: 99, severity: 'catastrophic', issue: 'bad' }, { issue: '' }] }, 3);
  check(r.issues.length === 1 && r.issues[0].slide === 3 && r.issues[0].severity === 'medium', 'review issues are normalised');
  check(normalizeIdeas({ ideas: [{ title: 'Idea', sources: ['S1', 'S7'] }] }, ['S1'])[0].sources.join() === 'S1', 'ideas keep only real sources');
  check(redactPersonal('Mail dr.rao@example.com or call +91 98765 43210, IOP 21 mmHg') === 'Mail [email removed] or call [phone removed], IOP 21 mmHg', 'e-mail and phone numbers are removed before sending');
  const inp = cleanPresentationInput({ topic: 'Glaucoma', slide_count: 99, audience: 'bogus', sources: [{ citation: 'Real paper title, Ophthalmology 2020', pmid: '123', url: 'javascript:x' }] });
  check(inp.slideCount === 25 && inp.audience === 'residents_teaching' && inp.sources[0].id === 'S1' && inp.sources[0].url === null, 'inputs are bounded and URLs checked');
  check(typeof cleanPresentationInput({ topic: '' }) === 'string', 'empty request refused');
  check(/not sent to external AI/.test(cleanPresentationInput({ topic: 'Glaucoma', source_text: 'Unpublished document body' })), 'PDF-extracted document text is rejected before prompt construction');
  check(cleanSources(Array(40).fill({ citation: 'A real enough citation' })).length === 25, 'at most 25 sources');
  const dp = presentationDraftPrompt(inp, 1);
  check(dp.system === COUNCIL_RULES && /Never invent references/.test(dp.system) && /\[S1\]/.test(dp.user) && /evidence first/.test(dp.user), 'drafts carry the integrity rules, numbered sources and a distinct angle');
  check(/Merge these independent drafts/.test(presentationSynthesisPrompt(inp, [{ provider: 'groq', deck: DECK }]).user), 'synthesis prompt merges drafts');
  check(/strict ophthalmology reviewer/.test(presentationReviewPrompt(inp, DECK).user), 'review prompt checks facts');
  const roles = pickRoles(['workers_ai', 'groq', 'gemini']);
  check(roles.merger === 'gemini' && roles.reviewer === 'groq' && roles.drafters.length === 3, 'Gemini merges, a different AI reviews');
  check(pickRoles(['workers_ai']).reviewer === 'workers_ai' && pickRoles([]).merger === null, 'one or no AI handled');
}

console.log('Edge Function handler');
{
  const mkDb = (opts = {}) => {
    const calls = []; const usage = opts.usage ?? {};
    return { calls, rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'is_ocued_admin') return { data: opts.admin !== false, error: null };
      if (fn === 'orie_ai_usage_today') return opts.noUsage ? { data: null, error: { message: 'function does not exist' } } : { data: usage, error: null };
      if (fn === 'orie_ai_record_usage') return { data: null, error: null };
      return { data: null, error: { message: 'unexpected' } };
    } };
  };
  const call = async (body, o = {}) => {
    const db = o.db || mkDb(o);
    const f = o.fetch || fakeFetch(url => url.includes('googleapis') ? geminiOk(JSON.stringify(DECK)) : openaiOk(JSON.stringify(DECK)));
    const res = await handleOrieAi(new Request('https://fn.test/orie-ai', { method: 'POST', headers: { origin: 'https://ocued.test', authorization: 'Bearer jwt', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { env: env(o.env || KEYS), fetch: f, createUserClient: () => db });
    return { status: res.status, body: await res.json(), db, fetch: f };
  };
  const run = { action: 'run', ai_opt_in: true, public_data_only: true, task: 'presentation', stage: 'draft', provider: 'gemini', input: { topic: 'Diabetic retinopathy screening', sources: [{ citation: 'Screening for diabetic retinopathy, Lancet 2010' }] } };
  let r = await call(run, { admin: false });
  check(r.status === 403 && r.fetch.calls.length === 0, 'non-admin refused before any AI call');
  r = await call(run, { env: { ...KEYS, ORIE_AI_ENABLED: '' } });
  check(r.status === 503 && r.body.kind === 'disabled' && r.fetch.calls.length === 0, 'disabled by default: nothing sent');
  r = await call(run, { env: { ...KEYS, ORIE_AI_PUBLIC_DATA_ONLY: '' } });
  check(r.status === 503 && r.body.kind === 'data_policy' && r.fetch.calls.length === 0, 'missing public-data policy blocks provider calls');
  r = await call({ ...run, public_data_only: false });
  check(r.status === 400 && r.body.kind === 'data_policy' && r.fetch.calls.length === 0, 'missing per-request public-data confirmation blocks provider calls');
  r = await call({ ...run, input: { ...run.input, source_text: 'Unpublished thesis chapter' } });
  check(r.status === 400 && r.fetch.calls.length === 0, 'PDF-extracted manuscript text is blocked before provider fetch');
  r = await call({ ...run, ai_opt_in: false });
  check(r.status === 400 && r.body.kind === 'opt_in' && r.fetch.calls.length === 0, 'explicit opt-in required');
  r = await call(run, { noUsage: true });
  check(r.status === 503 && r.fetch.calls.length === 0, 'no usage tracking (migration 038 missing) -> no AI call');
  r = await call(run, { usage: { gemini: 40 } });
  check(r.status === 429 && r.body.kind === 'limit' && r.fetch.calls.length === 0, 'daily ceiling enforced before calling');
  check(dailyLimit(env({ ORIE_AI_DAILY_LIMIT: '9999' })) === 500 && dailyLimit(env({})) === 40, 'daily ceiling defaults to 40, max 500');
  r = await call({ ...run, provider: 'openrouter' }, { env: { ...KEYS, ORIE_OPENROUTER_MODEL: 'anthropic/claude-x' } });
  check(r.status === 503 && /:free/.test(r.body.error) && r.fetch.calls.length === 0, 'paid OpenRouter model refused by the function');
  r = await call({ ...run, provider: 'chatgpt' });
  check(r.status === 400, 'unknown provider refused');
  r = await call({ ...run, task: 'anything' });
  check(r.status === 400, 'unknown task refused');
  for (const kind of ['selection_plan', 'chapter_draft', 'text_polish', 'stats_explain', 'stats_recommend', 'references_parse', 'originality_review', 'thesis_review']) {
    r = await call({ ...run, task: 'assist', stage: kind, input: { topic: 'Synthetic public research topic', text: 'SYNTHETIC_PRIVATE_MARKER', notes: 'Synthetic test content' } });
    check(r.status === 503 && r.body.kind === 'data_policy' && r.fetch.calls.length === 0, `thesis assist ${kind} blocked before provider fetch`);
  }
  r = await call(run);
  const rec = r.db.calls.find(c => c.fn === 'orie_ai_record_usage');
  check(r.status === 200 && r.body.deck.slides.length === 3 && r.body.warnings.length >= 1 && /AI-assisted draft/.test(r.body.note), 'draft returns a normalised deck with warnings', JSON.stringify(r.body).slice(0, 300));
  check(rec && rec.args.p_status === 'ok' && rec.args.p_provider === 'gemini' && !JSON.stringify(rec.args).includes('retinopathy'), 'usage recorded without any topic text');
  r = await call({ ...run, stage: 'synthesize', input: { ...run.input, drafts: [{ provider: 'groq', deck: DECK }, { provider: 'workers_ai', deck: DECK }] } });
  check(r.status === 200 && r.body.stage === 'synthesize' && /Draft 2 \(from workers_ai\)/.test(r.fetch.calls[0].body.contents[0].parts[0].text), 'synthesis merges the drafts');
  r = await call({ ...run, stage: 'review', provider: 'groq', input: { ...run.input, deck: DECK } }, { fetch: fakeFetch(() => openaiOk('{"overall":"Mostly fine","issues":[{"slide":3,"severity":"high","issue":"Unsourced prevalence","suggestion":"Cite or remove"}]}')) });
  check(r.status === 200 && r.body.review.issues[0].severity === 'high', 'review by a different AI returns issues');
  r = await call(run, { fetch: fakeFetch(() => jsonRes(429, {})) });
  const rec2 = r.db.calls.find(c => c.fn === 'orie_ai_record_usage');
  check(r.status === 429 && r.body.kind === 'quota' && rec2.args.p_status === 'error' && rec2.args.p_error_kind === 'quota', 'free quota reached -> 429, recorded as an error');
  r = await call(run, { fetch: fakeFetch(() => geminiOk('I cannot make slides')) });
  check(r.status === 422 && r.body.kind === 'bad_output', 'unusable answer -> 422');
  r = await call({ action: 'status' });
  check(r.status === 200 && r.body.enabled === true && r.body.public_data_policy_enabled === true && r.body.providers.length === 4 && !JSON.stringify(r.body).includes('FAKE') && r.fetch.calls.length === 0, 'status lists providers, no keys, no AI call');
  r = await call({ action: 'run', ai_opt_in: true, public_data_only: true, task: 'ideas', stage: 'draft', provider: 'groq', input: { topic: 'Myopia progression in Indian children' } },
    { fetch: fakeFetch(() => openaiOk('{"ideas":[{"title":"Outdoor time and myopia","question":"In children...","design":"Cohort"}]}')) });
  check(r.status === 200 && r.body.ideas[0].title === 'Outdoor time and myopia', 'research ideas task works');
  r = await call({ action: 'speak', ai_opt_in: true, text: 'Confidential notes' });
  check(r.status === 400 && r.body.kind === 'data_policy' && r.fetch.calls.length === 0, 'narration without public-data confirmation is blocked before provider fetch');
  r = await call({ action: 'speak', ai_opt_in: true, public_data_only: true, text: 'Welcome to this session. Contact me at a@b.co' }, { fetch: fakeFetch(() => jsonRes(200, { success: true, result: { audio: 'B'.repeat(300) } })) });
  check(r.status === 200 && r.body.audio_base64.length === 300 && r.fetch.calls[0].body.prompt.includes('[email removed]'), 'narration works and personal details are removed');
}

console.log(`RESULT orie ai council: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
