// orie-literature Edge Function: literature search and ORIE-RVP-001 evidence gathering (admin only).
//   POST { action: 'search', query: { kind, q, from?, to?, limit? }, providers?: [...], refresh?: boolean }
//   POST { action: 'verify', reference_id }   -> a PROPOSED attempt for a person to review (nothing is decided here)
// Order of operations (tested): origin -> login -> is_ocued_admin() -> input validation -> cache -> providers.
// No provider is contacted before the administrator check passes. The caller's JWT is forwarded; all writes go
// through ORIE RPCs that check is_ocued_admin() again. No AI is used. Works with free public APIs only.
import { adminGate, readJson, UUID_RE, type EdgeDeps } from '../_shared/orie/edge.ts';
import { groupResults, normDoi, normPmid, normText, parseCitation, type Notice, type ProviderRecord } from '../_shared/orie/biblio.ts';
import { crossrefNotices, crossrefSearch, europePmcSearch, pubmedSearch, validateQuery, type LitQuery, type ProviderOutcome } from '../_shared/orie/providers.ts';
import { sha256Text, type NetDeps } from '../_shared/orie/net.ts';
import { PROTOCOL, previewOutcome, proposeChecks, titleSimilarity } from '../_shared/orie/rvp.ts';

export interface LitDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: { message: string; code?: string } | null }>;
  from(table: string): any;
}
const PROVIDERS = ['pubmed', 'crossref', 'europepmc'] as const;
type Prov = typeof PROVIDERS[number];

function runProvider(p: Prov, q: LitQuery, net: NetDeps, deps: EdgeDeps): Promise<ProviderOutcome> {
  const env = { ncbiApiKey: deps.env.get('ORIE_NCBI_API_KEY') || undefined, sleep: deps.sleep, now: deps.now };
  return p === 'pubmed' ? pubmedSearch(q, net, env) : p === 'crossref' ? crossrefSearch(q, net, env) : europePmcSearch(q, net, env);
}

async function ingest(db: LitDb, r: ProviderRecord, warnings: string[]): Promise<{ publication_id: string | null; source_record_id: string | null }> {
  // The raw response fingerprint (from safeFetch) is stored with the record; the database adds the
  // separate fingerprint of the parsed metadata.
  const res = await db.rpc('orie_ingest_record', { p_provider: r.provider, p_record_id: r.record_id, p_url: r.url, p_retrieved_at: r.retrieved_at,
    p_metadata: r.metadata, p_response_sha256: r.response_sha256, p_response_bytes: r.response_bytes });
  if (res.error) { warnings.push(`${r.provider} ${r.record_id}: not stored (${res.error.message})`); return { publication_id: null, source_record_id: null }; }
  const rec = await db.from('orie_source_records').select('id').eq('provider', r.provider).eq('provider_record_id', r.record_id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  return { publication_id: typeof res.data === 'string' ? res.data : null, source_record_id: rec?.data?.id ?? null };
}

async function recordStatus(db: LitDb, o: ProviderOutcome) {
  if (o.status === 'skipped') return;
  await db.rpc('orie_record_provider_status', { p_provider: o.provider, p_ok: o.status === 'ok', p_error: o.error ? `${o.error.code}: ${o.error.message}` : null });
}

export async function handleLiterature(req: Request, deps: EdgeDeps): Promise<Response> {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const { json } = gate;
  const db = gate.db as unknown as LitDb;
  const body = await readJson(req);
  if (!body) return json(400, { error: 'Send a JSON body.' });
  const net: NetDeps = { fetch: deps.fetch, resolve: deps.resolve };

  if (body.action === 'search') {
    const q = (body.query || {}) as LitQuery;
    const problem = validateQuery(q);
    if (problem) return json(400, { error: problem });
    const providers = (Array.isArray(body.providers) && body.providers.length ? body.providers : PROVIDERS)
      .filter((p): p is Prov => (PROVIDERS as readonly string[]).includes(String(p)));
    if (!providers.length) return json(400, { error: 'Choose at least one provider.' });
    const canonical = { kind: q.kind, q: String(q.q).trim().toLowerCase().replace(/\s+/g, ' '), from: q.from || null, to: q.to || null, limit: Math.max(1, Math.min(Number(q.limit) || 20, 50)), providers: [...providers].sort() };
    const key = await sha256Text(JSON.stringify(canonical));
    if (body.refresh !== true) {
      const cached = await db.rpc('orie_cached_search', { p_query_key: key, p_max_age_minutes: 1440 });
      if (!cached.error && cached.data) return json(200, { cached: true, search: cached.data, protocol_note: 'A search result is not verification (ORIE-RVP-001).' });
    }
    const outcomes = await Promise.all(providers.map(p => runProvider(p, { ...q, limit: canonical.limit }, net, deps)));
    const warnings: string[] = [];
    const pubIds = new Set<string>();
    const recordsOut: (ProviderRecord & { publication_id: string | null; source_record_id: string | null })[] = [];
    for (const o of outcomes) {
      await recordStatus(db, o);
      for (const r of o.records) {
        const ids = await ingest(db, r, warnings);
        if (ids.publication_id) pubIds.add(ids.publication_id);
        recordsOut.push({ ...r, ...ids });
      }
    }
    const errors = outcomes.filter(o => o.status === 'error');
    const status = errors.length === 0 ? 'complete' : errors.length < outcomes.filter(o => o.status !== 'skipped').length ? 'partial' : 'failed';
    const providerResults = Object.fromEntries(outcomes.map(o => [o.provider, { status: o.status, count: o.records.length, error: o.error ?? null, urls: o.urls.slice(0, 3), responses: (o.responses ?? []).slice(0, 5) }]));
    const saved = await db.rpc('orie_record_search', { p_query: canonical, p_query_key: key, p_providers: providers, p_status: status, p_provider_results: providerResults, p_publication_ids: [...pubIds].slice(0, 200) });
    if (saved.error) warnings.push('The search was not saved: ' + saved.error.message);
    return json(200, {
      cached: false, status, search_id: saved.data ?? null, providers: providerResults, warnings,
      groups: groupResults(recordsOut).map(g => ({ ...g, publication_ids: [...new Set(g.records.map(r => (r as any).publication_id).filter(Boolean))] })),
      protocol_note: 'A search result is not verification (ORIE-RVP-001).',
    });
  }

  if (body.action === 'verify') {
    const refId = String(body.reference_id ?? '');
    if (!UUID_RE.test(refId)) return json(400, { error: 'reference_id must be a UUID.' });
    const ref = await db.from('orie_references').select('id,original_citation,parsed').eq('id', refId).maybeSingle();
    if (ref.error) return json(500, { error: 'Could not load the reference.' });
    if (!ref.data) return json(404, { error: 'Reference not found.' });
    const steps: { step: string; at: string; detail: string }[] = [];
    const at = () => (deps.now?.() ?? new Date()).toISOString();
    // Step 2: extraction (stored overrides from the reviewer win over the automatic parse).
    const cit = { ...parseCitation(ref.data.original_citation), ...(ref.data.parsed && typeof ref.data.parsed === 'object' ? ref.data.parsed : {}) };
    steps.push({ step: 'extraction', at: at(), detail: JSON.stringify(cit).slice(0, 500) });
    const outcomes: ProviderOutcome[] = [];
    const doi = normDoi(cit.doi); const pmid = normPmid(cit.pmid);
    // Steps 3 and 5: identifier resolution, and exact-title search when the citation has no identifier.
    if (doi) {
      outcomes.push(await crossrefSearch({ kind: 'doi', q: doi }, net, { now: deps.now }));
      outcomes.push(await runProvider('pubmed', { kind: 'doi', q: doi, limit: 3 }, net, deps));
    }
    if (pmid && !outcomes.some(o => o.records.some(r => r.metadata.pmid === pmid))) outcomes.push(await runProvider('pubmed', { kind: 'pmid', q: pmid }, net, deps));
    if (!doi && !pmid && cit.title) {
      outcomes.push(await runProvider('pubmed', { kind: 'title', q: cit.title, limit: 5 }, net, deps));
      outcomes.push(await crossrefSearch({ kind: 'title', q: cit.title, limit: 5 }, net, { now: deps.now }));
    }
    // A PMID found from the DOI (or the reverse) is resolved on the other approved source too.
    const found = outcomes.flatMap(o => o.records);
    const pmFromDoi = found.find(r => r.provider === 'crossref' && r.metadata.pmid)?.metadata.pmid;
    const doiFromPm = found.find(r => r.provider === 'pubmed' && r.metadata.doi)?.metadata.doi;
    if (!doi && doiFromPm && !found.some(r => r.provider === 'crossref')) outcomes.push(await crossrefSearch({ kind: 'doi', q: doiFromPm }, net, { now: deps.now }));
    if (!pmid && pmFromDoi && !found.some(r => r.provider === 'pubmed')) outcomes.push(await runProvider('pubmed', { kind: 'pmid', q: pmFromDoi }, net, deps));
    for (const o of outcomes) await recordStatus(db, o);
    // Candidates: identifier match, else exact (normalised) or near-exact title.
    let candidates = outcomes.flatMap(o => o.records);
    if (!doi && !pmid) candidates = candidates.filter(r => cit.title && r.metadata.title && (normText(r.metadata.title) === normText(cit.title) || titleSimilarity(r.metadata.title, cit.title) >= 0.9));
    else candidates = candidates.filter(r => (doi && r.metadata.doi === doi) || (pmid && r.metadata.pmid === pmid) || (!doi && doiFromPm && r.metadata.doi === doiFromPm));
    steps.push({ step: 'search', at: at(), detail: outcomes.map(o => `${o.provider}: ${o.status}${o.error ? ' (' + o.error.code + ')' : ''}, ${o.records.length} record(s)`).join('; ') });
    const warnings: string[] = [];
    const stored: { r: ProviderRecord; publication_id: string | null; source_record_id: string | null }[] = [];
    for (const r of candidates) stored.push({ r, ...(await ingest(db, r, warnings)) });
    const pubs = [...new Set(stored.map(s => s.publication_id).filter(Boolean))] as string[];
    const publicationId = pubs.length === 1 ? pubs[0] : null;
    if (pubs.length > 1) warnings.push('The records found belong to more than one publication: choose and review by hand.');
    const authoritative = stored.filter(s => s.publication_id === publicationId && (s.r.provider === 'pubmed' || s.r.provider === 'crossref'));
    steps.push({ step: 'comparison', at: at(), detail: `${authoritative.length} authoritative record(s) compared` });
    // Step 8: retraction / correction screening (Crossref notices + PubMed comments/corrections + record flags).
    const notices: Notice[] = authoritative.flatMap(s => s.r.metadata.notices || []);
    const failures: string[] = [];
    const pubDoi = authoritative.find(s => s.r.metadata.doi)?.r.metadata.doi;
    const pubPmid = authoritative.find(s => s.r.metadata.pmid)?.r.metadata.pmid;
    if (pubDoi) {
      try { const n = await crossrefNotices(pubDoi, net); notices.push(...n.notices); }
      catch (e) { failures.push('Crossref notice search failed: ' + ((e as Error).message || 'error')); }
    } else if (!authoritative.some(s => s.r.provider === 'pubmed')) failures.push('No DOI and no PubMed record: no notice search possible');
    if (pubPmid && !authoritative.some(s => s.r.provider === 'pubmed')) failures.push('PubMed record not retrieved');
    const uniq = new Map<string, Notice>();
    for (const n of notices) uniq.set(`${n.type}|${n.doi || n.url || n.details}`, n);
    const screened = publicationId !== null && failures.length === 0;
    steps.push({ step: 'integrity_screening', at: at(), detail: screened ? `${uniq.size} notice(s) found` : failures.join('; ') || 'no publication matched' });
    const checks = proposeChecks(cit, authoritative.map(s => s.r), { screened, notices: [...uniq.values()], failures });
    return json(200, {
      protocol: PROTOCOL,
      reference_id: refId,
      proposal: {
        publication_id: publicationId,
        source_record_ids: authoritative.map(s => s.source_record_id).filter(Boolean),
        extracted: cit,
        checks,
        identifiers: { doi_submitted: doi, pmid_submitted: pmid, doi_resolved: pubDoi ?? null, pmid_resolved: pubPmid ?? null },
        integrity_screened: screened,
        notices: [...uniq.values()].map(n => ({ type: n.type, url: n.url && /^https:\/\//.test(n.url) ? n.url : null, doi: n.doi ?? null, date: n.date ?? null, details: n.details ?? n.type, source: n.source })),
        steps,
        preview_outcome: previewOutcome(checks, publicationId !== null, screened),
      },
      providers: Object.fromEntries(outcomes.map(o => [o.provider, { status: o.status, error: o.error ?? null }])),
      warnings,
      note: 'Proposal only. Review every check against the records, then record the attempt and your decision. Nothing is verified automatically.',
    });
  }
  return json(400, { error: 'Unknown action.' });
}
