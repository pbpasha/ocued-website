// @ts-nocheck
// OcuEd orie-conference-scan Edge Function: GENERATED single-file build of supabase/functions/orie-conference-scan
// by deploy/orie/build_orie_edge_functions.sh. Do not edit by hand. Contains no keys or secrets.

// supabase/functions/orie-conference-scan/index.ts
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

// supabase/functions/_shared/orie/edge.ts
function publishableKey(env) {
  const legacy = env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const keys = env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keys) {
    try {
      const p = JSON.parse(keys);
      if (typeof p === "string") return p;
      if (p && typeof p === "object") {
        const v = p.default ?? Object.values(p)[0];
        if (typeof v === "string" && v) return v;
      }
    } catch {
      if (keys.startsWith("sb_publishable_")) return keys;
    }
  }
  return env.get("OCUED_SUPABASE_PUBLISHABLE_KEY") || null;
}
async function adminGate(req, deps) {
  const allowed = (deps.env.get("OCUED_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin");
  const cors = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && allowed.includes(origin)) cors["Access-Control-Allow-Origin"] = origin;
  const json = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
  const no = (r) => ({ ok: false, response: r });
  if (req.method === "OPTIONS") return no(new Response(null, { status: 204, headers: cors }));
  if (req.method !== "POST") return no(json(405, { error: "Method not allowed" }));
  if (origin && !allowed.includes(origin)) return no(json(403, { error: allowed.length ? "Origin not allowed." : "OCUED_ALLOWED_ORIGINS is not configured for this function." }));
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return no(json(401, { error: "Sign in as an OcuEd administrator." }));
  const url = deps.env.get("SUPABASE_URL");
  const key = publishableKey(deps.env);
  if (!url || !key) return no(json(503, { error: "The function is missing its Supabase configuration.", kind: "config" }));
  const db = deps.createUserClient(auth, url, key);
  const admin = await db.rpc("is_ocued_admin");
  if (admin.error || admin.data !== true) return no(json(403, { error: "Administrator access required." }));
  return { ok: true, db, json, cors };
}
async function readJson(req, max = 2e4) {
  try {
    const t = await req.text();
    if (t.length > max) return null;
    const v = JSON.parse(t);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// supabase/functions/_shared/orie/conference.ts
var EXTRACTOR_VERSION = "orie-conf-1.1";
var clip = (s, n = 300) => s.replace(/\s+/g, " ").trim().slice(0, n);
function isoDate(v) {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function httpsUrl(v, base) {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const u = new URL(v.trim(), base);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}
function put(item, field, value, snippet, locator) {
  if (value === null || value === void 0 || value === "") return;
  item.fields[field] = value;
  item.evidence[field] = { snippet: clip(snippet, 1e3), locator: clip(locator, 300) };
}
function extractJsonLd(html, pageUrl) {
  const out = [];
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let n = 0;
  while (m = re.exec(html)) {
    const idx = n++;
    let data;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes = [];
    const seen = /* @__PURE__ */ new Set();
    const walk = (x, depth = 0) => {
      if (!x || typeof x !== "object" || depth > 20 || seen.has(x) || nodes.length >= 1e3) return;
      seen.add(x);
      if (Array.isArray(x)) {
        x.forEach((v) => walk(v, depth + 1));
        return;
      }
      nodes.push(x);
      Object.values(x).forEach((v) => {
        if (v && typeof v === "object") walk(v, depth + 1);
      });
    };
    walk(data);
    nodes.forEach((node, k) => {
      const types = [].concat(node["@type"] ?? []).map(String);
      if (!types.some((t) => /Event$/.test(t))) return;
      const loc = `script[type=ld+json] #${idx} node ${k}`;
      const item = { source_url: pageUrl, extraction_method: "jsonld", fields: {}, evidence: {} };
      if (typeof node.name === "string") put(item, "name", clip(node.name, 200), `"name": "${clip(node.name, 200)}"`, loc);
      const sd = isoDate(node.startDate);
      if (sd) put(item, "start_date", sd, `"startDate": "${clip(String(node.startDate), 40)}"`, loc);
      const ed = isoDate(node.endDate);
      if (ed) put(item, "end_date", ed, `"endDate": "${clip(String(node.endDate), 40)}"`, loc);
      const org = [].concat(node.organizer ?? [])[0];
      const orgName = typeof org === "string" ? org : org?.name;
      if (typeof orgName === "string") put(item, "organiser", clip(orgName, 200), `"organizer": "${clip(orgName, 200)}"`, loc);
      const place = [].concat(node.location ?? [])[0];
      if (place && typeof place === "object") {
        if (typeof place.name === "string") put(item, "venue", clip(place.name, 300), `"location.name": "${clip(place.name, 300)}"`, loc);
        const addr = place.address;
        if (addr && typeof addr === "object") {
          if (typeof addr.addressLocality === "string") put(item, "city", clip(addr.addressLocality, 120), `"addressLocality": "${clip(addr.addressLocality, 120)}"`, loc);
          if (typeof addr.addressRegion === "string") put(item, "state", clip(addr.addressRegion, 120), `"addressRegion": "${clip(addr.addressRegion, 120)}"`, loc);
          const c = typeof addr.addressCountry === "string" ? addr.addressCountry : addr.addressCountry?.name;
          if (typeof c === "string") put(item, "country", clip(c, 120), `"addressCountry": "${clip(c, 120)}"`, loc);
        }
      }
      const url = httpsUrl(node.url, pageUrl);
      if (url) put(item, "official_website", url, `"url": "${clip(String(node.url), 300)}"`, loc);
      const offer = [].concat(node.offers ?? [])[0];
      const reg = offer && httpsUrl(offer.url, pageUrl);
      if (reg) put(item, "registration_url", reg, `"offers.url": "${clip(String(offer.url), 300)}"`, loc);
      if (offer && offer.price !== void 0 && offer.priceCurrency) {
        const fee = `${offer.priceCurrency} ${offer.price}`;
        put(item, "fees_text", clip(fee, 300), `"offers.price": "${clip(String(offer.price), 40)}", "priceCurrency": "${clip(String(offer.priceCurrency), 10)}"`, loc);
      }
      const regEnd = offer && isoDate(offer.validThrough);
      if (regEnd) put(item, "registration_deadline", regEnd, `"offers.validThrough": "${clip(String(offer.validThrough), 40)}"`, loc);
      if (item.fields.name) out.push(item);
    });
  }
  return out;
}

// schema.org Event microdata (conservative HTML fallback)
function decodeHtml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_m, e) => {
    const key = String(e).toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    if (key === "nbsp") return " ";
    const n = key.startsWith("#x") ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    try {
      return Number.isFinite(n) && n > 0 && n <= 1114111 ? String.fromCodePoint(n) : "";
    } catch {
      return "";
    }
  });
}
function htmlTree(html) {
  const root = { tag: "#root", attrs: {}, children: [] };
  const stack = [root];
  const voids = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
  const safeHtml = html.replace(/<(script|style)\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>/gi, "");
  const tokens = safeHtml.match(/<!--[\\s\\S]*?-->|<![^>]*>|<\\/?[a-z][^>]*>|[^<]+/gi) || [];
  let index = 0;
  for (const token of tokens) {
    if (token.startsWith("<!--") || /^<!/i.test(token)) continue;
    if (/^<\\//.test(token)) {
      const tag = /^<\\/\\s*([a-z0-9:-]+)/i.exec(token)?.[1]?.toLowerCase();
      if (tag) for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    if (/^<[a-z]/i.test(token)) {
      const m = /^<([a-z0-9:-]+)([\\s\\S]*?)\\/?\\s*>$/i.exec(token);
      if (!m) continue;
      const tag = m[1].toLowerCase(), attrs = {};
      const ar = /([^\\s=/>]+)(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?/g;
      let a;
      while (a = ar.exec(m[2])) attrs[a[1].toLowerCase()] = decodeHtml(a[2] ?? a[3] ?? a[4] ?? "");
      const node = { tag, attrs, children: [], index: index++ };
      stack[stack.length - 1].children.push(node);
      if (!voids.has(tag) && !/\\/\\s*>$/.test(token)) stack.push(node);
      continue;
    }
    stack[stack.length - 1].children.push(decodeHtml(token));
  }
  return root;
}
function htmlDescendants(node, out = []) {
  for (const child of node.children || []) if (typeof child === "object") { out.push(child); htmlDescendants(child, out); }
  return out;
}
function htmlText(node) {
  return (node.children || []).map((x) => typeof x === "string" ? x : htmlText(x)).join(" ").replace(/\\s+/g, " ").trim();
}
function htmlValue(node) {
  for (const key of ["content", "datetime", "value", "href", "src"]) if (node.attrs?.[key]) return node.attrs[key].trim();
  return htmlText(node);
}
function hasItemProp(node, name) {
  return String(node.attrs?.itemprop || "").split(/\\s+/).includes(name);
}
function microProp(root, name) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children || []) if (typeof child === "object") {
      if (hasItemProp(child, name)) out.push(child);
      if (child.attrs?.itemscope === void 0) walk(child);
    }
  };
  walk(root);
  return out;
}
function microFirst(root, name) {
  return microProp(root, name)[0] || null;
}
function microValue(root, name) {
  const n = microFirst(root, name);
  if (!n) return null;
  const v = htmlValue(n);
  return v ? v : null;
}
function extractMicrodata(html, pageUrl) {
  const tree = htmlTree(html);
  const events = htmlDescendants(tree).filter((n) => n.attrs?.itemscope !== void 0 && String(n.attrs?.itemtype || "").split(/\\s+/).some((t) => /(?:schema\\.org\\/Event|\\/Event)$/i.test(t)));
  const out = [];
  events.slice(0, 200).forEach((node, idx) => {
    const locator = `microdata Event #${idx}`;
    const item = { source_url: pageUrl, extraction_method: "html_rules", fields: {}, evidence: {} };
    const add = (field, value, prop, max = 300) => {
      if (value) put(item, field, clip(value, max), `itemprop="${prop}": ${clip(value, 500)}`, locator);
    };
    add("name", microValue(node, "name"), "name", 200);
    const sd = isoDate(microValue(node, "startDate")); if (sd) add("start_date", sd, "startDate", 10);
    const ed = isoDate(microValue(node, "endDate")); if (ed) add("end_date", ed, "endDate", 10);
    const org = microFirst(node, "organizer");
    if (org) add("organiser", org.attrs?.itemscope !== void 0 ? microValue(org, "name") : htmlValue(org), "organizer", 200);
    const place = microFirst(node, "location");
    if (place) {
      add("venue", place.attrs?.itemscope !== void 0 ? microValue(place, "name") : htmlValue(place), "location", 300);
      const address = place.attrs?.itemscope !== void 0 ? microFirst(place, "address") : null;
      if (address) {
        add("city", microValue(address, "addressLocality"), "addressLocality", 120);
        add("state", microValue(address, "addressRegion"), "addressRegion", 120);
        add("country", microValue(address, "addressCountry"), "addressCountry", 120);
      }
    }
    const url = httpsUrl(microValue(node, "url"), pageUrl); if (url) add("official_website", url, "url");
    const offer = microFirst(node, "offers");
    if (offer) {
      const reg = httpsUrl(offer.attrs?.itemscope !== void 0 ? microValue(offer, "url") : htmlValue(offer), pageUrl);
      if (reg) add("registration_url", reg, "offers.url");
      const price = microValue(offer, "price"), currency = microValue(offer, "priceCurrency");
      if (price && currency) add("fees_text", `${currency} ${price}`, "offers.price");
      const deadline = isoDate(microValue(offer, "validThrough")); if (deadline) add("registration_deadline", deadline, "validThrough", 10);
    }
    if (item.fields.name) out.push(item);
  });
  return out;
}

function unfoldIcs(text) {
  return text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
}
function icsText(v) {
  return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
}
function icsDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v.trim());
  return m ? isoDate(`${m[1]}-${m[2]}-${m[3]}`) : null;
}
function extractIcs(text, pageUrl) {
  if (!/BEGIN:VCALENDAR/.test(text)) return [];
  const out = [];
  let cur = null;
  let n = 0;
  for (const line of unfoldIcs(text)) {
    if (line === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur) {
        const idx = n++;
        const loc = `VEVENT #${idx}`;
        const item = { source_url: pageUrl, extraction_method: "ical", fields: {}, evidence: {} };
        if (cur.SUMMARY) put(item, "name", clip(icsText(cur.SUMMARY.value), 200), cur.SUMMARY.raw, loc);
        if (cur.DTSTART) {
          const d = icsDate(cur.DTSTART.value);
          if (d) put(item, "start_date", d, cur.DTSTART.raw, loc);
        }
        if (cur.DTEND) {
          let d = icsDate(cur.DTEND.value);
          if (d && /VALUE=DATE/.test(cur.DTEND.params)) {
            const t = /* @__PURE__ */ new Date(d + "T00:00:00Z");
            t.setUTCDate(t.getUTCDate() - 1);
            d = t.toISOString().slice(0, 10);
          }
          if (d) put(item, "end_date", d, cur.DTEND.raw, loc);
        }
        if (cur.LOCATION) put(item, "venue", clip(icsText(cur.LOCATION.value), 300), cur.LOCATION.raw, loc);
        if (cur.URL) {
          const u = httpsUrl(cur.URL.value, pageUrl);
          if (u) put(item, "official_website", u, cur.URL.raw, loc);
        }
        if (item.fields.name) out.push(item);
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(line);
    if (m && !cur[m[1]]) cur[m[1]] = { params: m[2], value: m[3], raw: line };
  }
  return out;
}
function tagText(xml, tag) {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
  if (!m) return null;
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function extractFeed(xml, pageUrl) {
  const out = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  items.slice(0, 200).forEach((it, idx) => {
    const loc = `feed item #${idx}`;
    const item = { source_url: pageUrl, extraction_method: "rss", fields: {}, evidence: {} };
    const title = tagText(it, "title");
    if (title) put(item, "name", clip(title, 200), `<title>${clip(title, 200)}</title>`, loc);
    const link = tagText(it, "link") || /<link[^>]*href="([^"]+)"/i.exec(it)?.[1] || null;
    const u = httpsUrl(link, pageUrl);
    if (u) put(item, "official_website", u, `<link>${clip(link || "", 300)}</link>`, loc);
    const sd = tagText(it, "ev:startdate");
    const sdi = isoDate(sd);
    if (sdi) put(item, "start_date", sdi, `<ev:startdate>${clip(sd, 40)}</ev:startdate>`, loc);
    const ed = tagText(it, "ev:enddate");
    const edi = isoDate(ed);
    if (edi) put(item, "end_date", edi, `<ev:enddate>${clip(ed, 40)}</ev:enddate>`, loc);
    if (item.fields.name) out.push(item);
  });
  return out;
}
function extractAny(body, contentType, pageUrl) {
  if (/calendar/.test(contentType)) return extractIcs(body, pageUrl);
  if (/(rss|atom)\+xml|\/xml/.test(contentType)) return extractFeed(body, pageUrl);
  if (/html/.test(contentType)) {
    const structured = extractJsonLd(body, pageUrl);
    const microdata = extractMicrodata(body, pageUrl);
    for (const candidate of microdata) {
      const name = String(candidate.fields.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const start = candidate.fields.start_date;
      const match = start ? structured.find((x) => String(x.fields.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === name && x.fields.start_date === start) : null;
      if (match) {
        for (const [key, value] of Object.entries(candidate.fields)) if (match.fields[key] === void 0) {
          match.fields[key] = value;
          match.evidence[key] = candidate.evidence[key];
        }
      } else structured.push(candidate);
    }
    return structured.slice(0, 200);
  }
  if (/json/.test(contentType)) return extractJsonLd(`<script type="application/ld+json">${body}</script>`, pageUrl).map((i) => ({ ...i, extraction_method: "jsonld" }));
  return [];
}

// supabase/functions/_shared/orie/net.ts
var NetError = class extends Error {
  code;
  status;
  retryAfterSeconds;
  url;
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "NetError";
    this.code = code;
    this.status = extra.status;
    this.retryAfterSeconds = extra.retryAfterSeconds;
    this.url = extra.url;
  }
};
var USER_AGENT = "OcuEd-ORIE/1.0 (research-intelligence; admin-initiated)";
function isIpLiteral(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h.includes(":")) return true;
  if (/^\d+$/.test(h)) return true;
  if (/^0x[0-9a-f]+$/i.test(h)) return true;
  if (/^[0-9.]+$/.test(h)) return true;
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){1,3}$/i.test(h)) return true;
  return false;
}
function v4ToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((n) => n > 255)) return null;
  return (p[0] << 24 >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
var V4_BLOCKS = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
];
function isPrivateAddress(ip) {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const n = v4ToInt(a);
  if (n !== null) {
    return V4_BLOCKS.some(([base, bits]) => {
      const b = v4ToInt(base);
      const mask = bits === 0 ? 0 : ~0 << 32 - bits >>> 0;
      return (n & mask) >>> 0 === (b & mask) >>> 0;
    });
  }
  if (!a.includes(":")) return true;
  if (a === "::" || a === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (/^::ffff:/.test(a)) return true;
  if (/^(fc|fd)/.test(a)) return true;
  if (/^fe[89ab]/.test(a)) return true;
  if (/^ff/.test(a)) return true;
  if (/^2001:0?db8:/.test(a)) return true;
  if (/^64:ff9b:/.test(a)) return true;
  return false;
}
function checkUrl(raw, allowedHosts) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new NetError("invalid_url", "Invalid URL", { url: raw });
  }
  if (u.protocol !== "https:") throw new NetError("not_https", "Only https:// addresses are fetched", { url: raw });
  if (u.username || u.password) throw new NetError("credentials_in_url", "Addresses with user names or passwords are refused", { url: raw });
  if (u.port && u.port !== "443") throw new NetError("port_not_allowed", "Only the default https port is allowed", { url: raw });
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (isIpLiteral(host)) throw new NetError("ip_literal", "IP addresses are refused; use the official host name", { url: raw });
  const allow = allowedHosts.map((h) => h.toLowerCase());
  if (!allow.includes(host)) throw new NetError("host_not_allowed", `Host ${host} is not on this source's allowlist`, { url: raw });
  return u;
}
async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Text(text) {
  return sha256Hex(new TextEncoder().encode(text));
}
function retryAfter(h) {
  if (!h) return void 0;
  if (/^\d+$/.test(h.trim())) return Math.min(Number(h.trim()), 3600);
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.max(0, Math.min(3600, Math.round((t - Date.now()) / 1e3))) : void 0;
}
async function safeFetch(rawUrl, policy, deps) {
  const maxBytes = policy.maxBytes ?? 2e6;
  const timeoutMs = policy.timeoutMs ?? 15e3;
  const maxRedirects = policy.maxRedirects ?? 3;
  const redirects = [];
  let current = rawUrl;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      const u = checkUrl(current, policy.allowedHosts);
      if (deps.resolve) {
        let addrs;
        try {
          addrs = await deps.resolve(u.hostname);
        } catch {
          throw new NetError("network", "The host name could not be resolved", { url: current });
        }
        if (!addrs.length || addrs.some(isPrivateAddress)) {
          throw new NetError("private_address", "The host resolves to a private or reserved address", { url: current });
        }
      }
      let res;
      try {
        res = await deps.fetch(u.toString(), {
          method: "GET",
          redirect: "manual",
          signal: ctrl.signal,
          headers: { "User-Agent": USER_AGENT, "Accept": policy.accept.join(", "), ...policy.headers || {} }
        });
      } catch (e) {
        if (ctrl.signal.aborted) throw new NetError("timeout", `No answer within ${timeoutMs} ms`, { url: current });
        throw new NetError("network", "The request failed", { url: current });
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        try {
          await res.body?.cancel();
        } catch {
        }
        if (!loc) throw new NetError("http_error", "Redirect without a location", { status: res.status, url: current });
        if (hop >= maxRedirects) throw new NetError("too_many_redirects", `More than ${maxRedirects} redirects`, { url: current });
        const next = new URL(loc, u).toString();
        try {
          checkUrl(next, policy.allowedHosts);
        } catch (e) {
          throw new NetError("redirect_blocked", `Redirect to a refused address (${e.code})`, { url: next });
        }
        redirects.push(next);
        current = next;
        continue;
      }
      if (res.status === 429 || res.status === 503) {
        try {
          await res.body?.cancel();
        } catch {
        }
        throw new NetError("rate_limited", "The provider asked us to slow down", { status: res.status, retryAfterSeconds: retryAfter(res.headers.get("retry-after")), url: current });
      }
      if (res.status < 200 || res.status >= 300) {
        try {
          await res.body?.cancel();
        } catch {
        }
        throw new NetError("http_error", `HTTP ${res.status}`, { status: res.status, url: current });
      }
      const ctype = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!policy.accept.map((a) => a.toLowerCase()).includes(ctype)) {
        try {
          await res.body?.cancel();
        } catch {
        }
        throw new NetError("bad_content_type", `Unexpected content type ${ctype || "(none)"}`, { url: current });
      }
      const declared = Number(res.headers.get("content-length") || "0");
      if (declared > maxBytes) {
        try {
          await res.body?.cancel();
        } catch {
        }
        throw new NetError("too_large", `Response larger than ${maxBytes} bytes`, { url: current });
      }
      const chunks = [];
      let total = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (; ; ) {
          let r;
          try {
            r = await reader.read();
          } catch {
            if (ctrl.signal.aborted) throw new NetError("timeout", `No complete answer within ${timeoutMs} ms`, { url: current });
            throw new NetError("network", "The response was interrupted", { url: current });
          }
          if (r.done) break;
          total += r.value.byteLength;
          if (total > maxBytes) {
            try {
              await reader.cancel();
            } catch {
            }
            throw new NetError("too_large", `Response larger than ${maxBytes} bytes`, { url: current });
          }
          chunks.push(r.value);
        }
      }
      const all = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        all.set(c, off);
        off += c.byteLength;
      }
      const text = new TextDecoder("utf-8", { fatal: false }).decode(all);
      return { url: current, status: res.status, contentType: ctype, text, bytes: total, sha256: await sha256Hex(all), redirects };
    }
  } finally {
    clearTimeout(timer);
  }
}
function parseRobots(text, agent = "ocued-orie") {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], allow: [], disallow: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow" && val) cur.allow.push(val);
    if (key === "disallow" && val) cur.disallow.push(val);
  }
  const token = agent.toLowerCase();
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && token.startsWith(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return { allow: chosen.flatMap((g) => g.allow), disallow: chosen.flatMap((g) => g.disallow) };
}
function ruleMatches(rule, path) {
  const anchored = rule.endsWith("$");
  const body = anchored ? rule.slice(0, -1) : rule;
  const re = new RegExp("^" + body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
  return re.test(path);
}
function robotsAllows(rules, pathAndQuery) {
  let best = -1;
  let allowed = true;
  for (const r of rules.disallow) if (ruleMatches(r, pathAndQuery) && r.length > best) {
    best = r.length;
    allowed = false;
  }
  for (const r of rules.allow) if (ruleMatches(r, pathAndQuery) && r.length >= best) {
    best = r.length;
    allowed = true;
  }
  return allowed;
}
async function fetchRobots(origin, allowedHosts, deps, agent = "ocued-orie") {
  try {
    const r = await safeFetch(`https://${origin.hostname}/robots.txt`, { allowedHosts, accept: ["text/plain"], maxBytes: 5e5, timeoutMs: 1e4 }, deps);
    return parseRobots(r.text, agent);
  } catch (e) {
    if (e instanceof NetError && e.code === "http_error" && (e.status === 404 || e.status === 410)) return { allow: [], disallow: [] };
    return { allow: [], disallow: ["/"] };
  }
}

// supabase/functions/orie-conference-scan/handler.ts
var ACCEPT = {
  html: ["text/html", "application/xhtml+xml"],
  jsonld: ["text/html", "application/xhtml+xml", "application/ld+json", "application/json"],
  json_api: ["application/json", "application/ld+json"],
  rss: ["application/rss+xml", "application/xml", "text/xml"],
  atom: ["application/atom+xml", "application/xml", "text/xml"],
  ical: ["text/calendar"]
};
var MAX_URLS = 10;
async function handleConferenceScan(req, deps) {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const { db, json } = gate;
  const body = await readJson(req);
  if (!body) return json(400, { error: "Send a JSON body." });
  if (body.action !== "scan") return json(400, { error: "Unknown action." });
  const sourceId = String(body.source_id ?? "");
  if (!UUID_RE.test(sourceId)) return json(400, { error: "source_id must be a UUID." });
  const started = await db.rpc("orie_start_scan", { p_source_id: sourceId, p_trigger_kind: "manual" });
  if (started.error) {
    const status = started.error.code === "42501" ? 403 : started.error.code === "54000" ? 429 : started.error.code === "P0002" ? 404 : 409;
    return json(status, { error: started.error.message });
  }
  const cfg = started.data;
  const net = { fetch: deps.fetch, resolve: deps.resolve };
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const accept = ACCEPT[cfg.access_method] ?? ACCEPT.html;
  const urls = [...new Set([cfg.feed_url, ...cfg.scan_urls || []].filter(Boolean))];
  if (!urls.length) urls.push(cfg.base_url);
  const errors = [];
  const results = [];
  let fetched = 0, bytes = 0, items = 0;
  const hashes = [];
  const robots = /* @__PURE__ */ new Map();
  let finished = false;
  try {
    for (const url of urls.slice(0, MAX_URLS)) {
      let u;
      try {
        u = new URL(url);
      } catch {
        errors.push({ url, code: "invalid_url", message: "Invalid URL" });
        continue;
      }
      if (!robots.has(u.hostname)) robots.set(u.hostname, await fetchRobots(u, cfg.allowed_hosts, net));
      if (!robotsAllows(robots.get(u.hostname), u.pathname + u.search)) {
        errors.push({ url, code: "robots_disallowed", message: "robots.txt disallows this address" });
        continue;
      }
      if (fetched) await sleep(1e3);
      try {
        const page = await safeFetch(url, { allowedHosts: cfg.allowed_hosts, accept, maxBytes: 2e6, timeoutMs: 15e3, maxRedirects: 3 }, net);
        fetched++;
        bytes += page.bytes;
        hashes.push(page.sha256);
        const found = extractAny(page.text, page.contentType, page.url).slice(0, 100);
        items += found.length;
        for (const it of found) {
          const r = await db.rpc("orie_ingest_discovery", { p_scan_id: cfg.scan_id, p_item: {
            source_url: it.source_url,
            fetched_at: (deps.now?.() ?? /* @__PURE__ */ new Date()).toISOString(),
            extraction_method: it.extraction_method,
            extractor_version: EXTRACTOR_VERSION,
            content_hash: page.sha256,
            fields: it.fields,
            evidence: it.evidence
          } });
          if (r.error) errors.push({ url: it.source_url, code: "not_stored", message: r.error.message.slice(0, 200) });
          else results.push(r.data);
        }
      } catch (e) {
        errors.push({ url, code: e instanceof NetError ? e.code : "failed", message: e instanceof NetError ? e.message : "The page could not be read" });
      }
    }
    const status = fetched === 0 ? "failed" : errors.length ? "partial" : "succeeded";
    const contentHash = hashes.length ? await sha256Text(hashes.join("|")) : null;
    const fin = await db.rpc("orie_finish_scan", {
      p_scan_id: cfg.scan_id,
      p_status: status,
      p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items, content_hash: contentHash, extractor_version: EXTRACTOR_VERSION },
      p_errors: errors
    });
    finished = !fin.error;
    return json(200, {
      scan_id: cfg.scan_id,
      status,
      urls_fetched: fetched,
      items_found: items,
      unchanged_since_last_scan: !!contentHash && contentHash === cfg.last_content_hash,
      discoveries: results,
      errors,
      note: "Discoveries are not published. Verify, approve and publish each record in ORIE."
    });
  } finally {
    if (!finished) {
      try {
        await db.rpc("orie_finish_scan", { p_scan_id: cfg.scan_id, p_status: "failed", p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items }, p_errors: [...errors, { url: "", code: "aborted", message: "The scan stopped unexpectedly" }] });
      } catch (e) {
        deps.log?.("finish scan failed", e);
      }
    }
  }
}

// supabase/functions/orie-conference-scan/index.ts
Deno.serve((req) => handleConferenceScan(req, {
  env: Deno.env,
  fetch: (input, init) => fetch(input, init),
  // DNS check (defence in depth on top of the fixed host allowlist): every address must be public.
  // If the runtime offers no resolver the allowlist alone applies; if resolution fails, the fetch is refused.
  resolve: typeof Deno.resolveDns === "function" ? async (host) => [...await Deno.resolveDns(host, "A").catch(() => []), ...await Deno.resolveDns(host, "AAAA").catch(() => [])] : void 0,
  log: console.error,
  createUserClient: (authHeader, supabaseUrl, publishableKey2) => createClient(supabaseUrl, publishableKey2, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  })
}));
