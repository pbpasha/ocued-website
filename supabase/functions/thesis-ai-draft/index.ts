// Deno entry point for the thesis-ai-draft Edge Function (see docs/AI_ENGINE.md).
// The Supabase client uses the browser-safe publishable/anon key plus the CALLER's JWT,
// so every query runs under RLS as that user. No service-role key is used.
import { createClient } from '@supabase/supabase-js';
import { getProvider } from '../_shared/providers/index.ts';
import { handleDraftRequest } from './handler.ts';

Deno.serve(req => handleDraftRequest(req, {
  env: Deno.env,
  getProvider,
  log: console.error,
  createUserClient: (authHeader, supabaseUrl, publishableKey) => createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
}));
