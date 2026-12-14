// Deno entry point for the HMAC-authenticated ORIE scheduled scanner.
// Verify JWT is disabled for this function only; PostgreSQL verifies the short-lived HMAC tick against Vault.
// Database calls use the publishable key and narrowly scoped tick-bound RPCs; no service-role key.
import { createClient } from '@supabase/supabase-js';
import { handleConferenceScheduler } from './handler.ts';

Deno.serve(req => handleConferenceScheduler(req, {
  env: Deno.env,
  fetch: (input, init) => fetch(input, init),
  resolve: typeof Deno.resolveDns === 'function'
    ? async host => [...await Deno.resolveDns(host, 'A').catch(() => [] as string[]), ...await Deno.resolveDns(host, 'AAAA').catch(() => [] as string[])]
    : undefined,
  log: console.error,
  createPublicClient: (supabaseUrl, key) => createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as any,
}));
