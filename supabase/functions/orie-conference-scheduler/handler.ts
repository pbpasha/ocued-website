// ORIE scheduled conference scanner. Cron signs a short-lived tick with HMAC-SHA256.
// PostgreSQL Vault is the sole signing-secret authority; the database verifies the HMAC and claims each tick once.
import { readJson, publishableKey, type EdgeDeps, type DbClient } from '../_shared/orie/edge.ts';
import { extractAny, EXTRACTOR_VERSION } from '../_shared/orie/conference.ts';
import { fetchRobots, NetError, robotsAllows, safeFetch, sha256Text, type NetDeps, type RobotsRules } from '../_shared/orie/net.ts';
import { findJournalItems, findTopicRefs } from '../_shared/orie/journals.ts';

const ACCEPT: Record<string, string[]> = {
  html: ['text/html', 'application/xhtml+xml'],
  jsonld: ['text/html', 'application/xhtml+xml', 'application/ld+json', 'application/json'],
  json_api: ['application/json', 'application/ld+json'],
  rss: ['application/rss+xml', 'application/xml', 'text/xml'],
  atom: ['application/atom+xml', 'application/xml', 'text/xml'],
  ical: ['text/calendar'],
};
const MAX_URLS = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_256_RE = /^[0-9a-f]{64}$/i;

export interface SchedulerDeps extends Omit<EdgeDeps, 'createUserClient'> {
  createPublicClient(url: string, publishableKey: string): DbClient;
}

function validTickEnvelope(timestamp: string, tickId: string, signature: string): boolean {
  if (!/^\d{10}$/.test(timestamp) || !UUID_RE.test(tickId) || !HEX_256_RE.test(signature)) return false;
  const seconds = Number(timestamp);
  const now = Math.floor(Date.now() / 1000);
  return Number.isSafeInteger(seconds) && seconds >= now - 300 && seconds <= now + 60;
}

export async function handleConferenceScheduler(req: Request, deps: SchedulerDeps): Promise<Response> {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
  if (req.method !== 'POST') return reply(405, { error: 'POST required' });
  const timestamp = req.headers.get('x-orie-timestamp') || '';
  const signature = req.headers.get('x-orie-signature') || '';
  const body = await readJson(req, 2000);
  const tickId = String(body?.tick_id ?? '');
  if (!body || Object.keys(body).length !== 1 || !validTickEnvelope(timestamp, tickId, signature)) {
    return reply(401, { error: 'Scheduler tick envelope invalid or expired' });
  }
  const url = deps.env.get('SUPABASE_URL') || '';
  const key = publishableKey(deps.env);
  if (!url || !key) return reply(503, { error: 'Supabase publishable-key configuration is missing' });

  const db = deps.createPublicClient(url, key);
  const claim = await db.rpc('orie_claim_scheduler_tick', { p_tick_id: tickId, p_timestamp: Number(timestamp), p_signature: signature });
  if (claim.error) return reply(401, { error: 'Scheduler tick could not be claimed' });
  if (claim.data !== true) return reply(409, { error: 'Scheduler tick has already been used' });

  const due = await db.rpc('orie_scheduled_due_sources', { p_tick_id: tickId });
  if (due.error || !Array.isArray(due.data)) {
    deps.log?.('scheduled source selection failed', due.error);
    return reply(503, { error: 'Could not select due sources' });
  }

  const net: NetDeps = { fetch: deps.fetch, resolve: deps.resolve };
  const sleep = deps.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  const outcomes: Record<string, unknown>[] = [];
  for (const source of due.data as any[]) {
    let cfg: any = null;
    let fetched = 0, bytes = 0, items = 0, finished = false;
    const errors: { url: string; code: string; message: string }[] = [];
    const hashes: string[] = [];
    try {
      const started = await db.rpc('orie_start_scheduled_scan', { p_tick_id: tickId, p_source_id: source.id });
      if (started.error) {
        outcomes.push({ source: source.name, status: 'skipped', reason: started.error.message.slice(0, 160) });
        continue;
      }
      cfg = started.data as { scan_id: string; base_url: string; feed_url: string | null; scan_urls: string[]; allowed_hosts: string[]; access_method: string; last_content_hash: string | null };
      const accept = ACCEPT[cfg.access_method] ?? ACCEPT.html;
      const urls = [...new Set([cfg.feed_url, ...(cfg.scan_urls || [])].filter(Boolean) as string[])];
      if (!urls.length) urls.push(cfg.base_url);
      const robots = new Map<string, RobotsRules>();
      for (const address of urls.slice(0, MAX_URLS)) {
        let u: URL;
        try { u = new URL(address); } catch { errors.push({ url: address, code: 'invalid_url', message: 'Invalid URL' }); continue; }
        if (!robots.has(u.hostname)) robots.set(u.hostname, await fetchRobots(u, cfg.allowed_hosts, net));
        if (!robotsAllows(robots.get(u.hostname)!, u.pathname + u.search)) {
          errors.push({ url: address, code: 'robots_disallowed', message: 'robots.txt disallows this address' }); continue;
        }
        if (fetched) await sleep(1000);
        try {
          const page = await safeFetch(address, { allowedHosts: cfg.allowed_hosts, accept, maxBytes: 2_000_000, timeoutMs: 15_000, maxRedirects: 3 }, net);
          fetched++; bytes += page.bytes; hashes.push(page.sha256);
          const found = extractAny(page.text, page.contentType, page.url).slice(0, 100);
          items += found.length;
          for (const it of found) {
            const ingested = await db.rpc('orie_ingest_scheduled_discovery', { p_tick_id: tickId, p_scan_id: cfg.scan_id, p_item: {
              source_url: it.source_url, fetched_at: (deps.now?.() ?? new Date()).toISOString(), extraction_method: it.extraction_method,
              extractor_version: EXTRACTOR_VERSION, content_hash: page.sha256, fields: it.fields, evidence: it.evidence,
            } });
            if (ingested.error) errors.push({ url: it.source_url, code: 'not_stored', message: ingested.error.message.slice(0, 200) });
          }
        } catch (error) {
          errors.push({ url: address, code: error instanceof NetError ? error.code : 'failed',
            message: error instanceof NetError ? error.message : 'The page could not be read' });
        }
      }
      const status = fetched === 0 ? 'failed' : errors.length ? 'partial' : 'succeeded';
      const contentHash = hashes.length ? await sha256Text(hashes.join('|')) : null;
      const fin = await db.rpc('orie_finish_scheduled_scan', { p_tick_id: tickId, p_scan_id: cfg.scan_id, p_status: status,
        p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items, content_hash: contentHash, extractor_version: EXTRACTOR_VERSION },
        p_errors: errors });
      finished = !fin.error;
      outcomes.push({ source: source.name, status, urls_fetched: fetched, items_found: items,
        unchanged_since_last_scan: !!contentHash && contentHash === cfg.last_content_hash, finish_error: fin.error?.message || null });
    } catch (error) {
      outcomes.push({ source: source.name, status: 'failed', error: String(error instanceof Error ? error.message : error).slice(0, 180) });
    } finally {
      if (cfg && !finished) {
        try {
          await db.rpc('orie_finish_scheduled_scan', { p_tick_id: tickId, p_scan_id: cfg.scan_id, p_status: 'failed',
            p_stats: { urls_fetched: fetched, bytes_fetched: bytes, items_found: items },
            p_errors: [...errors, { url: '', code: 'aborted', message: 'The scheduled scan did not finish normally' }] });
        } catch (error) { deps.log?.('scheduled finish scan failed', error); }
      }
    }
  }
  // Journal updates: at most once every 20 hours, look up new ophthalmology articles on PubMed (metadata only).
  // The database releases a few eye-journal articles a day when automatic publishing is on; the rest wait for an administrator.
  let journals: Record<string, unknown> = { due: false };
  try {
    const jdue = await db.rpc('orie_journal_scan_due', { p_tick_id: tickId });
    if (!jdue.error && jdue.data === true) {
      try {
        const found = await findJournalItems(net, sleep);
        const stored = await db.rpc('orie_ingest_journal_items', { p_tick_id: tickId, p_items: found.slice(0, 200) });
        journals = { due: true, found: found.length, new: stored.error ? 0 : stored.data, error: stored.error?.message?.slice(0, 160) || null };
      } catch (error) {
        const message = String(error instanceof Error ? error.message : error).slice(0, 300);
        await db.rpc('orie_ingest_journal_items', { p_tick_id: tickId, p_items: [], p_error: message });
        journals = { due: true, found: 0, error: message };
      }
    } else if (jdue.error) journals = { due: null, error: jdue.error.message.slice(0, 160) };
  } catch (error) { deps.log?.('journal lookup failed', error); journals = { error: 'journal lookup failed' }; }

  // Thesis Compass: attach 2–3 real PubMed papers to topics waiting for references (at most 30 per run).
  // PubMed allows about three requests a second without a key, so each topic waits 800 ms after its two requests.
  let compass: Record<string, unknown> = { topics: 0 };
  try {
    const cdue = await db.rpc('orie_compass_due', { p_tick_id: tickId, p_limit: 30 });
    if (!cdue.error && Array.isArray(cdue.data) && cdue.data.length) {
      const tally: Record<string, number> = { found: 0, insufficient: 0, failed: 0 };
      for (const t of cdue.data as { id: string; pubmed_query: string }[]) {
        try {
          const refs = await findTopicRefs(net, t.pubmed_query, 3);
          const st = await db.rpc('orie_compass_store', { p_tick_id: tickId, p_topic_id: t.id, p_items: refs });
          const k = st.error ? 'failed' : String(st.data); tally[k] = (tally[k] || 0) + 1;
        } catch (error) {
          await db.rpc('orie_compass_store', { p_tick_id: tickId, p_topic_id: t.id, p_items: [], p_error: String(error instanceof Error ? error.message : error).slice(0, 200) });
          tally.failed++;
        }
        await sleep(800);
      }
      compass = { topics: cdue.data.length, ...tally };
    } else if (cdue.error) compass = { error: cdue.error.message.slice(0, 160) };
  } catch (error) { deps.log?.('compass lookup failed', error); compass = { error: 'compass lookup failed' }; }

  return reply(200, { due_sources: due.data.length, processed: outcomes.length, outcomes, journals, compass,
    note: 'Scheduled scans create discoveries and journal candidates only. Human verification, approval and publication remain administrator actions.' });
}
