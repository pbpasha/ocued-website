// ORIE literature providers: PubMed E-utilities, Crossref REST API, Europe PMC REST API.
// Free public APIs; no key is required (an optional free NCBI API key raises PubMed's rate limit).
// Only metadata and abstracts the providers publish in their APIs are read; no full text is fetched.
// Every network call goes through safeFetch with a fixed per-provider host allowlist.
import { cleanText, normDoi, normPmcid, normPmid, type Author, type Notice, type ProviderRecord, type PubMetadata } from './biblio.ts';
import { NetError, safeFetch, type FetchResult, type NetDeps } from './net.ts';

export type LitKind = 'topic' | 'title' | 'author' | 'doi' | 'pmid';
export interface LitQuery { kind: LitKind; q: string; from?: string; to?: string; limit?: number }
export interface ProviderOutcome {
  provider: 'pubmed' | 'crossref' | 'europepmc';
  status: 'ok' | 'error' | 'skipped';
  records: ProviderRecord[];
  error?: { code: string; message: string; retryAfterSeconds?: number };
  urls: string[];
  // Fingerprint (SHA-256 and size, from safeFetch) of every raw response read, in order; bodies are not kept.
  responses?: ResponseFingerprint[];
}
export interface ResponseFingerprint { url: string; sha256: string; bytes: number }
// Records parsed from one response carry that response's fingerprint.
const fingerprint = (r: FetchResult) => ({ response_sha256: r.sha256, response_bytes: r.bytes });
const noteResponse = (list: ResponseFingerprint[], shownUrl: string, r: FetchResult) => { list.push({ url: shownUrl, sha256: r.sha256, bytes: r.bytes }); };
export interface ProviderEnv { ncbiApiKey?: string; sleep?: (ms: number) => Promise<void>; now?: () => Date }

export const PROVIDER_HOSTS = {
  pubmed: ['eutils.ncbi.nlm.nih.gov'],
  crossref: ['api.crossref.org'],
  europepmc: ['www.ebi.ac.uk'],
} as const;

const DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/;

// Publication-date bounds. A partial date covers its whole period: YYYY is 1 January to 31 December,
// YYYY-MM the first to the last day of that month (28, 29, 30 or 31; leap years per the Gregorian rules),
// YYYY-MM-DD that exact day. Returns null for anything that is not a real calendar date.
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();   // day 0 of the next month = last day of this one
}
export function dateBound(value: string, side: 'start' | 'end'): string | null {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const [ys, ms, ds] = value.split('-');
  const y = Number(ys);
  if (y < 1000 || y > 2999) return null;
  const m = ms === undefined ? (side === 'start' ? 1 : 12) : Number(ms);
  if (m < 1 || m > 12) return null;
  const last = daysInMonth(y, m);
  const d = ds === undefined ? (side === 'start' ? 1 : last) : Number(ds);
  if (d < 1 || d > last) return null;
  return `${ys}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export interface DateRange { from: string | null; to: string | null }
// Normalised range of a query: each side an exact YYYY-MM-DD bound, or null when not given.
export function dateRange(q: Pick<LitQuery, 'from' | 'to'>): DateRange {
  return { from: q.from ? dateBound(q.from, 'start') : null, to: q.to ? dateBound(q.to, 'end') : null };
}
const OPEN_START = '1800-01-01';
const OPEN_END = '3000-12-31';

export function validateQuery(q: LitQuery): string | null {
  if (!q || !['topic', 'title', 'author', 'doi', 'pmid'].includes(q.kind)) return 'Unknown search type';
  const text = String(q.q ?? '').trim();
  if (text.length < 2 || text.length > 300) return 'Enter 2 to 300 characters';
  if (q.kind === 'doi' && !normDoi(text)) return 'Not a DOI (10.xxxx/...)';
  if (q.kind === 'pmid' && !normPmid(text)) return 'Not a PMID (digits only)';
  if (q.from && !dateBound(q.from, 'start')) return 'From date must be a real date: YYYY, YYYY-MM or YYYY-MM-DD';
  if (q.to && !dateBound(q.to, 'end')) return 'To date must be a real date: YYYY, YYYY-MM or YYYY-MM-DD';
  const r = dateRange(q);
  if (r.from && r.to && r.from > r.to) return 'From date is after the To date';
  return null;
}
const lim = (q: LitQuery) => Math.max(1, Math.min(Number(q.limit) || 20, 50));

function failure(provider: ProviderOutcome['provider'], e: unknown, urls: string[], responses: ResponseFingerprint[] = []): ProviderOutcome {
  if (e instanceof NetError) return { provider, status: 'error', records: [], urls, responses, error: { code: e.code, message: e.message, retryAfterSeconds: e.retryAfterSeconds } };
  if (e instanceof SyntaxError) return { provider, status: 'error', records: [], urls, responses, error: { code: 'malformed', message: 'The provider returned data that could not be read' } };
  return { provider, status: 'error', records: [], urls, responses, error: { code: 'failed', message: 'The provider could not be queried' } };
}

// ---------------------------------------------------------------- XML (PubMed)
export function xmlDecode(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { const n = parseInt(h, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&#(\d+);/g, (_, d) => { const n = Number(d); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function blocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[0]);
  return out;
}
function inner(xml: string | undefined, tag: string): string | undefined {
  if (!xml) return undefined;
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1] : undefined;
}
// Markup is removed BEFORE entities are decoded, so encoded text such as "&lt;5 mmHg" survives as "<5 mmHg".
// The result is plain data: the website escapes it when displaying.
function plain(v: string, max: number): string | undefined {
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
}
function text(xml: string | undefined, tag: string, max = 2000): string | undefined {
  const v = inner(xml, tag);
  return v === undefined ? undefined : plain(xmlDecode(v.replace(/<[^>]*>/g, ' ')), max);
}
function attr(tagXml: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tagXml.slice(0, tagXml.indexOf('>') + 1));
  return m ? xmlDecode(m[1]) : undefined;
}

export function parsePubmedXml(xml: string): PubMetadata[] {
  if (!/<PubmedArticleSet[\s>]/.test(xml)) throw new SyntaxError('not a PubmedArticleSet');
  return blocks(xml, 'PubmedArticle').map(a => {
    const m: PubMetadata = {};
    const citation = inner(a, 'MedlineCitation');
    const pmid = normPmid(text(citation, 'PMID')); if (pmid) m.pmid = pmid;
    const article = inner(citation, 'Article');
    const title = text(article, 'ArticleTitle', 1000); if (title) m.title = title.replace(/\.$/, '');
    const journal = inner(article, 'Journal');
    const jt = text(journal, 'Title', 300); if (jt) m.journal = jt;
    const ji = inner(journal, 'JournalIssue');
    const vol = text(ji, 'Volume', 50); if (vol) m.volume = vol;
    const iss = text(ji, 'Issue', 50); if (iss) m.issue = iss;
    const pd = inner(ji, 'PubDate');
    const year = text(pd, 'Year', 4) || /\b(1[89]\d{2}|2\d{3})\b/.exec(text(pd, 'MedlineDate', 50) || '')?.[1];
    if (year) m.year = year;
    const ad = blocks(article || '', 'ArticleDate').find(x => (attr(x, 'DateType') || 'Electronic') === 'Electronic');
    const oy = text(ad, 'Year', 4); if (oy) m.online_year = oy;
    const pg = text(inner(article, 'Pagination'), 'MedlinePgn', 50);
    const eloc = blocks(article || '', 'ELocationID');
    if (pg) m.pages = pg;
    else { const pii = eloc.find(x => attr(x, 'EIdType') === 'pii'); if (pii) m.pages = plain(xmlDecode(inner(pii, 'ELocationID') || ''), 50); }
    const authors: Author[] = [];
    for (const au of blocks(inner(article, 'AuthorList') || '', 'Author')) {
      const family = text(au, 'LastName', 100) || text(au, 'CollectiveName', 200);
      if (family) authors.push({ family, given: text(au, 'ForeName', 100) ?? null });
    }
    if (authors.length) m.authors = authors;
    const abs = blocks(inner(article, 'Abstract') || '', 'AbstractText')
      .map(x => { const label = attr(x, 'Label'); const t = plain(xmlDecode((inner(x, 'AbstractText') || '').replace(/<[^>]*>/g, ' ')), 6000); return t ? (label ? `${label}: ${t}` : t) : ''; })
      .filter(Boolean).join('\n');
    if (abs) m.abstract = abs.slice(0, 10000);
    const ids = blocks(inner(a, 'PubmedData') || '', 'ArticleId');
    const doiId = ids.find(x => attr(x, 'IdType') === 'doi');
    const doi = normDoi(doiId ? xmlDecode(inner(doiId, 'ArticleId') || '') : xmlDecode(inner(eloc.find(x => attr(x, 'EIdType') === 'doi') || '', 'ELocationID') || ''));
    if (doi) m.doi = doi;
    const pmc = ids.find(x => attr(x, 'IdType') === 'pmc'); const pmcid = normPmcid(pmc ? xmlDecode(inner(pmc, 'ArticleId') || '') : null); if (pmcid) m.pmcid = pmcid;
    const types = blocks(inner(article, 'PublicationTypeList') || '', 'PublicationType').map(x => plain(xmlDecode(inner(x, 'PublicationType') || ''), 100)).filter(Boolean) as string[];
    if (types.length) m.publication_types = types;
    const notices: Notice[] = [];
    const refType: Record<string, Notice['type']> = { RetractionIn: 'retraction', ErratumIn: 'erratum', ExpressionOfConcernIn: 'expression_of_concern', CorrectedandRepublishedIn: 'correction', PartialRetractionIn: 'retraction' };
    for (const cc of blocks(inner(citation, 'CommentsCorrectionsList') || '', 'CommentsCorrections')) {
      const t = refType[attr(cc, 'RefType') || ''];
      if (!t) continue;
      const npmid = normPmid(text(cc, 'PMID', 20));
      notices.push({ type: t, url: npmid ? `https://pubmed.ncbi.nlm.nih.gov/${npmid}/` : null, details: text(cc, 'RefSource', 500) ?? null, source: 'pubmed' });
    }
    if (types.includes('Retracted Publication') && !notices.some(n => n.type === 'retraction')) {
      notices.push({ type: 'retraction', url: m.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${m.pmid}/` : null, details: 'PubMed publication type: Retracted Publication', source: 'pubmed' });
    }
    if (notices.length) m.notices = notices;
    return m;
  });
}

// ---------------------------------------------------------------- PubMed
function pubmedTerm(q: LitQuery): string {
  const t = q.q.trim().replace(/"/g, '');
  let term = q.kind === 'title' ? `"${t}"[Title]` : q.kind === 'author' ? `${t}[Author]` : q.kind === 'doi' ? `"${normDoi(t)}"[AID]` : t;
  const r = dateRange(q);
  if (r.from || r.to) {
    const f = (r.from || OPEN_START).replace(/-/g, '/'); const to = (r.to || OPEN_END).replace(/-/g, '/');
    term += ` AND ("${f}"[Date - Publication] : "${to}"[Date - Publication])`;
  }
  return term;
}
export async function pubmedFetchIds(ids: string[], deps: NetDeps, env: ProviderEnv, urls: string[], responses: ResponseFingerprint[] = []): Promise<ProviderRecord[]> {
  if (!ids.length) return [];
  const p = new URLSearchParams({ db: 'pubmed', retmode: 'xml', id: ids.join(','), tool: 'ocued-orie' });
  if (env.ncbiApiKey) p.set('api_key', env.ncbiApiKey);
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?${p}`;
  // The key is never stored: provenance keeps the URL without it.
  const shown = url.replace(/&api_key=[^&]*/, '');
  urls.push(shown);
  const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.pubmed], accept: ['text/xml', 'application/xml'], maxBytes: 5_000_000 }, deps);
  noteResponse(responses, shown, r);
  const at = (env.now?.() ?? new Date()).toISOString();
  return parsePubmedXml(r.text).filter(m => m.pmid).map(m => ({ provider: 'pubmed' as const, record_id: m.pmid!, url: shown, retrieved_at: at, ...fingerprint(r), metadata: m }));
}
export async function pubmedSearch(q: LitQuery, deps: NetDeps, env: ProviderEnv = {}): Promise<ProviderOutcome> {
  const urls: string[] = [];
  const responses: ResponseFingerprint[] = [];
  try {
    let ids: string[];
    if (q.kind === 'pmid') ids = [normPmid(q.q)!];
    else {
      const p = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: String(lim(q)), term: pubmedTerm(q), tool: 'ocued-orie' });
      if (env.ncbiApiKey) p.set('api_key', env.ncbiApiKey);
      const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${p}`;
      urls.push(url.replace(/&api_key=[^&]*/, ''));
      const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.pubmed], accept: ['application/json', 'text/json'] }, deps);
      noteResponse(responses, url.replace(/&api_key=[^&]*/, ''), r);
      const j = JSON.parse(r.text);
      const list = j?.esearchresult?.idlist;
      if (!Array.isArray(list)) throw new SyntaxError('esearch without idlist');
      ids = list.map((x: unknown) => normPmid(String(x))).filter(Boolean) as string[];
      // NCBI: at most 3 requests per second without a key (10 with one).
      await (env.sleep ?? (ms => new Promise(res => setTimeout(res, ms))))(env.ncbiApiKey ? 110 : 350);
    }
    const records = await pubmedFetchIds(ids.slice(0, lim(q)), deps, env, urls, responses);
    return { provider: 'pubmed', status: 'ok', records, urls, responses };
  } catch (e) { return failure('pubmed', e, urls, responses); }
}

// ---------------------------------------------------------------- Crossref
const CROSSREF_NOTICE: Record<string, Notice['type']> = {
  retraction: 'retraction', withdrawal: 'retraction', removal: 'retraction', partial_retraction: 'retraction',
  correction: 'correction', corrigendum: 'correction', erratum: 'erratum', expression_of_concern: 'expression_of_concern',
};
function crYear(d: any): string | undefined {
  const y = d?.['date-parts']?.[0]?.[0];
  return Number.isInteger(y) && y > 1700 && y < 2300 ? String(y) : undefined;
}
export function mapCrossref(w: any): PubMetadata {
  if (!w || typeof w !== 'object') throw new SyntaxError('not a Crossref work');
  const m: PubMetadata = {};
  const title = cleanText(Array.isArray(w.title) ? w.title[0] : w.title, 1000); if (title) m.title = title.replace(/\.$/, '');
  const doi = normDoi(w.DOI); if (doi) m.doi = doi;
  const journal = cleanText(Array.isArray(w['container-title']) ? w['container-title'][0] : undefined, 300); if (journal) m.journal = journal;
  const year = crYear(w['published-print']) || crYear(w.issue?.['published-print']) || crYear(w.issued); if (year) m.year = year;
  const oy = crYear(w['published-online']); if (oy) m.online_year = oy;
  const vol = cleanText(w.volume, 50); if (vol) m.volume = vol;
  const iss = cleanText(w.issue, 50); if (iss) m.issue = iss;
  const pages = cleanText(w.page, 50) || cleanText(w['article-number'], 50); if (pages) m.pages = pages;
  if (Array.isArray(w.author)) {
    const a = w.author.map((x: any) => ({ family: cleanText(x?.family ?? x?.name, 200), given: cleanText(x?.given, 100) ?? null }))
      .filter((x: any) => x.family) as Author[];
    if (a.length) m.authors = a;
  }
  const abs = cleanText(w.abstract, 10000); if (abs) m.abstract = abs;
  if (typeof w.type === 'string') m.publication_types = [w.type];
  const notices: Notice[] = [];
  for (const u of Array.isArray(w['updated-by']) ? w['updated-by'] : []) {
    const t = CROSSREF_NOTICE[String(u?.type || '').toLowerCase()];
    const nd = normDoi(u?.DOI);
    if (t) notices.push({ type: t, doi: nd, url: nd ? `https://doi.org/${nd}` : null, date: dateOf(u?.updated), details: `Crossref: ${u?.type}${u?.label ? ' (' + cleanText(u.label, 100) + ')' : ''}`, source: 'crossref' });
  }
  if (notices.length) m.notices = notices;
  return m;
}
function dateOf(d: any): string | null {
  const p = d?.['date-parts']?.[0];
  if (!Array.isArray(p) || !Number.isInteger(p[0])) return null;
  const [y, mo = 1, da = 1] = p;
  return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
export async function crossrefSearch(q: LitQuery, deps: NetDeps, env: ProviderEnv = {}): Promise<ProviderOutcome> {
  const urls: string[] = [];
  const responses: ResponseFingerprint[] = [];
  try {
    const at = () => (env.now?.() ?? new Date()).toISOString();
    if (q.kind === 'doi') {
      const doi = normDoi(q.q)!;
      const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
      urls.push(url);
      let r;
      try { r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ['application/json'] }, deps); }
      catch (e) { if (e instanceof NetError && e.status === 404) return { provider: 'crossref', status: 'ok', records: [], urls, responses }; throw e; }
      noteResponse(responses, url, r);
      const j = JSON.parse(r.text);
      const m = mapCrossref(j?.message);
      return { provider: 'crossref', status: 'ok', records: m.doi ? [{ provider: 'crossref', record_id: m.doi, url, retrieved_at: at(), ...fingerprint(r), metadata: m }] : [], urls, responses };
    }
    if (q.kind === 'pmid') return { provider: 'crossref', status: 'skipped', records: [], urls, responses };
    const p = new URLSearchParams({ rows: String(lim(q)) });
    p.set(q.kind === 'title' ? 'query.title' : q.kind === 'author' ? 'query.author' : 'query.bibliographic', q.q.trim());
    const filters: string[] = [];
    const range = dateRange(q);
    if (range.from) filters.push(`from-pub-date:${range.from}`);
    if (range.to) filters.push(`until-pub-date:${range.to}`);
    if (filters.length) p.set('filter', filters.join(','));
    const url = `https://api.crossref.org/works?${p}`;
    urls.push(url);
    const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ['application/json'], maxBytes: 5_000_000 }, deps);
    noteResponse(responses, url, r);
    const items = JSON.parse(r.text)?.message?.items;
    if (!Array.isArray(items)) throw new SyntaxError('Crossref search without items');
    const records = items.map(mapCrossref).filter(m => m.doi).map(m => ({ provider: 'crossref' as const, record_id: m.doi!, url, retrieved_at: at(), ...fingerprint(r), metadata: m }));
    return { provider: 'crossref', status: 'ok', records, urls, responses };
  } catch (e) { return failure('crossref', e, urls, responses); }
}
// Retraction / correction screening: Crossref notices that declare they update this DOI.
export async function crossrefNotices(doi: string, deps: NetDeps): Promise<{ notices: Notice[]; url: string }> {
  const url = `https://api.crossref.org/works?${new URLSearchParams({ filter: `updates:${doi}`, rows: '20' })}`;
  const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.crossref], accept: ['application/json'] }, deps);
  const items = JSON.parse(r.text)?.message?.items;
  if (!Array.isArray(items)) throw new SyntaxError('Crossref notices without items');
  const notices: Notice[] = [];
  for (const w of items) {
    for (const u of Array.isArray(w?.['update-to']) ? w['update-to'] : []) {
      if (normDoi(u?.DOI) !== normDoi(doi)) continue;
      const t = CROSSREF_NOTICE[String(u?.type || '').toLowerCase()];
      const nd = normDoi(w?.DOI);
      if (t) notices.push({ type: t, doi: nd, url: nd ? `https://doi.org/${nd}` : null, date: dateOf(u?.updated) || dateOf(w?.issued), details: cleanText(Array.isArray(w?.title) ? w.title[0] : w?.title, 500) || `Crossref ${u.type} notice`, source: 'crossref' });
    }
  }
  return { notices, url };
}

// ---------------------------------------------------------------- Europe PMC (discovery only)
export function mapEuropePmc(r: any): PubMetadata {
  if (!r || typeof r !== 'object') throw new SyntaxError('not a Europe PMC result');
  const m: PubMetadata = {};
  const t = cleanText(r.title, 1000); if (t) m.title = t.replace(/\.$/, '');
  const doi = normDoi(r.doi); if (doi) m.doi = doi;
  const pmid = normPmid(r.pmid); if (pmid) m.pmid = pmid;
  const pmcid = normPmcid(r.pmcid); if (pmcid) m.pmcid = pmcid;
  const j = cleanText(r.journalInfo?.journal?.title, 300); if (j) m.journal = j;
  const y = cleanText(r.journalInfo?.yearOfPublication ?? r.pubYear, 4); if (y && /^\d{4}$/.test(y)) m.year = y;
  const v = cleanText(r.journalInfo?.volume, 50); if (v) m.volume = v;
  const i = cleanText(r.journalInfo?.issue, 50); if (i) m.issue = i;
  const pg = cleanText(r.pageInfo, 50); if (pg) m.pages = pg;
  const list = r.authorList?.author;
  if (Array.isArray(list)) {
    const a = list.map((x: any) => ({ family: cleanText(x?.lastName ?? x?.collectiveName, 200), given: cleanText(x?.firstName, 100) ?? null })).filter((x: any) => x.family) as Author[];
    if (a.length) m.authors = a;
  }
  const abs = cleanText(r.abstractText, 10000); if (abs) m.abstract = abs;
  const pt = r.pubTypeList?.pubType;
  if (Array.isArray(pt)) m.publication_types = pt.map((x: unknown) => cleanText(x, 100)).filter(Boolean) as string[];
  return m;
}
function epmcQuery(q: LitQuery): string {
  const t = q.q.trim().replace(/"/g, '');
  let s = q.kind === 'title' ? `TITLE:"${t}"` : q.kind === 'author' ? `AUTH:"${t}"` : q.kind === 'doi' ? `DOI:"${normDoi(t)}"` : q.kind === 'pmid' ? `EXT_ID:${normPmid(t)} AND SRC:MED` : t;
  const r = dateRange(q);
  if (r.from || r.to) s = `(${s}) AND FIRST_PDATE:[${r.from || OPEN_START} TO ${r.to || OPEN_END}]`;
  return s;
}
export async function europePmcSearch(q: LitQuery, deps: NetDeps, env: ProviderEnv = {}): Promise<ProviderOutcome> {
  const urls: string[] = [];
  const responses: ResponseFingerprint[] = [];
  try {
    const p = new URLSearchParams({ query: epmcQuery(q), format: 'json', resultType: 'core', pageSize: String(lim(q)) });
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?${p}`;
    urls.push(url);
    const r = await safeFetch(url, { allowedHosts: [...PROVIDER_HOSTS.europepmc], accept: ['application/json'], maxBytes: 5_000_000 }, deps);
    noteResponse(responses, url, r);
    const list = JSON.parse(r.text)?.resultList?.result;
    if (!Array.isArray(list)) throw new SyntaxError('Europe PMC without resultList');
    const at = (env.now?.() ?? new Date()).toISOString();
    const records = list.map((x: any) => ({ id: String(x?.source || 'EPMC') + ':' + String(x?.id || ''), m: mapEuropePmc(x) }))
      .filter((x: any) => /^[A-Z]+:\S+$/.test(x.id))
      .map((x: any) => ({ provider: 'europepmc' as const, record_id: x.id, url, retrieved_at: at, ...fingerprint(r), metadata: x.m }));
    return { provider: 'europepmc', status: 'ok', records, urls, responses };
  } catch (e) { return failure('europepmc', e, urls, responses); }
}
