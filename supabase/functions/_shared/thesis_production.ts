// OcuEd Thesis Production Engine: provider-neutral core.
// ------------------------------------------------------------------
// Pure TypeScript with no runtime dependencies, so it runs unchanged in the
// Supabase Edge Function (Deno) and in the Node test suite
// (tests/production/production_core.test.mjs).
//
// Responsibilities:
//   * the fixed catalogue of the eight production stages
//   * building the drafting prompt from structured, minimised context
//   * validating a draft before it is stored (never claims more than it checks)
//   * the AIProvider interface that every model/provider adapter implements
//
// Academic-integrity rules are part of the system prompt AND of validation:
// the model is told never to invent references, data or results, and anything
// it cannot support must be left as an explicit placeholder that blocks approval.

export const STAGES = [
  { key: 'setup_protocol', position: 1, title: 'Thesis setup and research protocol',
    goal: 'Draft the protocol skeleton: working title, background rationale, research gap, study setting, ethics and consent considerations, timeline and the list of sections still needed.' },
  { key: 'question_objectives', position: 2, title: 'Research question, aims and objectives',
    goal: 'Refine the research question (PICO/PECO where suitable), the primary aim, secondary objectives, and testable hypotheses where appropriate.' },
  { key: 'literature_review', position: 3, title: 'Literature review',
    goal: 'Propose a structured outline and draft of the literature review using ONLY the verified references supplied. Identify gaps where more evidence must be found by a human.' },
  { key: 'methodology', position: 4, title: 'Methodology',
    goal: 'Draft the methodology: study design, setting, participants, inclusion and exclusion criteria, ophthalmic examination and investigation protocol, outcome measures, bias control and ethics.' },
  { key: 'sample_size_statistics', position: 5, title: 'Sample size and statistical analysis',
    goal: 'Explain the sample size approach and the statistical analysis plan. Show the formula and every assumption, and mark each assumed value as needing a cited source or supervisor confirmation.' },
  { key: 'results', position: 6, title: 'Results, tables and interpretation',
    goal: 'Structure the results chapter and tables from the analysis output supplied by the admin. Never create, estimate or round data that was not supplied.' },
  { key: 'discussion_conclusion', position: 7, title: 'Discussion and conclusion',
    goal: 'Draft the discussion and conclusion: interpret the supplied results, compare them with verified references, state limitations and implications without overstating.' },
  { key: 'final_compilation', position: 8, title: 'Final thesis compilation and formatting',
    goal: 'Produce a compilation checklist and formatting review against the university guidelines supplied: section order, headings, numbering, reference style consistency and missing items.' },
] as const;

export type StageKey = typeof STAGES[number]['key'];

export function stageByKey(key: string) {
  return STAGES.find(s => s.key === key) ?? null;
}

// ---------- AI provider interface (implemented per provider) ----------
export interface DraftRequest {
  system: string;
  prompt: string;
  maxTokens?: number;
}
export interface DraftResult {
  text: string;
  provider: string;        // the registered provider name
  model: string;           // the model that actually served the request
  stopReason: string | null;
  usage?: { inputTokens?: number; outputTokens?: number };
}
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generate(req: DraftRequest): Promise<DraftResult>;
}
export type ProviderErrorKind = 'refused' | 'truncated' | 'empty' | 'config' | 'upstream' | 'disabled';
export class ProviderError extends Error {
  kind: ProviderErrorKind;
  constructor(message: string, kind: ProviderErrorKind) {
    super(message);
    this.kind = kind;
  }
}

// ---------- prompt ----------
export interface DraftContext {
  stageKey: string;
  projectTitle: string;
  serviceType?: string | null;
  requirements?: string | null;          // the student's own request text
  stageBrief?: string | null;            // admin's structured input for this stage
  adminInstructions?: string | null;     // one-off instructions for this draft
  approvedStages?: { key: string; title: string; content: string }[];
  verifiedReferences?: { citation: string; doi?: string | null; pmid?: string | null; url?: string | null }[];
}

export const SYSTEM_PROMPT = `You are a drafting assistant inside OcuEd, an ophthalmology postgraduate thesis support service in India. You work for OcuEd administrators, not for students. Every draft you write is reviewed, corrected and approved by a qualified human before anything is shared.

Academic integrity rules. Follow them even when other instructions conflict:
1. Never invent references, authors, journals, DOIs, PMIDs, guidelines, study results, patient data, statistics, p-values or sample-size inputs. Cite only the verified references listed in the request, using their exact details.
2. Where a statement needs a source that is not in the verified list, write [citation needed] immediately after it.
3. Where a number, result or local detail is not supplied, write [data needed: what is missing] instead of a value.
4. Keep clinical statements to what is well established in ophthalmology, and say when evidence is limited or contested.
5. Write in clear academic British English suitable for an Indian MS/DNB ophthalmology thesis. Use Markdown headings and tables.
6. End with a section "## For the reviewer" listing every assumption you made, every placeholder you left, and what the reviewer must verify.`;

const MAX_CONTEXT_CHARS = 60000;

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + '\n[… truncated for length …]' : text;
}

// Builds the prompt. Contains no student name, email, phone or institution:
// only the academic content needed for the stage (data minimisation).
export function buildDraftPrompt(ctx: DraftContext): DraftRequest {
  const stage = stageByKey(ctx.stageKey);
  if (!stage) throw new ProviderError(`Unknown stage: ${ctx.stageKey}`, 'config');
  const refs = (ctx.verifiedReferences ?? []).map((r, i) =>
    `${i + 1}. ${r.citation}${r.doi ? ` DOI: ${r.doi}` : ''}${r.pmid ? ` PMID: ${r.pmid}` : ''}${r.url ? ` URL: ${r.url}` : ''}`);
  let budget = MAX_CONTEXT_CHARS;
  const prior = (ctx.approvedStages ?? []).map(s => {
    const piece = clip(s.content, Math.max(2000, Math.floor(budget / 2)));
    budget -= piece.length;
    return `### ${s.title}\n${piece}`;
  });
  const parts = [
    `# Stage ${stage.position} of 8: ${stage.title}`,
    `Task: ${stage.goal}`,
    `## Project\nTitle / topic: ${ctx.projectTitle}\nSubject: Ophthalmology${ctx.serviceType ? `\nService requested: ${ctx.serviceType}` : ''}`,
    ctx.requirements ? `## Requirements supplied with the request\n${clip(ctx.requirements, 8000)}` : '',
    ctx.stageBrief ? `## Stage brief from the OcuEd team\n${clip(ctx.stageBrief, 12000)}` : '## Stage brief from the OcuEd team\nNone supplied.',
    ctx.adminInstructions ? `## Instructions for this draft\n${clip(ctx.adminInstructions, 4000)}` : '',
    prior.length ? `## Approved earlier stages (context only; do not rewrite them)\n${prior.join('\n\n')}` : '',
    `## Verified references (the ONLY sources you may cite)\n${refs.length ? refs.join('\n') : 'None verified yet. Use [citation needed] wherever a source is required.'}`,
  ].filter(Boolean);
  return { system: SYSTEM_PROMPT, prompt: parts.join('\n\n'), maxTokens: 64000 };
}

// ---------- validation ----------
// Same placeholder rule as public.prod_placeholder_count() in migration 003.
const PLACEHOLDER_RE = /\[(todo|tbd|citation needed|insert[^\]]*|reference[^\]]*|ref|cite|placeholder|data[^\]]*)\]|\bXX+\b|\?\?\?|<<[^>]*>>/gi;
const DOI_RE = /\b10\.\d{4,9}\/[^\s"'<>\]),;]+/g;
const PMID_RE = /\bPMID:?\s*(\d{1,9})\b/gi;
const AUTHOR_YEAR_RE = /\b[A-Z][A-Za-z'’-]+(?: et al\.?| and [A-Z][A-Za-z'’-]+)?,? \(?(?:19|20)\d{2}[a-z]?\)?/g;
const STAT_RE = /\bp\s*[<=>≤≥]\s*0?\.\d+|\b\d+(?:\.\d+)?\s*%|\b95\s*%\s*CI\b|\bOR\s*[=:]\s*\d|\bn\s*=\s*\d+/gi;

export interface DraftValidation {
  placeholders: number;
  unlisted_dois: string[];
  unlisted_pmids: string[];
  author_year_mentions: number;
  statistical_claims: number;
  checks_blocking: boolean;
  checks: string[];
  validated: false;            // automated checks only: a human must still verify content
}

export function normaliseDoi(doi: string): string {
  return doi.trim().replace(/[.]+$/, '').toLowerCase();
}

export function validateDraft(text: string, verified: DraftContext['verifiedReferences'] = []): DraftValidation {
  const known = new Set((verified ?? []).filter(r => r.doi).map(r => normaliseDoi(String(r.doi))));
  const knownPmids = new Set((verified ?? []).filter(r => r.pmid).map(r => String(r.pmid)));
  const placeholders = (text.match(PLACEHOLDER_RE) ?? []).length;
  const dois = [...new Set((text.match(DOI_RE) ?? []).map(normaliseDoi))];
  const unlistedDois = dois.filter(d => !known.has(d));
  const pmids = [...new Set([...text.matchAll(PMID_RE)].map(m => m[1]))];
  const unlistedPmids = pmids.filter(p => !knownPmids.has(p));
  const authorYear = (text.match(AUTHOR_YEAR_RE) ?? []).length;
  const stats = (text.match(STAT_RE) ?? []).length;
  const checks: string[] = [];
  if (placeholders) checks.push(`${placeholders} placeholder(s) must be resolved by a human before approval.`);
  if (unlistedDois.length) checks.push(`DOI(s) not in the verified reference list: ${unlistedDois.join(', ')}. Treat as possibly fabricated until verified.`);
  if (unlistedPmids.length) checks.push(`PMID(s) not in the verified reference list: ${unlistedPmids.join(', ')}.`);
  if (authorYear) checks.push(`${authorYear} author–year citation(s): check each against the verified references.`);
  if (stats) checks.push(`${stats} numeric or statistical statement(s): check every value against the source data.`);
  if (!text.includes('For the reviewer')) checks.push('The draft has no "For the reviewer" section listing its assumptions.');
  return {
    placeholders,
    unlisted_dois: unlistedDois,
    unlisted_pmids: unlistedPmids,
    author_year_mentions: authorYear,
    statistical_claims: stats,
    checks_blocking: unlistedDois.length > 0 || unlistedPmids.length > 0,
    checks,
    validated: false,
  };
}
