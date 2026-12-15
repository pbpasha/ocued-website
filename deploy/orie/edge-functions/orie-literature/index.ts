// @ts-nocheck
// OcuEd orie-literature Edge Function: GENERATED single-file build of supabase/functions/orie-literature
// by deploy/orie/build_orie_edge_functions.sh. Do not edit by hand. Contains no keys or secrets.

// supabase/functions/orie-literature/index.ts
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
  const configured = (deps.env.get("OCUED_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = [...new Set(["https://ocued-site.eeyeboizz.workers.dev", ...configured])];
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
  if (req.method === "OPTIONS") {
    if (origin && !allowed.includes(origin)) return no(json(403, { error: "Origin not allowed. Add this exact site origin to OCUED_ALLOWED_ORIGINS." }));
    return no(new Response(null, { status: 204, headers: cors }));
  }
  if (req.method !== "POST") return no(json(405, { error: "Method not allowed" }));
  if (origin && !allowed.includes(origin)) return no(json(403, { error: "Origin not allowed. Add this exact site origin to OCUED_ALLOWED_ORIGINS." }));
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

// supabase/functions/_shared/orie/biblio.ts
function normDoi(v) {
  if (!v) return null;
  let s = String(v).trim().toLowerCase();
  s = s.replace(/^(https?:\/\/)?(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
  s = s.replace(/[.,;)\]]+$/, "");
  return /^10\.\d{4,9}\/\S+$/.test(s) ? s : null;
}
function normPmid(v) {
  if (v === null || v === void 0) return null;
  const s = String(v).trim().replace(/^pmid:\s*/i, "");
  return /^\d{1,9}$/.test(s) ? s.replace(/^0+(?=\d)/, "") : null;
}
function normPmcid(v) {
  if (!v) return null;
  const s = String(v).trim().toUpperCase();
  const m = /^(PMC)?(\d{1,10})$/.exec(s);
  return m ? "PMC" + m[2] : null;
}
function normText(v) {
  if (!v) return null;
  const s = String(v).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/<[^>]*>/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  return s || null;
}
function normPages(v) {
  if (!v) return null;
  const s = String(v).trim().replace(/[‐-―]/g, "-").replace(/\s+/g, "");
  const m = /^([A-Za-z]?\d+)-([A-Za-z]?\d+)$/.exec(s);
  if (!m) return s.toLowerCase();
  let [, a, b] = m;
  if (/^\d+$/.test(a) && /^\d+$/.test(b) && b.length < a.length) b = a.slice(0, a.length - b.length) + b;
  return `${a}-${b}`.toLowerCase();
}
function parseCitation(raw) {
  const out = {};
  const text2 = String(raw || "").replace(/\s+/g, " ").trim();
  const doi = /\b(10\.\d{4,9}\/[^\s"<>]+)/i.exec(text2);
  if (doi) {
    const d = normDoi(doi[1]);
    if (d) out.doi = d;
  }
  const pmid = /\bPMID:?\s*(\d{1,9})\b/i.exec(text2);
  if (pmid) out.pmid = normPmid(pmid[1]);
  const pmc = /\b(PMC\d{1,10})\b/i.exec(text2);
  if (pmc) out.pmcid = normPmcid(pmc[1]);
  const withoutIds = text2.replace(/\bdoi:?\s*10\.\S+/ig, "").replace(/\bhttps?:\/\/\S+/ig, "").replace(/\bPMID:?\s*\d+/ig, "").replace(/\bPMCID:?\s*PMC\d+/ig, "");
  const vol = /\b((?:19|20)\d{2})[^;]{0,20};\s*(\d+)(?:\s*\(([^)]+)\))?\s*:\s*([A-Za-z]?\d+(?:\s*[-–]\s*[A-Za-z]?\d+)?)/.exec(withoutIds);
  if (vol) {
    out.year = vol[1];
    out.volume = vol[2];
    if (vol[3]) out.issue = vol[3].trim();
    out.pages = normPages(vol[4]);
  }
  if (!out.year) {
    const y = /\b((?:18|19|20)\d{2})\b/.exec(withoutIds);
    if (y) out.year = y[1];
  }
  const parts = withoutIds.split(/\.\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const fa = /^([A-Z][A-Za-z'À-ɏ-]+)/.exec(parts[0]);
    if (fa) out.first_author = fa[1];
    out.title = parts[1].replace(/\.$/, "");
    const j = parts[2].replace(/\s*(?:19|20)\d{2}.*$/, "").trim();
    if (j) out.journal = j;
  }
  return out;
}
function firstAuthorFamily(m) {
  return m.authors && m.authors.length ? m.authors[0].family : null;
}
function cleanText(v, max = 4e3) {
  if (v === null || v === void 0) return void 0;
  const s = String(v).replace(/<[^>]*>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : void 0;
}
function groupResults(records) {
  const groups = [];
  const find = (r) => {
    const m = r.metadata;
    for (const g of groups) {
      const ids = (k) => g.records.map((x) => x.metadata[k]).filter(Boolean);
      const clash = (k) => m[k] && ids(k).length && !ids(k).includes(m[k]);
      if (clash("doi") || clash("pmid") || clash("pmcid")) continue;
      if (m.doi && ids("doi").includes(m.doi)) return [g, "doi"];
      if (m.pmid && ids("pmid").includes(m.pmid)) return [g, "pmid"];
      if (m.pmcid && ids("pmcid").includes(m.pmcid)) return [g, "pmcid"];
    }
    for (const g of groups) {
      const g0 = g.records[0].metadata;
      if (m.title && normText(m.title) === normText(g0.title) && normText(firstAuthorFamily(m)) === normText(firstAuthorFamily(g0)) && m.year && m.year === g0.year && !(m.doi && g.records.some((x) => x.metadata.doi && x.metadata.doi !== m.doi)) && !(m.pmid && g.records.some((x) => x.metadata.pmid && x.metadata.pmid !== m.pmid))) return [g, "title_author_year"];
    }
    return [void 0, "new"];
  };
  for (const r of records) {
    const [g, by] = find(r);
    if (g) {
      g.records.push(r);
      if (g.matched_by === "new") g.matched_by = by;
    } else groups.push({ key: r.metadata.doi || (r.metadata.pmid ? "pmid:" + r.metadata.pmid : `${r.provider}:${r.record_id}`), matched_by: "new", records: [r], conflicts: {} });
  }
  for (const g of groups) {
    for (const f of ["title", "journal", "year", "volume", "issue", "pages"]) {
      const vals = g.records.filter((r) => r.metadata[f]).map((r) => ({ provider: r.provider, value: String(r.metadata[f]) }));
      const norm = new Set(vals.map((v) => f === "pages" ? normPages(v.value) : normText(v.value)));
      if (norm.size > 1) g.conflicts[f] = vals;
    }
  }
  return groups;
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
async function sha256Text(text2) {
  return sha256Hex(new TextEncoder().encode(text2));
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
      const text2 = new TextDecoder("utf-8", { fatal: false }).decode(all);
      return { url: current, status: res.status, contentType: ctype, text: text2, bytes: total, sha256: await sha256Hex(all), redirects };
    }
  } finally {
    clearTimeout(timer);
  }
}

// supabase/functions/_shared/orie/providers.ts
var fingerprint = (r) => ({ response_sha256: r.sha256, response_bytes: r.bytes });
var noteResponse = (list, shownUrl, r) => {
  list.push({ url: shownUrl, sha256: r.sha256, bytes: r.bytes });
};
var PROVIDER_HOSTS = {
  pubmed: ["eutils.ncbi.nlm.nih.gov"],
  crossref: ["api.crossref.org"],
  europepmc: ["www.ebi.ac.uk"]
};
var DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function dateBound(value, side) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return null;
  const [ys, ms, ds] = value.split("-");
  const y = Number(ys);
  if (y < 1e3 || y > 2999) return null;
  const m = ms === void 0 ? side === "start" ? 1 : 12 : Number(ms);
  if (m < 1 || m > 12) return null;
  const last = daysInMonth(y, m);
  const d = ds === void 0 ? side === "start" ? 1 : last : Number(ds);
  if (d < 1 || d > last) return null;
  return `${ys}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function dateRange(q) {
  return { from: q.from ? dateBound(q.from, "start") : null, to: q.to ? dateBound(q.to, "end") : null };
}
var OPEN_START = "1800-01-01";
var OPEN_END = "3000-12-31";
function validateQuery(q) {
  if (!q || !["topic", "title", "author", "doi", "pmid"].includes(q.kind)) return "Unknown search type";
  const text2 = String(q.q ?? "").trim();
  if (text2.length < 2 || text2.length > 300) return "Enter 2 to 300 characters";
  if (q.kind === "doi" && !normDoi(text2)) return "Not a DOI (10.xxxx/...)";
  if (q.kind === "pmid" && !normPmid(text2)) return "Not a PMID (digits only)";
  if (q.from && !dateBound(q.from, "start")) return "From date must be a real date: YYYY, YYYY-MM or YYYY-MM-DD";
  if (q.to && !dateBound(q.to, "end")) return "To date must be a real date: YYYY, YYYY-MM or YYYY-MM-DD";
  const r = dateRange(q);
  if (r.from && r.to && r.from > r.to) return "From date is after the To date";
  return null;
}
var lim = (q) => Math.max(1, Math.min(Number(q.limit) || 20, 50));
function failure(provider, e, urls, responses = []) {
  if (e instanceof NetError) return { provider, status: "error", records: [], urls, responses, error: { code: e.code, message: e.message, retryAfterSeconds: e.retryAfterSeconds } };
  if (e instanceof SyntaxError) return { provider, status: "error", records: [], urls, responses, error: { code: "malformed", message: "The provider returned data that could not be read" } };
  return { provider, status: "error", records: [], urls, responses, error: { code: "failed", message: "The provider could not be queried" } };
}
function xmlDecode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#x([0-9a-f]+);/gi, (_, h) => {
    const n = parseInt(h, 16);
    return n > 0 && n < 1114112 ? String.fromCodePoint(n) : "";
  }).replace(/&#(\d+);/g, (_, d) => {
    const n = Number(d);
    return n > 0 && n < 1114112 ? String.fromCodePoint(n) : "";
  }).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function blocks(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  let m;
  while (m = re.exec(xml)) out.push(m[0]);
  return out;
}
function inner(xml, tag) {
  if (!xml) return void 0;
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1] : void 0;
}
function plain(v, max) {
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : void 0;
}
function text(xml, tag, max = 2e3) {
  const v = inner(xml, tag);
  return v === void 0 ? void 0 : plain(xmlDecode(v.replace(/<[^>]*>/g, " ")), max);
}
function attr(tagXml, name) {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tagXml.slice(0, tagXml.indexOf(">") + 1));
  return m ? xmlDecode(m[1]) : void 0;
}
function parsePubmedXml(xml) {
  if (!/<PubmedArticleSet[\s>]/.test(xml)) throw new SyntaxError("not a PubmedArticleSet");
  return blocks(xml, "PubmedArticle").map((a) => {
    const m = {};
    const citation = inner(a, "MedlineCitation");
    const pmid = normPmid(text(citation, "PMID"));
    if (pmid) m.pmid = pmid;
    const article = inner(citation, "Article");
    const title = text(article, "ArticleTitle", 1e3);
    if (title) m.title = title.replace(/\.$/, "");
    const journal = inner(article, "Journal");
    const jt = text(journal, "Title", 300);
    if (jt) m.journal = jt;
    const ji = inner(journal, "JournalIssue");
    const vol = text(ji, "Volume", 50);
    if (vol) m.volume = vol;
    const iss = text(ji, "Issue", 50);
    if (iss) m.issue = iss;
    const pd = inner(ji, "PubDate");
    const year = text(pd, "Year", 4) || /\b(1[89]\d{2}|2\d{3})\b/.exec(text(pd, "MedlineDate", 50) || "")?.[1];
    if (year) m.year = year;
    const ad = blocks(article || "", "ArticleDate").find((x) => (attr(x, "DateType") || "Electronic") === "Electronic");
    const oy = text(ad, "Year", 4);
    if (oy) m.online_year = oy;
    const pg = text(inner(article, "Pagination"), "MedlinePgn", 50);
    const eloc = blocks(article || "", "ELocationID");
    if (pg) m.pages = pg;
    else {
      const pii = eloc.find((x) => attr(x, "EIdType") === "pii");
      if (pii) m.pages = plain(xmlDecode(inner(pii, "ELocationID") || ""), 50);
    }
    const authors = [];
    for (const au of blocks(inner(article, "AuthorList") || "", "Author")) {
      const family = text(au, "LastName", 100) || text(au, "CollectiveName", 200);
      if (family) authors.push({ family, given: text(au, "ForeName", 100) ?? null });
    }
    if (authors.length) m.authors = authors;
    const abs = blocks(inner(article, "Abstract") || "", "AbstractText").map((x) => {
      const label = attr(x, "Label");
      const t = plain(xmlDecode((inner(x, "AbstractText") || "").replace(/<[^>]*>/g, " ")), 6e3);
      return t ? label ? `${label}: ${t}` : t : "";
    }).filter(Boolean).join("\n");
    if (abs) m.abstract = abs.slice(0, 1e4);
    const ids = blocks(inner(a, "PubmedData") || "", "ArticleId");
    const doiId = ids.find((x) => attr(x, "IdType") === "doi");
    const doi = normDoi(doiId ? xmlDecode(inner(doiId, "ArticleId") || "") : xmlDecode(inner(eloc.find((x) => attr(x, "EIdType") === "doi") || "", "ELocationID") || ""));
    if (doi) m.doi = doi;
    const pmc = ids.find((x) => attr(x, "IdType") === "pmc");
    const pmcid = normPmcid(pmc ? xmlDecode(inner(pmc, "ArticleId") || "") : null);
    if (pmcid) m.pmcid = pmcid;
    const types = blocks(inner(article, "PublicationTypeList") || "", "PublicationType").map((x) => plain(xmlDecode(inner(x, "PublicationType") || ""), 100)).filter(Boolean);
    if (types.length) m.publication_types = types;
    const notices = [];
    const refType = { RetractionIn: "retraction", ErratumIn: "erratum", ExpressionOfConcernIn: "expression_of_concern", CorrectedandRepublishedIn: "correction", PartialRetractionIn: "retraction" };
    for (const cc of blocks(inner(citation, "CommentsCorrectionsList") || "", "CommentsCorrections")) {
      const t = refType[attr(cc, "RefType") || ""];
      if (!t) continue;
      const npmid = normPmid(text(cc, "PMID", 20));
      notices.push({ type: t, url: npmid ? `https://pubmed.ncbi.nlm.nih.gov/${npmid}/` : null, details: text(cc, "RefSource", 500) ?? null, source: "pubmed" });
    }
    if (types.includes("Retracted Publication") && !notices.some((n) => n.type === "retraction")) {
      notices.push({ type: "retraction", url: m.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${m.pmid}/` : null, details: "PubMed publication type: Retracted Publication", source: "pubmed" });
    }
    if (notices.length) m.notices = notices;
    return m;
  });
}
function pubmedTerm(q) {
  const t = q.q.trim().replace(/"/g, "");
  let term = q.kind === "title" ? `"${t}"[Title]` : q.kind === "author" ? `${t}[Author]` : q.kind === "doi" ? `"${normDoi(t)}"[AID]` : t;
  const r = dateRange(q);
  if (r.from || r.to) {
    const f = (r.from || OPEN_START).replace(/-/g, "/");
    const to = (r.to || OPEN_END).replace(/-/g, "/");
    term += ` AND ("${f}"[Date - Publication] : "${to}"[Date - Publication])`;
  }
  return term;
}
async function pubmedFetchIds(ids, deps, env, urls, responses = []) {
  if (!ids.length) return [];
  const p = new URLSearchParams({ db: "pubmed", retmode: "xml", id: ids.join(","), tool: "ocued-orie" });
  if (env.ncbiApiKey) p.set("api_key", env.ncbiApiKey);
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?${p}`;
  const shown = url.replace(/&api_key=[^&]*/, "");
  urls.push(shown);
  const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.pubmed], accept: ["text/xml", "application/xml"], maxBytes: 5e6 }, deps);
  noteResponse(responses, shown, r);
  const at = (env.now?.() ?? /* @__PURE__ */ new Date()).toISOString();
  return parsePubmedXml(r.text).filter((m) => m.pmid).map((m) => ({ provider: "pubmed", record_id: m.pmid, url: shown, retrieved_at: at, ...fingerprint(r), metadata: m }));
}
async function pubmedSearch(q, deps, env = {}) {
  const urls = [];
  const responses = [];
  try {
    let ids;
    if (q.kind === "pmid") ids = [normPmid(q.q)];
    else {
      const p = new URLSearchParams({ db: "pubmed", retmode: "json", retmax: String(lim(q)), term: pubmedTerm(q), tool: "ocued-orie" });
      if (env.ncbiApiKey) p.set("api_key", env.ncbiApiKey);
      const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${p}`;
      urls.push(url.replace(/&api_key=[^&]*/, ""));
      const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.pubmed], accept: ["application/json", "text/json"] }, deps);
      noteResponse(responses, url.replace(/&api_key=[^&]*/, ""), r);
      const j = JSON.parse(r.text);
      const list = j?.esearchresult?.idlist;
      if (!Array.isArray(list)) throw new SyntaxError("esearch without idlist");
      ids = list.map((x) => normPmid(String(x))).filter(Boolean);
      await (env.sleep ?? ((ms) => new Promise((res) => setTimeout(res, ms))))(env.ncbiApiKey ? 110 : 350);
    }
    const records = await pubmedFetchIds(ids.slice(0, lim(q)), deps, env, urls, responses);
    return { provider: "pubmed", status: "ok", records, urls, responses };
  } catch (e) {
    return failure("pubmed", e, urls, responses);
  }
}
var CROSSREF_NOTICE = {
  retraction: "retraction",
  withdrawal: "retraction",
  removal: "retraction",
  partial_retraction: "retraction",
  correction: "correction",
  corrigendum: "correction",
  erratum: "erratum",
  expression_of_concern: "expression_of_concern"
};
function crYear(d) {
  const y = d?.["date-parts"]?.[0]?.[0];
  return Number.isInteger(y) && y > 1700 && y < 2300 ? String(y) : void 0;
}
function mapCrossref(w) {
  if (!w || typeof w !== "object") throw new SyntaxError("not a Crossref work");
  const m = {};
  const title = cleanText(Array.isArray(w.title) ? w.title[0] : w.title, 1e3);
  if (title) m.title = title.replace(/\.$/, "");
  const doi = normDoi(w.DOI);
  if (doi) m.doi = doi;
  const journal = cleanText(Array.isArray(w["container-title"]) ? w["container-title"][0] : void 0, 300);
  if (journal) m.journal = journal;
  const year = crYear(w["published-print"]) || crYear(w.issue?.["published-print"]) || crYear(w.issued);
  if (year) m.year = year;
  const oy = crYear(w["published-online"]);
  if (oy) m.online_year = oy;
  const vol = cleanText(w.volume, 50);
  if (vol) m.volume = vol;
  const iss = cleanText(w.issue, 50);
  if (iss) m.issue = iss;
  const pages = cleanText(w.page, 50) || cleanText(w["article-number"], 50);
  if (pages) m.pages = pages;
  if (Array.isArray(w.author)) {
    const a = w.author.map((x) => ({ family: cleanText(x?.family ?? x?.name, 200), given: cleanText(x?.given, 100) ?? null })).filter((x) => x.family);
    if (a.length) m.authors = a;
  }
  const abs = cleanText(w.abstract, 1e4);
  if (abs) m.abstract = abs;
  if (typeof w.type === "string") m.publication_types = [w.type];
  const notices = [];
  for (const u of Array.isArray(w["updated-by"]) ? w["updated-by"] : []) {
    const t = CROSSREF_NOTICE[String(u?.type || "").toLowerCase()];
    const nd = normDoi(u?.DOI);
    if (t) notices.push({ type: t, doi: nd, url: nd ? `https://doi.org/${nd}` : null, date: dateOf(u?.updated), details: `Crossref: ${u?.type}${u?.label ? " (" + cleanText(u.label, 100) + ")" : ""}`, source: "crossref" });
  }
  if (notices.length) m.notices = notices;
  return m;
}
function dateOf(d) {
  const p = d?.["date-parts"]?.[0];
  if (!Array.isArray(p) || !Number.isInteger(p[0])) return null;
  const [y, mo = 1, da = 1] = p;
  return `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`;
}
async function crossrefSearch(q, deps, env = {}) {
  const urls = [];
  const responses = [];
  try {
    const at = () => (env.now?.() ?? /* @__PURE__ */ new Date()).toISOString();
    if (q.kind === "doi") {
      const doi = normDoi(q.q);
      const url2 = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
      urls.push(url2);
      let r2;
      try {
        r2 = await safeFetch(url2, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ["application/json"] }, deps);
      } catch (e) {
        if (e instanceof NetError && e.status === 404) return { provider: "crossref", status: "ok", records: [], urls, responses };
        throw e;
      }
      noteResponse(responses, url2, r2);
      const j = JSON.parse(r2.text);
      const m = mapCrossref(j?.message);
      return { provider: "crossref", status: "ok", records: m.doi ? [{ provider: "crossref", record_id: m.doi, url: url2, retrieved_at: at(), ...fingerprint(r2), metadata: m }] : [], urls, responses };
    }
    if (q.kind === "pmid") return { provider: "crossref", status: "skipped", records: [], urls, responses };
    const p = new URLSearchParams({ rows: String(lim(q)) });
    p.set(q.kind === "title" ? "query.title" : q.kind === "author" ? "query.author" : "query.bibliographic", q.q.trim());
    const filters = [];
    const range = dateRange(q);
    if (range.from) filters.push(`from-pub-date:${range.from}`);
    if (range.to) filters.push(`until-pub-date:${range.to}`);
    if (filters.length) p.set("filter", filters.join(","));
    const url = `https://api.crossref.org/works?${p}`;
    urls.push(url);
    const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ["application/json"], maxBytes: 5e6 }, deps);
    noteResponse(responses, url, r);
    const items = JSON.parse(r.text)?.message?.items;
    if (!Array.isArray(items)) throw new SyntaxError("Crossref search without items");
    const records = items.map(mapCrossref).filter((m) => m.doi).map((m) => ({ provider: "crossref", record_id: m.doi, url, retrieved_at: at(), ...fingerprint(r), metadata: m }));
    return { provider: "crossref", status: "ok", records, urls, responses };
  } catch (e) {
    return failure("crossref", e, urls, responses);
  }
}
async function crossrefNotices(doi, deps) {
  const url = `https://api.crossref.org/works?${new URLSearchParams({ filter: `updates:${doi}`, rows: "20" })}`;
  const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ["application/json"] }, deps);
  const items = JSON.parse(r.text)?.message?.items;
  if (!Array.isArray(items)) throw new SyntaxError("Crossref notices without items");
  const notices = [];
  for (const w of items) {
    for (const u of Array.isArray(w?.["update-to"]) ? w["update-to"] : []) {
      if (normDoi(u?.DOI) !== normDoi(doi)) continue;
      const t = CROSSREF_NOTICE[String(u?.type || "").toLowerCase()];
      const nd = normDoi(w?.DOI);
      if (t) notices.push({ type: t, doi: nd, url: nd ? `https://doi.org/${nd}` : null, date: dateOf(u?.updated) || dateOf(w?.issued), details: cleanText(Array.isArray(w?.title) ? w.title[0] : w?.title, 500) || `Crossref ${u.type} notice`, source: "crossref" });
    }
  }
  return { notices, url };
}
function mapEuropePmc(r) {
  if (!r || typeof r !== "object") throw new SyntaxError("not a Europe PMC result");
  const m = {};
  const t = cleanText(r.title, 1e3);
  if (t) m.title = t.replace(/\.$/, "");
  const doi = normDoi(r.doi);
  if (doi) m.doi = doi;
  const pmid = normPmid(r.pmid);
  if (pmid) m.pmid = pmid;
  const pmcid = normPmcid(r.pmcid);
  if (pmcid) m.pmcid = pmcid;
  const j = cleanText(r.journalInfo?.journal?.title, 300);
  if (j) m.journal = j;
  const y = cleanText(r.journalInfo?.yearOfPublication ?? r.pubYear, 4);
  if (y && /^\d{4}$/.test(y)) m.year = y;
  const v = cleanText(r.journalInfo?.volume, 50);
  if (v) m.volume = v;
  const i = cleanText(r.journalInfo?.issue, 50);
  if (i) m.issue = i;
  const pg = cleanText(r.pageInfo, 50);
  if (pg) m.pages = pg;
  const list = r.authorList?.author;
  if (Array.isArray(list)) {
    const a = list.map((x) => ({ family: cleanText(x?.lastName ?? x?.collectiveName, 200), given: cleanText(x?.firstName, 100) ?? null })).filter((x) => x.family);
    if (a.length) m.authors = a;
  }
  const abs = cleanText(r.abstractText, 1e4);
  if (abs) m.abstract = abs;
  const pt = r.pubTypeList?.pubType;
  if (Array.isArray(pt)) m.publication_types = pt.map((x) => cleanText(x, 100)).filter(Boolean);
  return m;
}
function epmcQuery(q) {
  const t = q.q.trim().replace(/"/g, "");
  let s = q.kind === "title" ? `TITLE:"${t}"` : q.kind === "author" ? `AUTH:"${t}"` : q.kind === "doi" ? `DOI:"${normDoi(t)}"` : q.kind === "pmid" ? `EXT_ID:${normPmid(t)} AND SRC:MED` : t;
  const r = dateRange(q);
  if (r.from || r.to) s = `(${s}) AND FIRST_PDATE:[${r.from || OPEN_START} TO ${r.to || OPEN_END}]`;
  return s;
}
async function europePmcSearch(q, deps, env = {}) {
  const urls = [];
  const responses = [];
  try {
    const p = new URLSearchParams({ query: epmcQuery(q), format: "json", resultType: "core", pageSize: String(lim(q)) });
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?${p}`;
    urls.push(url);
    const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.europepmc], accept: ["application/json"], maxBytes: 5e6 }, deps);
    noteResponse(responses, url, r);
    const list = JSON.parse(r.text)?.resultList?.result;
    if (!Array.isArray(list)) throw new SyntaxError("Europe PMC without resultList");
    const at = (env.now?.() ?? /* @__PURE__ */ new Date()).toISOString();
    const records = list.map((x) => ({ id: String(x?.source || "EPMC") + ":" + String(x?.id || ""), m: mapEuropePmc(x) })).filter((x) => /^[A-Z]+:\S+$/.test(x.id)).map((x) => ({ provider: "europepmc", record_id: x.id, url, retrieved_at: at, ...fingerprint(r), metadata: x.m }));
    return { provider: "europepmc", status: "ok", records, urls, responses };
  } catch (e) {
    return failure("europepmc", e, urls, responses);
  }
}

// supabase/functions/_shared/orie/rvp.ts
var PROTOCOL = "ORIE-RVP-001 v1.0";
var CHECK_KEYS = ["title", "authors", "journal", "year", "doi", "pmid", "volume_issue", "pages", "retraction", "correction"];
var AUTHORITATIVE = /* @__PURE__ */ new Set(["pubmed", "crossref"]);
var STOP = /* @__PURE__ */ new Set(["of", "the", "and", "for", "in", "on", "&"]);
function journalMatches(a, b) {
  const x = normText(a), y = normText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const ta = x.split(" ").filter((w) => !STOP.has(w));
  const tb = y.split(" ").filter((w) => !STOP.has(w));
  const [short, long] = ta.join("").length <= tb.join("").length ? [ta, tb] : [tb, ta];
  if (short.length !== long.length) return false;
  return short.every((w, i) => long[i].startsWith(w));
}
function tokens(s) {
  return new Set((normText(s) || "").split(" ").filter(Boolean));
}
function titleSimilarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}
function values(records, pick) {
  return records.map((r) => ({ provider: r.provider, value: pick(r) })).filter((v) => v.value);
}
function proposeChecks(cit, all, screening) {
  const recs = all.filter((r) => AUTHORITATIVE.has(r.provider));
  const c = {};
  const none = (k) => ({ status: "unavailable", note: `No authoritative record gives the ${k}` });
  {
    const auth = values(recs, (r) => r.metadata.title);
    if (!recs.length) c.title = { status: "unavailable", note: "No authoritative record was found for this citation", submitted: cit.title ?? null };
    else if (!cit.title) c.title = { status: "unavailable", note: "The citation states no title", submitted: null, authoritative: auth };
    else if (!auth.length) c.title = { ...none("title"), submitted: cit.title };
    else {
      const best = Math.max(...auth.map((v) => titleSimilarity(cit.title, v.value)));
      const exact = auth.some((v) => normText(v.value) === normText(cit.title));
      c.title = exact ? { status: "match", submitted: cit.title, authoritative: auth } : best >= 0.9 ? { status: "match", note: "Minor wording or punctuation differences; check them", submitted: cit.title, authoritative: auth } : { status: "mismatch", note: `Title differs (similarity ${best.toFixed(2)})`, submitted: cit.title, authoritative: auth };
    }
  }
  {
    const auth = values(recs, (r) => r.metadata.authors?.[0]?.family);
    if (!cit.first_author) c.authors = { status: "unavailable", note: "The citation states no author", submitted: null, authoritative: auth };
    else if (!auth.length) c.authors = { ...none("authors"), submitted: cit.first_author };
    else c.authors = auth.some((v) => normText(v.value) === normText(cit.first_author)) ? { status: "match", note: "First author and position checked; compare the full author list on the record", submitted: cit.first_author, authoritative: auth } : { status: "mismatch", note: "First author differs", submitted: cit.first_author, authoritative: auth };
  }
  {
    const auth = values(recs, (r) => r.metadata.journal);
    if (!cit.journal) c.journal = { status: "unavailable", note: "The citation states no journal", submitted: null, authoritative: auth };
    else if (!auth.length) c.journal = { ...none("journal"), submitted: cit.journal };
    else c.journal = auth.some((v) => journalMatches(cit.journal, v.value)) ? { status: "match", submitted: cit.journal, authoritative: auth } : { status: "mismatch", note: "Journal differs (abbreviations are compared word by word)", submitted: cit.journal, authoritative: auth };
  }
  {
    const auth = values(recs, (r) => r.metadata.year);
    const online = values(recs, (r) => r.metadata.online_year);
    if (!cit.year) c.year = { status: "unavailable", note: "The citation states no year", submitted: null, authoritative: [...auth, ...online] };
    else if (!auth.length && !online.length) c.year = { ...none("year"), submitted: cit.year };
    else if (auth.some((v) => v.value === cit.year)) c.year = { status: "match", submitted: cit.year, authoritative: auth };
    else if (online.some((v) => v.value === cit.year)) c.year = { status: "match", note: "Matches the online (electronic) publication year, not the issue year", submitted: cit.year, authoritative: [...auth, ...online] };
    else c.year = { status: "mismatch", submitted: cit.year, authoritative: [...auth, ...online] };
  }
  for (const [key, norm, pick] of [
    ["doi", normDoi, (r) => r.metadata.doi],
    ["pmid", normPmid, (r) => r.metadata.pmid]
  ]) {
    const auth = values(recs, pick);
    const sub = cit[key] ? norm(cit[key]) : null;
    if (!auth.length && !sub) c[key] = { status: "not_applicable", note: `No ${key.toUpperCase()} in the citation or in any authoritative record`, submitted: null, authoritative: [] };
    else if (!sub) {
      const distinct = new Set(auth.map((v) => norm(v.value)));
      c[key] = distinct.size === 1 ? { status: "match", note: `Not stated in the citation; resolved from the authoritative record (${auth[0].value})`, submitted: null, authoritative: auth } : { status: "unavailable", note: `The citation gives no ${key.toUpperCase()} and the authoritative records disagree`, submitted: null, authoritative: auth };
    } else if (!auth.length) c[key] = { status: "unavailable", note: `No authoritative record confirms this ${key.toUpperCase()}`, submitted: sub, authoritative: [] };
    else c[key] = auth.some((v) => norm(v.value) === sub) ? auth.every((v) => norm(v.value) === sub) ? { status: "match", submitted: sub, authoritative: auth } : { status: "mismatch", note: "Authoritative records disagree about this identifier", submitted: sub, authoritative: auth } : { status: "mismatch", note: `${key.toUpperCase()} resolves to a different record`, submitted: sub, authoritative: auth };
  }
  {
    const auth = values(recs, (r) => [r.metadata.volume, r.metadata.issue].filter(Boolean).join("(") + (r.metadata.issue ? ")" : ""));
    const sub = cit.volume ? cit.volume + (cit.issue ? `(${cit.issue})` : "") : null;
    if (!sub) c.volume_issue = { status: "unavailable", note: "The citation states no volume", submitted: null, authoritative: auth };
    else if (!auth.length) c.volume_issue = { ...none("volume or issue"), submitted: sub };
    else {
      const ok = recs.some((r) => r.metadata.volume && normText(r.metadata.volume) === normText(cit.volume) && (!cit.issue || !r.metadata.issue || normText(r.metadata.issue) === normText(cit.issue)));
      c.volume_issue = ok ? { status: "match", submitted: sub, authoritative: auth } : { status: "mismatch", submitted: sub, authoritative: auth };
    }
  }
  {
    const auth = values(recs, (r) => r.metadata.pages);
    if (!cit.pages) c.pages = { status: "unavailable", note: "The citation states no pages or article number", submitted: null, authoritative: auth };
    else if (!auth.length) c.pages = { ...none("pages"), submitted: cit.pages };
    else c.pages = auth.some((v) => normPages(v.value) === normPages(cit.pages)) ? { status: "match", submitted: cit.pages, authoritative: auth } : { status: "mismatch", submitted: cit.pages, authoritative: auth };
  }
  const ret = screening.notices.filter((n) => n.type === "retraction");
  const cor = screening.notices.filter((n) => n.type !== "retraction");
  const failedNote = screening.failures.length ? `Screening incomplete: ${screening.failures.join("; ")}` : "Integrity screening was not run";
  c.retraction = ret.length ? { status: "notice", note: ret.map((n) => n.details || n.type).join("; ") } : screening.screened ? { status: "clear", note: "No retraction found in Crossref or PubMed" } : { status: "unavailable", note: failedNote };
  c.correction = cor.length ? { status: "notice", note: cor.map((n) => `${n.type}: ${n.details || ""}`).join("; ") } : screening.screened ? { status: "clear", note: "No correction, erratum or expression of concern found in Crossref or PubMed" } : { status: "unavailable", note: failedNote };
  return c;
}
function previewOutcome(c, hasPublication, screened) {
  if (c.retraction.status === "notice" || c.correction.status === "notice") return "RETRACTED OR CORRECTED";
  if (!hasPublication || c.title.status !== "match") return "UNVERIFIED";
  if (["title", "authors", "journal", "doi", "pmid"].some((k) => c[k].status === "mismatch")) return "UNVERIFIED";
  if (!screened) return "PARTIALLY VERIFIED";
  if (CHECK_KEYS.some((k) => ["mismatch", "unavailable"].includes(c[k].status))) return "PARTIALLY VERIFIED";
  if (c.doi.status !== "match" && c.pmid.status !== "match" && !(c.doi.status === "not_applicable" && c.pmid.status === "not_applicable")) return "PARTIALLY VERIFIED";
  return "VERIFIED";
}

// supabase/functions/orie-literature/handler.ts
var PROVIDERS = ["pubmed", "crossref", "europepmc"];
function runProvider(p, q, net, deps) {
  const env = { ncbiApiKey: deps.env.get("ORIE_NCBI_API_KEY") || void 0, sleep: deps.sleep, now: deps.now };
  return p === "pubmed" ? pubmedSearch(q, net, env) : p === "crossref" ? crossrefSearch(q, net, env) : europePmcSearch(q, net, env);
}
async function ingest(db, r, warnings) {
  const res = await db.rpc("orie_ingest_record", {
    p_provider: r.provider,
    p_record_id: r.record_id,
    p_url: r.url,
    p_retrieved_at: r.retrieved_at,
    p_metadata: r.metadata,
    p_response_sha256: r.response_sha256,
    p_response_bytes: r.response_bytes
  });
  if (res.error) {
    warnings.push(`${r.provider} ${r.record_id}: not stored (${res.error.message})`);
    return { publication_id: null, source_record_id: null };
  }
  const rec = await db.from("orie_source_records").select("id").eq("provider", r.provider).eq("provider_record_id", r.record_id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return { publication_id: typeof res.data === "string" ? res.data : null, source_record_id: rec?.data?.id ?? null };
}
async function recordStatus(db, o) {
  if (o.status === "skipped") return;
  await db.rpc("orie_record_provider_status", { p_provider: o.provider, p_ok: o.status === "ok", p_error: o.error ? `${o.error.code}: ${o.error.message}` : null });
}
async function handleLiterature(req, deps) {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const { json } = gate;
  const db = gate.db;
  const body = await readJson(req);
  if (!body) return json(400, { error: "Send a JSON body." });
  const net = { fetch: deps.fetch, resolve: deps.resolve };
  if (body.action === "search") {
    const q = body.query || {};
    const problem = validateQuery(q);
    if (problem) return json(400, { error: problem });
    const providers = (Array.isArray(body.providers) && body.providers.length ? body.providers : PROVIDERS).filter((p) => PROVIDERS.includes(String(p)));
    if (!providers.length) return json(400, { error: "Choose at least one provider." });
    const canonical = { kind: q.kind, q: String(q.q).trim().toLowerCase().replace(/\s+/g, " "), from: q.from || null, to: q.to || null, limit: Math.max(1, Math.min(Number(q.limit) || 20, 50)), providers: [...providers].sort() };
    const key = await sha256Text(JSON.stringify(canonical));
    if (body.refresh !== true) {
      const cached = await db.rpc("orie_cached_search", { p_query_key: key, p_max_age_minutes: 1440 });
      if (!cached.error && cached.data) return json(200, { cached: true, search: cached.data, protocol_note: "A search result is not verification (ORIE-RVP-001)." });
    }
    const outcomes = await Promise.all(providers.map((p) => runProvider(p, { ...q, limit: canonical.limit }, net, deps)));
    const warnings = [];
    const pubIds = /* @__PURE__ */ new Set();
    const recordsOut = [];
    for (const o of outcomes) {
      await recordStatus(db, o);
      for (const r of o.records) {
        const ids = await ingest(db, r, warnings);
        if (ids.publication_id) pubIds.add(ids.publication_id);
        recordsOut.push({ ...r, ...ids });
      }
    }
    const errors = outcomes.filter((o) => o.status === "error");
    const status = errors.length === 0 ? "complete" : errors.length < outcomes.filter((o) => o.status !== "skipped").length ? "partial" : "failed";
    const providerResults = Object.fromEntries(outcomes.map((o) => [o.provider, { status: o.status, count: o.records.length, error: o.error ?? null, urls: o.urls.slice(0, 3), responses: (o.responses ?? []).slice(0, 5) }]));
    const saved = await db.rpc("orie_record_search", { p_query: canonical, p_query_key: key, p_providers: providers, p_status: status, p_provider_results: providerResults, p_publication_ids: [...pubIds].slice(0, 200) });
    if (saved.error) warnings.push("The search was not saved: " + saved.error.message);
    return json(200, {
      cached: false,
      status,
      search_id: saved.data ?? null,
      providers: providerResults,
      warnings,
      groups: groupResults(recordsOut).map((g) => ({ ...g, publication_ids: [...new Set(g.records.map((r) => r.publication_id).filter(Boolean))] })),
      protocol_note: "A search result is not verification (ORIE-RVP-001)."
    });
  }
  if (body.action === "verify") {
    const refId = String(body.reference_id ?? "");
    if (!UUID_RE.test(refId)) return json(400, { error: "reference_id must be a UUID." });
    const ref = await db.from("orie_references").select("id,original_citation,parsed").eq("id", refId).maybeSingle();
    if (ref.error) return json(500, { error: "Could not load the reference." });
    if (!ref.data) return json(404, { error: "Reference not found." });
    const steps = [];
    const at = () => (deps.now?.() ?? /* @__PURE__ */ new Date()).toISOString();
    const cit = { ...parseCitation(ref.data.original_citation), ...ref.data.parsed && typeof ref.data.parsed === "object" ? ref.data.parsed : {} };
    steps.push({ step: "extraction", at: at(), detail: JSON.stringify(cit).slice(0, 500) });
    const outcomes = [];
    const doi = normDoi(cit.doi);
    const pmid = normPmid(cit.pmid);
    if (doi) {
      outcomes.push(await crossrefSearch({ kind: "doi", q: doi }, net, { now: deps.now }));
      outcomes.push(await runProvider("pubmed", { kind: "doi", q: doi, limit: 3 }, net, deps));
    }
    if (pmid && !outcomes.some((o) => o.records.some((r) => r.metadata.pmid === pmid))) outcomes.push(await runProvider("pubmed", { kind: "pmid", q: pmid }, net, deps));
    if (!doi && !pmid && cit.title) {
      outcomes.push(await runProvider("pubmed", { kind: "title", q: cit.title, limit: 5 }, net, deps));
      outcomes.push(await crossrefSearch({ kind: "title", q: cit.title, limit: 5 }, net, { now: deps.now }));
    }
    const found = outcomes.flatMap((o) => o.records);
    const pmFromDoi = found.find((r) => r.provider === "crossref" && r.metadata.pmid)?.metadata.pmid;
    const doiFromPm = found.find((r) => r.provider === "pubmed" && r.metadata.doi)?.metadata.doi;
    if (!doi && doiFromPm && !found.some((r) => r.provider === "crossref")) outcomes.push(await crossrefSearch({ kind: "doi", q: doiFromPm }, net, { now: deps.now }));
    if (!pmid && pmFromDoi && !found.some((r) => r.provider === "pubmed")) outcomes.push(await runProvider("pubmed", { kind: "pmid", q: pmFromDoi }, net, deps));
    for (const o of outcomes) await recordStatus(db, o);
    let candidates = outcomes.flatMap((o) => o.records);
    if (!doi && !pmid) candidates = candidates.filter((r) => cit.title && r.metadata.title && (normText(r.metadata.title) === normText(cit.title) || titleSimilarity(r.metadata.title, cit.title) >= 0.9));
    else candidates = candidates.filter((r) => doi && r.metadata.doi === doi || pmid && r.metadata.pmid === pmid || !doi && doiFromPm && r.metadata.doi === doiFromPm);
    steps.push({ step: "search", at: at(), detail: outcomes.map((o) => `${o.provider}: ${o.status}${o.error ? " (" + o.error.code + ")" : ""}, ${o.records.length} record(s)`).join("; ") });
    const warnings = [];
    const stored = [];
    for (const r of candidates) stored.push({ r, ...await ingest(db, r, warnings) });
    const pubs = [...new Set(stored.map((s) => s.publication_id).filter(Boolean))];
    const publicationId = pubs.length === 1 ? pubs[0] : null;
    if (pubs.length > 1) warnings.push("The records found belong to more than one publication: choose and review by hand.");
    const authoritative = stored.filter((s) => s.publication_id === publicationId && (s.r.provider === "pubmed" || s.r.provider === "crossref"));
    steps.push({ step: "comparison", at: at(), detail: `${authoritative.length} authoritative record(s) compared` });
    const notices = authoritative.flatMap((s) => s.r.metadata.notices || []);
    const failures = [];
    const pubDoi = authoritative.find((s) => s.r.metadata.doi)?.r.metadata.doi;
    const pubPmid = authoritative.find((s) => s.r.metadata.pmid)?.r.metadata.pmid;
    if (pubDoi) {
      try {
        const n = await crossrefNotices(pubDoi, net);
        notices.push(...n.notices);
      } catch (e) {
        failures.push("Crossref notice search failed: " + (e.message || "error"));
      }
    } else if (!authoritative.some((s) => s.r.provider === "pubmed")) failures.push("No DOI and no PubMed record: no notice search possible");
    if (pubPmid && !authoritative.some((s) => s.r.provider === "pubmed")) failures.push("PubMed record not retrieved");
    const uniq = /* @__PURE__ */ new Map();
    for (const n of notices) uniq.set(`${n.type}|${n.doi || n.url || n.details}`, n);
    const screened = publicationId !== null && failures.length === 0;
    steps.push({ step: "integrity_screening", at: at(), detail: screened ? `${uniq.size} notice(s) found` : failures.join("; ") || "no publication matched" });
    const checks = proposeChecks(cit, authoritative.map((s) => s.r), { screened, notices: [...uniq.values()], failures });
    return json(200, {
      protocol: PROTOCOL,
      reference_id: refId,
      proposal: {
        publication_id: publicationId,
        source_record_ids: authoritative.map((s) => s.source_record_id).filter(Boolean),
        extracted: cit,
        checks,
        identifiers: { doi_submitted: doi, pmid_submitted: pmid, doi_resolved: pubDoi ?? null, pmid_resolved: pubPmid ?? null },
        integrity_screened: screened,
        notices: [...uniq.values()].map((n) => ({ type: n.type, url: n.url && /^https:\/\//.test(n.url) ? n.url : null, doi: n.doi ?? null, date: n.date ?? null, details: n.details ?? n.type, source: n.source })),
        steps,
        preview_outcome: previewOutcome(checks, publicationId !== null, screened)
      },
      providers: Object.fromEntries(outcomes.map((o) => [o.provider, { status: o.status, error: o.error ?? null }])),
      warnings,
      note: "Proposal only. Review every check against the records, then record the attempt and your decision. Nothing is verified automatically."
    });
  }
  return json(400, { error: "Unknown action." });
}

// supabase/functions/orie-literature/index.ts
Deno.serve((req) => handleLiterature(req, {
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
