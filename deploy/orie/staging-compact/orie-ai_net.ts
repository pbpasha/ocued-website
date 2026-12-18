// ORIE network safety (orie-ai copy: only the URL and address checks that ai.ts uses; full file in the repo).
export type NetErrorCode = 'invalid_url' | 'not_https' | 'credentials_in_url' | 'port_not_allowed' | 'ip_literal' | 'host_not_allowed';
export class NetError extends Error {
  code: NetErrorCode;
  url?: string;
  constructor(code: NetErrorCode, message: string, extra: { url?: string } = {}) {
    super(message);
    this.name = 'NetError';
    this.code = code;
    this.url = extra.url;
  }
}
export function isIpLiteral(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.includes(':')) return true;
  if (/^\d+$/.test(h)) return true;
  if (/^0x[0-9a-f]+$/i.test(h)) return true;
  if (/^[0-9.]+$/.test(h)) return true;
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
  if (!a.includes(':')) return true;
  if (a === '::' || a === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (/^::ffff:/.test(a)) return true;
  if (/^(fc|fd)/.test(a)) return true;
  if (/^fe[89ab]/.test(a)) return true;
  if (/^ff/.test(a)) return true;
  const groups = a.split(':');
  const first = Number.parseInt(groups[0] || '0', 16);
  const second = groups[1] ? Number.parseInt(groups[1], 16) : 0;
  if (!Number.isInteger(first) || !Number.isInteger(second) || (first & 0xe000) !== 0x2000) return true;
  if (first === 0x2001 && (second <= 0x01ff || second === 0x0db8)) return true;
  if (first === 0x2002) return true;
  if (first === 0x3fff && (second & 0xfff0) === 0) return true;
  return false;
}
export function checkUrl(raw: string, allowedHosts: string[]): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new NetError('invalid_url', 'Invalid URL', { url: raw }); }
  if (u.protocol !== 'https:') throw new NetError('not_https', 'Only https:// addresses are fetched', { url: raw });
  if (u.username || u.password) throw new NetError('credentials_in_url', 'Addresses with user names are refused', { url: raw });
  if (u.port && u.port !== '443') throw new NetError('port_not_allowed', 'Only the default https port is allowed', { url: raw });
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (isIpLiteral(host)) throw new NetError('ip_literal', 'IP addresses are refused; use the official host name', { url: raw });
  const allow = allowedHosts.map(h => h.toLowerCase());
  if (!allow.includes(host)) throw new NetError('host_not_allowed', `Host ${host} is not on this source's allowlist`, { url: raw });
  return u;
}

