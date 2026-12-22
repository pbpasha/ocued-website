// ORIE AI Council (supabase/functions/_shared/orie/ai.ts + orie-ai handler) with FAKE providers and a FAKE
// database: no network, no keys, no cost. Run: node --no-warnings tests/orie/orie_ai.test.mjs
import {
  aiEnabled, providerConfigs, providerConfig, generate, speak, parseJsonLoose, normalizeDeck, normalizeReview, normalizeIdeas,
  cleanPresentationInput, cleanSources, redactPersonal, presentationDraftPrompt, presentationSynthesisPrompt, presentationReviewPrompt,
  pickRoles, AiError, COUNCIL_RULES, PROVIDER_HOST, isPrivatePresentation,
} from '../../supabase/functions/_shared/orie/ai.ts';
import { cleanAssistInput, assistPrompt, normalizeAssist, numbersIn, assistOrder, brainScope, brainQuery, cleanBrain, withBrain, cleanThesisContext } from '../../supabase/functions/_shared/orie/assist.ts';
import { orieProvider } from '../../supabase/functions/_shared/providers/orie.ts';
import { getProvider } from '../../supabase/functions/_shared/providers/index.ts';
import { handleOrieAi, dailyLimit } from '../../supabase/functions/orie-ai/handler.ts';

let pass = 0, fail = 0;
const check = (ok, name, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== undefined ? ' — ' + detail : ''}`); };
const env = o => ({ get: k => o[k] });
const KEYS = {
  ORIE_AI_ENABLED: 'on', ORIE_GEMINI_API_KEY: 'AIzaFAKEKEY1234567890', ORIE_GROQ_API_KEY: 'gsk_FAKEKEY1234567890',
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

console.log('Configuration and zero-cost guards');
{
  check(!aiEnabled(env({})) && !aiEnabled(env({ ORIE_AI_ENABLED: 'yes' })) && aiEnabled(env({ ORIE_AI_ENABLED: 'ON' })), 'AI is off unless ORIE_AI_ENABLED=on');
  const cfgs = providerConfigs(env(KEYS));
  check(cfgs.map(c => c.id).join() === 'gemini,workers_ai' && cfgs.every(c => c.configured), 'only two free AIs: Gemini and Cloudflare Workers AI', JSON.stringify(cfgs));
  check(!JSON.stringify(cfgs).includes('FAKE'), 'provider status never contains key values');
  const gq = providerConfig(env(KEYS), 'groq'), orr = providerConfig(env(KEYS), 'openrouter');
  check(!gq.configured && !orr.configured && /only Gemini/.test(gq.problem), 'Groq and OpenRouter are never used, even with keys');
  check(isPrivatePresentation({ topic: 'x', source_text: 'PDF text' }) && isPrivatePresentation({ topic: 'x', audience: 'thesis_defence' }) && isPrivatePresentation({ audience: 'case_presentation' }) && !isPrivatePresentation({ topic: 'Glaucoma', audience: 'journal_club' }), 'private presentations: attached PDF, thesis defence, case presentation');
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
  check(g.text === '{"a":1}' && c0.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent'), 'Gemini: official endpoint and fast default free model');
  check(!c0.url.includes('key=') && c0.init.headers['x-goog-api-key'] === KEYS.ORIE_GEMINI_API_KEY, 'Gemini: key sent in a header, never in the URL');
  check(c0.body.generationConfig.maxOutputTokens === 4096, 'output tokens are capped at 4096');
  check(c0.init.redirect === 'manual' && c0.init.method === 'POST', 'redirects are not followed');
  let gqe = null, ore = null;
  try { await generate(env(KEYS), 'groq', req, deps); } catch (e) { gqe = e; }
  try { await generate(env(KEYS), 'openrouter', req, deps); } catch (e) { ore = e; }
  check(gqe && gqe.kind === 'config' && ore && ore.kind === 'config' && f.calls.length === 1, 'Groq and OpenRouter: refused before any request');
  await generate(env(KEYS), 'workers_ai', req, deps);
  check(f.calls[1].url === 'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast' && f.calls[1].init.headers.Authorization === 'Bearer ' + KEYS.ORIE_CLOUDFLARE_AI_TOKEN, 'Workers AI: account REST endpoint, larger free model');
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
    try { await generate(env(KEYS), 'workers_ai', req, { fetch: async () => res }); } catch (e) { e2 = e; }
    check(e2 instanceof AiError && e2.kind === kind && !/FAKE/.test(e2.message), `HTTP ${res.status} -> ${kind}, no key in the message`, e2 && e2.kind);
  }
  let e3 = null;
  try { await generate(env(KEYS), 'workers_ai', req, { fetch: async () => { throw new Error('boom'); } }); } catch (e) { e3 = e; }
  check(e3 && e3.kind === 'upstream', 'network failure -> upstream');
  let e4 = null;
  try { await generate(env(KEYS), 'gemini', req, { fetch: f, resolve: async () => ['10.0.0.5'] }); } catch (e) { e4 = e; }
  check(e4 && e4.kind === 'config', 'a provider resolving to a private address is refused');
  let e5 = null;
  try { await generate(env(KEYS), 'gemini', req, { fetch: async () => jsonRes(200, { promptFeedback: { blockReason: 'SAFETY' } }) }); } catch (e) { e5 = e; }
  check(e5 && e5.kind === 'refused', 'Gemini safety block -> refused');
  let e6 = null;
  try { await generate(env(KEYS), 'workers_ai', req, { fetch: async () => jsonRes(200, { success: false, errors: [{ message: 'daily free allocation of neurons exceeded' }] }) }); } catch (e) { e6 = e; }
  check(e6 && e6.kind === 'quota', 'Workers AI neuron limit -> quota');
  check(Object.values(PROVIDER_HOST).length === 4, 'exactly four allowed AI hosts');
  // Gemini busy (503) or slow: the next free Gemini model is tried once
  const gf = fakeFetch((url, init, n) => n === 1 ? jsonRes(503, { error: { message: 'The model is overloaded' } }) : geminiOk('{"ok":1}'));
  const gr = await generate(env(KEYS), 'gemini', req, { fetch: gf });
  check(gr.text === '{"ok":1}' && gr.model === 'gemini-flash-latest' && gf.calls.length === 2, 'Gemini: busy model -> second free model answers', gr.model);
  const g3 = fakeFetch(() => jsonRes(503, {}));
  let ge = null; try { await generate(env(KEYS), 'gemini', req, { fetch: g3 }); } catch (e) { ge = e; }
  check(ge && g3.calls.length === 2, 'Gemini: at most two models tried per request');
  const g4 = fakeFetch(() => jsonRes(503, {}));
  try { await generate(env({ ...KEYS, ORIE_GEMINI_MODEL: 'gemini-2.5-flash' }), 'gemini', req, { fetch: g4 }); } catch (_) { /* expected */ }
  check(g4.calls.length === 1 && g4.calls[0].url.includes('gemini-2.5-flash:'), 'Gemini: a model chosen by secret is used alone');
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
  { const r = redactPersonal('Patient name: Ramesh Kumar, UHID 2024/12345, MRD No: A-778, Aadhaar 1234 5678 9012. Mean IOP 18.4 mmHg in 62 eyes (p = 0.03), age 45-60 years.');
    check(!/Ramesh|12345|A-778|1234 5678 9012/.test(r) && /\[name removed\]/.test(r) && /\[hospital ID removed\]/.test(r) && /\[ID number removed\]/.test(r) && /18\.4 mmHg in 62 eyes \(p = 0\.03\), age 45-60 years/.test(r),
      'patient names, hospital IDs and Aadhaar-like numbers are removed before sending; clinical numbers stay', r); }
  const inp = cleanPresentationInput({ topic: 'Glaucoma', slide_count: 99, audience: 'bogus', sources: [{ citation: 'Real paper title, Ophthalmology 2020', pmid: '123', url: 'javascript:x' }] });
  check(inp.slideCount === 25 && inp.audience === 'residents_teaching' && inp.sources[0].id === 'S1' && inp.sources[0].url === null, 'inputs are bounded and URLs checked');
  check(typeof cleanPresentationInput({ topic: '' }) === 'string', 'empty request refused');
  check(cleanSources(Array(40).fill({ citation: 'A real enough citation' })).length === 25, 'at most 25 sources');
  const dp = presentationDraftPrompt(inp, 1);
  check(dp.system === COUNCIL_RULES && /Never invent references/.test(dp.system) && /\[S1\]/.test(dp.user) && /evidence first/.test(dp.user), 'drafts carry the integrity rules, numbered sources and a distinct angle');
  check(/Merge these independent drafts/.test(presentationSynthesisPrompt(inp, [{ provider: 'workers_ai', deck: DECK }]).user), 'synthesis prompt merges drafts');
  check(/strict ophthalmology reviewer/.test(presentationReviewPrompt(inp, DECK).user), 'review prompt checks facts');
  const roles = pickRoles(['workers_ai', 'gemini']);
  check(roles.merger === 'gemini' && roles.reviewer === 'workers_ai' && roles.drafters.length === 2, 'Gemini merges, Cloudflare reviews');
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
    const f = o.fetch || fakeFetch(url => url.includes('googleapis') ? geminiOk(JSON.stringify(DECK)) : cfOk(JSON.stringify(DECK)));
    const res = await handleOrieAi(new Request('https://fn.test/orie-ai', { method: 'POST', headers: { origin: 'https://ocued.test', authorization: 'Bearer jwt', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { env: env(o.env || KEYS), fetch: f, createUserClient: () => db });
    return { status: res.status, body: await res.json(), db, fetch: f };
  };
  const run = { action: 'run', ai_opt_in: true, task: 'presentation', stage: 'draft', provider: 'gemini', input: { topic: 'Diabetic retinopathy screening', sources: [{ citation: 'Screening for diabetic retinopathy, Lancet 2010' }] } };
  let r = await call(run, { admin: false });
  check(r.status === 403 && r.fetch.calls.length === 0, 'non-admin refused before any AI call');
  r = await call(run, { env: { ...KEYS, ORIE_AI_ENABLED: '' } });
  check(r.status === 503 && r.body.kind === 'disabled' && r.fetch.calls.length === 0, 'disabled by default: nothing sent');
  r = await call({ ...run, ai_opt_in: false });
  check(r.status === 400 && r.body.kind === 'opt_in' && r.fetch.calls.length === 0, 'explicit opt-in required');
  r = await call(run, { noUsage: true });
  check(r.status === 503 && r.fetch.calls.length === 0, 'no usage tracking (migration 046 missing) -> no AI call');
  r = await call(run, { usage: { gemini: 40 } });
  check(r.status === 429 && r.body.kind === 'limit' && r.fetch.calls.length === 0, 'daily ceiling enforced before calling');
  check(dailyLimit(env({ ORIE_AI_DAILY_LIMIT: '9999' })) === 500 && dailyLimit(env({})) === 40, 'daily ceiling defaults to 40, max 500');
  for (const pv of ['groq', 'openrouter']) {
    r = await call({ ...run, provider: pv });
    check(r.status === 400 && r.body.kind === 'data_route_blocked' && r.fetch.calls.length === 0, `${pv} refused by the function, nothing sent`);
  }
  for (const priv of [{ source_text: 'Text of an uploaded thesis PDF '.repeat(10) }, { audience: 'thesis_defence' }, { audience: 'case_presentation' }]) {
    for (const stage of ['draft', 'synthesize', 'review']) {
      r = await call({ ...run, stage, input: { ...run.input, ...priv, deck: DECK, drafts: [{ provider: 'x', deck: DECK }] } });
      check(r.status === 400 && r.body.kind === 'data_route_blocked' && r.body.permitted_provider === 'workers_ai' && r.fetch.calls.length === 0, `private presentation (${Object.keys(priv)[0]}=${String(Object.values(priv)[0]).slice(0, 14)}, ${stage}): Gemini refused, nothing sent`);
    }
  }
  r = await call({ ...run, provider: 'workers_ai', input: { ...run.input, source_text: 'Text of an uploaded PDF '.repeat(10) } });
  check(r.status === 200 && r.fetch.calls.length === 1 && r.fetch.calls[0].url.includes('api.cloudflare.com'), 'private presentation goes to Cloudflare Workers AI');
  r = await call({ ...run, provider: 'chatgpt' });
  check(r.status === 400, 'unknown provider refused');
  r = await call({ ...run, task: 'anything' });
  check(r.status === 400, 'unknown task refused');
  r = await call(run);
  const rec = r.db.calls.find(c => c.fn === 'orie_ai_record_usage');
  check(r.status === 200 && r.body.deck.slides.length === 3 && r.body.warnings.length >= 1 && /AI-assisted draft/.test(r.body.note), 'draft returns a normalised deck with warnings', JSON.stringify(r.body).slice(0, 300));
  check(rec && rec.args.p_status === 'ok' && rec.args.p_provider === 'gemini' && !JSON.stringify(rec.args).includes('retinopathy'), 'usage recorded without any topic text');
  r = await call({ ...run, stage: 'synthesize', input: { ...run.input, drafts: [{ provider: 'gemini', deck: DECK }, { provider: 'workers_ai', deck: DECK }] } });
  check(r.status === 200 && r.body.stage === 'synthesize' && /Draft 2 \(from workers_ai\)/.test(r.fetch.calls[0].body.contents[0].parts[0].text), 'synthesis merges the drafts');
  r = await call({ ...run, stage: 'review', provider: 'gemini', input: { ...run.input, deck: DECK } }, { fetch: fakeFetch(() => geminiOk('{"overall":"Mostly fine","issues":[{"slide":3,"severity":"high","issue":"Unsourced prevalence","suggestion":"Cite or remove"}]}')) });
  check(r.status === 200 && r.body.review.issues[0].severity === 'high', 'review of a public deck (Gemini) returns issues');
  for (const stage of ['draft', 'synthesize', 'review']) {
    r = await call({ ...run, stage, provider: 'workers_ai', input: { ...run.input, deck: DECK, drafts: [{ provider: 'x', deck: DECK }] } });
    check(r.status === 400 && r.body.kind === 'data_route_blocked' && r.body.permitted_provider === 'gemini' && r.fetch.calls.length === 0, `public presentation (${stage}): only Gemini; Cloudflare refused, nothing sent`);
  }
  r = await call({ ...run, task: 'ideas', provider: 'workers_ai', input: { topic: 'Myopia' } });
  check(r.status === 400 && r.body.kind === 'data_route_blocked' && r.fetch.calls.length === 0, 'research ideas (public): only Gemini');
  r = await call(run, { fetch: fakeFetch(() => jsonRes(429, {})) });
  const rec2 = r.db.calls.find(c => c.fn === 'orie_ai_record_usage');
  check(r.status === 429 && r.body.kind === 'quota' && rec2.args.p_status === 'error' && rec2.args.p_error_kind === 'quota', 'free quota reached -> 429, recorded as an error');
  r = await call(run, { fetch: fakeFetch(() => geminiOk('I cannot make slides')) });
  check(r.status === 422 && r.body.kind === 'bad_output', 'unusable answer -> 422');
  r = await call({ action: 'status' });
  check(r.status === 200 && r.body.enabled === true && r.body.providers.length === 2 && r.body.private_providers.join() === 'gemini,workers_ai' && !JSON.stringify(r.body).includes('FAKE') && r.fetch.calls.length === 0, 'status lists providers, no keys, no AI call');
  r = await call({ action: 'run', ai_opt_in: true, task: 'ideas', stage: 'draft', provider: 'gemini', input: { topic: 'Myopia progression in Indian children' } },
    { fetch: fakeFetch(() => geminiOk('{"ideas":[{"title":"Outdoor time and myopia","question":"In children...","design":"Cohort"}]}')) });
  check(r.status === 200 && r.body.ideas[0].title === 'Outdoor time and myopia', 'research ideas task works');
  r = await call({ action: 'speak', ai_opt_in: true, text: 'Welcome to this session. Contact me at a@b.co' }, { fetch: fakeFetch(() => jsonRes(200, { success: true, result: { audio: 'B'.repeat(300) } })) });
  check(r.status === 200 && r.body.audio_base64.length === 300 && r.fetch.calls[0].body.prompt.includes('[email removed]'), 'narration works and personal details are removed');
}


console.log('AI help on the admin pages (assist)');
{
  const bad = (fn) => { try { fn(); return false; } catch (e) { return e instanceof AiError && e.kind === 'bad_output'; } };
  check(typeof cleanAssistInput('make_money', {}) === 'string' && typeof cleanAssistInput('text_polish', { paragraphs: [] }) === 'string', 'unknown kinds and empty inputs refused');
  // polish keeps numbers and citations, else keeps the original paragraph
  const pol = cleanAssistInput('text_polish', { paragraphs: ['IOP was 21 mmHg in 40 eyes [3].', 'Teh results was good.'] });
  const pr = normalizeAssist(pol, { paragraphs: ['Intraocular pressure was 21 mmHg in 40 eyes [3].', 'The results were good.'] });
  check(pr.result.paragraphs[0].startsWith('Intraocular') && pr.result.paragraphs[1] === 'The results were good.' && !pr.warnings.length, 'polish accepted when numbers and citations are unchanged');
  const pr2 = normalizeAssist(pol, { paragraphs: ['IOP was 22 mmHg in 40 eyes [3].', 'Results good.'] });
  check(pr2.result.paragraphs[0] === 'IOP was 21 mmHg in 40 eyes [3].' && /Paragraph 1 kept unchanged/.test(pr2.warnings[0]), 'a changed number keeps the original paragraph');
  const pr3 = normalizeAssist(pol, { paragraphs: ['IOP was 21 mmHg in 40 eyes.', 'x'] });
  check(pr3.result.paragraphs[0] === 'IOP was 21 mmHg in 40 eyes [3].', 'a dropped citation keeps the original paragraph');
  check(bad(() => normalizeAssist(pol, { paragraphs: ['only one'] })), 'a different paragraph count is refused');
  check(/keep every number/.test(assistPrompt(pol).user), 'polish prompt forbids changing numbers');
  // statistics explanation may not invent numbers
  const se = cleanAssistInput('stats_explain', { title: 'IOP before and after', test: 'paired t-test', results: { n: 40, mean_diff: 3.2, p_value: 0.0004 } });
  check(normalizeAssist(se, { paragraph: 'Mean IOP fell by 3.2 mmHg in 40 eyes (p = 0.0004), significant at p < 0.05.', caution: 'Clinical relevance needs judgement.' }).result.paragraph.includes('3.2'), 'explanation using only computed numbers is accepted');
  check(bad(() => normalizeAssist(se, { paragraph: 'IOP fell by 4.1 mmHg (p = 0.0004).' })), 'explanation with a number not in the results is refused');
  check(numbersIn('1,234 eyes, 0.05 and 95%').join() === '1234,0.05,95', 'numbers are read as written');
  // references: nothing invented
  const rp = cleanAssistInput('references_parse', { text: '1. Tham YC, Li X, Wong TY. Global prevalence of glaucoma and projections. Ophthalmology. 2014;121:2081-90.\n2. Foster PJ. The definition of glaucoma. Br J Ophthalmol 2002;86:238.' });
  const rr = normalizeAssist(rp, { references: [
    { authors: 'Tham YC, Li X, Wong TY', title: 'Global prevalence of glaucoma and projections', journal: 'Ophthalmology', year: '2014', doi: '10.1016/fake', pmid: '25104651' },
    { title: 'A made-up paper on retinal imaging robots', journal: 'Nature' },
    { authors: 'Foster PJ', title: 'The definition of glaucoma', journal: 'Br J Ophthalmol', year: '2002' }] });
  check(rr.result.references.length === 2 && rr.result.references[0].doi === '' && rr.result.references[0].pmid === '', 'references not in the pasted text, and DOIs/PMIDs not written there, are dropped');
  // citation plan (automatic references): sentences must be quoted exactly; the AI never writes a reference itself
  const cpText = ['Posterior capsule opacification is the most common late complication of cataract surgery. In our study 56 patients were included.',
    'Nd:YAG capsulotomy has a success rate above 95%. This is already cited [4].'];
  const cp = cleanAssistInput('citation_plan', { chapter_title: 'Introduction', thesis_title: 'IOP after YAG', paragraphs: cpText });
  check(/copy the sentence EXACTLY/.test(assistPrompt(cp).user) && /Never write a reference, author, year, DOI or PMID yourself/.test(assistPrompt(cp).user), 'citation plan: exact quotes asked; AI never writes references');
  const cpr = normalizeAssist(cp, { items: [
    { paragraph: 0, sentence: 'Posterior capsule opacification is the most common late complication of cataract surgery.', query: 'posterior capsule opacification incidence "cataract surgery"' },
    { paragraph: 1, sentence: 'Nd:YAG capsulotomy has a success rate above 95%.', query: 'Nd:YAG capsulotomy outcomes OR success' },
    { paragraph: 0, sentence: 'PCO happens in everyone eventually.', query: 'pco universal' },
    { paragraph: 1, sentence: 'Nd:YAG capsulotomy has a success rate above 95%.', query: 'duplicate' }] });
  check(cpr.result.items.length === 2 && cpr.result.items[0].query === 'posterior capsule opacification incidence cataract surgery' && !/\bOR\b/.test(cpr.result.items[1].query),
    'citation plan: invented sentences and duplicates dropped; query cleaned of quotes and boolean words', JSON.stringify(cpr.result.items));
  let cpe = null; try { normalizeAssist(cp, { items: [{ paragraph: 0, sentence: 'Not in the text at all, made up.', query: 'x y' }] }); } catch (e) { cpe = e; }
  check(cpe && cpe.kind === 'bad_output', 'citation plan: nothing usable -> bad_output');
  check(typeof cleanAssistInput('citation_plan', { paragraphs: [] }) === 'string', 'citation plan: empty chapter refused');
  // rules extract: values must be written in the pasted rules
  const rulesText = 'RGUHS dissertation guidelines. Paper size A4. Margins: left 1.5 inch, right 1 inch, top 1 inch, bottom 1 inch. Font Times New Roman, size 12, line spacing 1.5. References in Vancouver style. Similarity must not exceed 10%. Order: Title page, Declaration by the candidate, Certificate by the guide.';
  const rx = cleanAssistInput('rules_extract', { text: rulesText });
  const rxr = normalizeAssist(rx, { university: 'RGUHS', page_size: 'A4', margin_left_in: 1.5, margin_right_in: 1, margin_top_in: 1, margin_bottom_in: 2.5, font: 'Times New Roman', font_size_pt: 12, line_spacing: 2,
    citation_style: 'Vancouver', similarity_limit_percent: 10, front_pages: ['Title page', 'Declaration by the candidate', 'Certificate by the guide', 'Holographic seal page'], chapters: [], word_limits: [{ part: 'Abstract', words: 300 }] });
  check(rxr.result.page_size === 'A4' && rxr.result.margin_left_in === 1.5 && rxr.result.font_size_pt === 12 && rxr.result.similarity_limit_percent === 10,
    'rules: values written in the rules are kept', JSON.stringify(rxr.result));
  check(rxr.result.margin_bottom_in === null && rxr.result.line_spacing === null && rxr.result.word_limits.length === 0 && !rxr.result.front_pages.some(x => /Holographic/.test(x)),
    'rules: numbers and pages not in the rules are removed', JSON.stringify(rxr.result));
  // sample-size help: method chosen by AI, every value must be quoted word-for-word from a supplied abstract
  const ssIn = cleanAssistInput('sample_size_help', { question: 'Change in IOP 1 hour after Nd:YAG capsulotomy compared with baseline', design: 'Prospective, before-after', outcome: 'IOP (mmHg)',
    sources: [{ citation: 'Shetty NK, Sridhar S. Study of variation in IOP spike following Nd-YAG capsulotomy. J Clin Diagn Res. 2016.', pmid: '28208899', abstract: 'Mean IOP rose from 14.91 mmHg to 15.18 mmHg; the SD of the change was 2.37 mmHg in 50 eyes.' }] });
  check(/Fill the inputs ONLY with numbers written in the supplied abstracts/.test(assistPrompt(ssIn).user) && /Never calculate the sample size yourself/.test(assistPrompt(ssIn).user), 'sample-size help: values only from abstracts; AI never calculates');
  const ssOut = normalizeAssist(ssIn, { method: 'sample_size_paired_mean', why: 'Before-after IOP in the same eyes', alpha: '0.05', power: '0.80', nonresponse: 0.1,
    values: [{ field: 'sd_difference', value: 2.37, source: 'S1', quote: 'the SD of the change was 2.37 mmHg' }, { field: 'difference', value: 1.5, source: 'S1', quote: 'a clinically important rise of 1.5 mmHg' }, { field: 'p', value: 0.3, source: 'S1', quote: 'x' }],
    needs_decision: ['Choose the smallest IOP rise worth detecting'] });
  check(ssOut.result.method === 'sample_size_paired_mean' && ssOut.result.values.length === 1 && ssOut.result.values[0].value === 2.37 && ssOut.result.missing.join() === 'difference' && /Not filled/.test(ssOut.warnings.join(' ')),
    'sample-size help: invented values dropped; missing inputs listed for the investigator', JSON.stringify(ssOut));
  const ssPct = normalizeAssist(cleanAssistInput('sample_size_help', { question: 'Prevalence of dry eye among computer users', sources: [{ citation: 'A real survey of dry eye in computer users, 2020.', abstract: 'Dry eye was present in 32.5% of computer users.' }] }),
    { method: 'sample_size_proportion', values: [{ field: 'p', value: 0.325, source: 'S1', quote: 'Dry eye was present in 32.5% of computer users' }] });
  check(ssPct.result.values[0].value === 0.325 && ssPct.result.power === '', 'sample-size help: a percentage in the abstract is accepted as a proportion');
  let ssE = null; try { normalizeAssist(ssIn, { method: 'magic', values: [] }); } catch (e) { ssE = e; }
  check(ssE && ssE.kind === 'bad_output', 'sample-size help: unknown method refused');
  check(typeof cleanAssistInput('sample_size_help', { question: 'IOP after YAG laser', sources: [] }) === 'string', 'sample-size help: needs at least one abstract');
  // selection plan
  const sp = cleanAssistInput('selection_plan', { topic: 'Dry eye after cataract surgery', requirements: 'Call me on 9876543210', sources: [{ citation: 'A real paper on dry eye after phaco, Cornea 2019' }] });
  check(/\[phone removed\]/.test(assistPrompt(sp).user) && /Do not calculate a sample size/.test(assistPrompt(sp).user), 'selection: personal details removed; no sample-size calculation asked');
  const spr = normalizeAssist(sp, { titles: ['Dry eye after phaco [S1]'], research_question: 'Q', pico: { population: 'P' }, sample_size_notes: 'About 120 eyes', sources: ['S1', 'S5'] });
  check(spr.result.titles.length === 1 && spr.result.sources.join() === 'S1' && /sample-size note contains a number/.test(spr.warnings[0]), 'selection: fake sources removed; invented sample sizes flagged');
  // chapter draft and review
  const cd = cleanAssistInput('chapter_draft', { thesis_title: 'CCT in POAG', chapter_title: 'Introduction', sources: [{ citation: 'Real CCT paper, Ophthalmology 2014' }] });
  const cdr = normalizeAssist(cd, { paragraphs: ['Glaucoma is common [S1] [S9].', '[data needed: number of eyes]'] });
  check(cdr.result.paragraphs[0] === 'Glaucoma is common [S1] .' && cdr.warnings.some(w => /data needed/.test(w)), 'chapter draft: unknown citations stripped; data gaps flagged');
  const orr = normalizeAssist(cleanAssistInput('originality_review', { passages: [{ text: 'IOP was 21 in 40 eyes [2].', match: 'similar' }] }), { items: [{ index: 0, risk: 'high', advice: 'Rewrite', rewrite: 'Pressure measured 22 in 40 eyes [2].' }, { index: 7, advice: 'x' }] });
  check(orr.result.items.length === 1 && orr.result.items[0].rewrite === '', 'similarity: rewrites that change numbers are dropped; bad indexes ignored');
  const tr = cleanAssistInput('thesis_review', { chapters: Array(20).fill({ title: 'Chapter', text: 'z'.repeat(9000) }) });
  check(assistPrompt(tr).user.length < 50000, 'final review: a whole thesis is trimmed to fit the free Cloudflare model');
  check(normalizeAssist(cleanAssistInput('thesis_review', { chapters: [{ title: 'Results', text: 'x' }] }), { overall: 'OK', issues: [{ chapter: 'Results', severity: 'high', issue: 'Numbers differ from abstract' }] }).result.issues[0].severity === 'high', 'thesis review issues normalised');
  check(assistOrder(['workers_ai', 'groq', 'gemini'], 30000).join() === 'gemini,workers_ai' && assistOrder(['gemini'], 2000).join() === 'gemini' && assistOrder(['workers_ai'], 70000).join() === '' && !assistOrder(['groq', 'openrouter', 'gemini', 'workers_ai'], 2000).includes('groq'), 'AI help (thesis text): Gemini first, Cloudflare Workers AI as backup; no other provider');
  // handler: auto provider with fallback
  let BRAIN = null;
  const mkDb = (usage = {}) => { const calls = []; return { calls, rpc: async (fn, args) => { calls.push({ fn, args });
    if (fn === 'thesis_brain_context') return BRAIN ? { data: BRAIN, error: null } : { data: null, error: { message: 'function public.thesis_brain_context does not exist' } };
    if (fn === 'is_ocued_admin') return { data: true, error: null }; if (fn === 'orie_ai_usage_today') return { data: usage, error: null }; return { data: null, error: null }; } }; };
  const call = async (body, fetchImpl, envO = KEYS, usage) => { const db = mkDb(usage); const res = await handleOrieAi(new Request('https://fn.test/orie-ai', { method: 'POST', headers: { origin: 'https://ocued.test', authorization: 'Bearer jwt' }, body: JSON.stringify(body) }), { env: env(envO), fetch: fetchImpl, createUserClient: () => db }); return { status: res.status, body: await res.json(), db }; };
  const body = { action: 'run', ai_opt_in: true, task: 'assist', stage: 'stats_recommend', provider: 'auto', input: { question: 'Is IOP lower after SLT?', variables: [{ name: 'iop_pre', type: 'continuous' }] } };
  let f = fakeFetch(url => url.includes('googleapis') ? geminiOk('{"recommendations":[{"test":"Paired t-test","why":"before/after"}]}') : cfOk('{}'));
  let r = await call(body, f);
  check(r.status === 200 && r.body.provider === 'gemini' && f.calls.length === 1 && f.calls.every(c => c.url.includes('googleapis')) && r.body.result.recommendations[0].test === 'Paired t-test', 'auto: thesis help answered by Gemini first (owner decision 2026-12-22)', JSON.stringify(r.body).slice(0, 300));
  f = fakeFetch(url => url.includes('googleapis') ? jsonRes(503, {}) : cfOk('{"recommendations":[{"test":"Paired t-test","why":"before/after"}]}'));
  r = await call(body, f);
  check(r.status === 200 && r.body.provider === 'workers_ai' && f.calls.some(c => c.url.includes('api.cloudflare.com')), 'auto: Gemini busy -> Cloudflare Workers AI answers as backup', JSON.stringify(r.body).slice(0, 300));
  check(r.db.calls.filter(c => c.fn === 'orie_ai_record_usage').map(c => c.args.p_status).join() === 'error,ok' && r.db.calls.every(c => c.fn !== 'orie_ai_record_usage' || (c.args.p_task === 'assist' && c.args.p_stage === 'stats_recommend')), 'auto: both attempts (Gemini busy, then backup) recorded under assist');
  f = fakeFetch(() => jsonRes(500, {}));
  r = await call(body, f);
  check(r.status === 424 && r.body.tried.length === 2 && f.calls.every(c => c.url.includes('googleapis') || c.url.includes('api.cloudflare.com')), 'auto: both free AIs fail -> clear error listing both');
  f = fakeFetch(() => geminiOk('{"recommendations":[{"test":"Paired t-test","why":"before/after"}]}'));
  r = await call(body, f, { ...KEYS, ORIE_CLOUDFLARE_AI_TOKEN: '' });
  check(r.status === 200 && r.body.provider === 'gemini', 'auto: Cloudflare not set up -> Gemini alone answers');
  f = fakeFetch(() => geminiOk('{}'));
  r = await call(body, f, { ...KEYS, ORIE_CLOUDFLARE_AI_TOKEN: '', ORIE_GEMINI_API_KEY: '', GEMINI_API_KEY: '' });
  check(r.status === 503 && /GEMINI_API_KEY/.test(r.body.error) && f.calls.length === 0, 'auto: no AI set up -> clear message, nothing sent');
  r = await call({ ...body, stage: 'text_polish', input: { paragraphs: Array(30).fill('Word '.repeat(560)) } }, fakeFetch(() => cfOk('{}')));
  check(r.status === 400 && /one chapter|one section/.test(r.body.error), 'auto: very long text -> asks for one chapter or section');
  r = await call(body, fakeFetch(() => openaiOk('{}')), KEYS, { gemini: 40, groq: 40, openrouter: 40, workers_ai: 40 });
  check(r.status === 429 && r.body.kind === 'limit', 'auto: all AIs at the ceiling -> 429, nothing sent');
  // Thesis Brain: the team's instructions and best-matching notes are added to every AI help call
  check(brainScope('chapter_draft') === 'writing' && brainScope('citation_plan') === 'references' && brainScope('sample_size_help') === 'statistics' && brainScope('thesis_review') === 'review' && brainScope('selection_plan') === 'topics', 'thesis brain: each AI help kind has its scope');
  check(brainQuery(cleanAssistInput('chapter_draft', { chapter_title: 'Review of Literature', thesis_title: 'IOP after Nd:YAG capsulotomy', existing: 'x'.repeat(5000) })) === 'Review of Literature IOP after Nd:YAG capsulotomy', 'thesis brain: search words come from titles, never the chapter text');
  const bctx = cleanBrain({ instructions: [{ title: 'Language', content: 'British English' }, { title: '', content: 'no title' }], knowledge: [{ kind: 'example', title: 'Approved Methods', content: 'We studied 50 eyes.' }], verified: [{ title: 'YAG', content: 'IOP rises', citation: 'Real J. 2016.' }] });
  const breq = withBrain({ system: 'RULES', user: 'TASK', maxTokens: 10 }, bctx);
  check(bctx.instructions.length === 1 && breq.system.startsWith('RULES') && /integrity rules above always win[\s\S]*British English/.test(breq.system) && breq.user.endsWith('TASK') && /NOT citable sources/.test(breq.user) && /Approved example\] Approved Methods/.test(breq.user) && /Source: Real J/.test(breq.user),
    'thesis brain: instructions after the integrity rules; notes marked as non-citable reference material', breq);
  check(withBrain({ system: 'S', user: 'U' }, cleanBrain({})).user === 'U' && withBrain({ system: 'S', user: 'U' }, bctx, 30).user.length < 400, 'thesis brain: nothing added when empty; size budget respected');
  const std = cleanBrain({ instructions: [{ title: 'Order of authority', content: 'University first.', standard: true }], knowledge: [{ kind: 'protocol', title: 'Protocol: Materials and Methods', content: 'Sub-headings…', standard: true }] });
  const tctx = cleanThesisContext({ university: 'RGUHS', degree: 'MS Ophthalmology', rules: 'Chapters: Introduction, Aims… Reference style: Vancouver. Contact a@b.com', evil: 'x' });
  const sreq = withBrain({ system: 'RULES', user: 'TASK' }, std, 9000, tctx);
  check(/\(OcuEd standard\) Order of authority/.test(sreq.system) && /University: RGUHS\. Degree: MS Ophthalmology\./.test(sreq.system) && /these win over the OcuEd standard/.test(sreq.system)
    && !/a@b\.com/.test(sreq.system) && /\[OcuEd standard protocol\] Protocol: Materials and Methods/.test(sreq.user), 'thesis brain: standard labelled; university rules added and win; contact details removed', sreq);
  check(cleanThesisContext(null) === null && cleanThesisContext({}) === null && withBrain({ system: 'S', user: 'U' }, cleanBrain({}), 9000, tctx).system.includes('RGUHS'), 'thesis brain: university layer alone still added');
  BRAIN = { instructions: [{ title: 'Tests', content: 'Always mention normality testing first.' }], knowledge: [{ kind: 'knowledge', title: 'SLT note', content: 'SLT lowers IOP.' }], verified: [] };
  f = fakeFetch(url => url.includes('googleapis') ? geminiOk('{"recommendations":[{"test":"Paired t-test","why":"before/after"}]}') : cfOk('{"recommendations":[{"test":"Paired t-test","why":"before/after"}]}'));
  r = await call({ ...body, context: { university: 'Demo University', rules: 'Vancouver' } }, f);
  const sent = JSON.stringify(f.calls[0].body);
  check(r.status === 200 && /normality testing first/.test(sent) && /SLT note/.test(sent) && /Demo University/.test(sent) && r.body.brain.instructions === 1 && r.body.brain.notes.join() === 'SLT note'
    && r.db.calls.find(c => c.fn === 'thesis_brain_context').args.p_scope === 'statistics', 'thesis brain: handler adds it and says what was used', r.body);
  f = fakeFetch(url => url.includes('googleapis') ? geminiOk('{"recommendations":[{"test":"Paired t-test","why":"x"}]}') : cfOk('{"recommendations":[{"test":"Paired t-test","why":"x"}]}'));
  r = await call({ ...body, use_brain: false }, f);
  check(r.status === 200 && !/normality testing/.test(JSON.stringify(f.calls[0].body)) && !r.db.calls.some(c => c.fn === 'thesis_brain_context'), 'thesis brain: can be switched off for one request');
  BRAIN = null;
  // Thesis AI uses the same free engine
  const tf = fakeFetch(url => url.includes('googleapis') ? geminiOk('Gemini text') : cfOk('Draft text'));
  const tp = orieProvider(env(KEYS), { fetch: tf });
  const out = await tp.generate({ system: 's', prompt: 'p', maxTokens: 9000 });
  check(out.text === 'Gemini text' && out.provider === 'orie:gemini', 'Thesis AI "orie" provider: Gemini first (owner decision 2026-12-22)', out);
  let te = null; try { await orieProvider(env({ ...KEYS, ORIE_CLOUDFLARE_AI_TOKEN: '', ORIE_GEMINI_API_KEY: '', GEMINI_API_KEY: '' }), { fetch: tf }).generate({ system: 's', prompt: 'p' }); } catch (e) { te = e; }
  check(te && te.kind === 'config' && tf.calls.length === 1, 'Thesis AI with no AI set up: refused, nothing sent');
  check(getProvider(env({ OCUED_AI_PROVIDER: 'orie', ...KEYS })).name === 'orie', 'OCUED_AI_PROVIDER=orie selects the free engine for Thesis AI');
  let pe = null; try { await orieProvider(env({})).generate({ system: 's', prompt: 'p' }); } catch (e) { pe = e; } check(pe && pe.kind === 'config', '"orie" provider without keys -> config error');
}

console.log(`RESULT orie ai council: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
