// Deno entry point for the orie-conference-scan Edge Function (docs/orie/ARCHITECTURE.md).
// Uses the publishable key plus the CALLER's JWT: every database call runs under RLS as that user.
// No service-role key.
import { createClient } from '@supabase/supabase-js';
import { handleConferenceScan } from './handler.ts';

Deno.serve(req => handleConferenceScan(req, {
  env: Deno.env,
  fetch: (input, init) => fetch(input, init),
  // DNS check (defence in depth on top of the fixed host allowlist): every address must be public.
  // If the runtime offers no resolver the allowlist alone applies; if resolution fails, the fetch is refused.
  resolve: typeof Deno.resolveDns === 'function'
    ? async host => [...await Deno.resolveDns(host, 'A').catch(() => [] as string[]), ...await Deno.resolveDns(host, 'AAAA').catch(() => [] as string[])]
    : undefined,
  log: console.error,
  createUserClient: (authHeader, supabaseUrl, publishableKey) => createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as any,
}));
