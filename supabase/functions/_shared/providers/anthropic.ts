// Claude adapter for the Thesis Production Engine (official Anthropic TypeScript SDK).
// Configuration (Supabase Edge Function secrets, never in the repository):
//   ANTHROPIC_API_KEY  required
//   OCUED_AI_MODEL     optional, default "claude-opus-5-5"
//   OCUED_AI_EFFORT    optional: low | medium | high | xhigh | max (default "medium", which is
//                      also Claude Opus 5.5's own default; "high" gives deeper drafts but takes
//                      longer and may exceed the Edge Function time limit on the free plan)
//   OCUED_AI_TIMEOUT_MS optional: give up on the AI call after this many ms (default 140000).
//                      Capped at 145000: Supabase returns 504 if a function sends no response
//                      within its 150 s request idle timeout, on every plan.
import Anthropic from '@anthropic-ai/sdk';
import { type AIProvider, type DraftRequest, type DraftResult, ProviderError } from '../thesis_production.ts';

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export function createAnthropicProvider(env: { get(name: string): string | undefined }): AIProvider {
  const apiKey = env.get('ANTHROPIC_API_KEY');
  if (!apiKey) throw new ProviderError('ANTHROPIC_API_KEY is not configured for this function.', 'config');
  const model = env.get('OCUED_AI_MODEL') || 'claude-opus-5-5';
  const effortSetting = env.get('OCUED_AI_EFFORT') as Effort | undefined;
  const effort: Effort = effortSetting && EFFORTS.includes(effortSetting) ? effortSetting : 'medium';
  const requested = Number(env.get('OCUED_AI_TIMEOUT_MS'));
  const timeoutMs = Math.min(requested > 0 ? requested : 140000, 145000);
  // No automatic retries: a retried long request would overrun the function's time limit.
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });

  return {
    name: 'anthropic',
    model,
    async generate(req: DraftRequest): Promise<DraftResult> {
      // Streaming keeps long thesis sections clear of HTTP timeouts; finalMessage()
      // returns the complete message. Server-side refusal fallbacks are enabled.
      const stream = client.beta.messages.stream({
        model,
        max_tokens: req.maxTokens ?? 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort },
        system: req.system,
        messages: [{ role: 'user', content: req.prompt }],
      });
      let message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        if (error instanceof Anthropic.APIConnectionTimeoutError) throw new ProviderError('The AI draft took too long. Narrow the brief or set a lower OCUED_AI_EFFORT, then try again.', 'upstream');
        if (error instanceof Anthropic.AuthenticationError) throw new ProviderError('The AI provider rejected the configured API key.', 'config');
        if (error instanceof Anthropic.RateLimitError) throw new ProviderError('The AI provider is rate limiting requests. Try again shortly.', 'upstream');
        if (error instanceof Anthropic.APIError) throw new ProviderError(`AI provider error (${error.status ?? 'network'}).`, 'upstream');
        throw error;
      }
      if (message.stop_reason === 'refusal') {
        throw new ProviderError('The model declined to draft this section. Write it manually or adjust the brief.', 'refused');
      }
      const text = message.content
        .flatMap(block => (block.type === 'text' ? [block.text] : []))
        .join('\n\n')
        .trim();
      if (message.stop_reason === 'max_tokens') {
        throw new ProviderError('The draft was cut off at the output limit. Narrow the brief and try again.', 'truncated');
      }
      if (!text) throw new ProviderError('The model returned no text.', 'empty');
      return {
        text,
        provider: 'anthropic',
        model: message.model,
        stopReason: message.stop_reason,
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
      };
    },
  };
}
