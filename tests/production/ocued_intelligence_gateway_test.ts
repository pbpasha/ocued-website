import { handleIntelligence } from '../../supabase/functions/ocued-intelligence/handler.ts';

const ORIGIN = 'https://ocued.example';
const envValues: Record<string, string> = {
  OCUED_ALLOWED_ORIGINS: ORIGIN,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-publishable-key',
};
function makeDeps(isAdmin: boolean, db?: any) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      env: { get: (key: string) => envValues[key] },
      createUserClient: (auth: string) => {
        calls.push('client:' + auth);
        return db ?? { rpc: async (name: string) => {
          calls.push('rpc:' + name);
          return { data: name === 'is_ocued_admin' && isAdmin, error: null };
        }, from: () => { throw new Error('unexpected query'); } };
      },
      fetch: fetch,
    },
  };
}
function request(body: unknown, auth = 'Bearer test-jwt') {
  return new Request('https://edge.example/ocued-intelligence', {
    method: 'POST',
    headers: { authorization: auth, origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
Deno.test('rejects anonymous callers before database access', async () => {
  const { deps, calls } = makeDeps(true);
  const response = await handleIntelligence(request({ action: 'dashboard_summary' }, ''), deps as any);
  if (response.status !== 401 || calls.length !== 0) throw new Error('anonymous caller was not rejected before DB access');
});
Deno.test('rejects non-admin users before data queries', async () => {
  const { deps, calls } = makeDeps(false);
  const response = await handleIntelligence(request({ action: 'dashboard_summary' }), deps as any);
  if (response.status !== 403 || calls.filter(x => x.startsWith('rpc:')).length !== 1) throw new Error('non-admin gate failed');
});
Deno.test('rejects unknown actions and extra fields', async () => {
  const { deps } = makeDeps(true);
  const unknown = await handleIntelligence(request({ action: 'run_sql' }), deps as any);
  const extra = await handleIntelligence(request({ action: 'dashboard_summary', sql: 'select 1' }), deps as any);
  if (unknown.status !== 400 || extra.status !== 400) throw new Error('strict action allowlist failed');
});
Deno.test('rejects oversized request bodies', async () => {
  const { deps } = makeDeps(true);
  const response = await handleIntelligence(request({ action: 'dashboard_summary', padding: 'x'.repeat(5000) }), deps as any);
  if (response.status !== 400) throw new Error('oversized body was not rejected');
});
Deno.test('admin dashboard returns only aggregate metadata', async () => {
  const query = {
    select: () => query, eq: () => query, order: () => query, limit: () => query,
    then: (resolve: any) => Promise.resolve(resolve({ data: [{ status: 'submitted' }], count: 1, error: null })),
  };
  const db = {
    rpc: async () => ({ data: true, error: null }),
    from: () => query,
  };
  const { deps } = makeDeps(true, db);
  const response = await handleIntelligence(request({ action: 'dashboard_summary' }), deps as any);
  const body = await response.json();
  if (response.status !== 200 || body.data.totals.thesis_requests !== 1) throw new Error('dashboard summary failed');
  if ('student_email' in body.data || 'student_phone' in body.data) throw new Error('personal data leaked');
});

Deno.test('returns a flat generic error when a database read fails', async () => {
  const db = {
    rpc: async () => ({ data: true, error: null }),
    from: () => {
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query,
        then: (resolve: any) => Promise.resolve(resolve({ data: null, count: null, error: { message: 'private schema detail' } })),
      };
      return query;
    },
  };
  const { deps } = makeDeps(true, db);
  const response = await handleIntelligence(request({ action: 'dashboard_summary' }), deps as any);
  const body = await response.json();
  if (response.status !== 503 || body.error !== 'The requested status is temporarily unavailable.' || body.kind !== 'read_failed' || 'body' in body) {
    throw new Error('database failure response was not flat and generic');
  }
});
