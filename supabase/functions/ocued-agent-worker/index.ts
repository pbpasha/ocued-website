import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createGitHubOidcVerifier } from './oidc.ts';
import { handleAgentWorker } from './handler.ts';

const verifyOidc = createGitHubOidcVerifier(fetch);
Deno.serve(req => handleAgentWorker(req, {
  env: Deno.env,
  verifyOidc,
  createServiceClient: (url, serviceKey) => createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'X-Client-Info': 'ocued-agent-worker-gateway' } },
  }) as any,
}));
