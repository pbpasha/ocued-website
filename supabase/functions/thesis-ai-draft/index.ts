// Supabase Edge Function: thesis-ai-draft (admin-only AI-assisted drafting).
// Deploy: supabase functions deploy thesis-ai-draft
// Secrets (supabase secrets set ...): ANTHROPIC_API_KEY, optional OCUED_AI_MODEL,
// OCUED_AI_EFFORT, OCUED_AI_PROVIDER, and OCUED_ALLOWED_ORIGINS (comma-separated site origins).
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by the Edge Runtime.
// See docs/AI_ENGINE.md.
import { createClient } from '@supabase/supabase-js';
import { getProvider } from '../_shared/providers/index.ts';
import { handleDraftRequest } from './handler.ts';

Deno.serve(req => handleDraftRequest(req, {
  env: Deno.env,
  getProvider,
  log: console.error,
  createUserClient: authHeader => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
