// Request handler for the thesis-ai-draft Edge Function (admin-only AI drafting).
// Dependencies are injected so the same code is tested in Node with fakes
// (tests/production/production_core.test.mjs) and served by Deno in production.
//
// Security model:
//   * The caller's own JWT is forwarded to Supabase, so every read and write below
//     runs under RLS as that user. Only OcuEd administrators can read production
//     tables or insert versions (migration 003). No service-role key is used.
//   * is_ocued_admin() is checked first, before any AI provider call (no cost
//     incurred for non-admins).
//   * The draft is stored as a NEW, UNAPPROVED version. Approval happens only in
//     prod_review_version(), by a human, with attestation.
//   * The prompt contains no student name, email, phone or institution.
import { buildDraftPrompt, ProviderError, type AIProvider, validateDraft } from '../_shared/thesis_production.ts';

// Minimal shape of the supabase-js client used here.
type Result<T> = { data: T | null; error: { message: string; code?: string } | null };
export interface DbClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Result<unknown>>;
  from(table: string): any;
}
export interface Deps {
  env: { get(name: string): string | undefined };
  createUserClient(authHeader: string, supabaseUrl: string, publishableKey: string): DbClient;
  getProvider(env: Deps['env']): AIProvider;
  log?: (...args: unknown[]) => void;
}

// The browser-safe project key used to talk to Supabase as the caller.
// Supabase provides SUPABASE_ANON_KEY (legacy) or SUPABASE_PUBLISHABLE_KEYS (JSON, new API keys);
// OCUED_SUPABASE_PUBLISHABLE_KEY can be set by hand if neither is present. Never a secret/service key.
export function publishableKey(env: Deps['env']): string | null {
  const legacy = env.get('SUPABASE_ANON_KEY');
  if (legacy) return legacy;
  const keys = env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys);
      if (typeof parsed === 'string') return parsed;
      if (parsed && typeof parsed === 'object') {
        const v = (parsed as Record<string, unknown>).default ?? Object.values(parsed)[0];
        if (typeof v === 'string' && v) return v;
      }
    } catch { if (keys.startsWith('sb_publishable_')) return keys; }
  }
  return env.get('OCUED_SUPABASE_PUBLISHABLE_KEY') || null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

export async function handleDraftRequest(req: Request, deps: Deps): Promise<Response> {
  const allowed = (deps.env.get('OCUED_ALLOWED_ORIGINS') || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get('origin');
  const cors = corsHeaders(origin, allowed);
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  const log = deps.log ?? (() => {});

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  // Browsers always send Origin: only listed sites may call this function (fail closed when unset).
  if (origin && !allowed.includes(origin)) {
    return json(403, { error: allowed.length ? 'Origin not allowed.' : 'OCUED_ALLOWED_ORIGINS is not configured for this function.' });
  }

  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in as an OcuEd administrator.' });
  const supabaseUrl = deps.env.get('SUPABASE_URL');
  const key = publishableKey(deps.env);
  if (!supabaseUrl || !key) {
    log('missing SUPABASE_URL or publishable key');
    return json(503, { error: 'The function is missing its Supabase configuration (see docs/AI_ENGINE.md).', kind: 'config' });
  }
  const db = deps.createUserClient(auth, supabaseUrl, key);

  const admin = await db.rpc('is_ocued_admin');
  if (admin.error || admin.data !== true) return json(403, { error: 'Administrator access required.' });

  let body: { stage_id?: unknown; instructions?: unknown; reopen?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'Send a JSON body.' }); }
  const stageId = String(body.stage_id ?? '');
  if (!UUID_RE.test(stageId)) return json(400, { error: 'stage_id must be a UUID.' });
  const instructions = typeof body.instructions === 'string' ? body.instructions.trim().slice(0, 4000) : '';

  const stage = await db.from('production_stages').select('id,stage_key,project_id,inputs,status').eq('id', stageId).maybeSingle();
  if (stage.error) { log('stage load', stage.error); return json(500, { error: 'Could not load the stage.' }); }
  if (!stage.data) return json(404, { error: 'Stage not found.' });
  if (stage.data.status === 'approved' && body.reopen !== true) {
    return json(409, { error: 'This stage is approved. Confirm that you want to reopen it with a new draft.' });
  }

  const project = await db.from('production_projects').select('id,title,request_id').eq('id', stage.data.project_id).maybeSingle();
  if (project.error || !project.data) return json(500, { error: 'Could not load the project.' });
  const request = await db.from('thesis_requests').select('service_type,thesis_topic,requirements').eq('id', project.data.request_id).maybeSingle();
  if (request.error) return json(500, { error: 'Could not load the thesis request.' });

  const approved = await db.from('production_stages').select('stage_key,position,approved_version_id')
    .eq('project_id', project.data.id).eq('status', 'approved').order('position', { ascending: true });
  const approvedRows = (approved.data || []).filter((s: any) => s.stage_key !== stage.data.stage_key && s.approved_version_id);
  let approvedStages: { key: string; title: string; content: string }[] = [];
  if (approvedRows.length) {
    const vers = await db.from('production_versions').select('id,content').in('id', approvedRows.map((s: any) => s.approved_version_id));
    const byId = new Map((vers.data || []).map((v: any) => [v.id, v.content]));
    approvedStages = approvedRows.map((s: any) => ({ key: s.stage_key, title: s.stage_key.replace(/_/g, ' '), content: String(byId.get(s.approved_version_id) || '') }));
  }
  const refs = await db.from('production_references').select('citation,doi,pmid,url')
    .eq('project_id', project.data.id).eq('verification_status', 'verified');
  const verifiedReferences = refs.data || [];

  const prompt = buildDraftPrompt({
    stageKey: stage.data.stage_key,
    projectTitle: project.data.title,
    serviceType: request.data?.service_type ?? null,
    requirements: request.data?.requirements ?? null,
    stageBrief: typeof stage.data.inputs?.brief === 'string' ? stage.data.inputs.brief : null,
    adminInstructions: instructions || null,
    approvedStages,
    verifiedReferences,
  });

  let result;
  try {
    const provider = deps.getProvider(deps.env);
    result = await provider.generate(prompt);
  } catch (error) {
    if (error instanceof ProviderError) {
      const status = error.kind === 'config' ? 503 : error.kind === 'upstream' ? 502 : 422;
      return json(status, { error: error.message, kind: error.kind });
    }
    log('provider failure', error);
    return json(502, { error: 'The AI provider could not produce a draft.' });
  }

  const validation = {
    ...validateDraft(result.text, verifiedReferences),
    provider: result.provider,
    model: result.model,
    stop_reason: result.stopReason,
    usage: result.usage ?? null,
    generated_at: new Date().toISOString(),
  };
  const saved = await db.from('production_versions')
    .insert({ stage_id: stageId, source: 'ai', content: result.text, ai_provider: result.provider, ai_model: result.model, validation })
    .select('id,version_no,validation').single();
  if (saved.error || !saved.data) { log('version insert', saved.error); return json(500, { error: 'The draft was generated but could not be saved.' }); }

  return json(200, {
    version_id: saved.data.id,
    version_no: saved.data.version_no,
    validation: saved.data.validation,
    note: 'Saved as an unapproved AI-assisted draft. A human must review and approve it.',
  });
}
