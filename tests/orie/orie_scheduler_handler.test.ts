import { handleConferenceScheduler, type SchedulerDeps } from '../../supabase/functions/orie-conference-scheduler/handler.ts';

function fixture(due: unknown[] = [], startError: { message: string; code?: string } | null = null) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let serviceClients = 0;
  const deps: SchedulerDeps = {
    env: { get: (name: string) => ({
      ORIE_SCHEDULER_SECRET: 'a-long-test-secret-value',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-key',
    } as Record<string, string>)[name] },
    createUserClient: () => { throw new Error('scheduler must not create a user JWT client'); },
    createServiceClient: () => {
      serviceClients++;
      return { rpc: (name, args = {}) => {
        calls.push({ name, args });
        if (name === 'orie_scheduled_due_sources') return Promise.resolve({ data: due, error: null });
        if (name === 'orie_start_scan' && startError) return Promise.resolve({ data: null, error: startError });
        throw new Error('unexpected RPC: ' + name);
      } };
    },
    fetch: async () => { throw new Error('no upstream request expected in this test'); },
    log: () => {},
  };
  return { deps, calls, clients: () => serviceClients };
}

Deno.test('scheduler rejects a missing or incorrect secret before creating a database client', async () => {
  const f = fixture();
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-scheduler-secret': 'wrong' }, body: '{}',
  }), f.deps);
  if (response.status !== 401 || f.clients() !== 0) throw new Error('invalid secret was not rejected before DB access');
});

Deno.test('scheduler selects due sources with the bounded limit and exits cleanly when none are due', async () => {
  const f = fixture();
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-scheduler-secret': 'a-long-test-secret-value' }, body: '{}',
  }), f.deps);
  const body = await response.json();
  if (response.status !== 200 || f.calls.length !== 1 || f.calls[0].name !== 'orie_scheduled_due_sources'
      || f.calls[0].args.p_limit !== 3 || body.processed !== 0) {
    throw new Error('due-source selection was not bounded or empty result was mishandled');
  }
});

Deno.test('scheduler uses the scheduled trigger and reports a DB refusal without fetching or publishing', async () => {
  const f = fixture([{ id: 'source-1', name: 'Test source' }], { code: '42501', message: 'source is no longer enabled' });
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-scheduler-secret': 'a-long-test-secret-value' }, body: '{}',
  }), f.deps);
  const body = await response.json();
  if (response.status !== 200 || f.calls.length !== 2 || f.calls[1].name !== 'orie_start_scan'
      || f.calls[1].args.p_trigger_kind !== 'scheduled' || body.outcomes[0].status !== 'skipped') {
    throw new Error('scheduled scan did not use the protected DB path');
  }
});
