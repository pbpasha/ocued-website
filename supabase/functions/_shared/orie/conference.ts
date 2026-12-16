// ORIE conference extractors: rule-based (no AI). Each extracted value carries its evidence: the exact text it
// came from (snippet) and where (locator). Values that cannot be read reliably are left out, never guessed.
// Supported: schema.org Event JSON-LD and microdata in HTML, iCalendar VEVENT, RSS / Atom items (names and links
// only; dates only when the item states them as machine-readable event dates), and plain-text event listings in
// HTML where a line states an explicit date RANGE in a fixed pattern (AIOS 'from DD-MM-YYYY - DD-MM-YYYY',
// APAO 'March 18 – 21, 2027'). Generic page dates are never inferred; every listing needs a person's review.
export interface Evidence { snippet: string; locator: string }
export interface ExtractedItem {
  source_url: string;
  extraction_method: 'jsonld' | 'ical' | 'rss' | 'html_rules';
  fields: Record<string, unknown>;
  evidence: Record<string, Evidence>;
}
export const EXTRACTOR_VERSION = 'orie-conf-1.2';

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
    const seen = new Set<object>();
    const walk = (x: any, depth = 0) => {
      if (!x || typeof x !== 'object' || depth > 20 || seen.has(x) || nodes.length >= 1000) return;
      seen.add(x);
      if (Array.isArray(x)) { x.forEach(v => walk(v, depth + 1)); return; }
      nodes.push(x);
      // JSON-LD commonly nests events in @graph, @included, itemListElement and subEvent.
      // Walking all object-valued properties also handles these containers without guessing field values.
      Object.values(x).forEach(v => { if (v && typeof v === 'object') walk(v, depth + 1); });
    };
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


// ---------- schema.org Event microdata (conservative HTML fallback) ----------
function decodeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_m, e) => {
    const key = String(e).toLowerCase();
    if (key === 'amp') return '&'; if (key === 'lt') return '<'; if (key === 'gt') return '>';
    if (key === 'quot') return '"'; if (key === 'apos') return "'"; if (key === 'nbsp') return ' ';
    const n = key.startsWith('#x') ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    try { return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; } catch { return ''; }
  });
}
function htmlTree(html: string): any {
  const root: any = { tag: '#root', attrs: {}, children: [] };
  const stack: any[] = [root];
  const voids = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const safeHtml = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const tokens = safeHtml.match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-z][^>]*>|[^<]+/gi) || [];
  let index = 0;
  for (const token of tokens) {
    if (token.startsWith('<!--') || /^<!/i.test(token)) continue;
    if (/^<\//.test(token)) {
      const tag = /^<\/\s*([a-z0-9:-]+)/i.exec(token)?.[1]?.toLowerCase();
      if (tag) for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    if (/^<[a-z]/i.test(token)) {
      const m = /^<([a-z0-9:-]+)([\s\S]*?)\/?\s*>$/i.exec(token);
      if (!m) continue;
      const tag = m[1].toLowerCase(), attrs: Record<string,string> = {};
      const ar = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let a: RegExpExecArray | null;
      while ((a = ar.exec(m[2]))) attrs[a[1].toLowerCase()] = decodeHtml(a[2] ?? a[3] ?? a[4] ?? '');
      const node: any = { tag, attrs, children: [], index: index++ };
      stack[stack.length - 1].children.push(node);
      if (!voids.has(tag) && !/\/\s*>$/.test(token)) stack.push(node);
      continue;
    }
    stack[stack.length - 1].children.push(decodeHtml(token));
  }
  return root;
}
function htmlDescendants(node: any, out: any[] = []): any[] {
  for (const child of node.children || []) if (typeof child === 'object') { out.push(child); htmlDescendants(child, out); }
  return out;
}
function htmlText(node: any): string {
  return (node.children || []).map((x: any) => typeof x === 'string' ? x : htmlText(x)).join(' ').replace(/\s+/g, ' ').trim();
}
function htmlValue(node: any): string {
  for (const key of ['content','datetime','value','href','src']) if (node.attrs?.[key]) return node.attrs[key].trim();
  return htmlText(node);
}
function hasItemProp(node: any, name: string): boolean {
  return String(node.attrs?.itemprop || '').split(/\s+/).includes(name);
}
function microProp(root: any, name: string): any[] {
  const out: any[] = [];
  const walk = (node: any) => {
    for (const child of node.children || []) if (typeof child === 'object') {
      if (hasItemProp(child, name)) out.push(child);
      // A nested item is a separate scope: its properties must not leak into its parent.
      if (child.attrs?.itemscope === undefined) walk(child);
    }
  };
  walk(root);
  return out;
}
function microFirst(root: any, name: string): any | null { return microProp(root, name)[0] || null; }
function microValue(root: any, name: string): string | null {
  const n = microFirst(root, name); if (!n) return null;
  const v = htmlValue(n); return v ? v : null;
}
export function extractMicrodata(html: string, pageUrl: string): ExtractedItem[] {
  const tree = htmlTree(html);
  const events = htmlDescendants(tree).filter(n => n.attrs?.itemscope !== undefined &&
    String(n.attrs?.itemtype || '').split(/\s+/).some((t: string) => /(?:schema\.org\/Event|\/Event)$/i.test(t)));
  const out: ExtractedItem[] = [];
  events.slice(0, 200).forEach((node, idx) => {
    const locator = `microdata Event #${idx}`;
    const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'html_rules', fields: {}, evidence: {} };
    const add = (field: string, value: string | null, prop: string, max = 300) => {
      if (value) put(item, field, clip(value, max), `itemprop="${prop}": ${clip(value, 500)}`, locator);
    };
    add('name', microValue(node, 'name'), 'name', 200);
    const sd = isoDate(microValue(node, 'startDate')); if (sd) add('start_date', sd, 'startDate', 10);
    const ed = isoDate(microValue(node, 'endDate')); if (ed) add('end_date', ed, 'endDate', 10);
    const org = microFirst(node, 'organizer');
    if (org) add('organiser', org.attrs?.itemscope !== undefined ? microValue(org, 'name') : htmlValue(org), 'organizer', 200);
    const place = microFirst(node, 'location');
    if (place) {
      add('venue', place.attrs?.itemscope !== undefined ? microValue(place, 'name') : htmlValue(place), 'location', 300);
      const address = place.attrs?.itemscope !== undefined ? microFirst(place, 'address') : null;
      if (address) {
        add('city', microValue(address, 'addressLocality'), 'addressLocality', 120);
        add('state', microValue(address, 'addressRegion'), 'addressRegion', 120);
        add('country', microValue(address, 'addressCountry'), 'addressCountry', 120);
      }
    }
    const url = httpsUrl(microValue(node, 'url'), pageUrl); if (url) add('official_website', url, 'url');
    const offer = microFirst(node, 'offers');
    if (offer) {
      const reg = httpsUrl(offer.attrs?.itemscope !== undefined ? microValue(offer, 'url') : htmlValue(offer), pageUrl);
      if (reg) add('registration_url', reg, 'offers.url');
      const price = microValue(offer, 'price'), currency = microValue(offer, 'priceCurrency');
      if (price && currency) add('fees_text', `${currency} ${price}`, 'offers.price');
      const deadline = isoDate(microValue(offer, 'validThrough')); if (deadline) add('registration_deadline', deadline, 'validThrough', 10);
    }
    if (item.fields.name) out.push(item);
  });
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


// ---------- plain-text event listings (calendar pages without structured data) ----------
// Only lines that state an explicit date range in one of two fixed patterns are read. The event name is the line
// just before (AIOS: name, then "from 18-02-2027 - 21-02-2027", then venue; APAO: name, place, "March 18 – 21, 2027").
// Everything is evidence-backed and goes to admin review; nothing is published automatically.
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const INDIAN_STATES = /^(andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|new delhi|jammu and kashmir|ladakh|puducherry|chandigarh)$/i;
const BADGE = /^[A-Z][a-z]{2,8}\.?\s+\d{1,2}$/;              // "Dec 18" date badge
const NUMERIC_RANGE = /\bfrom\s+(\d{1,2})-(\d{1,2})-(\d{4})\s*[-–—]\s*(\d{1,2})-(\d{1,2})-(\d{4})\b/i;
const MONTH_RANGE = /^(?:[-•*]\s*)?([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[-–—]\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2}),?\s+(\d{4})\s*$/;
const ymd = (y: number, m: number, d: number) => isoDate(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
const monthNo = (w: string | undefined) => (w ? MONTHS[w.toLowerCase().slice(0, w.toLowerCase().startsWith('sept') ? 4 : 3)] : undefined);

export function htmlLines(html: string): string[] {
  const text = html
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|table|section|article|header|footer|dt|dd|dl)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtml(text).split(/\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function placeFields(item: ExtractedItem, place: string, locator: string) {
  const parts = place.split(',').map(x => x.trim()).filter(Boolean);
  if (!parts.length) return;
  put(item, 'venue', clip(place, 300), place, locator);
  const last = parts[parts.length - 1];
  if (INDIAN_STATES.test(last)) {
    if (/^(new delhi|delhi|chandigarh|puducherry)$/i.test(last)) put(item, 'city', clip(last, 120), place, locator);
    else { put(item, 'state', clip(last, 120), place, locator); if (parts.length > 1) put(item, 'city', clip(parts[parts.length - 2], 120), place, locator); }
    put(item, 'country', 'India', place, locator);
  } else if (last.split(' ').length <= 3 && !/\d/.test(last)) {
    put(item, 'city', clip(last, 120), place, locator);
  }
}

export function extractTextListings(html: string, pageUrl: string): ExtractedItem[] {
  const lines = htmlLines(html);
  const out: ExtractedItem[] = [];
  const seen = new Set<string>();
  const add = (item: ExtractedItem) => {
    const key = String(item.fields.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + '|' + item.fields.start_date;
    if (!item.fields.name || !item.fields.start_date || seen.has(key)) return;
    seen.add(key); out.push(item);
  };
  for (let i = 0; i < lines.length && out.length < 200; i++) {
    const line = lines[i];
    const loc = `text line ${i + 1}`;
    let m = NUMERIC_RANGE.exec(line);
    if (m) {
      const start = ymd(+m[3], +m[2], +m[1]), end = ymd(+m[6], +m[5], +m[4]);
      if (!start || !end || end < start) continue;
      let name = line.slice(0, m.index).replace(/[-–—:|]\s*$/, '').trim();
      let j = i - 1;
      while (!name && j >= 0 && j >= i - 3) { if (!BADGE.test(lines[j])) name = lines[j]; j--; }
      if (!name || name.length < 4 || NUMERIC_RANGE.test(name)) continue;
      const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'html_rules', fields: {}, evidence: {} };
      const snippet = [name, line].join(' / ');
      put(item, 'name', clip(name, 200), snippet, loc);
      put(item, 'start_date', start, line, loc);
      put(item, 'end_date', end, line, loc);
      const next = lines[i + 1] || '';
      if (next && !NUMERIC_RANGE.test(next) && !BADGE.test(next)) {
        const place = next.startsWith(name) ? next.slice(name.length).replace(/^[\s,:–—-]+/, '').trim() : next;
        if (place && place.length <= 200 && place !== name) placeFields(item, place, `text line ${i + 2}`);
      }
      add(item);
      continue;
    }
    m = MONTH_RANGE.exec(line);
    if (m) {
      const m1 = monthNo(m[1]), m2 = m[3] ? monthNo(m[3]) : m1;
      if (!m1 || !m2) continue;
      const year = +m[5];
      // The stated year belongs to the end date ("December 30 – January 2, 2028" starts in 2027).
      const start = ymd(m2 < m1 ? year - 1 : year, m1, +m[2]);
      const end = ymd(year, m2, +m[4]);
      if (!start || !end || end < start) continue;
      const place = lines[i - 1] || '', name = lines[i - 2] || '';
      if (!name || name.length < 4 || MONTH_RANGE.test(name) || MONTH_RANGE.test(place) || /^\d{4}$/.test(name)) continue;
      const item: ExtractedItem = { source_url: pageUrl, extraction_method: 'html_rules', fields: {}, evidence: {} };
      const cleanName = name.replace(/^[-•*]\s*/, '');
      put(item, 'name', clip(cleanName, 200), [name, place, line].join(' / '), `text lines ${i - 1}–${i + 1}`);
      put(item, 'start_date', start, line, loc);
      put(item, 'end_date', end, line, loc);
      if (place && place.length <= 120) {
        put(item, 'venue', clip(place, 120), place, `text line ${i}`);
        put(item, 'city', clip(place.split(',')[0].trim(), 120), place, `text line ${i}`);
      }
      add(item);
    }
  }
  return out;
}

export function extractAny(body: string, contentType: string, pageUrl: string): ExtractedItem[] {
  if (/calendar/.test(contentType)) return extractIcs(body, pageUrl);
  if (/(rss|atom)\+xml|\/xml/.test(contentType)) return extractFeed(body, pageUrl);
  if (/html/.test(contentType)) {
    const structured = extractJsonLd(body, pageUrl);
    const microdata = extractMicrodata(body, pageUrl);
    for (const candidate of microdata) {
      const name = String(candidate.fields.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const start = candidate.fields.start_date;
      const match = start ? structured.find(x => String(x.fields.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === name && x.fields.start_date === start) : null;
      if (match) {
        for (const [key, value] of Object.entries(candidate.fields)) if (match.fields[key] === undefined) {
          match.fields[key] = value; match.evidence[key] = candidate.evidence[key];
        }
      } else structured.push(candidate);
    }
    // Calendar pages without structured data: fall back to explicit date-range listings.
    if (!structured.length) return extractTextListings(body, pageUrl);
    return structured.slice(0, 200);
  }
  if (/json/.test(contentType)) return extractJsonLd(`<script type="application/ld+json">${body}</script>`, pageUrl).map(i => ({ ...i, extraction_method: 'jsonld' as const }));
  return [];
}
