// Shared request plumbing for the ORIE Edge Functions: origin / CORS, the caller's JWT, the publishable key,
// and the administrator check that MUST pass before any external request is made.
// Same rules as thesis-ai-draft (docs/AI_ENGINE.md): the caller's own JWT is forwarded so every database call
// runs under RLS as that user; no service-role or secret key is ever read.
type Result<T> = { data: T | null; error: { message: string; code?: string } | null };
export interface DbClient { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Result<any>> }
export interface EdgeEnv { get(name: string): string | undefined }
export interface EdgeDeps {
  env: EdgeEnv;
  createUserClient(authHeader: string, supabaseUrl: string, publishableKey: string): DbClient;
  fetch: typeof fetch;
  resolve?: (host: string) => Promise<string[]>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  log?: (...a: unknown[]) => void;
}

export function publishableKey(env: EdgeEnv): string | null {
  const legacy = env.get('SUPABASE_ANON_KEY');
  if (legacy) return legacy;
  const keys = env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (keys) {
    try {
      const p = JSON.parse(keys);
      if (typeof p === 'string') return p;
      if (p && typeof p === 'object') { const v = (p as Record<string, unknown>).default ?? Object.values(p)[0]; if (typeof v === 'string' && v) return v; }
    } catch { if (keys.startsWith('sb_publishable_')) return keys; }
  }
  return env.get('OCUED_SUPABASE_PUBLISHABLE_KEY') || null;
}

export interface Gate { ok: true; db: DbClient; json: (s: number, b: unknown) => Response; cors: Record<string, string> }
export interface Refusal { ok: false; response: Response }

// Everything before the first external call: method, origin, login, configuration, administrator.
export async function adminGate(req: Request, deps: EdgeDeps): Promise<Gate | Refusal> {
  // The production Cloudflare Workers hostname is explicitly trusted. Additional exact
  // origins may be configured per project; never use a wildcard for this admin-only API.
  const configured = (deps.env.get('OCUED_ALLOWED_ORIGINS') || '').split(',').map(s => s.trim()).filter(Boolean);
  const allowed = [...new Set(['https://ocued-site.eeyeboizz.workers.dev', ...configured])];
  const origin = req.headers.get('origin');
  const cors: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin',
  };
  if (origin && allowed.includes(origin)) cors['Access-Control-Allow-Origin'] = origin;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
  const no = (r: Response): Refusal => ({ ok: false, response: r });
  if (req.method === 'OPTIONS') {
    if (origin && !allowed.includes(origin)) return no(json(403, { error: 'Origin not allowed. Add this exact site origin to OCUED_ALLOWED_ORIGINS.' }));
    return no(new Response(null, { status: 204, headers: cors }));
  }
  if (req.method !== 'POST') return no(json(405, { error: 'Method not allowed' }));
  if (origin && !allowed.includes(origin)) return no(json(403, { error: 'Origin not allowed. Add this exact site origin to OCUED_ALLOWED_ORIGINS.' }));
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return no(json(401, { error: 'Sign in as an OcuEd administrator.' }));
  const url = deps.env.get('SUPABASE_URL'); const key = publishableKey(deps.env);
  if (!url || !key) return no(json(503, { error: 'The function is missing its Supabase configuration.', kind: 'config' }));
  const db = deps.createUserClient(auth, url, key);
  const admin = await db.rpc('is_ocued_admin');
  if (admin.error || admin.data !== true) return no(json(403, { error: 'Administrator access required.' }));
  return { ok: true, db, json, cors };
}

export async function readJson(req: Request, max = 20_000): Promise<Record<string, unknown> | null> {
  try {
    const t = await req.text();
    if (t.length > max) return null;
    const v = JSON.parse(t);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
