// Deno entry point for the orie-ai Edge Function (ORIE AI Council, docs/orie/AI_COUNCIL.md).
// Uses the publishable key plus the CALLER's JWT: every database call runs under RLS as that user.
// No service-role key. Free-tier AI keys are Supabase secrets of this function only (never in the page or Git).
import { createClient } from '@supabase/supabase-js';
import { handleOrieAi } from './handler.ts';

Deno.serve(req => handleOrieAi(req, {
  env: Deno.env,
  fetch: (input, init) => fetch(input, init),
  resolve: typeof Deno.resolveDns === 'function'
    ? async host => [...await Deno.resolveDns(host, 'A').catch(() => [] as string[]), ...await Deno.resolveDns(host, 'AAAA').catch(() => [] as string[])]
    : undefined,
  log: console.error,
  createUserClient: (authHeader, supabaseUrl, publishableKey) => createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as any,
}));
