// ORIE network safety: the ONLY way ORIE code fetches anything from outside.
// Used by the orie-literature and orie-conference-scan Edge Functions; unit-tested in Node with fakes
// (tests/orie/orie_lib.test.mjs). Rules (docs/orie/ARCHITECTURE.md §Security):
//   * https:// only; no user info; default port only.
//   * The host must be on the caller's exact allowlist (no wildcards, no suffix matching).
//   * IP literals (v4, v6, decimal/hex/octal forms) are refused; when a resolver is supplied, every
//     address the name resolves to must be public (no private, loopback, link-local, CGNAT, ULA...).
//   * Redirects are followed by hand, at most maxRedirects, and EVERY hop is checked again.
//   * Time limit (AbortController), size limit (streamed, cut at maxBytes), content-type allowlist.
//   * 429 / 503 become a rate_limited error carrying Retry-After; nothing is retried automatically here.
// External content is untrusted: callers treat the returned text as data only.

export type NetErrorCode =
  | 'invalid_url' | 'not_https' | 'credentials_in_url' | 'port_not_allowed' | 'ip_literal' | 'host_not_allowed'
  | 'private_address' | 'redirect_blocked' | 'too_many_redirects' | 'timeout' | 'too_large' | 'bad_content_type'
  | 'http_error' | 'rate_limited' | 'network' | 'robots_disallowed';

export class NetError extends Error {
  code: NetErrorCode;
  status?: number;
  retryAfterSeconds?: number;
  url?: string;
  constructor(code: NetErrorCode, message: string, extra: { status?: number; retryAfterSeconds?: number; url?: string } = {}) {
    super(message);
    this.name = 'NetError';
    this.code = code;
    this.status = extra.status;
    this.retryAfterSeconds = extra.retryAfterSeconds;
    this.url = extra.url;
  }
}

export interface FetchPolicy {
  allowedHosts: string[];          // exact, lowercase host names
  accept: string[];                // allowed content types (base type, e.g. 'application/json')
  maxBytes?: number;               // default 2 MB
  timeoutMs?: number;              // default 15 s
  maxRedirects?: number;           // default 3
  headers?: Record<string, string>;
}
export interface NetDeps {
  fetch: typeof fetch;
  resolve?: (host: string) => Promise<string[]>;   // DNS lookup (Deno.resolveDns); optional
}
export interface FetchResult {
  url: string;           // final URL after redirects
  status: number;
  contentType: string;
  text: string;
  bytes: number;
  sha256: string;
  redirects: string[];
}

export const USER_AGENT = 'OcuEd-ORIE/1.0 (research-intelligence; admin-initiated)';

// ---------- host checks ----------
export function isIpLiteral(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.includes(':')) return true;                                   // IPv6
  if (/^\d+$/.test(h)) return true;                                   // decimal integer form
  if (/^0x[0-9a-f]+$/i.test(h)) return true;                          // hex form
  if (/^[0-9.]+$/.test(h)) return true;                               // dotted (incl. octal / short forms)
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){1,3}$/i.test(h)) return true;
  return false;
}

function v4ToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some(n => n > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
const V4_BLOCKS: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
export function isPrivateAddress(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const n = v4ToInt(a);
  if (n !== null) {
    return V4_BLOCKS.some(([base, bits]) => {
      const b = v4ToInt(base)!; const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return ((n & mask) >>> 0) === ((b & mask) >>> 0);
    });
  }
  if (!a.includes(':')) return true;                         // not an address we understand: refuse
  if (a === '::' || a === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (/^::ffff:/.test(a)) return true;
  if (/^(fc|fd)/.test(a)) return true;                       // unique local fc00::/7
  if (/^fe[89ab]/.test(a)) return true;                      // link-local fe80::/10
  if (/^ff/.test(a)) return true;                            // multicast

  // Only accept global-unicast space (2000::/3), then exclude special-use ranges.
  // This also blocks unspecified/loopback, discard-only, site-local and other non-global space.
  const groups = a.split(':');
  const first = Number.parseInt(groups[0] || '0', 16);
  const second = groups[1] ? Number.parseInt(groups[1], 16) : 0;
  if (!Number.isInteger(first) || !Number.isInteger(second) || (first & 0xe000) !== 0x2000) return true;
  if (first === 0x2001 && (second <= 0x01ff || second === 0x0db8)) return true; // IETF special-use + documentation
  if (first === 0x2002) return true;                         // 6to4 can embed non-public IPv4 addresses
  if (first === 0x3fff && (second & 0xfff0) === 0) return true; // documentation 3fff::/20
  return false;
}

// Validates one URL against the policy. Returns the parsed URL or throws NetError.
export function checkUrl(raw: string, allowedHosts: string[]): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new NetError('invalid_url', 'Invalid URL', { url: raw }); }
  if (u.protocol !== 'https:') throw new NetError('not_https', 'Only https:// addresses are fetched', { url: raw });
  if (u.username || u.password) throw new NetError('credentials_in_url', 'Addresses with user names or passwords are refused', { url: raw });
  if (u.port && u.port !== '443') throw new NetError('port_not_allowed', 'Only the default https port is allowed', { url: raw });
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (isIpLiteral(host)) throw new NetError('ip_literal', 'IP addresses are refused; use the official host name', { url: raw });
  const allow = allowedHosts.map(h => h.toLowerCase());
  if (!allow.includes(host)) throw new NetError('host_not_allowed', `Host ${host} is not on this source's allowlist`, { url: raw });
  return u;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function sha256Text(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>);
}

function retryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  if (/^\d+$/.test(h.trim())) return Math.min(Number(h.trim()), 3600);
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.max(0, Math.min(3600, Math.round((t - Date.now()) / 1000))) : undefined;
}

export async function safeFetch(rawUrl: string, policy: FetchPolicy, deps: NetDeps): Promise<FetchResult> {
  const maxBytes = policy.maxBytes ?? 2_000_000;
  const timeoutMs = policy.timeoutMs ?? 15_000;
  const maxRedirects = policy.maxRedirects ?? 3;
  const redirects: string[] = [];
  let current = rawUrl;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      const u = checkUrl(current, policy.allowedHosts);
      if (deps.resolve) {
        let addrs: string[];
        try { addrs = await deps.resolve(u.hostname); } catch { throw new NetError('network', 'The host name could not be resolved', { url: current }); }
        if (!addrs.length || addrs.some(isPrivateAddress)) {
          throw new NetError('private_address', 'The host resolves to a private or reserved address', { url: current });
        }
      }
      let res: Response;
      try {
        res = await deps.fetch(u.toString(), {
          method: 'GET', redirect: 'manual', signal: ctrl.signal,
          headers: { 'User-Agent': USER_AGENT, 'Accept': policy.accept.join(', '), ...(policy.headers || {}) },
        });
      } catch (e) {
        if (ctrl.signal.aborted) throw new NetError('timeout', `No answer within ${timeoutMs} ms`, { url: current });
        throw new NetError('network', 'The request failed', { url: current });
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        try { await res.body?.cancel(); } catch { /* ignore */ }
        if (!loc) throw new NetError('http_error', 'Redirect without a location', { status: res.status, url: current });
        if (hop >= maxRedirects) throw new NetError('too_many_redirects', `More than ${maxRedirects} redirects`, { url: current });
        const next = new URL(loc, u).toString();
        try { checkUrl(next, policy.allowedHosts); } catch (e) {
          throw new NetError('redirect_blocked', `Redirect to a refused address (${(e as NetError).code})`, { url: next });
        }
        redirects.push(next);
        current = next;
        continue;
      }
      if (res.status === 429 || res.status === 503) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new NetError('rate_limited', 'The provider asked us to slow down', { status: res.status, retryAfterSeconds: retryAfter(res.headers.get('retry-after')), url: current });
      }
      if (res.status < 200 || res.status >= 300) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new NetError('http_error', `HTTP ${res.status}`, { status: res.status, url: current });
      }
      const ctype = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!policy.accept.map(a => a.toLowerCase()).includes(ctype)) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new NetError('bad_content_type', `Unexpected content type ${ctype || '(none)'}`, { url: current });
      }
      const declared = Number(res.headers.get('content-length') || '0');
      if (declared > maxBytes) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        throw new NetError('too_large', `Response larger than ${maxBytes} bytes`, { url: current });
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          let r: ReadableStreamReadResult<Uint8Array>;
          try { r = await reader.read(); } catch {
            if (ctrl.signal.aborted) throw new NetError('timeout', `No complete answer within ${timeoutMs} ms`, { url: current });
            throw new NetError('network', 'The response was interrupted', { url: current });
          }
          if (r.done) break;
          total += r.value.byteLength;
          if (total > maxBytes) {
            try { await reader.cancel(); } catch { /* ignore */ }
            throw new NetError('too_large', `Response larger than ${maxBytes} bytes`, { url: current });
          }
          chunks.push(r.value);
        }
      }
      const all = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { all.set(c, off); off += c.byteLength; }
      const text = new TextDecoder('utf-8', { fatal: false }).decode(all);
      return { url: current, status: res.status, contentType: ctype, text, bytes: total, sha256: await sha256Hex(all), redirects };
    }
  } finally {
    clearTimeout(timer);
  }
}

// ---------- robots.txt ----------
// Minimal RFC 9309 matcher: the group for our product token, else '*'; longest match wins; Allow wins ties.
export interface RobotsRules { allow: string[]; disallow: string[] }
export function parseRobots(text: string, agent = 'ocued-orie'): RobotsRules {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: { agents: string[]; allow: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], allow: [], disallow: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' && val) cur.allow.push(val);
    if (key === 'disallow' && val) cur.disallow.push(val);
  }
  const token = agent.toLowerCase();
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && token.startsWith(a)));
  const chosen = mine.length ? mine : groups.filter(g => g.agents.includes('*'));
  return { allow: chosen.flatMap(g => g.allow), disallow: chosen.flatMap(g => g.disallow) };
}
function ruleMatches(rule: string, path: string): boolean {
  const anchored = rule.endsWith('$');
  const body = anchored ? rule.slice(0, -1) : rule;
  const re = new RegExp('^' + body.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}
export function robotsAllows(rules: RobotsRules, pathAndQuery: string): boolean {
  let best = -1; let allowed = true;
  for (const r of rules.disallow) if (ruleMatches(r, pathAndQuery) && r.length > best) { best = r.length; allowed = false; }
  for (const r of rules.allow) if (ruleMatches(r, pathAndQuery) && r.length >= best) { best = r.length; allowed = true; }
  return allowed;
}
// Fetches /robots.txt (same safety rules). 404 / 410 = no restrictions (RFC 9309 §2.3.1.3); any other failure
// = refuse to crawl (fail closed).
export async function fetchRobots(origin: URL, allowedHosts: string[], deps: NetDeps, agent = 'ocued-orie'): Promise<RobotsRules> {
  try {
    const r = await safeFetch(`https://${origin.hostname}/robots.txt`, { allowedHosts, accept: ['text/plain'], maxBytes: 500_000, timeoutMs: 10_000 }, deps);
    return parseRobots(r.text, agent);
  } catch (e) {
    if (e instanceof NetError && e.code === 'http_error' && (e.status === 404 || e.status === 410)) return { allow: [], disallow: [] };
    return { allow: [], disallow: ['/'] };
  }
}
