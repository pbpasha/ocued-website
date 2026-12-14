// Deno entry point for the secret-gated ORIE scheduled scanner.
// Verify JWT must be disabled for this function only; ORIE_SCHEDULER_SECRET is its authentication.
import { createClient } from '@supabase/supabase-js';
import { handleConferenceScheduler } from './handler.ts';

Deno.serve(req => handleConferenceScheduler(req, {
  env: Deno.env,
  fetch: (input, init) => fetch(input, init),
  resolve: typeof Deno.resolveDns === 'function'
    ? async host => [...await Deno.resolveDns(host, 'A').catch(() => [] as string[]), ...await Deno.resolveDns(host, 'AAAA').catch(() => [] as string[])]
    : undefined,
  log: console.error,
  createUserClient: () => { throw new Error('User JWT client is not used by the scheduler'); },
  createServiceClient: (supabaseUrl, serviceRoleKey) => createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as any,
}));
