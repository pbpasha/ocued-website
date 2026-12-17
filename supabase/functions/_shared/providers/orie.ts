// "orie" provider for Thesis AI (thesis-ai-draft): uses the ORIE free-tier AI engine (_shared/orie/ai.ts).
// Tries the free AIs that have keys, in order Gemini -> Groq -> OpenRouter (:free) -> Workers AI, and uses the
// first one that answers. Same zero-cost rules as the AI Council (docs/orie/AI_COUNCIL.md). Selected only when
// an administrator sets OCUED_AI_PROVIDER=orie for the thesis-ai-draft function.
import { type AIProvider, type DraftRequest, type DraftResult, ProviderError } from '../thesis_production.ts';
import { AiError, generate, providerConfigs, type AiEnv, type AiNetDeps, type ProviderId } from '../orie/ai.ts';

export function orieProvider(env: AiEnv, net: AiNetDeps = { fetch: (i, o) => fetch(i, o) }): AIProvider {
  const order: ProviderId[] = ['gemini', 'groq', 'openrouter', 'workers_ai'];
  const ready = () => order.filter(id => providerConfigs(env).find(c => c.id === id)?.configured);
  return {
    name: 'orie',
    get model() { return ready().join('+') || 'none'; },
    async generate(req: DraftRequest): Promise<DraftResult> {
      const ids = ready();
      if (!ids.length) throw new ProviderError('No free ORIE AI is set up (add a free key; see docs/orie/AI_COUNCIL.md).', 'config');
      const errors: string[] = [];
      for (const id of ids.slice(0, 3)) {
        try {
          const r = await generate(env, id, { system: req.system, user: req.prompt, maxTokens: Math.min(req.maxTokens ?? 4096, 4096), temperature: 0.4 }, net);
          return { text: r.text, provider: 'orie:' + id, model: r.model, stopReason: r.truncated ? 'max_tokens' : 'end', usage: { inputTokens: r.usage?.input, outputTokens: r.usage?.output } };
        } catch (e) { errors.push(`${id}: ${e instanceof AiError ? e.message : 'failed'}`); }
      }
      throw new ProviderError('No free AI could draft this stage: ' + errors.join(' · '), 'upstream');
    },
  };
}
