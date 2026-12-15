// OcuEd Intelligence read-only gateway.
// Caller JWT is forwarded to Supabase; no service-role key or AI provider is used.
import { createClient } from '@supabase/supabase-js';
import { handleIntelligence } from './handler.ts';

Deno.serve(req => handleIntelligence(req, {
  env: Deno.env,
  now: () => new Date(),
  fetch,
  createUserClient: (authHeader, supabaseUrl, publishableKey) => createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as any,
}));
