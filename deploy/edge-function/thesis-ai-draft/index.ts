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

// supabase/functions/_shared/orie/net.ts
var NetError = class extends Error {
  code;
  status;
  retryAfterSeconds;
  url;
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "NetError";
    this.code = code;
    this.status = extra.status;
    this.retryAfterSeconds = extra.retryAfterSeconds;
    this.url = extra.url;
  }
};
function isIpLiteral(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h.includes(":")) return true;
  if (/^\d+$/.test(h)) return true;
  if (/^0x[0-9a-f]+$/i.test(h)) return true;
  if (/^[0-9.]+$/.test(h)) return true;
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){1,3}$/i.test(h)) return true;
  return false;
}
function v4ToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((n) => n > 255)) return null;
  return (p[0] << 24 >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
var V4_BLOCKS = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
];
function isPrivateAddress(ip) {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const n = v4ToInt(a);
  if (n !== null) {
    return V4_BLOCKS.some(([base, bits]) => {
      const b = v4ToInt(base);
      const mask = bits === 0 ? 0 : ~0 << 32 - bits >>> 0;
      return (n & mask) >>> 0 === (b & mask) >>> 0;
    });
  }
  if (!a.includes(":")) return true;
  if (a === "::" || a === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (/^::ffff:/.test(a)) return true;
  if (/^(fc|fd)/.test(a)) return true;
  if (/^fe[89ab]/.test(a)) return true;
  if (/^ff/.test(a)) return true;
  const groups = a.split(":");
  const first = Number.parseInt(groups[0] || "0", 16);
  const second = groups[1] ? Number.parseInt(groups[1], 16) : 0;
  if (!Number.isInteger(first) || !Number.isInteger(second) || (first & 57344) !== 8192) return true;
  if (first === 8193 && (second <= 511 || second === 3512)) return true;
  if (first === 8194) return true;
  if (first === 16383 && (second & 65520) === 0) return true;
  return false;
}
function checkUrl(raw, allowedHosts) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new NetError("invalid_url", "Invalid URL", { url: raw });
  }
  if (u.protocol !== "https:") throw new NetError("not_https", "Only https:// addresses are fetched", { url: raw });
  if (u.username || u.password) throw new NetError("credentials_in_url", "Addresses with user names or passwords are refused", { url: raw });
  if (u.port && u.port !== "443") throw new NetError("port_not_allowed", "Only the default https port is allowed", { url: raw });
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (isIpLiteral(host)) throw new NetError("ip_literal", "IP addresses are refused; use the official host name", { url: raw });
  const allow = allowedHosts.map((h) => h.toLowerCase());
  if (!allow.includes(host)) throw new NetError("host_not_allowed", `Host ${host} is not on this source's allowlist`, { url: raw });
  return u;
}

// supabase/functions/_shared/orie/ai.ts
var PROVIDER_IDS = ["gemini", "groq", "workers_ai", "openrouter"];
var PROVIDER_LABEL = {
  gemini: "Google Gemini (free tier)",
  groq: "Groq (free tier)",
  workers_ai: "Cloudflare Workers AI (free daily allocation)",
  openrouter: "OpenRouter (:free models only)"
};
var PROVIDER_HOST = {
  gemini: "generativelanguage.googleapis.com",
  groq: "api.groq.com",
  workers_ai: "api.cloudflare.com",
  openrouter: "openrouter.ai"
};
var DEFAULT_MODEL = {
  gemini: "gemini-flash-latest",
  groq: "openai/gpt-oss-120b",
  workers_ai: "@cf/meta/llama-3.1-8b-instruct",
  openrouter: ""
  // must be chosen: a model ID ending in ":free"
};
var MODEL_RE = /^[A-Za-z0-9._:/@-]{1,120}$/;
var AiError = class extends Error {
  kind;
  provider;
  retryAfterSeconds;
  constructor(kind, message, provider = null, retryAfterSeconds) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.provider = provider;
    this.retryAfterSeconds = retryAfterSeconds;
  }
};
function secret(env, ...names) {
  for (const n of names) {
    const v = (env.get(n) || "").trim();
    if (v) return v;
  }
  return "";
}
function providerConfig(env, id) {
  const model = (env.get(`ORIE_${id.toUpperCase()}_MODEL`) || DEFAULT_MODEL[id]).trim();
  const base = { id, label: PROVIDER_LABEL[id], model };
  let key = "", account, problem = null;
  if (id === "gemini") key = secret(env, "ORIE_GEMINI_API_KEY", "GEMINI_API_KEY");
  if (id === "groq") key = secret(env, "ORIE_GROQ_API_KEY", "GROQ_API_KEY");
  if (id === "openrouter") key = secret(env, "ORIE_OPENROUTER_API_KEY", "OPENROUTER_API_KEY");
  if (id === "workers_ai") {
    key = secret(env, "ORIE_CLOUDFLARE_AI_TOKEN", "CLOUDFLARE_AI_TOKEN");
    account = secret(env, "ORIE_CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID");
    if (key && !/^[0-9a-f]{32}$/i.test(account)) problem = "Set ORIE_CLOUDFLARE_ACCOUNT_ID (32 hexadecimal characters).";
  }
  if (!key) problem = "No API key has been added for this provider.";
  else if (!problem && !MODEL_RE.test(model)) problem = "The model name is not valid.";
  else if (!problem && id === "openrouter" && !model.endsWith(":free")) problem = 'Choose an OpenRouter model whose ID ends in ":free" (zero-cost rule). Paid models are refused.';
  else if (!problem && id === "workers_ai" && !/^@(cf|hf)\//.test(model)) problem = "Workers AI model names start with @cf/ or @hf/.";
  return { ...base, configured: !problem, problem, key, account };
}
function providerConfigs(env) {
  return PROVIDER_IDS.map((id) => {
    const { key: _k, account: _a, ...pub } = providerConfig(env, id);
    return pub;
  });
}
var MAX_RESPONSE = 15e5;
async function aiPost(id, url, headers, body, deps, timeoutMs = 55e3) {
  let u;
  try {
    u = checkUrl(url, [PROVIDER_HOST[id]]);
  } catch {
    throw new AiError("config", "Refused address for this provider.", id);
  }
  if (deps.resolve) {
    let addrs = [];
    try {
      addrs = await deps.resolve(u.hostname);
    } catch {
      throw new AiError("upstream", "The provider address could not be resolved.", id);
    }
    if (!addrs.length || addrs.some(isPrivateAddress)) throw new AiError("config", "The provider resolves to a private address; refused.", id);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await deps.fetch(u.toString(), {
      method: "POST",
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", "Accept": "application/json", ...headers },
      body: JSON.stringify(body)
    });
  } catch {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new AiError("timeout", `No answer within ${Math.round(timeoutMs / 1e3)} s.`, id);
    throw new AiError("upstream", "The request to the provider failed.", id);
  }
  try {
    const st = res.status;
    if (st >= 300 && st < 400) throw new AiError("upstream", "The provider tried to redirect; refused.", id);
    if (st === 429) {
      const ra = Number(res.headers.get("retry-after"));
      throw new AiError("quota", "Free-tier limit reached for now; ORIE moves on to the other AIs.", id, Number.isFinite(ra) && ra > 0 ? ra : void 0);
    }
    if (st === 402) throw new AiError("refused", "The provider asked for payment. Refused: ORIE uses free tiers only.", id);
    if (st === 401 || st === 403) throw new AiError("config", "The provider rejected the API key or this model is not available on the free tier.", id);
    if (st === 400 || st === 404 || st === 422) {
      let detail = "";
      try {
        const j = await res.json();
        detail = String(j?.error?.message || j?.errors?.[0]?.message || "").slice(0, 200);
      } catch {
      }
      if (/quota|rate|exhaust|limit/i.test(detail)) throw new AiError("quota", "Free-tier limit reached for now.", id);
      throw new AiError("upstream", `The provider refused the request${detail ? ": " + scrub(detail) : ""}.`, id);
    }
    if (st < 200 || st >= 300) throw new AiError("upstream", `The provider answered HTTP ${st}.`, id);
    const declared = Number(res.headers.get("content-length") || "0");
    if (declared > MAX_RESPONSE) throw new AiError("upstream", "The provider answer was too large.", id);
    const text = await res.text();
    if (text.length > MAX_RESPONSE) throw new AiError("upstream", "The provider answer was too large.", id);
    try {
      return JSON.parse(text);
    } catch {
      throw new AiError("upstream", "The provider answer was not JSON.", id);
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (ctrl.signal.aborted) throw new AiError("timeout", `No complete answer within ${Math.round(timeoutMs / 1e3)} s.`, id);
    throw new AiError("upstream", "The provider answer could not be read.", id);
  } finally {
    clearTimeout(timer);
  }
}
function scrub(s) {
  return s.replace(/[A-Za-z0-9_-]{20,}/g, "[hidden]");
}
var MAX_OUTPUT_TOKENS = 4096;
async function generate(env, id, req, deps) {
  const cfg = providerConfig(env, id);
  if (!cfg.configured) throw new AiError("config", cfg.problem || "Not configured.", id);
  const maxTokens = Math.max(64, Math.min(req.maxTokens ?? 2048, MAX_OUTPUT_TOKENS));
  const temperature = Math.max(0, Math.min(req.temperature ?? 0.4, 1));
  if (id === "gemini") {
    const url2 = `https://${PROVIDER_HOST.gemini}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const j2 = await aiPost(id, url2, { "x-goog-api-key": cfg.key }, {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts: [{ text: req.user }] }],
      generationConfig: { temperature, maxOutputTokens: maxTokens, ...req.json ? { responseMimeType: "application/json" } : {} }
    }, deps);
    if (j2?.promptFeedback?.blockReason) throw new AiError("refused", "Gemini declined this request.", id);
    const cand = Array.isArray(j2?.candidates) ? j2.candidates[0] : null;
    if (cand?.finishReason === "SAFETY" || cand?.finishReason === "PROHIBITED_CONTENT") throw new AiError("refused", "Gemini declined this request.", id);
    const text2 = (cand?.content?.parts || []).map((p) => typeof p?.text === "string" && !p.thought ? p.text : "").join("");
    if (!text2.trim()) throw new AiError("bad_output", "Gemini returned an empty answer.", id);
    const um = j2?.usageMetadata || {};
    return { provider: id, model: cfg.model, text: text2, truncated: cand?.finishReason === "MAX_TOKENS", usage: { input: um.promptTokenCount, output: um.candidatesTokenCount } };
  }
  if (id === "groq" || id === "openrouter") {
    const url2 = id === "groq" ? `https://${PROVIDER_HOST.groq}/openai/v1/chat/completions` : `https://${PROVIDER_HOST.openrouter}/api/v1/chat/completions`;
    const headers = { Authorization: `Bearer ${cfg.key}` };
    if (id === "openrouter") {
      headers["X-Title"] = "OcuEd ORIE";
    }
    const j2 = await aiPost(id, url2, headers, {
      model: cfg.model,
      messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
      temperature,
      max_tokens: maxTokens,
      ...req.json && id === "groq" ? { response_format: { type: "json_object" } } : {}
    }, deps);
    const ch = Array.isArray(j2?.choices) ? j2.choices[0] : null;
    const text2 = typeof ch?.message?.content === "string" ? ch.message.content : "";
    if (!text2.trim()) throw new AiError("bad_output", "The AI returned an empty answer.", id);
    return { provider: id, model: cfg.model, text: text2, truncated: ch?.finish_reason === "length", usage: { input: j2?.usage?.prompt_tokens, output: j2?.usage?.completion_tokens } };
  }
  const url = `https://${PROVIDER_HOST.workers_ai}/client/v4/accounts/${cfg.account}/ai/run/${cfg.model}`;
  const j = await aiPost(id, url, { Authorization: `Bearer ${cfg.key}` }, {
    messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
    max_tokens: maxTokens,
    temperature
  }, deps);
  if (j && j.success === false) {
    const msg = String(j?.errors?.[0]?.message || "");
    if (/neuron|limit|quota|daily/i.test(msg)) throw new AiError("quota", "The free daily Workers AI allocation is used up.", id);
    throw new AiError("upstream", "Workers AI refused the request.", id);
  }
  const r = j?.result?.response;
  const text = typeof r === "string" ? r : r && typeof r === "object" ? JSON.stringify(r) : "";
  if (!text.trim()) throw new AiError("bad_output", "Workers AI returned an empty answer.", id);
  return { provider: id, model: cfg.model, text, truncated: false, usage: j?.result?.usage ? { input: j.result.usage.prompt_tokens, output: j.result.usage.completion_tokens } : null };
}
var COUNCIL_RULES = [
  "You are one member of the ORIE AI Council for OcuEd, an ophthalmology education and research platform in India.",
  "Integrity rules (mandatory):",
  "1. Never invent references, DOIs, PMIDs, authors, study results, statistics, patient data or quotations.",
  '2. Cite only the numbered sources supplied (for example [S2]). If no supplied source supports a specific claim, keep the statement textbook-level and put "[citation needed]" after it.',
  "3. Never state a number (percentage, p value, sample size, sensitivity, prevalence) unless it appears in a supplied source or the supplied source text; cite it.",
  "4. Do not include any patient-identifying details.",
  "5. You draft; a qualified ophthalmologist reviews. Flag uncertainty instead of guessing.",
  "6. Reply with ONE JSON object only, exactly matching the requested shape. No markdown, no commentary."
].join("\n");

// supabase/functions/_shared/providers/orie.ts
function orieProvider(env, net = { fetch: (i, o) => fetch(i, o) }) {
  const order = ["gemini", "groq", "openrouter", "workers_ai"];
  const ready = () => order.filter((id) => providerConfigs(env).find((c) => c.id === id)?.configured);
  return {
    name: "orie",
    get model() {
      return ready().join("+") || "none";
    },
    async generate(req) {
      const ids = ready();
      if (!ids.length) throw new ProviderError("No free ORIE AI is set up (add a free key; see docs/orie/AI_COUNCIL.md).", "config");
      const errors = [];
      for (const id of ids.slice(0, 3)) {
        try {
          const r = await generate(env, id, { system: req.system, user: req.prompt, maxTokens: Math.min(req.maxTokens ?? 4096, 4096), temperature: 0.4 }, net);
          return { text: r.text, provider: "orie:" + id, model: r.model, stopReason: r.truncated ? "max_tokens" : "end", usage: { inputTokens: r.usage?.input, outputTokens: r.usage?.output } };
        } catch (e) {
          errors.push(`${id}: ${e instanceof AiError ? e.message : "failed"}`);
        }
      }
      throw new ProviderError("No free AI could draft this stage: " + errors.join(" \xB7 "), "upstream");
    }
  };
}

// supabase/functions/_shared/providers/index.ts
var REGISTRY = { orie: (env) => orieProvider(env) };
var AI_DISABLED_VALUES = ["", "disabled", "none", "off"];
function configuredProvider(env) {
  const name = (env.get("OCUED_AI_PROVIDER") || "").trim().toLowerCase();
  return AI_DISABLED_VALUES.includes(name) ? null : name;
}
function getProvider(env) {
  const name = configuredProvider(env);
  if (!name) throw new ProviderError("AI drafting is disabled for this function (OCUED_AI_PROVIDER is not set).", "disabled");
  const factory = REGISTRY[name];
  if (!factory) {
    const available = Object.keys(REGISTRY);
    throw new ProviderError(`Unknown AI provider "${name}". ${available.length ? `Available: ${available.join(", ")}.` : "No AI provider is installed."}`, "config");
  }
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
var AI_DISABLED = ["", "disabled", "none", "off"];
function aiEnabled(env) {
  return !AI_DISABLED.includes((env.get("OCUED_AI_PROVIDER") || "").trim().toLowerCase());
}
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
  if (!aiEnabled(deps.env)) {
    return json(503, {
      error: "AI drafting is disabled (the default). Write this version manually; OcuEd and ORIE work fully without AI. An administrator can enable an AI provider for this function explicitly (see docs/AI_ENGINE.md).",
      kind: "disabled"
    });
  }
  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Send a JSON body." });
  }
  const stageId = String(body.stage_id ?? "");
  if (!UUID_RE.test(stageId)) return json(400, { error: "stage_id must be a UUID." });
  if (body.ai_opt_in !== true) {
    return json(400, { error: "Confirm that this request may be sent to the external AI provider (ai_opt_in: true). Nothing was sent.", kind: "opt_in" });
  }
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
  const refs = await db.rpc("orie_eligible_project_references", { p_project_id: project.data.id });
  if (refs.error || !Array.isArray(refs.data)) {
    log("orie eligibility", refs.error);
    return json(503, { error: "ORIE reference verification is unavailable, so no draft was generated. Thesis AI uses only references verified through ORIE-RVP-001.", kind: "orie" });
  }
  const verifiedReferences = refs.data.filter((r) => r && typeof r.citation === "string" && r.citation.trim() && typeof r.orie_reference_id === "string").map((r) => ({ citation: r.citation, doi: r.doi ?? null, pmid: r.pmid ?? null, url: r.url ?? null }));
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
      const status = error.kind === "config" || error.kind === "disabled" ? 503 : error.kind === "upstream" ? 502 : 422;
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
