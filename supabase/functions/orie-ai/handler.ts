// orie-ai Edge Function: the ORIE AI Council (admin only, free tiers only, OFF by default).
//   POST { action: 'status' }                                   -> which free AIs are set up (never key values), today's use
//   POST { action: 'run', ai_opt_in: true, task, stage, provider, input }
//        task 'presentation': stage 'draft' | 'synthesize' | 'review'
//        task 'ideas':        stage 'draft' | 'synthesize'
//   POST { action: 'speak', ai_opt_in: true, text }              -> free Workers AI narration (optional)
//   POST { action: 'run', ai_opt_in: true, task: 'assist', stage: <kind>, provider: 'auto', input }
//        AI help on the admin pages (thesis selection, chapters, polish, statistics, references, similarity,
//        final review): private material, so Cloudflare Workers AI only (owner decision 2026-12-18).
// Two free AIs only: Gemini for public material, Cloudflare Workers AI for anything private (ai.ts ACTIVE_PROVIDERS).
// The page runs the council one step at a time (drafts from several AIs in parallel, then a merge, then a
// review by a different AI), so each call stays short and the administrator sees progress.
// Order of operations (tested): origin -> login -> is_ocued_admin() -> AI enabled -> opt-in -> input ->
// daily ceiling (database) -> provider. Nothing is sent to any AI before all of these pass.
// Every call is recorded in orie_ai_usage (no prompt or answer text is stored there).
import { adminGate, readJson, type EdgeDeps } from '../_shared/orie/edge.ts';
import {
  AiError, aiEnabled, cleanIdeasInput, cleanPresentationInput, generate, ideasDraftPrompt, ideasSynthesisPrompt,
  isPrivatePresentation, normalizeDeck, NOT_USED_PROBLEM, normalizeIdeas, normalizeReview, parseJsonLoose, PRIVATE_PROVIDERS, PROVIDER_IDS, providerConfigs, presentationDraftPrompt,
  presentationReviewPrompt, presentationSynthesisPrompt, redactPersonal, speak, type GenerateRequest, type ProviderId,
} from '../_shared/orie/ai.ts';
import { ASSIST_MAX_CHARS, assistOrder, assistPrompt, cleanAssistInput, normalizeAssist, ASSIST_LABEL, brainScope, brainQuery, cleanBrain, withBrain, cleanThesisContext } from '../_shared/orie/assist.ts';

const STAGES: Record<string, string[]> = { presentation: ['draft', 'synthesize', 'review'], ideas: ['draft', 'synthesize'] };

export function dailyLimit(env: EdgeDeps['env']): number {
  const n = Math.round(Number(env.get('ORIE_AI_DAILY_LIMIT') || '40'));
  return Number.isFinite(n) ? Math.max(1, Math.min(n, 500)) : 40;
}

export async function handleOrieAi(req: Request, deps: EdgeDeps): Promise<Response> {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const { json, db } = gate;
  const log = deps.log ?? (() => {});
  const body = await readJson(req, 300_000);
  if (!body) return json(400, { error: 'Send a JSON body (at most 300 kB).' });

  const usageToday = async (): Promise<Record<string, number> | null> => {
    const r = await db.rpc('orie_ai_usage_today');
    return r.error || !r.data || typeof r.data !== 'object' ? null : r.data as Record<string, number>;
  };
  const record = async (provider: string, model: string, task: string, stage: string, status: string, inChars: number, outChars: number, errorKind: string | null) => {
    const r = await db.rpc('orie_ai_record_usage', { p_provider: provider, p_model: model.slice(0, 120), p_task: task, p_stage: stage, p_status: status,
      p_input_chars: inChars, p_output_chars: outChars, p_error_kind: errorKind });
    if (r.error) log('usage record', r.error.message);
  };

  if (body.action === 'status') {
    const used = await usageToday();
    return json(200, {
      enabled: aiEnabled(deps.env), daily_limit: dailyLimit(deps.env), used_today: used ?? {}, usage_tracking: used !== null,
      providers: providerConfigs(deps.env), private_providers: PRIVATE_PROVIDERS,
      rules: 'Two free AIs only. Thesis help uses Gemini first and Cloudflare Workers AI as backup (owner decision 2026-12-22); e-mails, phone numbers, ID numbers, hospital IDs and patient names are removed before anything is sent, and master-chart rows are never sent. Private presentations still go only to Cloudflare Workers AI. AI drafts; people verify, approve and publish. Numbers come from code or sources, never from AI.',
    });
  }

  if (body.action !== 'run' && body.action !== 'speak') return json(400, { error: 'Unknown action.' });
  if (!aiEnabled(deps.env)) {
    return json(503, { kind: 'disabled', error: 'External AI requests are blocked by OcuEd data policy. No provider can be enabled through an environment variable; no content was sent.' });
  }
  if (body.ai_opt_in !== true) {
    return json(400, { kind: 'opt_in', error: 'Confirm that this request may be sent to external free-tier AI services (ai_opt_in: true). Nothing was sent.' });
  }
  const used = await usageToday();
  if (used === null) return json(503, { kind: 'config', error: 'AI usage tracking (migration 046) is not installed, so no AI call is made. Apply migration 046 first.' });
  const limit = dailyLimit(deps.env);
  const net = { fetch: deps.fetch, resolve: deps.resolve };

  if (body.action === 'speak') {
    const text = redactPersonal(typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 1500) : '');
    if (text.length < 2) return json(400, { error: 'Nothing to read aloud.' });
    if ((used.workers_ai || 0) >= limit) return json(429, { kind: 'limit', error: `Today's ORIE ceiling for Workers AI (${limit} calls) is reached. Try again tomorrow.` });
    try {
      const a = await speak(deps.env, text, net);
      await record('workers_ai', a.model, 'narration', 'speak', 'ok', text.length, a.audioBase64.length, null);
      return json(200, { model: a.model, mime: a.mime, audio_base64: a.audioBase64 });
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('upstream', 'Narration failed.', 'workers_ai');
      await record('workers_ai', '', 'narration', 'speak', 'error', text.length, 0, err.kind);
      return json(err.kind === 'quota' ? 429 : err.kind === 'config' ? 503 : 424, { kind: err.kind, error: err.message });
    }
  }

  const task = String(body.task || ''), stage = String(body.stage || '');
  if (task === 'assist') {
    const p = cleanAssistInput(stage, body.input && typeof body.input === 'object' ? body.input : {});
    if (typeof p === 'string') return json(400, { error: p });
    let prompt = assistPrompt(p);
    // Thesis Brain (migration 049): the team's instructions and best-matching notes. Skipped if not installed or opted out.
    let brainUsed: { instructions: number; notes: string[] } = { instructions: 0, notes: [] };
    if (body.use_brain !== false) {
      const br = await db.rpc('thesis_brain_context', { p_scope: brainScope(p.kind), p_query: brainQuery(p) });
      if (!br.error && br.data) {
        const ctx = cleanBrain(br.data);
        const room = Math.max(0, Math.min(9000, ASSIST_MAX_CHARS - prompt.system.length - prompt.user.length - 500));
        prompt = withBrain(prompt, ctx, room, cleanThesisContext(body.context));
        brainUsed = { instructions: ctx.instructions.length, notes: [...ctx.knowledge, ...ctx.verified].map(x => x.title) };
      } else if (br.error) log('thesis brain', br.error.message);
    }
    const inChars = prompt.system.length + prompt.user.length;
    const cfgs = providerConfigs(deps.env);
    const ready = cfgs.filter(c => c.configured && (used[c.id] || 0) < limit).map(c => c.id);
    if (inChars > ASSIST_MAX_CHARS) return json(400, { kind: 'too_long', error: 'This text is too long for the free AI in one go. Select one section (or one chapter) and try again.' });
    const order = assistOrder(ready, inChars);
    if (!order.length) {
      const anySet = cfgs.some(c => c.configured && (c.id === 'workers_ai' || c.id === 'gemini'));
      return json(anySet ? 429 : 503, { kind: anySet ? 'limit' : 'config', error: anySet ? "Today's free AI limits are used up. Try again tomorrow." : 'No AI is set up for thesis help yet. Add the GEMINI_API_KEY secret to this function in Supabase (Edge Functions → Secrets).' });
    }
    const tried: string[] = [];
    for (const provider of order.slice(0, 3)) {
      const label = cfgs.find(c => c.id === provider)!.label;
      try {
        const out = await generate(deps.env, provider, prompt, net);
        try {
          const n = normalizeAssist(p, parseJsonLoose(out.text));
          await record(provider, out.model, 'assist', p.kind, 'ok', inChars, out.text.length, null);
          return json(200, { provider, model: out.model, kind: p.kind, result: n.result, warnings: n.warnings, tried, brain: brainUsed,
            note: `AI suggestion (${ASSIST_LABEL[p.kind]}) by ${label}.${brainUsed.instructions || brainUsed.notes.length ? ` Thesis Brain used: ${brainUsed.instructions} instruction(s)${brainUsed.notes.length ? '; notes: ' + brainUsed.notes.join(', ') : ''}.` : ''} Check it before you save or use it.` });
        } catch (e) {
          await record(provider, out.model, 'assist', p.kind, 'error', inChars, out.text.length, 'bad_output');
          tried.push(`${label}: ${e instanceof AiError ? e.message : 'unusable answer'}`);
        }
      } catch (e) {
        const err = e instanceof AiError ? e : new AiError('upstream', 'The AI call failed.', provider);
        await record(provider, cfgs.find(c => c.id === provider)!.model, 'assist', p.kind, 'error', inChars, 0, err.kind);
        tried.push(`${label}: ${err.message}`);
      }
    }
    // 424, not 502/504: gateway errors can arrive in the browser without their message.
    return json(424, { kind: 'upstream', error: 'No AI could help this time. ' + tried.join(' · ') + ' Please try again in a minute.', tried });
  }
  if (!STAGES[task]) return json(400, { error: 'Unknown task.' });
  if (!STAGES[task].includes(stage)) return json(400, { error: 'Unknown stage for this task.' });
  const provider = String(body.provider || '') as ProviderId;
  if (!PROVIDER_IDS.includes(provider)) return json(400, { error: 'Unknown AI provider.' });
  const rawInput = (body.input && typeof body.input === 'object') ? body.input : {};
  const privateMaterial = task === 'presentation' && isPrivatePresentation(rawInput);
  const permittedProvider: ProviderId = privateMaterial ? 'workers_ai' : 'gemini';
  if (provider !== permittedProvider) {
    return json(400, {
      kind: 'data_route_blocked', provider, permitted_provider: permittedProvider,
      error: privateMaterial
        ? 'This presentation contains private material, so only Cloudflare Workers AI may receive it. Nothing was sent.'
        : 'This is public research material, so only Gemini may receive it. Nothing was sent.',
    });
  }
  const cfg = providerConfigs(deps.env).find(p => p.id === provider);
  if (!cfg) return json(503, { kind: 'config', provider, error: NOT_USED_PROBLEM });
  if (!cfg.configured) return json(503, { kind: 'config', provider, error: `${cfg.label}: ${cfg.problem}` });
  if ((used[provider] || 0) >= limit) return json(429, { kind: 'limit', provider, error: `Today's ORIE ceiling for ${cfg.label} (${limit} calls) is reached.` });

  const input = (body.input && typeof body.input === 'object') ? body.input as Record<string, unknown> : {};
  let prompt: GenerateRequest;
  let finish: (raw: any) => Record<string, unknown>;
  const member = Math.max(0, Math.min(Math.round(Number(input.member)) || 0, 3));
  if (task === 'presentation') {
    const p = cleanPresentationInput(input);
    if (typeof p === 'string') return json(400, { error: p });
    const ids = p.sources.map(s => s.id);
    if (stage === 'draft') {
      prompt = presentationDraftPrompt(p, member);
      finish = raw => { const n = normalizeDeck(raw, ids); return { deck: n.deck, warnings: n.warnings }; };
    } else if (stage === 'synthesize') {
      const drafts = Array.isArray(input.drafts) ? input.drafts.slice(0, 4).filter((d: any) => d && d.deck && typeof d.deck === 'object')
        .map((d: any) => ({ provider: String(d.provider || 'AI').slice(0, 40), deck: d.deck })) : [];
      if (!drafts.length) return json(400, { error: 'Send at least one draft to merge.' });
      prompt = presentationSynthesisPrompt(p, drafts);
      finish = raw => { const n = normalizeDeck(raw, ids); return { deck: n.deck, warnings: n.warnings }; };
    } else {
      if (!input.deck || typeof input.deck !== 'object' || !Array.isArray((input.deck as any).slides)) return json(400, { error: 'Send the deck to review.' });
      const count = Math.min((input.deck as any).slides.length, 30);
      prompt = presentationReviewPrompt(p, input.deck);
      finish = raw => ({ review: normalizeReview(raw, count) });
    }
  } else {
    const p = cleanIdeasInput(input);
    if (typeof p === 'string') return json(400, { error: p });
    const ids = p.sources.map(s => s.id);
    if (stage === 'draft') {
      prompt = ideasDraftPrompt(p, member);
    } else {
      const drafts = Array.isArray(input.drafts) ? input.drafts.slice(0, 4).filter((d: any) => d && Array.isArray(d.ideas))
        .map((d: any) => ({ provider: String(d.provider || 'AI').slice(0, 40), ideas: d.ideas })) : [];
      if (!drafts.length) return json(400, { error: 'Send at least one set of ideas to merge.' });
      prompt = ideasSynthesisPrompt(p, drafts);
    }
    finish = raw => ({ ideas: normalizeIdeas(raw, ids) });
  }

  const inChars = prompt.system.length + prompt.user.length;
  try {
    const out = await generate(deps.env, provider, prompt, net);
    let result: Record<string, unknown>;
    try { result = finish(parseJsonLoose(out.text)); } catch (e) {
      await record(provider, out.model, task, stage, 'error', inChars, out.text.length, 'bad_output');
      return json(422, { kind: 'bad_output', provider, error: `${cfg.label} answered, but not in the expected form${out.truncated ? ' (the answer was cut off)' : ''}. ORIE uses the other AIs.` });
    }
    await record(provider, out.model, task, stage, 'ok', inChars, out.text.length, null);
    return json(200, { provider, model: out.model, task, stage, truncated: out.truncated, usage: out.usage, ...result,
      note: 'AI-assisted draft. An administrator must check facts and references before use.' });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError('upstream', 'The AI call failed.', provider);
    await record(provider, cfg.model, task, stage, 'error', inChars, 0, err.kind);
    const status = err.kind === 'quota' ? 429 : err.kind === 'config' ? 503 : err.kind === 'refused' ? 422 : 424;
    return json(status, { kind: err.kind, provider, error: `${cfg.label}: ${err.message}`, retry_after: err.retryAfterSeconds ?? null });
  }
}
