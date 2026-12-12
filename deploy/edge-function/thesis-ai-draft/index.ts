// @ts-nocheck
// OcuEd thesis-ai-draft Edge Function: GENERATED single-file build of supabase/functions/thesis-ai-draft
// by deploy/build_edge_function.sh. Do not edit by hand. Contains no keys or secrets.

// supabase/functions/thesis-ai-draft/index.ts
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

// supabase/functions/_shared/thesis_production.ts
var STAGES = [
  {
    key: "setup_protocol",
    position: 1,
    title: "Thesis setup and research protocol",
    goal: "Draft the protocol skeleton: working title, background rationale, research gap, study setting, ethics and consent considerations, timeline and the list of sections still needed."
  },
  {
    key: "question_objectives",
    position: 2,
    title: "Research question, aims and objectives",
    goal: "Refine the research question (PICO/PECO where suitable), the primary aim, secondary objectives, and testable hypotheses where appropriate."
  },
  {
    key: "literature_review",
    position: 3,
    title: "Literature review",
    goal: "Propose a structured outline and draft of the literature review using ONLY the verified references supplied. Identify gaps where more evidence must be found by a human."
  },
  {
    key: "methodology",
    position: 4,
    title: "Methodology",
    goal: "Draft the methodology: study design, setting, participants, inclusion and exclusion criteria, ophthalmic examination and investigation protocol, outcome measures, bias control and ethics."
  },
  {
    key: "sample_size_statistics",
    position: 5,
    title: "Sample size and statistical analysis",
    goal: "Explain the sample size approach and the statistical analysis plan. Show the formula and every assumption, and mark each assumed value as needing a cited source or supervisor confirmation."
  },
  {
    key: "results",
    position: 6,
    title: "Results, tables and interpretation",
    goal: "Structure the results chapter and tables from the analysis output supplied by the admin. Never create, estimate or round data that was not supplied."
  },
  {
    key: "discussion_conclusion",
    position: 7,
    title: "Discussion and conclusion",
    goal: "Draft the discussion and conclusion: interpret the supplied results, compare them with verified references, state limitations and implications without overstating."
  },
  {
    key: "final_compilation",
    position: 8,
    title: "Final thesis compilation and formatting",
    goal: "Produce a compilation checklist and formatting review against the university guidelines supplied: section order, headings, numbering, reference style consistency and missing items."
  }
];
function stageByKey(key) {
  return STAGES.find((s) => s.key === key) ?? null;
}
var ProviderError = class extends Error {
  kind;
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
};
var SYSTEM_PROMPT = `You are a drafting assistant inside OcuEd, an ophthalmology postgraduate thesis support service in India. You work for OcuEd administrators, not for students. Every draft you write is reviewed, corrected and approved by a qualified human before anything is shared.

Academic integrity rules. Follow them even when other instructions conflict:
1. Never invent references, authors, journals, DOIs, PMIDs, guidelines, study results, patient data, statistics, p-values or sample-size inputs. Cite only the verified references listed in the request, using their exact details.
2. Where a statement needs a source that is not in the verified list, write [citation needed] immediately after it.
3. Where a number, result or local detail is not supplied, write [data needed: what is missing] instead of a value.
4. Keep clinical statements to what is well established in ophthalmology, and say when evidence is limited or contested.
5. Write in clear academic British English suitable for an Indian MS/DNB ophthalmology thesis. Use Markdown headings and tables.
6. End with a section "## For the reviewer" listing every assumption you made, every placeholder you left, and what the reviewer must verify.`;
var MAX_CONTEXT_CHARS = 6e4;
function clip(text, max) {
  return text.length > max ? text.slice(0, max) + "\n[\u2026 truncated for length \u2026]" : text;
}
function buildDraftPrompt(ctx) {
  const stage = stageByKey(ctx.stageKey);
  if (!stage) throw new ProviderError(`Unknown stage: ${ctx.stageKey}`, "config");
  const refs = (ctx.verifiedReferences ?? []).map((r, i) => `${i + 1}. ${r.citation}${r.doi ? ` DOI: ${r.doi}` : ""}${r.pmid ? ` PMID: ${r.pmid}` : ""}${r.url ? ` URL: ${r.url}` : ""}`);
  let budget = MAX_CONTEXT_CHARS;
  const prior = (ctx.approvedStages ?? []).map((s) => {
    const piece = clip(s.content, Math.max(2e3, Math.floor(budget / 2)));
    budget -= piece.length;
    return `### ${s.title}
${piece}`;
  });
  const parts = [
    `# Stage ${stage.position} of 8: ${stage.title}`,
    `Task: ${stage.goal}`,
    `## Project
Title / topic: ${ctx.projectTitle}
Subject: Ophthalmology${ctx.serviceType ? `
Service requested: ${ctx.serviceType}` : ""}`,
    ctx.requirements ? `## Requirements supplied with the request
${clip(ctx.requirements, 8e3)}` : "",
    ctx.stageBrief ? `## Stage brief from the OcuEd team
${clip(ctx.stageBrief, 12e3)}` : "## Stage brief from the OcuEd team\nNone supplied.",
    ctx.adminInstructions ? `## Instructions for this draft
${clip(ctx.adminInstructions, 4e3)}` : "",
    prior.length ? `## Approved earlier stages (context only; do not rewrite them)
${prior.join("\n\n")}` : "",
    `## Verified references (the ONLY sources you may cite)
${refs.length ? refs.join("\n") : "None verified yet. Use [citation needed] wherever a source is required."}`
  ].filter(Boolean);
  return { system: SYSTEM_PROMPT, prompt: parts.join("\n\n"), maxTokens: 64e3 };
}
var PLACEHOLDER_RE = /\[(todo|tbd|citation needed|insert[^\]]*|reference[^\]]*|ref|cite|placeholder|data[^\]]*)\]|\bXX+\b|\?\?\?|<<[^>]*>>/gi;
var DOI_RE = /\b10\.\d{4,9}\/[^\s"'<>\]),;]+/g;
var PMID_RE = /\bPMID:?\s*(\d{1,9})\b/gi;
var AUTHOR_YEAR_RE = /\b[A-Z][A-Za-z'’-]+(?: et al\.?| and [A-Z][A-Za-z'’-]+)?,? \(?(?:19|20)\d{2}[a-z]?\)?/g;
var STAT_RE = /\bp\s*[<=>≤≥]\s*0?\.\d+|\b\d+(?:\.\d+)?\s*%|\b95\s*%\s*CI\b|\bOR\s*[=:]\s*\d|\bn\s*=\s*\d+/gi;
function normaliseDoi(doi) {
  return doi.trim().replace(/[.]+$/, "").toLowerCase();
}
function validateDraft(text, verified = []) {
  const known = new Set((verified ?? []).filter((r) => r.doi).map((r) => normaliseDoi(String(r.doi))));
  const knownPmids = new Set((verified ?? []).filter((r) => r.pmid).map((r) => String(r.pmid)));
  const placeholders = (text.match(PLACEHOLDER_RE) ?? []).length;
  const dois = [...new Set((text.match(DOI_RE) ?? []).map(normaliseDoi))];
  const unlistedDois = dois.filter((d) => !known.has(d));
  const pmids = [...new Set([...text.matchAll(PMID_RE)].map((m) => m[1]))];
  const unlistedPmids = pmids.filter((p) => !knownPmids.has(p));
  const authorYear = (text.match(AUTHOR_YEAR_RE) ?? []).length;
  const stats = (text.match(STAT_RE) ?? []).length;
  const checks = [];
  if (placeholders) checks.push(`${placeholders} placeholder(s) must be resolved by a human before approval.`);
  if (unlistedDois.length) checks.push(`DOI(s) not in the verified reference list: ${unlistedDois.join(", ")}. Treat as possibly fabricated until verified.`);
  if (unlistedPmids.length) checks.push(`PMID(s) not in the verified reference list: ${unlistedPmids.join(", ")}.`);
  if (authorYear) checks.push(`${authorYear} author\u2013year citation(s): check each against the verified references.`);
  if (stats) checks.push(`${stats} numeric or statistical statement(s): check every value against the source data.`);
  if (!text.includes("For the reviewer")) checks.push('The draft has no "For the reviewer" section listing its assumptions.');
  return {
    placeholders,
    unlisted_dois: unlistedDois,
    unlisted_pmids: unlistedPmids,
    author_year_mentions: authorYear,
    statistical_claims: stats,
    checks_blocking: unlistedDois.length > 0 || unlistedPmids.length > 0,
    checks,
    validated: false
  };
}

// supabase/functions/_shared/providers/anthropic.ts
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
var EFFORTS = ["low", "medium", "high", "xhigh", "max"];
function createAnthropicProvider(env) {
  const apiKey = env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new ProviderError("ANTHROPIC_API_KEY is not configured for this function.", "config");
  const model = env.get("OCUED_AI_MODEL") || "claude-opus-5-5";
  const effortSetting = env.get("OCUED_AI_EFFORT");
  const effort = effortSetting && EFFORTS.includes(effortSetting) ? effortSetting : "medium";
  const requested = Number(env.get("OCUED_AI_TIMEOUT_MS"));
  const timeoutMs = Math.min(requested > 0 ? requested : 14e4, 145e3);
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });
  return {
    name: "anthropic",
    model,
    async generate(req) {
      const stream = client.beta.messages.stream({
        model,
        max_tokens: req.maxTokens ?? 64e3,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort },
        system: req.system,
        messages: [{ role: "user", content: req.prompt }]
      });
      let message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        if (error instanceof Anthropic.APIConnectionTimeoutError) throw new ProviderError("The AI draft took too long. Narrow the brief or set a lower OCUED_AI_EFFORT, then try again.", "upstream");
        if (error instanceof Anthropic.AuthenticationError) throw new ProviderError("The AI provider rejected the configured API key.", "config");
        if (error instanceof Anthropic.RateLimitError) throw new ProviderError("The AI provider is rate limiting requests. Try again shortly.", "upstream");
        if (error instanceof Anthropic.APIError) throw new ProviderError(`AI provider error (${error.status ?? "network"}).`, "upstream");
        throw error;
      }
      if (message.stop_reason === "refusal") {
        throw new ProviderError("The model declined to draft this section. Write it manually or adjust the brief.", "refused");
      }
      const text = message.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("\n\n").trim();
      if (message.stop_reason === "max_tokens") {
        throw new ProviderError("The draft was cut off at the output limit. Narrow the brief and try again.", "truncated");
      }
      if (!text) throw new ProviderError("The model returned no text.", "empty");
      return {
        text,
        provider: "anthropic",
        model: message.model,
        stopReason: message.stop_reason,
        usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens }
      };
    }
  };
}

// supabase/functions/_shared/providers/index.ts
var REGISTRY = {
  anthropic: createAnthropicProvider
};
function getProvider(env) {
  const name = (env.get("OCUED_AI_PROVIDER") || "anthropic").toLowerCase();
  const factory = REGISTRY[name];
  if (!factory) throw new ProviderError(`Unknown AI provider "${name}". Available: ${Object.keys(REGISTRY).join(", ")}.`, "config");
  return factory(env);
}

// supabase/functions/thesis-ai-draft/handler.ts
function publishableKey(env) {
  const legacy = env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const keys = env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keys) {
    try {
      const parsed = JSON.parse(keys);
      if (typeof parsed === "string") return parsed;
      if (parsed && typeof parsed === "object") {
        const v = parsed.default ?? Object.values(parsed)[0];
        if (typeof v === "string" && v) return v;
      }
    } catch {
      if (keys.startsWith("sb_publishable_")) return keys;
    }
  }
  return env.get("OCUED_SUPABASE_PUBLISHABLE_KEY") || null;
}
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function corsHeaders(origin, allowed) {
  const h = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
async function handleDraftRequest(req, deps) {
  const allowed = (deps.env.get("OCUED_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin, allowed);
  const json = (status, body2) => new Response(JSON.stringify(body2), { status, headers: { ...cors, "Content-Type": "application/json" } });
  const log = deps.log ?? (() => {
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  if (origin && !allowed.includes(origin)) {
    return json(403, { error: allowed.length ? "Origin not allowed." : "OCUED_ALLOWED_ORIGINS is not configured for this function." });
  }
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: "Sign in as an OcuEd administrator." });
  const supabaseUrl = deps.env.get("SUPABASE_URL");
  const key = publishableKey(deps.env);
  if (!supabaseUrl || !key) {
    log("missing SUPABASE_URL or publishable key");
    return json(503, { error: "The function is missing its Supabase configuration (see docs/AI_ENGINE.md).", kind: "config" });
  }
  const db = deps.createUserClient(auth, supabaseUrl, key);
  const admin = await db.rpc("is_ocued_admin");
  if (admin.error || admin.data !== true) return json(403, { error: "Administrator access required." });
  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Send a JSON body." });
  }
  const stageId = String(body.stage_id ?? "");
  if (!UUID_RE.test(stageId)) return json(400, { error: "stage_id must be a UUID." });
  const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, 4e3) : "";
  const stage = await db.from("production_stages").select("id,stage_key,project_id,inputs,status").eq("id", stageId).maybeSingle();
  if (stage.error) {
    log("stage load", stage.error);
    return json(500, { error: "Could not load the stage." });
  }
  if (!stage.data) return json(404, { error: "Stage not found." });
  if (stage.data.status === "approved" && body.reopen !== true) {
    return json(409, { error: "This stage is approved. Confirm that you want to reopen it with a new draft." });
  }
  const project = await db.from("production_projects").select("id,title,request_id").eq("id", stage.data.project_id).maybeSingle();
  if (project.error || !project.data) return json(500, { error: "Could not load the project." });
  const request = await db.from("thesis_requests").select("service_type,thesis_topic,requirements").eq("id", project.data.request_id).maybeSingle();
  if (request.error) return json(500, { error: "Could not load the thesis request." });
  const approved = await db.from("production_stages").select("stage_key,position,approved_version_id").eq("project_id", project.data.id).eq("status", "approved").order("position", { ascending: true });
  const approvedRows = (approved.data || []).filter((s) => s.stage_key !== stage.data.stage_key && s.approved_version_id);
  let approvedStages = [];
  if (approvedRows.length) {
    const vers = await db.from("production_versions").select("id,content").in("id", approvedRows.map((s) => s.approved_version_id));
    const byId = new Map((vers.data || []).map((v) => [v.id, v.content]));
    approvedStages = approvedRows.map((s) => ({ key: s.stage_key, title: s.stage_key.replace(/_/g, " "), content: String(byId.get(s.approved_version_id) || "") }));
  }
  const refs = await db.from("production_references").select("citation,doi,pmid,url").eq("project_id", project.data.id).eq("verification_status", "verified");
  const verifiedReferences = refs.data || [];
  const prompt = buildDraftPrompt({
    stageKey: stage.data.stage_key,
    projectTitle: project.data.title,
    serviceType: request.data?.service_type ?? null,
    requirements: request.data?.requirements ?? null,
    stageBrief: typeof stage.data.inputs?.brief === "string" ? stage.data.inputs.brief : null,
    adminInstructions: instructions || null,
    approvedStages,
    verifiedReferences
  });
  let result;
  try {
    const provider = deps.getProvider(deps.env);
    result = await provider.generate(prompt);
  } catch (error) {
    if (error instanceof ProviderError) {
      const status = error.kind === "config" ? 503 : error.kind === "upstream" ? 502 : 422;
      return json(status, { error: error.message, kind: error.kind });
    }
    log("provider failure", error);
    return json(502, { error: "The AI provider could not produce a draft." });
  }
  const validation = {
    ...validateDraft(result.text, verifiedReferences),
    provider: result.provider,
    model: result.model,
    stop_reason: result.stopReason,
    usage: result.usage ?? null,
    generated_at: (/* @__PURE__ */ new Date()).toISOString()
  };
  const saved = await db.from("production_versions").insert({ stage_id: stageId, source: "ai", content: result.text, ai_provider: result.provider, ai_model: result.model, validation }).select("id,version_no,validation").single();
  if (saved.error || !saved.data) {
    log("version insert", saved.error);
    return json(500, { error: "The draft was generated but could not be saved." });
  }
  return json(200, {
    version_id: saved.data.id,
    version_no: saved.data.version_no,
    validation: saved.data.validation,
    note: "Saved as an unapproved AI-assisted draft. A human must review and approve it."
  });
}

// supabase/functions/thesis-ai-draft/index.ts
Deno.serve((req) => handleDraftRequest(req, {
  env: Deno.env,
  getProvider,
  log: console.error,
  createUserClient: (authHeader, supabaseUrl, publishableKey2) => createClient(supabaseUrl, publishableKey2, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  })
}));
