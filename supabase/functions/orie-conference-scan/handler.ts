// orie-conference-scan Edge Function: scans ONE attested, reviewed, enabled official source (admin only).
//   POST { action: 'scan', source_id }
// Order (tested): origin -> login -> is_ocued_admin() -> orie_start_scan (the database refuses sources that are
// not attested official, not robots/terms reviewed or not enabled, and rate-limits) -> robots.txt -> fetch.
// Every fetch: https only, the source's exact host allowlist, every redirect hop re-checked, no IP literals or
// private addresses, size / time / content-type limits. Extraction is rule-based (no AI). Each discovered value
// is stored only with its evidence; nothing is published (a person verifies, approves and publishes).
import { adminGate, readJson, UUID_RE, type EdgeDeps } from '../_shared/orie/edge.ts';
import { extractAny, extractConfiguredHtml, EXTRACTOR_VERSION } from '../_shared/orie/conference.ts';
import { fetchRobots, NetError, robotsAllows, safeFetch, sha256Text, type NetDeps, type RobotsRules } from '../_shared/orie/net.ts';

const ACCEPT: Record<string, string[]> = {
  html: ['text/html', 'application/xhtml+xml'],
  jsonld: ['text/html', 'application/xhtml+xml', 'application/ld+json', 'application/json'],
  json_api: ['application/json', 'application/ld+json'],
  rss: ['application/rss+xml', 'application/xml', 'text/xml', 'text/html', 'application/xhtml+xml'],
  atom: ['application/atom+xml', 'application/xml', 'text/xml', 'text/html', 'application/xhtml+xml'],
  ical: ['text/calendar'],
};
const MAX_URLS = 10;

export async function handleConferenceScan(req: Request, deps: EdgeDeps): Promise<Response> {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const { db, json } = gate;
  const body = await readJson(req);
  if (!body) return json(400, { error: 'Send a JSON body.' });
  if (body.action !== 'scan') return json(400, { error: 'Unknown action.' });
  const sourceId = String(body.source_id ?? '');
  if (!UUID_RE.test(sourceId)) return json(400, { error: 'source_id must be a UUID.' });

  const started = await db.rpc('orie_start_scan', { p_source_id: sourceId, p_trigger_kind: 'manual' });
  if (started.error) {
    const status = started.error.code === '42501' ? 403 : started.error.code === '54000' ? 429 : started.error.code === 'P0002' ? 404 : 409;
    return json(status, { error: started.error.message });
  }
  const cfg = started.data as { scan_id: string; base_url: string; feed_url: string | null; scan_urls: string[]; allowed_hosts: string[]; access_method: string; last_content_hash: string | null; html_extraction_rules?: unknown };
  const net: NetDeps = { fetch: deps.fetch, resolve: deps.resolve };
  const sleep = deps.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  const accept = ACCEPT[cfg.access_method] ?? ACCEPT.html;
  const urls = [...new Set([cfg.feed_url, ...(cfg.scan_urls || [])].filter(Boolean) as string[])].slice(0, MAX_URLS);
  if (!urls.length) urls.push(cfg.base_url);
  const queued = new Set(urls);
  const allowed = new Set((cfg.allowed_hosts || []).map(h => h.toLowerCase()));
  const errors: { url: string; code: string; message: string }[] = [];
  const results: unknown[] = [];
  let fetched = 0, attempted = 0, bytes = 0, items = 0;
  const hashes: string[] = [];
  const robots = new Map<string, RobotsRules>();
  let finished = false;
  try {
    while (urls.length && attempted < MAX_URLS) {
      const url = urls.shift()!;
      attempted++;
      let u: URL;
      try { u = new URL(url); } catch { errors.push({ url, code: 'invalid_url', message: 'Invalid URL' }); continue; }
      if (!robots.has(u.hostname)) robots.set(u.hostname, await fetchRobots(u, cfg.allowed_hosts, net));
      if (!robotsAllows(robots.get(u.hostname)!, u.pathname + u.search)) { errors.push({ url, code: 'robots_disallowed', message: 'robots.txt disallows this address' }); continue; }
      if (fetched) await sleep(1000);                     // politeness: one request per second per scan
      try {
        const page = await safeFetch(url, { allowedHosts: cfg.allowed_hosts, accept, maxBytes: 2_000_000, timeoutMs: 15_000, maxRedirects: 3 }, net);
        fetched++; bytes += page.bytes; hashes.push(page.sha256);
        const found = extractAny(page.text, page.contentType, page.url).slice(0, 100);
        if (/html/.test(page.contentType) && Array.isArray(cfg.html_extraction_rules) && cfg.html_extraction_rules.length) {
          const configured = extractConfiguredHtml(page.text, page.url, cfg.html_extraction_rules)[0];
          if (configured) {
            // Never attach page-level configured fields to an unrelated structured event.
            // Merge only when the normalized event names match and any dates do not conflict.
            const normalizeName = (value: unknown) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const configuredName = normalizeName(configured.fields.name);
            const match = found.find(candidate =>
              normalizeName(candidate.fields.name) === configuredName &&
              (!candidate.fields.start_date || !configured.fields.start_date || candidate.fields.start_date === configured.fields.start_date)
            );
            if (match) {
              for (const [field, value] of Object.entries(configured.fields)) {
                if (match.fields[field] === undefined) {
                  match.fields[field] = value;
                  match.evidence[field] = configured.evidence[field];
                }
              }
            } else found.push(configured);
          }
        }
        items += found.length;
        // RSS/Atom entries are candidates, not conference facts. Follow only HTTPS links on
        // this source's explicit host allowlist; every linked page gets its own robots and safeFetch checks.
        if (/rss|atom/.test(cfg.access_method) && /xml/.test(page.contentType)) {
          for (const candidate of found) {
            const link = candidate.fields.official_website;
            if (typeof link !== 'string' || urls.length + attempted >= MAX_URLS) continue;
            try {
              const target = new URL(link);
              if (target.protocol === 'https:' && !target.username && !target.password && allowed.has(target.hostname.toLowerCase()) && !queued.has(target.toString())) {
                queued.add(target.toString()); urls.push(target.toString());
              }
            } catch { /* malformed feed links are ignored, never fetched */ }
          }
        }
        for (const it of found) {
          const r = await db.rpc('orie_ingest_discovery', { p_scan_id: cfg.scan_id, p_item: {
            source_url: it.source_url, fetched_at: (deps.now?.() ?? new Date()).toISOString(), extraction_method: it.extraction_method,
            extractor_version: EXTRACTOR_VERSION, content_hash: page.sha256, fields: it.fields, evidence: it.evidence } });
          if (r.error) errors.push({ url: it.source_url, code: 'not_stored', message: r.error.message.slice(0, 200) });
          else results.push(r.data);
        }
      } catch (e) {
        errors.push({ url, code: e instanceof NetError ? e.code : 'failed', message: e instanceof NetError ? e.message : 'The page could not be read' });
      }
    }
    const status = fetched === 0 ? 'failed' : errors.length ? 'partial' : 'succeeded';
    const contentHash = hashes.length ? await sha256Text(hashes.join('|')) : null;
    const fin = await db.rpc('orie_finish_scan', { p_scan_id: cfg.scan_id, p_status: status,
      p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items, content_hash: contentHash, extractor_version: EXTRACTOR_VERSION }, p_errors: errors });
    finished = !fin.error;
    return json(200, { scan_id: cfg.scan_id, status, urls_fetched: fetched, items_found: items, unchanged_since_last_scan: !!contentHash && contentHash === cfg.last_content_hash,
      discoveries: results, errors, note: 'Discoveries are not published. Verify, approve and publish each record in ORIE.' });
  } finally {
    if (!finished) {
      try { await db.rpc('orie_finish_scan', { p_scan_id: cfg.scan_id, p_status: 'failed', p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items }, p_errors: [...errors, { url: '', code: 'aborted', message: 'The scan stopped unexpectedly' }] }); }
      catch (e) { deps.log?.('finish scan failed', e); }
    }
  }
}
