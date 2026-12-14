// ORIE-RVP-001 v1.0 comparison: proposes the ten checks from a submitted citation and the AUTHORITATIVE
// records (Crossref, PubMed; never Europe PMC). This is a PROPOSAL for the reviewer: the reviewer sees every
// value, can change any status, and the database (orie_record_attempt) validates the checks and derives the
// proposed outcome. Nothing here marks a reference VERIFIED. See docs/orie/ORIE-RVP-001.md.
import { normDoi, normPages, normPmid, normText, type Notice, type ParsedCitation, type ProviderRecord } from './biblio.ts';

export const PROTOCOL = 'ORIE-RVP-001 v1.0';
export const CHECK_KEYS = ['title', 'authors', 'journal', 'year', 'doi', 'pmid', 'volume_issue', 'pages', 'retraction', 'correction'] as const;
export type CheckKey = typeof CHECK_KEYS[number];
export interface Check { status: 'match' | 'mismatch' | 'unavailable' | 'not_applicable' | 'clear' | 'notice'; note?: string; submitted?: string | null; authoritative?: { provider: string; value: string }[] }
export type Checks = Record<CheckKey, Check>;
export const AUTHORITATIVE = new Set(['pubmed', 'crossref']);

const STOP = new Set(['of', 'the', 'and', 'for', 'in', 'on', '&']);
// "Am J Ophthalmol" vs "American journal of ophthalmology": every abbreviated word is a prefix of the next
// full word, in order.
export function journalMatches(a: string, b: string): boolean {
  const x = normText(a), y = normText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const ta = x.split(' ').filter(w => !STOP.has(w)); const tb = y.split(' ').filter(w => !STOP.has(w));
  const [short, long] = ta.join('').length <= tb.join('').length ? [ta, tb] : [tb, ta];
  if (short.length !== long.length) return false;
  return short.every((w, i) => long[i].startsWith(w));
}
function tokens(s: string): Set<string> { return new Set((normText(s) || '').split(' ').filter(Boolean)); }
export function titleSimilarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function values(records: ProviderRecord[], pick: (r: ProviderRecord) => string | null | undefined) {
  return records.map(r => ({ provider: r.provider, value: pick(r) })).filter(v => v.value) as { provider: string; value: string }[];
}

export function proposeChecks(cit: ParsedCitation, all: ProviderRecord[], screening: { screened: boolean; notices: Notice[]; failures: string[] }): Checks {
  const recs = all.filter(r => AUTHORITATIVE.has(r.provider));
  const c = {} as Checks;
  const none = (k: string) => ({ status: 'unavailable' as const, note: `No authoritative record gives the ${k}` });

  // 1. Title
  {
    const auth = values(recs, r => r.metadata.title);
    if (!recs.length) c.title = { status: 'unavailable', note: 'No authoritative record was found for this citation', submitted: cit.title ?? null };
    else if (!cit.title) c.title = { status: 'unavailable', note: 'The citation states no title', submitted: null, authoritative: auth };
    else if (!auth.length) c.title = { ...none('title'), submitted: cit.title };
    else {
      const best = Math.max(...auth.map(v => titleSimilarity(cit.title!, v.value)));
      const exact = auth.some(v => normText(v.value) === normText(cit.title!));
      c.title = exact ? { status: 'match', submitted: cit.title, authoritative: auth }
        : best >= 0.9 ? { status: 'match', note: 'Minor wording or punctuation differences; check them', submitted: cit.title, authoritative: auth }
        : { status: 'mismatch', note: `Title differs (similarity ${best.toFixed(2)})`, submitted: cit.title, authoritative: auth };
    }
  }
  // 2. Authors and order: first author's family name (the citation rarely lists all authors).
  {
    const auth = values(recs, r => r.metadata.authors?.[0]?.family);
    if (!cit.first_author) c.authors = { status: 'unavailable', note: 'The citation states no author', submitted: null, authoritative: auth };
    else if (!auth.length) c.authors = { ...none('authors'), submitted: cit.first_author };
    else c.authors = auth.some(v => normText(v.value) === normText(cit.first_author!))
      ? { status: 'match', note: 'First author and position checked; compare the full author list on the record', submitted: cit.first_author, authoritative: auth }
      : { status: 'mismatch', note: 'First author differs', submitted: cit.first_author, authoritative: auth };
  }
  // 3. Journal
  {
    const auth = values(recs, r => r.metadata.journal);
    if (!cit.journal) c.journal = { status: 'unavailable', note: 'The citation states no journal', submitted: null, authoritative: auth };
    else if (!auth.length) c.journal = { ...none('journal'), submitted: cit.journal };
    else c.journal = auth.some(v => journalMatches(cit.journal!, v.value))
      ? { status: 'match', submitted: cit.journal, authoritative: auth }
      : { status: 'mismatch', note: 'Journal differs (abbreviations are compared word by word)', submitted: cit.journal, authoritative: auth };
  }
  // 4. Year: issue year or online year.
  {
    const auth = values(recs, r => r.metadata.year);
    const online = values(recs, r => r.metadata.online_year);
    if (!cit.year) c.year = { status: 'unavailable', note: 'The citation states no year', submitted: null, authoritative: [...auth, ...online] };
    else if (!auth.length && !online.length) c.year = { ...none('year'), submitted: cit.year };
    else if (auth.some(v => v.value === cit.year)) c.year = { status: 'match', submitted: cit.year, authoritative: auth };
    else if (online.some(v => v.value === cit.year)) c.year = { status: 'match', note: 'Matches the online (electronic) publication year, not the issue year', submitted: cit.year, authoritative: [...auth, ...online] };
    else c.year = { status: 'mismatch', submitted: cit.year, authoritative: [...auth, ...online] };
  }
  // 5-6. Identifiers
  for (const [key, norm, pick] of [
    ['doi', normDoi, (r: ProviderRecord) => r.metadata.doi],
    ['pmid', normPmid, (r: ProviderRecord) => r.metadata.pmid],
  ] as const) {
    const auth = values(recs, pick);
    const sub = (cit as any)[key] ? (norm as (v: string) => string | null)((cit as any)[key]) : null;
    if (!auth.length && !sub) c[key] = { status: 'not_applicable', note: `No ${key.toUpperCase()} in the citation or in any authoritative record`, submitted: null, authoritative: [] };
    else if (!sub) {
      // ORIE-RVP-001 step 5 (identifier resolution): not stated in the citation, but every authoritative record of
      // the matched publication gives the same value -> resolved. Disagreeing records -> unavailable.
      const distinct = new Set(auth.map(v => (norm as (v: string) => string | null)(v.value)));
      c[key] = distinct.size === 1
        ? { status: 'match', note: `Not stated in the citation; resolved from the authoritative record (${auth[0].value})`, submitted: null, authoritative: auth }
        : { status: 'unavailable', note: `The citation gives no ${key.toUpperCase()} and the authoritative records disagree`, submitted: null, authoritative: auth };
    }
    else if (!auth.length) c[key] = { status: 'unavailable', note: `No authoritative record confirms this ${key.toUpperCase()}`, submitted: sub, authoritative: [] };
    else c[key] = auth.some(v => (norm as (v: string) => string | null)(v.value) === sub)
      ? (auth.every(v => (norm as (v: string) => string | null)(v.value) === sub) ? { status: 'match', submitted: sub, authoritative: auth }
         : { status: 'mismatch', note: 'Authoritative records disagree about this identifier', submitted: sub, authoritative: auth })
      : { status: 'mismatch', note: `${key.toUpperCase()} resolves to a different record`, submitted: sub, authoritative: auth };
  }
  // 7. Volume / issue
  {
    const auth = values(recs, r => [r.metadata.volume, r.metadata.issue].filter(Boolean).join('(') + (r.metadata.issue ? ')' : ''));
    const sub = cit.volume ? cit.volume + (cit.issue ? `(${cit.issue})` : '') : null;
    if (!sub) c.volume_issue = { status: 'unavailable', note: 'The citation states no volume', submitted: null, authoritative: auth };
    else if (!auth.length) c.volume_issue = { ...none('volume or issue'), submitted: sub };
    else {
      const ok = recs.some(r => r.metadata.volume && normText(r.metadata.volume) === normText(cit.volume!) && (!cit.issue || !r.metadata.issue || normText(r.metadata.issue) === normText(cit.issue)));
      c.volume_issue = ok ? { status: 'match', submitted: sub, authoritative: auth } : { status: 'mismatch', submitted: sub, authoritative: auth };
    }
  }
  // 8. Pages / article number
  {
    const auth = values(recs, r => r.metadata.pages);
    if (!cit.pages) c.pages = { status: 'unavailable', note: 'The citation states no pages or article number', submitted: null, authoritative: auth };
    else if (!auth.length) c.pages = { ...none('pages'), submitted: cit.pages };
    else c.pages = auth.some(v => normPages(v.value) === normPages(cit.pages!)) ? { status: 'match', submitted: cit.pages, authoritative: auth }
      : { status: 'mismatch', submitted: cit.pages, authoritative: auth };
  }
  // 9-10. Integrity screening
  const ret = screening.notices.filter(n => n.type === 'retraction');
  const cor = screening.notices.filter(n => n.type !== 'retraction');
  const failedNote = screening.failures.length ? `Screening incomplete: ${screening.failures.join('; ')}` : 'Integrity screening was not run';
  c.retraction = ret.length ? { status: 'notice', note: ret.map(n => n.details || n.type).join('; ') }
    : screening.screened ? { status: 'clear', note: 'No retraction found in Crossref or PubMed' } : { status: 'unavailable', note: failedNote };
  c.correction = cor.length ? { status: 'notice', note: cor.map(n => `${n.type}: ${n.details || ''}`).join('; ') }
    : screening.screened ? { status: 'clear', note: 'No correction, erratum or expression of concern found in Crossref or PubMed' } : { status: 'unavailable', note: failedNote };
  return c;
}

// Same rules as public.orie_rvp_outcome (shown to the reviewer as a preview; the database decides).
export function previewOutcome(c: Checks, hasPublication: boolean, screened: boolean): string {
  if (c.retraction.status === 'notice' || c.correction.status === 'notice') return 'RETRACTED OR CORRECTED';
  if (!hasPublication || c.title.status !== 'match') return 'UNVERIFIED';
  if (['title', 'authors', 'journal', 'doi', 'pmid'].some(k => c[k as CheckKey].status === 'mismatch')) return 'UNVERIFIED';
  if (!screened) return 'PARTIALLY VERIFIED';
  if (CHECK_KEYS.some(k => ['mismatch', 'unavailable'].includes(c[k].status))) return 'PARTIALLY VERIFIED';
  if (c.doi.status !== 'match' && c.pmid.status !== 'match' && !(c.doi.status === 'not_applicable' && c.pmid.status === 'not_applicable')) return 'PARTIALLY VERIFIED';
  return 'VERIFIED';
}
