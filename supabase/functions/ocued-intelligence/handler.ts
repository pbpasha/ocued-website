// OcuEd Intelligence gateway — read-only v1.
// Authorization order: origin/method -> caller JWT -> is_ocued_admin -> action validation -> read-only queries.
// All reads run with the caller's JWT and existing RLS. No service-role key, AI provider, arbitrary SQL,
// arbitrary RPC, external fetch, write operation, or student contact field is exposed.
import { adminGate, readJson, type EdgeDeps } from '../_shared/orie/edge.ts';

type DbResult<T = any> = { data: T | null; error: { message: string; code?: string } | null; count?: number | null };
interface Query {
  select(columns?: string, options?: Record<string, unknown>): Query;
  eq(column: string, value: unknown): Query;
  order(column: string, options?: Record<string, unknown>): Query;
  limit(count: number): Query;
  then<TResult1 = DbResult, TResult2 = never>(
    onfulfilled?: ((value: DbResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2>;
}
export interface IntelligenceDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResult>;
  from(table: string): Query;
}
export interface IntelligenceDeps extends EdgeDeps { now?: () => Date }

const ACTIONS = new Set([
  'dashboard_summary',
  'conference_scan_status',
  'publication_pipeline_status',
  'master_agent_status',
]);

function fail(status: number, error: string, kind = 'request') {
  return { status, body: { error, kind } };
}

async function countRows(db: IntelligenceDb, table: string, filterValue?: unknown, column = 'status'): Promise<number> {
  let q = db.from(table).select('id', { count: 'exact', head: true });
  if (filterValue !== undefined) q = q.eq(column, filterValue);
  const result = await q;
  if (result.error) throw new Error('read_failed');
  return Number(result.count ?? 0);
}

async function statusCounts(db: IntelligenceDb, table: string, column = 'status'): Promise<Record<string, number>> {
  const result = await db.from(table).select(column).limit(500);
  if (result.error || !Array.isArray(result.data)) throw new Error('read_failed');
  const counts: Record<string, number> = {};
  for (const row of result.data) {
    const key = typeof row?.[column] === 'string' ? row[column] : 'unknown';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function dashboardSummary(db: IntelligenceDb) {
  const [requests, projects, stages, publications, selectionCases] = await Promise.all([
    countRows(db, 'thesis_requests'),
    countRows(db, 'production_projects'),
    countRows(db, 'production_stages'),
    countRows(db, 'production_publications'),
    countRows(db, 'thesis_selection_cases'),
  ]);
  const [requestStatuses, projectStatuses, stageStatuses, publicationStatuses, selectionDecisions] = await Promise.all([
    statusCounts(db, 'thesis_requests'),
    statusCounts(db, 'production_projects'),
    statusCounts(db, 'production_stages'),
    statusCounts(db, 'production_publications'),
    statusCounts(db, 'thesis_selection_cases', 'decision'),
  ]);
  return {
    generated_at: new Date().toISOString(),
    totals: { thesis_requests: requests, production_projects: projects, production_stages: stages, publications: publications, thesis_selection_cases: selectionCases },
    statuses: { thesis_requests: requestStatuses, production_projects: projectStatuses, production_stages: stageStatuses, publications: publicationStatuses, thesis_selection_cases: selectionDecisions },
    data_note: 'Counts are computed from rows visible to the authenticated administrator under existing RLS. Status breakdowns inspect at most 500 rows per table.',
  };
}

async function conferenceScanStatus(db: IntelligenceDb) {
  const [sourceCount, enabledCount, logs, tickRows, discoveryCount, pendingCount] = await Promise.all([
    countRows(db, 'orie_conference_sources'),
    countRows(db, 'orie_conference_sources', true, 'enabled'),
    db.from('orie_conference_scan_logs')
      .select('id,status,trigger_kind,started_at,finished_at,urls_fetched,items_found,discoveries_created')
      .order('started_at', { ascending: false }).limit(10),
    db.from('orie_conference_scan_logs').select('id,status,started_at,finished_at,discoveries_created')
      .eq('trigger_kind', 'scheduled').order('started_at', { ascending: false }).limit(5),
    countRows(db, 'orie_conference_discoveries'),
    countRows(db, 'orie_conferences', 'pending_approval'),
  ]);
  if (logs.error || tickRows.error) throw new Error('read_failed');
  return {
    sources: { total: sourceCount, enabled: enabledCount },
    discoveries_total: discoveryCount,
    conferences_awaiting_review: pendingCount,
    recent_scans: Array.isArray(logs.data) ? logs.data : [],
    recent_scheduled_scans: Array.isArray(tickRows.data) ? tickRows.data : [],
    data_note: 'Operational metadata only. Scheduler tick internals, raw fetched excerpts, source credentials and student information are not returned.',
  };
}

async function publicationPipelineStatus(db: IntelligenceDb) {
  const [projectCount, projectStatuses, publicationCount, publicationStatuses, stageStatuses] = await Promise.all([
    countRows(db, 'production_projects'),
    statusCounts(db, 'production_projects'),
    countRows(db, 'production_publications'),
    statusCounts(db, 'production_publications'),
    statusCounts(db, 'production_stages'),
  ]);
  return {
    projects_total: projectCount,
    projects_by_status: projectStatuses,
    publications_total: publicationCount,
    publications_by_status: publicationStatuses,
    production_stages_by_status: stageStatuses,
    data_note: 'Aggregate workflow metadata only; manuscript text, student identity and reference contents are not returned.',
  };
}


async function masterAgentStatus(db: IntelligenceDb) {
  const [taskTotal, taskStatuses, runTotal, runStatuses, pendingApprovals, recentApprovals,
    runtimeResult, activeLeases, lastHeartbeat, lastSuccess, recentEvents] = await Promise.all([
    countRows(db, 'ocued_agent_tasks'),
    statusCounts(db, 'ocued_agent_tasks'),
    countRows(db, 'ocued_agent_runs'),
    statusCounts(db, 'ocued_agent_runs'),
    countRows(db, 'ocued_agent_approvals', 'pending'),
    db.from('ocued_agent_approvals').select('id,action_type,status,requested_at,expires_at')
      .eq('status', 'pending').order('requested_at', { ascending: false }).limit(10),
    db.from('ocued_agent_runtime_config').select('enabled,kill_switch,max_concurrent_runs,lease_seconds,updated_at')
      .eq('singleton', true).limit(1),
    countRows(db, 'ocued_agent_runs', 'running'),
    db.from('ocued_agent_tasks').select('heartbeat_at').order('heartbeat_at', { ascending: false }).limit(1),
    db.from('ocued_agent_runs').select('finished_at').eq('status', 'succeeded')
      .order('finished_at', { ascending: false }).limit(1),
    db.from('ocued_agent_events').select('event_type,created_at')
      .order('created_at', { ascending: false }).limit(10),
  ]);
  if ([recentApprovals, runtimeResult, lastHeartbeat, lastSuccess, recentEvents].some(x => x.error)) {
    throw new Error('read_failed');
  }
  const config = Array.isArray(runtimeResult.data) ? runtimeResult.data[0] : null;
  const enabled = config?.enabled === true && config?.kill_switch === false;
  return {
    runtime: {
      state: enabled ? 'enabled' : 'disabled',
      enabled: config?.enabled === true,
      kill_switch: config?.kill_switch !== false,
      max_concurrent_runs: config?.max_concurrent_runs ?? null,
      lease_seconds: config?.lease_seconds ?? null,
      updated_at: config?.updated_at ?? null,
      external_model_calls: false,
      message: enabled
        ? 'Worker runtime gate is enabled. No AI provider is configured.'
        : 'Worker runtime is safely disabled or the kill switch is engaged. No task execution is active.',
    },
    tasks: { total: taskTotal, by_status: taskStatuses },
    runs: { total: runTotal, active_leases: activeLeases, by_status: runStatuses },
    health: {
      last_heartbeat_at: lastHeartbeat.data?.[0]?.heartbeat_at ?? null,
      last_success_at: lastSuccess.data?.[0]?.finished_at ?? null,
      recent_events: (recentEvents.data || []).map(row => ({
        event_type: row.event_type, created_at: row.created_at,
      })),
    },
    approvals: { pending: pendingApprovals, recent_pending: recentApprovals.data || [] },
    data_note: 'Operational metadata only. Event payloads, task descriptions, student records, manuscript text, credentials and prompts are not returned.',
  };
}

export async function handleIntelligence(req: Request, deps: IntelligenceDeps): Promise<Response> {
  const gate = await adminGate(req, deps);
  if (!gate.ok) return gate.response;
  const db = gate.db as unknown as IntelligenceDb;
  const { json } = gate;

  const body = await readJson(req, 4_000);
  if (!body) return json(400, fail(400, 'Send a valid JSON object no larger than 4 KB.').body);
  if (Object.keys(body).some(key => key !== 'action')) return json(400, fail(400, 'Only the action field is accepted.').body);
  if (typeof body.action !== 'string' || !ACTIONS.has(body.action)) {
    return json(400, fail(400, 'Unknown action. Supported actions: dashboard_summary, conference_scan_status, publication_pipeline_status, master_agent_status.').body);
  }

  try {
    let data: unknown;
    if (body.action === 'dashboard_summary') data = await dashboardSummary(db);
    else if (body.action === 'conference_scan_status') data = await conferenceScanStatus(db);
    else if (body.action === 'publication_pipeline_status') data = await publicationPipelineStatus(db);
    else data = await masterAgentStatus(db);
    return json(200, { ok: true, action: body.action, data });
  } catch {
    // Do not return database error text, SQL details, or schema information to the caller.
    return json(503, fail(503, 'The requested status is temporarily unavailable.', 'read_failed').body);
  }
}
