// ORIE journal updates: finds new ophthalmology articles on PubMed (NCBI E-utilities) for admin review.
// Metadata only (title, journal, date, authors, article type, DOI, PMID). Abstracts are never copied.
// Nothing here publishes anything: candidates go to orie_journal_items and an administrator publishes them.
import { safeFetch, type NetDeps } from './net.ts';

export const PUBMED_HOST = 'eutils.ncbi.nlm.nih.gov';
// Journals chosen by the OcuEd owner: Indian, major international and subspecialty ophthalmology journals.
export const JOURNALS = [
  'Indian J Ophthalmol', 'Ophthalmology', 'JAMA Ophthalmol', 'Am J Ophthalmol', 'Br J Ophthalmol',
  'Retina', 'J Glaucoma', 'Cornea', 'J Cataract Refract Surg',
];
const STRONG_TYPES = '(randomized controlled trial[pt] OR meta-analysis[pt] OR systematic review[pt] OR clinical trial[pt] OR practice guideline[pt] OR multicenter study[pt])';
const EXCLUDE = 'NOT (erratum[pt] OR retracted publication[pt] OR retraction of publication[pt] OR comment[pt] OR editorial[pt] OR letter[pt] OR news[pt])';

// Watched journals: trials, reviews, guidelines and multicentre studies; plus any ophthalmology trial or meta-analysis on PubMed.
export function pubmedTerm(): string {
  const journals = JOURNALS.map(j => `"${j}"[ta]`).join(' OR ');
  return `(((${journals}) AND (${STRONG_TYPES} OR review[pt])) OR ((eye diseases[mh] OR ophthalmology[mh]) AND (randomized controlled trial[pt] OR meta-analysis[pt]))) ${EXCLUDE}`;
}

export function searchUrl(days = 14, max = 40): string {
  const q = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: String(max), sort: 'pub_date', datetype: 'edat',
    reldate: String(days), term: pubmedTerm(), tool: 'ocued-orie' });
  return `https://${PUBMED_HOST}/entrez/eutils/esearch.fcgi?${q}`;
}
export function summaryUrl(ids: string[]): string {
  const q = new URLSearchParams({ db: 'pubmed', retmode: 'json', id: ids.join(','), tool: 'ocued-orie' });
  return `https://${PUBMED_HOST}/entrez/eutils/esummary.fcgi?${q}`;
}

export function parseSearch(json: unknown): string[] {
  const ids = (json as any)?.esearchresult?.idlist;
  return Array.isArray(ids) ? ids.map(String).filter(id => /^\d{1,9}$/.test(id)).slice(0, 60) : [];
}

const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
// PubMed dates: "2025 Apr 1", "2025 Apr", "2025", "2025/04/01 00:00" (sortpubdate, history dates).
function oneDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = /^(\d{4})\/(\d{2})\/(\d{2})/.exec(v);
  if (s) return `${s[1]}-${s[2]}-${s[3]}`;
  const p = /^(\d{4})(?:\s+([A-Za-z]{3})(?:\s+(\d{1,2}))?)?/.exec(v);
  if (!p) return null;
  return `${p[1]}-${p[2] ? (MON[p[2].toLowerCase()] || '01') : '01'}-${String(p[3] || '1').padStart(2, '0')}`;
}
// The date students see is when the article actually came out: the earliest of the journal issue date, the
// online (epub) date and the date PubMed received it. Journals often list an article under a future issue
// (for example "2027 Jan") while it is already online, so the issue date alone can lie in the future.
export function pubmedDate(sort: unknown, pub: unknown, epub?: unknown, history?: unknown): string | null {
  const issue = oneDate(sort) || oneDate(pub);
  const extra = [oneDate(epub)];
  if (Array.isArray(history)) for (const h of history) if (h && ['entrez', 'pubmed'].includes(String((h as any).pubstatus))) extra.push(oneDate((h as any).date));
  const all = [issue, ...extra].filter((d): d is string => !!d);
  return all.length ? all.sort()[0] : null;
}
const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');

export interface JournalItem { pmid: string; doi: string | null; title: string; journal: string | null; pub_date: string | null; authors: string | null; pub_types: string[] }
export function parseSummary(json: unknown): JournalItem[] {
  const result = (json as any)?.result;
  if (!result || !Array.isArray(result.uids)) return [];
  const out: JournalItem[] = [];
  for (const uid of result.uids) {
    const r = result[uid];
    if (!r || !/^\d{1,9}$/.test(String(uid))) continue;
    const title = clean(r.title, 600).replace(/\.$/, '');
    if (title.length < 5) continue;
    const names = Array.isArray(r.authors) ? r.authors.map((a: any) => clean(a?.name, 80)).filter(Boolean) : [];
    const authors = names.length ? (names.length > 3 ? names.slice(0, 3).join(', ') + ', et al.' : names.join(', ')) : null;
    const doi = Array.isArray(r.articleids) ? (r.articleids.find((a: any) => a?.idtype === 'doi')?.value || null) : null;
    out.push({
      pmid: String(uid), title,
      doi: typeof doi === 'string' && /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null,
      journal: clean(r.fulljournalname || r.source, 300) || null,
      pub_date: pubmedDate(r.sortpubdate, r.pubdate, r.epubdate, r.history),
      authors,
      pub_types: Array.isArray(r.pubtype) ? r.pubtype.map((t: unknown) => clean(t, 80)).filter(Boolean).slice(0, 10) : [],
    });
  }
  return out;
}

// Look up the last `days` of PubMed; returns candidate articles (no database access here).
export async function findJournalItems(net: NetDeps, days = 14): Promise<JournalItem[]> {
  const policy = { allowedHosts: [PUBMED_HOST], accept: ['application/json'], maxBytes: 1_500_000, timeoutMs: 20_000, maxRedirects: 1 };
  const search = await safeFetch(searchUrl(days), policy, net);
  const ids = parseSearch(JSON.parse(search.text));
  if (!ids.length) return [];
  const summary = await safeFetch(summaryUrl(ids), policy, net);
  return parseSummary(JSON.parse(summary.text));
}

// Thesis Compass: the best-matching real papers for one topic's PubMed search (relevance order, metadata only).
export function topicSearchUrl(query: string, max = 3): string {
  const term = `(${query}) AND english[la] NOT (comment[pt] OR letter[pt] OR editorial[pt] OR erratum[pt] OR retracted publication[pt] OR news[pt])`;
  const q = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: String(max), sort: 'relevance', term, tool: 'ocued-orie' });
  return `https://${PUBMED_HOST}/entrez/eutils/esearch.fcgi?${q}`;
}
export async function findTopicRefs(net: NetDeps, query: string, max = 3): Promise<JournalItem[]> {
  const policy = { allowedHosts: [PUBMED_HOST], accept: ['application/json'], maxBytes: 1_000_000, timeoutMs: 20_000, maxRedirects: 1 };
  const search = await safeFetch(topicSearchUrl(query, max), policy, net);
  const ids = parseSearch(JSON.parse(search.text)).slice(0, max);
  if (!ids.length) return [];
  const summary = await safeFetch(summaryUrl(ids), policy, net);
  const byId = new Map(parseSummary(JSON.parse(summary.text)).map(x => [x.pmid, x]));
  return ids.map(id => byId.get(id)).filter(Boolean) as JournalItem[];   // keep PubMed's relevance order
}
