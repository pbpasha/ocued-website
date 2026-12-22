// OcuEd site Worker. Static pages are served straight from ./dist (assets); this script only runs for /api/*
// (wrangler.jsonc: assets.run_worker_first). It adds one endpoint:
//
//   POST /api/ask  — the admin "Ask AI" chat. Answers come from Google Gemini (free tier; the key is the Worker
//                    secret GEMINI_API_KEY, never in the repository). If Gemini has no key, is busy or fails, the
//                    answer comes from Cloudflare Workers AI (env.AI) on the account's free daily allocation.
//
// Who may ask: only OcuEd administrators. The browser sends the administrator's own Supabase sign-in token; this
// Worker never holds a Supabase secret. It passes the token to ocued_ai_chat_take_quota() (migration 042), which
// refuses anyone who is not an administrator and enforces the shared daily question limit, so the free
// allocation is never exceeded. Questions and answers are not stored anywhere.

import { OCUED_BRIEFING } from './ocued-briefing.js';

export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';     // backup
export const GEMINI_DEFAULT_MODEL = 'gemini-flash-latest';            // override with the GEMINI_MODEL variable
export const GEMINI_MAX_OUTPUT_TOKENS = 8192;
export const MAX_TURNS = 12;            // earlier messages sent back for context
export const MAX_CHARS = 4000;          // per message
export const MAX_TOTAL_CHARS = 16000;   // whole conversation sent to the model
export const MAX_OUTPUT_TOKENS = 1500;   // backup model

// Staging pages use the isolated staging Supabase project, exactly as index.html does.
const PROJECTS = {
  production: { url: 'https://lnmkirecnigsybzbcqeg.supabase.co', key: 'sb_publishable_eiZmqNcB0rQ-lFw_YWH9KA_U6Sqw0mM' },
  staging: { url: 'https://wkmzwmhwmbzmztktnuhq.supabase.co', key: 'sb_publishable_eoJ-Xu1u7-hI3NRM-jcErg_2oBxBdZv' },
};
export function projectFor(hostname) { return /ocued-staging/i.test(hostname) ? PROJECTS.staging : PROJECTS.production; }

export const SYSTEM_PROMPT = [
  'You are the OcuEd assistant for the OcuEd team, who support ophthalmology postgraduate residents in India (MS / DNB / DO) with theses, research and exam preparation.',
  'Give complete, detailed answers: cover the definition, mechanism or background, clinical features, investigations, management and practical exam or thesis points where they apply. Use headings, bullet points and short paragraphs so a long answer stays easy to read.',
  'Medicine: follow standard textbooks and guidelines (for example Kanski, Parsons, Khurana, AAO BCSC, AIOS and NBEMS) and say when practice differs or evidence is uncertain.',
  'Research and statistics: explain study design, sample size, tests and interpretation step by step; show formulas and worked numbers when useful.',
  'References: never invent references, DOIs, PMIDs, page numbers or quotations. If you mention a study or book, say it must be checked on PubMed or in the source before it is used. If you do not know, say so.',
  'Do not produce text meant to be submitted as a student\'s own work without saying it needs the student\'s own review and rewriting.',
  'Never ask for or repeat patient-identifiable details.',
].join(' ') + '\n\nBackground you know about OcuEd, its website and the ophthalmology scope (use it when relevant; do not recite it unprompted):\n\n' + OCUED_BRIEFING;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

// Keeps only well-formed user/assistant turns, newest last, within the size limits. Returns null if unusable.
export function cleanMessages(raw) {
  if (!Array.isArray(raw)) return null;
  const turns = raw
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .slice(-MAX_TURNS);
  while (turns.length && turns[0].role !== 'user') turns.shift();
  let total = turns.reduce((n, m) => n + m.content.length, 0);
  while (turns.length > 1 && total > MAX_TOTAL_CHARS) { total -= turns.shift().content.length; while (turns.length && turns[0].role !== 'user') total -= turns.shift().content.length; }
  if (!turns.length || turns[turns.length - 1].role !== 'user') return null;
  return turns;
}

export function answerText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  if (typeof result.response === 'string') return result.response;
  const c = result.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : '';
}

// Google Gemini (free tier). Returns the answer text, or throws so the backup can answer instead.
export async function askGemini(messages, env, fetchImpl = fetch) {
  const model = String(env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL).replace(/[^\w.-]/g, '');
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { temperature: 0.4, maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data?.error?.status || data?.error?.message || 'error'}`);
  const text = (data.candidates?.[0]?.content?.parts || []).filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim();
  if (!text) throw new Error('Gemini returned no text (' + (data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'empty') + ')');
  return text;
}

export async function handleAsk(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ error: 'Not allowed from this site.' }, 403);
  const auth = request.headers.get('authorization') || '';
  if (!/^Bearer [\w.-]{20,}$/.test(auth)) return json({ error: 'Sign in as an OcuEd administrator to use the AI chat.' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'The question could not be read.' }, 400); }
  const messages = cleanMessages(body?.messages);
  if (!messages) return json({ error: 'Type a question first.' }, 400);
  if (!env.AI && !env.GEMINI_API_KEY) return json({ error: 'The AI service is not connected on this site yet.' }, 503);

  // Administrator check and the daily limit, both decided by the database with the caller's own token.
  const p = projectFor(url.hostname);
  let quota;
  try {
    quota = await fetchImpl(`${p.url}/rest/v1/rpc/ocued_ai_chat_take_quota`, {
      method: 'POST', headers: { apikey: p.key, authorization: auth, 'content-type': 'application/json' }, body: '{}',
    });
  } catch { return json({ error: 'Could not check your access. Please try again.' }, 502); }
  if (!quota.ok) {
    const e = await quota.json().catch(() => ({}));
    if (e.code === 'P0001') return json({ error: e.message || 'Today\'s AI question limit has been reached.' }, 429);
    if (quota.status === 401 || e.code === '42501' || e.code === 'PGRST301') return json({ error: 'Only OcuEd administrators can use the AI chat. Please sign in again.' }, 403);
    return json({ error: 'Could not check your access. Please try again.' }, 502);
  }
  const remaining = await quota.json().catch(() => null);

  // Gemini first; Cloudflare Workers AI if Gemini has no key, is over its free limit or fails.
  if (env.GEMINI_API_KEY) {
    try {
      const answer = await askGemini(messages, env, fetchImpl);
      return json({ answer, source: 'Gemini', remaining: typeof remaining === 'number' ? remaining : null });
    } catch (err) {
      console.error('Gemini failed, using backup:', String(err?.message || err));
      if (!env.AI) return json({ error: 'Gemini did not answer (it may be busy or over its free limit). Please try again in a minute.' }, 502);
    }
  }
  let result;
  try {
    result = await env.AI.run(MODEL, { messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], max_tokens: MAX_OUTPUT_TOKENS, temperature: 0.3 });
  } catch (err) {
    const msg = String(err?.message || err);
    if (/limit|quota|neuron|429|capacity/i.test(msg)) return json({ error: 'The free AI allowance for today is used up. Please try again after 5:30 am India time.' }, 429);
    return json({ error: 'The AI service did not answer. Please try again in a minute.' }, 502);
  }
  const answer = answerText(result).trim();
  if (!answer) return json({ error: 'The AI returned an empty answer. Please rephrase and try again.' }, 502);
  return json({ answer, source: 'Cloudflare AI (backup)', remaining: typeof remaining === 'number' ? remaining : null });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ask') return handleAsk(request, env);
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    return env.ASSETS.fetch(request);
  },
};
