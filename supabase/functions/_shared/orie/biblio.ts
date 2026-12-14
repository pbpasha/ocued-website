// ORIE bibliographic helpers: identifier normalisation, citation parsing and the canonical metadata shape.
// Pure functions (no network). The database applies the same normalisation (orie_norm_doi / orie_norm_text).

export interface Author { family: string; given?: string | null }
export interface Notice { type: 'retraction' | 'correction' | 'erratum' | 'expression_of_concern'; url?: string | null; doi?: string | null; date?: string | null; details?: string | null; source: string }
// What one provider said about one publication. Only fields the provider actually supplied are present.
export interface PubMetadata {
  title?: string;
  authors?: Author[];
  journal?: string;
  year?: string;              // issue / print year when known
  online_year?: string;       // electronic publication year when the provider distinguishes it
  volume?: string;
  issue?: string;
  pages?: string;             // page range or article number
  doi?: string;
  pmid?: string;
  pmcid?: string;
  abstract?: string;          // only from providers that publish it in their API (PubMed / Europe PMC / Crossref)
  publication_types?: string[];
  notices?: Notice[];         // integrity notices the provider reports
}
export interface ProviderRecord {
  provider: 'pubmed' | 'crossref' | 'europepmc';
  record_id: string;
  url: string;                // the exact API URL the record came from
  retrieved_at: string;       // ISO time
  // Fingerprint of the exact HTTP response body the record was parsed from (safeFetch's SHA-256 and size).
  // Not the metadata: the database computes the metadata's own fingerprint separately.
  response_sha256: string;
  response_bytes: number;
  metadata: PubMetadata;
}

export function normDoi(v: string | null | undefined): string | null {
  if (!v) return null;
  let s = String(v).trim().toLowerCase();
  s = s.replace(/^(https?:\/\/)?(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '');
  s = s.replace(/[.,;)\]]+$/, '');
  return /^10\.\d{4,9}\/\S+$/.test(s) ? s : null;
}
export function normPmid(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/^pmid:\s*/i, '');
  return /^\d{1,9}$/.test(s) ? s.replace(/^0+(?=\d)/, '') : null;
}
export function normPmcid(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().toUpperCase();
  const m = /^(PMC)?(\d{1,10})$/.exec(s);
  return m ? 'PMC' + m[2] : null;
}
// Same as public.orie_norm_text: lowercase, letters and digits only, single spaces.
export function normText(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/<[^>]*>/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  return s || null;
}
export function normPages(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().replace(/[‐-―]/g, '-').replace(/\s+/g, '');
  const m = /^([A-Za-z]?\d+)-([A-Za-z]?\d+)$/.exec(s);
  if (!m) return s.toLowerCase();
  let [, a, b] = m;
  // 601-9 -> 601-609
  if (/^\d+$/.test(a) && /^\d+$/.test(b) && b.length < a.length) b = a.slice(0, a.length - b.length) + b;
  return `${a}-${b}`.toLowerCase();
}

// Extracts what a citation states. Never invents: fields not found are absent.
export interface ParsedCitation { doi?: string; pmid?: string; pmcid?: string; year?: string; title?: string; first_author?: string; journal?: string; volume?: string; issue?: string; pages?: string }
export function parseCitation(raw: string): ParsedCitation {
  const out: ParsedCitation = {};
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const doi = /\b(10\.\d{4,9}\/[^\s"<>]+)/i.exec(text); if (doi) { const d = normDoi(doi[1]); if (d) out.doi = d; }
  const pmid = /\bPMID:?\s*(\d{1,9})\b/i.exec(text); if (pmid) out.pmid = normPmid(pmid[1])!;
  const pmc = /\b(PMC\d{1,10})\b/i.exec(text); if (pmc) out.pmcid = normPmcid(pmc[1])!;
  const withoutIds = text.replace(/\bdoi:?\s*10\.\S+/ig, '').replace(/\bhttps?:\/\/\S+/ig, '').replace(/\bPMID:?\s*\d+/ig, '').replace(/\bPMCID:?\s*PMC\d+/ig, '');
  // Vancouver: "Authors. Title. Journal. Year;Vol(Issue):Pages."
  const vol = /\b((?:19|20)\d{2})[^;]{0,20};\s*(\d+)(?:\s*\(([^)]+)\))?\s*:\s*([A-Za-z]?\d+(?:\s*[-–]\s*[A-Za-z]?\d+)?)/.exec(withoutIds);
  if (vol) { out.year = vol[1]; out.volume = vol[2]; if (vol[3]) out.issue = vol[3].trim(); out.pages = normPages(vol[4])!; }
  if (!out.year) { const y = /\b((?:18|19|20)\d{2})\b/.exec(withoutIds); if (y) out.year = y[1]; }
  const parts = withoutIds.split(/\.\s+/).map(s => s.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const fa = /^([A-Z][A-Za-z'À-ɏ-]+)/.exec(parts[0]); if (fa) out.first_author = fa[1];
    out.title = parts[1].replace(/\.$/, '');
    const j = parts[2].replace(/\s*(?:19|20)\d{2}.*$/, '').trim(); if (j) out.journal = j;
  }
  return out;
}

export function firstAuthorFamily(m: PubMetadata): string | null {
  return m.authors && m.authors.length ? m.authors[0].family : null;
}

// Strips markup from provider text (titles / abstracts often carry JATS or HTML tags) and caps the length.
export function cleanText(v: unknown, max = 4000): string | undefined {
  if (v === null || v === undefined) return undefined;
  const s = String(v).replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
}

// Conservative de-duplication of search results for display (the database does the canonical matching):
// DOI, then PMID, then PMCID, then exact normalised title + first author + year. Records whose identifiers
// disagree are never merged; field disagreements inside a group are listed, not resolved.
export interface ResultGroup { key: string; matched_by: string; records: ProviderRecord[]; conflicts: Record<string, { provider: string; value: string }[]> }
export function groupResults(records: ProviderRecord[]): ResultGroup[] {
  const groups: ResultGroup[] = [];
  const find = (r: ProviderRecord): [ResultGroup | undefined, string] => {
    const m = r.metadata;
    for (const g of groups) {
      const ids = (k: 'doi' | 'pmid' | 'pmcid') => g.records.map(x => x.metadata[k]).filter(Boolean) as string[];
      const clash = (k: 'doi' | 'pmid' | 'pmcid') => m[k] && ids(k).length && !ids(k).includes(m[k]!);
      if (clash('doi') || clash('pmid') || clash('pmcid')) continue;
      if (m.doi && ids('doi').includes(m.doi)) return [g, 'doi'];
      if (m.pmid && ids('pmid').includes(m.pmid)) return [g, 'pmid'];
      if (m.pmcid && ids('pmcid').includes(m.pmcid)) return [g, 'pmcid'];
    }
    for (const g of groups) {
      const g0 = g.records[0].metadata;
      if (m.title && normText(m.title) === normText(g0.title) && normText(firstAuthorFamily(m)) === normText(firstAuthorFamily(g0))
          && m.year && m.year === g0.year
          && !(m.doi && g.records.some(x => x.metadata.doi && x.metadata.doi !== m.doi))
          && !(m.pmid && g.records.some(x => x.metadata.pmid && x.metadata.pmid !== m.pmid))) return [g, 'title_author_year'];
    }
    return [undefined, 'new'];
  };
  for (const r of records) {
    const [g, by] = find(r);
    if (g) { g.records.push(r); if (g.matched_by === 'new') g.matched_by = by; }
    else groups.push({ key: r.metadata.doi || (r.metadata.pmid ? 'pmid:' + r.metadata.pmid : `${r.provider}:${r.record_id}`), matched_by: 'new', records: [r], conflicts: {} });
  }
  for (const g of groups) {
    for (const f of ['title', 'journal', 'year', 'volume', 'issue', 'pages'] as const) {
      const vals = g.records.filter(r => r.metadata[f]).map(r => ({ provider: r.provider, value: String(r.metadata[f]) }));
      const norm = new Set(vals.map(v => f === 'pages' ? normPages(v.value) : normText(v.value)));
      if (norm.size > 1) g.conflicts[f] = vals;
    }
  }
  return groups;
}
