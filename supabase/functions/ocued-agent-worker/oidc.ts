// Minimal GitHub Actions OIDC verifier using WebCrypto and GitHub's published JWKS.
export type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
const JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const ISSUER = 'https://token.actions.githubusercontent.com';
const encoder = new TextEncoder();

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}
function decodeJson(value: string): Record<string, unknown> {
  const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_jwt_json');
  return parsed;
}
export function createGitHubOidcVerifier(fetcher: Fetcher = fetch, now: () => number = () => Date.now()) {
  let cache: { keys: Jwk[]; expires: number } | null = null;
  async function keys(): Promise<Jwk[]> {
    if (cache && cache.expires > now()) return cache.keys;
    const response = await fetcher(JWKS_URL, { headers: { accept: 'application/json' }, redirect: 'error' });
    if (!response.ok) throw new Error('jwks_unavailable');
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.keys)) throw new Error('invalid_jwks');
    cache = { keys: payload.keys.filter((key: Jwk) => key && key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig' && typeof key.kid === 'string'), expires: now() + 5 * 60_000 };
    if (!cache.keys.length) throw new Error('no_signing_keys');
    return cache.keys;
  }
  return async function verify(token: string, audience: string): Promise<Record<string, unknown>> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 16_384) throw new Error('invalid_token_size');
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('invalid_jwt_shape');
    const header = decodeJson(parts[0]);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.typ !== 'JWT' || header.crit !== undefined) {
      throw new Error('invalid_jwt_header');
    }
    let jwk = (await keys()).find(key => key.kid === header.kid);
    if (!jwk) {
      cache = null;
      jwk = (await keys()).find(key => key.kid === header.kid);
    }
    if (!jwk) throw new Error('unknown_signing_key');
    const cryptoKey = await crypto.subtle.importKey('jwk', jwk, {
      name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256',
    }, false, ['verify']);
    const signature = Uint8Array.from(decodeBase64Url(parts[2])).buffer as ArrayBuffer;
    const signed = encoder.encode(parts[0] + '.' + parts[1]);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signed)) throw new Error('invalid_signature');

    const claims = decodeJson(parts[1]);
    const timestamp = Math.floor(now() / 1000);
    const aud = claims.aud;
    const audienceMatches = aud === audience || (Array.isArray(aud) && aud.includes(audience));
    if (claims.iss !== ISSUER || !audienceMatches
        || typeof claims.exp !== 'number' || claims.exp <= timestamp
        || (typeof claims.nbf === 'number' && claims.nbf > timestamp + 30)
        || typeof claims.iat !== 'number' || claims.iat > timestamp + 60
        || timestamp - claims.iat > 600
        || claims.exp - claims.iat > 600) {
      throw new Error('invalid_oidc_claims');
    }
    return claims;
  };
}
