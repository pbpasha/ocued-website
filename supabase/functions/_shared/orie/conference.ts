// ORIE conference extractors: rule-based (no AI). Each extracted value carries its evidence: the exact text it
// came from (snippet) and where (locator). Values that cannot be read reliably are left out, never guessed.
// Supported: schema.org Event JSON-LD in HTML, iCalendar VEVENT, RSS / Atom items (names and links only;
// dates only when the item states them as machine-readable event dates).
export interface Evidence { snippet: string; locator: string }
export interface ExtractedItem {
  source_url: string;
  extraction_method: 'jsonld' | 'ical' | 'rss' | 'html_rules';
  fields: Record<string, unknown>;
  evidence: Record<string, Evidence>;
}
export const EXTRACTOR_VERSION = 'orie-conf-1.0';

const clip = (s: string, n = 300) => s.replace(/\s+/g, ' ').trim().slice(0, n);
function isoDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function httpsUrl(v: unknown, base: string): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try { const u = new URL(v.trim(), base); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null; } catch { return null; }
}
function put(item: ExtractedItem, field: string, value: unknown, snippet: string, locator: string) {
  if (value === null || value === undefined || value === '') return;
  item.fields[field] = value;
  item.evidence[field] = { snippet: clip(snippet, 1000), locator: clip(locator, 300) };
}

// ---------- schema.org Event in JSON-LD ----------
export function extractJsonLd(html: string, pageUrl: string): ExtractedItem[] {
  const out: ExtractedItem[] = [];
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null; let n = 0;
  while ((m = re.exec(html))) {
    const idx = n++;
    let data: unknown;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }      // malformed block: skipped
    const nodes: any[] = [];
    const walk = (x: any) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(walk); return; } nodes.push(x); if (Array.isArray(x['@graph'])) x['@graph'].forEach(walk); };
    walk(data);
    nodes.forEach((node, k) => {
      const types = ([] as unknown[]).concat(node['@type'] ?? []).map(String);
      if (!types.some(t => /Event$/.test(t))) return;
      const loc = `script[type=ld+json] #${idx} node ${k}`;
      const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'jsonld', fields: {}, evidence: {} };
      if (typeof node.name === 'string') put(item, 'name', clip(node.name, 200), `"name": "${clip(node.name, 200)}"`, loc);
      const sd = isoDate(node.startDate); if (sd) put(item, 'start_date', sd, `"startDate": "${clip(String(node.startDate), 40)}"`, loc);
      const ed = isoDate(node.endDate); if (ed) put(item, 'end_date', ed, `"endDate": "${clip(String(node.endDate), 40)}"`, loc);
      const org = ([] as any[]).concat(node.organizer ?? [])[0];
      const orgName = typeof org === 'string' ? org : org?.name;
      if (typeof orgName === 'string') put(item, 'organiser', clip(orgName, 200), `"organizer": "${clip(orgName, 200)}"`, loc);
      const place = ([] as any[]).concat(node.location ?? [])[0];
      if (place && typeof place === 'object') {
        if (typeof place.name === 'string') put(item, 'venue', clip(place.name, 300), `"location.name": "${clip(place.name, 300)}"`, loc);
        const addr = place.address;
        if (addr && typeof addr === 'object') {
          if (typeof addr.addressLocality === 'string') put(item, 'city', clip(addr.addressLocality, 120), `"addressLocality": "${clip(addr.addressLocality, 120)}"`, loc);
          if (typeof addr.addressRegion === 'string') put(item, 'state', clip(addr.addressRegion, 120), `"addressRegion": "${clip(addr.addressRegion, 120)}"`, loc);
          const c = typeof addr.addressCountry === 'string' ? addr.addressCountry : addr.addressCountry?.name;
          if (typeof c === 'string') put(item, 'country', clip(c, 120), `"addressCountry": "${clip(c, 120)}"`, loc);
        }
      }
      const url = httpsUrl(node.url, pageUrl); if (url) put(item, 'official_website', url, `"url": "${clip(String(node.url), 300)}"`, loc);
      const offer = ([] as any[]).concat(node.offers ?? [])[0];
      const reg = offer && httpsUrl(offer.url, pageUrl); if (reg) put(item, 'registration_url', reg, `"offers.url": "${clip(String(offer.url), 300)}"`, loc);
      if (offer && (offer.price !== undefined) && offer.priceCurrency) {
        const fee = `${offer.priceCurrency} ${offer.price}`; put(item, 'fees_text', clip(fee, 300), `"offers.price": "${clip(String(offer.price), 40)}", "priceCurrency": "${clip(String(offer.priceCurrency), 10)}"`, loc);
      }
      const regEnd = offer && isoDate(offer.validThrough); if (regEnd) put(item, 'registration_deadline', regEnd, `"offers.validThrough": "${clip(String(offer.validThrough), 40)}"`, loc);
      if (item.fields.name) out.push(item);
    });
  }
  return out;
}

// ---------- iCalendar ----------
function unfoldIcs(text: string): string[] { return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/); }
function icsText(v: string): string { return v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1'); }
function icsDate(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v.trim());
  return m ? isoDate(`${m[1]}-${m[2]}-${m[3]}`) : null;
}
export function extractIcs(text: string, pageUrl: string): ExtractedItem[] {
  if (!/BEGIN:VCALENDAR/.test(text)) return [];
  const out: ExtractedItem[] = [];
  let cur: Record<string, { params: string; value: string; raw: string }> | null = null; let n = 0;
  for (const line of unfoldIcs(text)) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur) {
        const idx = n++; const loc = `VEVENT #${idx}`;
        const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'ical', fields: {}, evidence: {} };
        if (cur.SUMMARY) put(item, 'name', clip(icsText(cur.SUMMARY.value), 200), cur.SUMMARY.raw, loc);
        if (cur.DTSTART) { const d = icsDate(cur.DTSTART.value); if (d) put(item, 'start_date', d, cur.DTSTART.raw, loc); }
        if (cur.DTEND) {
          let d = icsDate(cur.DTEND.value);
          // All-day DTEND is exclusive (RFC 5545): the last day is the day before.
          if (d && /VALUE=DATE/.test(cur.DTEND.params)) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); d = t.toISOString().slice(0, 10); }
          if (d) put(item, 'end_date', d, cur.DTEND.raw, loc);
        }
        if (cur.LOCATION) put(item, 'venue', clip(icsText(cur.LOCATION.value), 300), cur.LOCATION.raw, loc);
        if (cur.URL) { const u = httpsUrl(cur.URL.value, pageUrl); if (u) put(item, 'official_website', u, cur.URL.raw, loc); }
        if (item.fields.name) out.push(item);
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(line);
    if (m && !cur[m[1]]) cur[m[1]] = { params: m[2], value: m[3], raw: line };
  }
  return out;
}

// ---------- RSS / Atom ----------
function tagText(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (!m) return null;
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
export function extractFeed(xml: string, pageUrl: string): ExtractedItem[] {
  const out: ExtractedItem[] = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  items.slice(0, 200).forEach((it, idx) => {
    const loc = `feed item #${idx}`;
    const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'rss', fields: {}, evidence: {} };
    const title = tagText(it, 'title'); if (title) put(item, 'name', clip(title, 200), `<title>${clip(title, 200)}</title>`, loc);
    const link = tagText(it, 'link') || /<link[^>]*href="([^"]+)"/i.exec(it)?.[1] || null;
    const u = httpsUrl(link, pageUrl); if (u) put(item, 'official_website', u, `<link>${clip(link || '', 300)}</link>`, loc);
    // Event dates only from explicit event elements (ev:startdate / ev:enddate of the RSS event module).
    const sd = tagText(it, 'ev:startdate'); const sdi = isoDate(sd); if (sdi) put(item, 'start_date', sdi, `<ev:startdate>${clip(sd!, 40)}</ev:startdate>`, loc);
    const ed = tagText(it, 'ev:enddate'); const edi = isoDate(ed); if (edi) put(item, 'end_date', edi, `<ev:enddate>${clip(ed!, 40)}</ev:enddate>`, loc);
    if (item.fields.name) out.push(item);
  });
  return out;
}

export function extractAny(body: string, contentType: string, pageUrl: string): ExtractedItem[] {
  if (/calendar/.test(contentType)) return extractIcs(body, pageUrl);
  if (/(rss|atom)\+xml|\/xml/.test(contentType)) return extractFeed(body, pageUrl);
  if (/html/.test(contentType)) return extractJsonLd(body, pageUrl);
  if (/json/.test(contentType)) return extractJsonLd(`<script type="application/ld+json">${body}</script>`, pageUrl).map(i => ({ ...i, extraction_method: 'jsonld' as const }));
  return [];
}
