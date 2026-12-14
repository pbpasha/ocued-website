// Provider registry. To add a provider, implement AIProvider in a new file in this
// folder and register it here; nothing else in the application changes.
// NO PROVIDER IS REGISTERED. OcuEd has a zero-cost policy: no paid AI provider, SDK or API key is
// included. A future provider must be approved first (cost, data handling) and then added here.
// AI IS DISABLED BY DEFAULT. There is no default provider: AI drafting runs only when an administrator
// explicitly sets the OCUED_AI_PROVIDER secret of this function to a registered provider name. Unset,
// empty, "disabled", "none" or "off" means disabled: no provider is constructed, no API key is read and
// nothing is sent anywhere. (The handler also requires a per-request opt-in from the administrator.)
import { type AIProvider, ProviderError } from '../thesis_production.ts';

type Env = { get(name: string): string | undefined };
const REGISTRY: Record<string, (env: Env) => AIProvider> = {};

export const AI_DISABLED_VALUES = ['', 'disabled', 'none', 'off'];
// The provider an administrator explicitly enabled, or null when AI drafting is disabled (the default).
export function configuredProvider(env: Env): string | null {
  const name = (env.get('OCUED_AI_PROVIDER') || '').trim().toLowerCase();
  return AI_DISABLED_VALUES.includes(name) ? null : name;
}

export function getProvider(env: Env): AIProvider {
  const name = configuredProvider(env);
  if (!name) throw new ProviderError('AI drafting is disabled for this function (OCUED_AI_PROVIDER is not set).', 'disabled');
  const factory = REGISTRY[name];
  if (!factory) {
    const available = Object.keys(REGISTRY);
    throw new ProviderError(`Unknown AI provider "${name}". ${available.length ? `Available: ${available.join(', ')}.` : 'No AI provider is installed.'}`, 'config');
  }
  return factory(env);
}
