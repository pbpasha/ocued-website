// ORIE journal updates: finds new ophthalmology articles on PubMed (NCBI E-utilities) for admin review.
// Metadata only (title, journal, date, authors, article type, DOI, PMID). Abstracts are never copied.
// Nothing here publishes anything: candidates go to orie_journal_items. The database releases a few eye-journal
// articles a day to students (migration 053) and leaves the rest for an administrator.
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

// New research papers from the watched journals, with or without a study-type label. PubMed often adds the labels
// (trial, meta-analysis, MeSH) weeks after an article appears, so pubmedTerm() alone finds very little that is new.
export function newResearchTerm(): string {
  const journals = JOURNALS.map(j => `"${j}"[ta]`).join(' OR ');
  return `((${journals}) AND hasabstract) ${EXCLUDE} NOT case reports[pt]`;
}

// Labelled studies: 60 days, so late labels are still caught. New research: 14 days. Most recently added first
// (no sort parameter): sorting by issue date would keep returning the same articles filed under a future issue.
export const STRONG_DAYS = 60;
export const NEW_DAYS = 14;
export const MAX_STRONG = 120;   // together at most 200 articles per lookup, the most the database accepts
export const MAX_NEW = 80;       // (December 2026: 94 labelled studies in 60 days, 72 new papers in 14 days)

export function searchUrl(days = STRONG_DAYS, max = MAX_STRONG, term = pubmedTerm()): string {
  const q = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: String(max), datetype: 'edat',
    reldate: String(days), term, tool: 'ocued-orie' });
  return `https://${PUBMED_HOST}/entrez/eutils/esearch.fcgi?${q}`;
}
export function summaryUrl(ids: string[]): string {
  const q = new URLSearchParams({ db: 'pubmed', retmode: 'json', id: ids.join(','), tool: 'ocued-orie' });
  return `https://${PUBMED_HOST}/entrez/eutils/esummary.fcgi?${q}`;
}

export function parseSearch(json: unknown): string[] {
  const ids = (json as any)?.esearchresult?.idlist;
  return Array.isArray(ids) ? ids.map(String).filter(id => /^\d{1,9}$/.test(id)).slice(0, MAX_STRONG) : [];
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

// Looks up both searches and returns candidate articles without repeats, labelled studies first (no database access
// here). Summaries are read 50 at a time; requests are spaced for PubMed's limit of three a second.
const SUMMARY_BATCH = 50;
export async function findJournalItems(net: NetDeps, sleep: (ms: number) => Promise<unknown> = ms => new Promise(r => setTimeout(r, ms))): Promise<JournalItem[]> {
  const policy = { allowedHosts: [PUBMED_HOST], accept: ['application/json'], maxBytes: 1_500_000, timeoutMs: 20_000, maxRedirects: 1 };
  const ids = new Set<string>();
  for (const [days, max, term] of [[STRONG_DAYS, MAX_STRONG, pubmedTerm()], [NEW_DAYS, MAX_NEW, newResearchTerm()]] as [number, number, string][]) {
    const search = await safeFetch(searchUrl(days, max, term), policy, net);
    for (const id of parseSearch(JSON.parse(search.text))) ids.add(id);
    await sleep(400);
  }
  const all = [...ids], items: JournalItem[] = [];
  for (let i = 0; i < all.length; i += SUMMARY_BATCH) {
    if (i) await sleep(400);
    const summary = await safeFetch(summaryUrl(all.slice(i, i + SUMMARY_BATCH)), policy, net);
    items.push(...parseSummary(JSON.parse(summary.text)));
  }
  return items;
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
