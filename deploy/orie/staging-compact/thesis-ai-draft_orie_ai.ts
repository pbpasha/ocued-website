// ORIE AI engine, compact subset for Thesis AI (thesis-ai-draft). docs/orie/AI_COUNCIL.md.
// Owner decision 2026-12-18: thesis text is private material, so this subset can ONLY call
// Cloudflare Workers AI (free; Cloudflare states it does not train on this content).
// Gemini, Groq and OpenRouter code is not included here at all.
import { checkUrl, isPrivateAddress } from './net.ts';

export type ProviderId = 'gemini' | 'groq' | 'workers_ai' | 'openrouter';
export const PROVIDER_IDS: ProviderId[] = ['gemini', 'groq', 'workers_ai', 'openrouter'];
export const ACTIVE_PROVIDERS: ProviderId[] = ['workers_ai'];
export const PRIVATE_PROVIDERS: ProviderId[] = ['workers_ai'];
const HOST = 'api.cloudflare.com';
const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export interface AiEnv { get(name: string): string | undefined }
export interface AiNetDeps { fetch: typeof fetch; resolve?: (host: string) => Promise<string[]> }
export class AiError extends Error {
  kind: string; provider: ProviderId | null;
  constructor(kind: string, message: string, provider: ProviderId | null = null) { super(message); this.name = 'AiError'; this.kind = kind; this.provider = provider; }
}
function secret(env: AiEnv, ...names: string[]): string { for (const n of names) { const v = (env.get(n) || '').trim(); if (v) return v; } return ''; }
function workersConfig(env: AiEnv) {
  const model = (env.get('ORIE_WORKERS_AI_MODEL') || DEFAULT_MODEL).trim();
  const key = secret(env, 'ORIE_CLOUDFLARE_AI_TOKEN', 'CLOUDFLARE_AI_TOKEN');
  const account = secret(env, 'ORIE_CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ACCOUNT_ID');
  let problem: string | null = null;
  if (!key) problem = 'No Cloudflare Workers AI token has been added.';
  else if (!/^[0-9a-f]{32}$/i.test(account)) problem = 'Set ORIE_CLOUDFLARE_ACCOUNT_ID (32 hexadecimal characters).';
  else if (!/^@(cf|hf)\/[A-Za-z0-9._:/@-]{1,100}$/.test(model)) problem = 'Workers AI model names start with @cf/ or @hf/.';
  return { id: 'workers_ai' as ProviderId, label: 'Cloudflare Workers AI', model, configured: !problem, problem, key, account };
}
export function providerConfigs(env: AiEnv) { const { key: _k, account: _a, ...pub } = workersConfig(env); return [pub]; }
export async function generate(env: AiEnv, id: ProviderId, req: { system: string; user: string; maxTokens?: number; temperature?: number }, deps: AiNetDeps) {
  if (id !== 'workers_ai') throw new AiError('config', 'Thesis text goes only to Cloudflare Workers AI.', id);
  const cfg = workersConfig(env);
  if (!cfg.configured) throw new AiError('config', cfg.problem || 'Not configured.', id);
  const maxTokens = Math.max(64, Math.min(req.maxTokens ?? 2048, 4096)); const temperature = Math.max(0, Math.min(req.temperature ?? 0.4, 1));
  let u: URL;
  try { u = checkUrl(`https://${HOST}/client/v4/accounts/${cfg.account}/ai/run/${cfg.model}`, [HOST]); } catch { throw new AiError('config', 'Refused address.', id); }
  if (deps.resolve) { let a: string[] = []; try { a = await deps.resolve(u.hostname); } catch { throw new AiError('upstream', 'Could not resolve Cloudflare.', id); } if (!a.length || a.some(isPrivateAddress)) throw new AiError('config', 'Private address refused.', id); }
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 55_000);
  let j: any;
  try {
    let res: Response;
    try { res = await deps.fetch(u.toString(), { method: 'POST', redirect: 'manual', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', Authorization: `Bearer ${cfg.key}` }, body: JSON.stringify({ messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }], max_tokens: maxTokens, temperature }) }); }
    catch { throw new AiError(ctrl.signal.aborted ? 'timeout' : 'upstream', 'The request to Cloudflare failed.', id); }
    const st = res.status;
    if (st === 429) throw new AiError('quota', 'The free daily Cloudflare AI allowance is used up for now.', id);
    if (st === 402) throw new AiError('refused', 'Cloudflare asked for payment. Refused: free tiers only.', id);
    if (st === 401 || st === 403) throw new AiError('config', 'Cloudflare rejected the token.', id);
    if (st < 200 || st >= 300) throw new AiError('upstream', `Cloudflare answered HTTP ${st}.`, id);
    const text = await res.text(); if (text.length > 1_500_000) throw new AiError('upstream', 'Answer too large.', id);
    try { j = JSON.parse(text); } catch { throw new AiError('upstream', 'The answer was not JSON.', id); }
  } finally { clearTimeout(timer); }
  if (j && j.success === false) throw new AiError('quota', 'Workers AI refused the request or its free allocation is used up.', id);
  const r = j?.result?.response; const text = typeof r === 'string' ? r : r && typeof r === 'object' ? JSON.stringify(r) : '';
  if (!text.trim()) throw new AiError('bad_output', 'Workers AI returned an empty answer.', id);
  return { provider: id, model: cfg.model, text, truncated: false, usage: null as null | { input?: number; output?: number } };
}
