// Provider registry. To add a provider, implement AIProvider in a new file in this
// folder and register it here; nothing else in the application changes.
// ONE PROVIDER IS REGISTERED: "orie", the free-tier ORIE AI engine. For thesis text it uses ONLY Cloudflare
// Workers AI (owner decision 2026-12-18: thesis text never goes to Gemini's free tier; free tiers only,
// no paid provider, SDK or key in the code). Any other provider must be approved first (cost, data handling).
// AI IS DISABLED BY DEFAULT. There is no default provider: AI drafting runs only when an administrator
// explicitly sets the OCUED_AI_PROVIDER secret of this function to a registered provider name. Unset,
// empty, "disabled", "none" or "off" means disabled: no provider is constructed, no API key is read and
// nothing is sent anywhere. (The handler also requires a per-request opt-in from the administrator.)
import { type AIProvider, ProviderError } from '../thesis_production.ts';
import { orieProvider } from './orie.ts';

type Env = { get(name: string): string | undefined };
const REGISTRY: Record<string, (env: Env) => AIProvider> = { orie: env => orieProvider(env) };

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
