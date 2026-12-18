// Provider registry intentionally empty under the current OcuEd data policy.
// Thesis stages, approved chapters, request requirements and other manuscript content
// must never be sent to an external model. Keep the provider-neutral AIProvider interface
// for future local or separately approved non-sensitive integrations, but register no
// external provider and do not add a fallback here.
import { type AIProvider, ProviderError } from '../thesis_production.ts';

type Env = { get(name: string): string | undefined };
const REGISTRY: Record<string, (env: Env) => AIProvider> = {};

export const AI_DISABLED_VALUES = ['', 'disabled', 'none', 'off'];
export function configuredProvider(env: Env): string | null {
  const name = (env.get('OCUED_AI_PROVIDER') || '').trim().toLowerCase();
  return AI_DISABLED_VALUES.includes(name) ? null : name;
}

export function getProvider(env: Env): AIProvider {
  const name = configuredProvider(env);
  if (!name) throw new ProviderError('AI drafting is disabled by OcuEd data policy.', 'disabled');
  const factory = REGISTRY[name];
  if (!factory) throw new ProviderError('No external AI provider is installed under the current OcuEd data policy.', 'config');
  return factory(env);
}
