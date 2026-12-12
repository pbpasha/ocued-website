// Provider registry. To add a provider, implement AIProvider in a new file in this
// folder and register it here; nothing else in the application changes.
// Select the provider with the OCUED_AI_PROVIDER secret (default "anthropic").
import { type AIProvider, ProviderError } from '../thesis_production.ts';
import { createAnthropicProvider } from './anthropic.ts';

type Env = { get(name: string): string | undefined };
const REGISTRY: Record<string, (env: Env) => AIProvider> = {
  anthropic: createAnthropicProvider,
};

export function getProvider(env: Env): AIProvider {
  const name = (env.get('OCUED_AI_PROVIDER') || 'anthropic').toLowerCase();
  const factory = REGISTRY[name];
  if (!factory) throw new ProviderError(`Unknown AI provider "${name}". Available: ${Object.keys(REGISTRY).join(', ')}.`, 'config');
  return factory(env);
}
