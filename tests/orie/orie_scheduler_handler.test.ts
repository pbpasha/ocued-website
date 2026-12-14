import { handleConferenceScheduler, type SchedulerDeps } from '../../supabase/functions/orie-conference-scheduler/handler.ts';

const SECRET = 'a-long-test-hmac-secret-value-with-more-than-32-bytes';
const TICK = '00000000-0000-4000-8000-000000000001';
async function signature(timestamp: string, tickId = TICK): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + '.' + tickId)));
  return [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
}

function fixture(due: unknown[] = [], startError: { message: string; code?: string } | null = null, claimResult = true, claimError: { message: string; code?: string } | null = null) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let publicClients = 0;
  const deps: SchedulerDeps = {
    env: { get: (name: string) => ({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'test-publishable-key',
    } as Record<string, string>)[name] },
    createPublicClient: () => {
      publicClients++;
      return { rpc: (name, args = {}) => {
        calls.push({ name, args });
        if (name === 'orie_claim_scheduler_tick') return Promise.resolve({ data: claimResult, error: claimError });
        if (name === 'orie_scheduled_due_sources') return Promise.resolve({ data: due, error: null });
        if (name === 'orie_start_scheduled_scan' && startError) return Promise.resolve({ data: null, error: startError });
        throw new Error('unexpected RPC: ' + name);
      } };
    },
    fetch: async () => { throw new Error('no upstream request expected in this test'); },
    log: () => {},
  };
  return { deps, calls, clients: () => publicClients };
}

Deno.test('scheduler delegates HMAC verification to Vault-backed database claim', async () => {
  const f = fixture([], null, false, { code: '42501', message: 'Scheduler signature is invalid' });
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-timestamp': String(Math.floor(Date.now() / 1000)), 'x-orie-signature': '0'.repeat(64) },
    body: JSON.stringify({ tick_id: TICK }),
  }), f.deps);
  if (response.status !== 401 || f.clients() !== 1 || f.calls.length !== 1 || f.calls[0].name !== 'orie_claim_scheduler_tick') throw new Error('invalid HMAC was not rejected by the Vault-backed database claim');
});

Deno.test('scheduler rejects stale timestamps before database access', async () => {
  const f = fixture();
  const timestamp = String(Math.floor(Date.now() / 1000) - 600);
  const sig = await signature(timestamp);
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-timestamp': timestamp, 'x-orie-signature': sig },
    body: JSON.stringify({ tick_id: TICK }),
  }), f.deps);
  if (response.status !== 401 || f.clients() !== 0) throw new Error('stale HMAC timestamp was not rejected');
});

Deno.test('scheduler claims a valid tick and selects at most three due sources', async () => {
  const f = fixture();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = await signature(timestamp);
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-timestamp': timestamp, 'x-orie-signature': sig },
    body: JSON.stringify({ tick_id: TICK }),
  }), f.deps);
  const body = await response.json();
  if (response.status !== 200 || f.calls.length !== 2 || f.calls[0].name !== 'orie_claim_scheduler_tick'
      || f.calls[0].args.p_signature !== sig || f.calls[1].name !== 'orie_scheduled_due_sources'
      || f.calls[1].args.p_tick_id !== TICK || body.processed !== 0) {
    throw new Error('HMAC tick claim or bounded due-source selection failed');
  }
});

Deno.test('scheduler rejects a tick that the database says was already claimed', async () => {
  const f = fixture([], null, false);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = await signature(timestamp);
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-timestamp': timestamp, 'x-orie-signature': sig },
    body: JSON.stringify({ tick_id: TICK }),
  }), f.deps);
  if (response.status !== 409 || f.calls.length !== 1) throw new Error('replayed tick was not rejected');
});

Deno.test('scheduler uses the scheduled scan wrapper and reports a DB refusal without fetching or publishing', async () => {
  const f = fixture([{ id: 'source-1', name: 'Test source' }], { code: '42501', message: 'source is no longer enabled' });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = await signature(timestamp);
  const response = await handleConferenceScheduler(new Request('https://local.test', {
    method: 'POST', headers: { 'x-orie-timestamp': timestamp, 'x-orie-signature': sig },
    body: JSON.stringify({ tick_id: TICK }),
  }), f.deps);
  const body = await response.json();
  if (response.status !== 200 || f.calls.length !== 3 || f.calls[2].name !== 'orie_start_scheduled_scan'
      || f.calls[2].args.p_tick_id !== TICK || body.outcomes[0].status !== 'skipped') {
    throw new Error('scheduled scan did not use the tick-bound DB path');
  }
});
