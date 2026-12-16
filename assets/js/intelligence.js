/* OcuEd Intelligence — admin-only read-only dashboard client.
 * Uses the signed-in Supabase client so the caller JWT is forwarded automatically.
 * Server-side adminGate remains authoritative; this UI guard is convenience only.
 */
(function (global) {
  'use strict';
  let client = null;
  let isAdmin = () => false;
  const ACTIONS = [
    ['dashboard_summary', 'Dashboard summary'],
    ['conference_scan_status', 'Conference scan status'],
    ['publication_pipeline_status', 'Publication pipeline'],
    ['master_agent_status', 'Master Agent status']
  ];
  const byId = id => document.getElementById(id);
  function node(tag, className, value) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (value !== undefined) el.textContent = String(value);
    return el;
  }
  function metric(label, value) {
    const el = node('article', 'card intelligence-metric');
    el.append(node('div', 'muted', label), node('strong', 'intelligence-value', value));
    return el;
  }
  function keyLabel(key) {
    return String(key).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }
  function statusList(title, counts) {
    const section = node('section', 'panel intelligence-section');
    section.append(node('h4', '', title));
    const list = node('div', 'intelligence-status-list');
    Object.entries(counts || {}).sort((a,b) => a[0].localeCompare(b[0])).forEach(([key,value]) => {
      const line = node('div', 'intelligence-status-row');
      line.append(node('span', '', keyLabel(key)), node('strong', '', value));
      list.append(line);
    });
    if (!list.childElementCount) list.append(node('p', 'muted', 'No status rows returned.'));
    section.append(list);
    return section;
  }
  function renderDashboard(data) {
    const root = byId('intelligenceDashboard');
    root.replaceChildren();
    const totals = data.totals || {};
    const grid = node('div', 'admin-stats intelligence-metrics');
    [
      ['Thesis requests', totals.thesis_requests],
      ['Production projects', totals.production_projects],
      ['Production stages', totals.production_stages],
      ['Publications', totals.publications],
      ['Thesis selection cases', totals.thesis_selection_cases]
    ].forEach(([label,value]) => grid.append(metric(label, value ?? '—')));
    root.append(grid);
    const statuses = data.statuses || {};
    const statusGrid = node('div', 'intelligence-grid');
    [
      ['Thesis requests', statuses.thesis_requests],
      ['Production projects', statuses.production_projects],
      ['Production stages', statuses.production_stages],
      ['Publications', statuses.publications],
      ['Thesis selection cases / decisions', statuses.thesis_selection_cases]
    ].forEach(([label,value]) => statusGrid.append(statusList(label, value)));
    root.append(statusGrid);
    root.append(node('p', 'hint', data.data_note || 'Counts reflect rows visible to the signed-in administrator.'));
  }
  function renderConferences(data) {
    const root = byId('intelligenceConferences');
    root.replaceChildren();
    const grid = node('div', 'admin-stats intelligence-metrics');
    grid.append(metric('Sources', data.sources?.total ?? '—'));
    grid.append(metric('Enabled sources', data.sources?.enabled ?? '—'));
    grid.append(metric('Discoveries', data.discoveries_total ?? '—'));
    grid.append(metric('Awaiting review', data.conferences_awaiting_review ?? '—'));
    root.append(grid);
    const scans = node('section', 'panel intelligence-section');
    scans.append(node('h4', '', 'Recent scans'));
    const table = node('table', 'mini-table');
    const head = node('tr');
    ['Started', 'Trigger', 'Status', 'URLs', 'Items', 'Discoveries'].forEach(x => head.append(node('th','',x)));
    const thead = node('thead'); thead.append(head); table.append(thead);
    const body = node('tbody');
    (data.recent_scans || []).forEach(scan => {
      const row = node('tr');
      [scan.started_at ? new Date(scan.started_at).toLocaleString() : '—', scan.trigger_kind, scan.status,
       scan.urls_fetched, scan.items_found, scan.discoveries_created].forEach(x => row.append(node('td','',x ?? '—')));
      body.append(row);
    });
    if (!body.childElementCount) { const row=node('tr'); row.append(node('td','', 'No scan runs recorded yet.')); body.append(row); }
    table.append(body); scans.append(table);
    const scheduled = node('p','hint','Scheduled runs: ' + (data.recent_scheduled_scans || []).length + ' recent run(s) recorded.');
    root.append(scans, scheduled, node('p','hint',data.data_note || 'Operational metadata only.'));
  }
  function renderPublication(data) {
    const root = byId('intelligencePublication');
    root.replaceChildren();
    const grid = node('div','admin-stats intelligence-metrics');
    grid.append(metric('Projects', data.projects_total ?? '—'));
    grid.append(metric('Publications', data.publications_total ?? '—'));
    root.append(grid);
    const statuses = node('div','intelligence-grid');
    statuses.append(statusList('Projects by status',data.projects_by_status),
      statusList('Publications by status',data.publications_by_status),
      statusList('Production stages by status',data.production_stages_by_status));
    root.append(statuses,node('p','hint',data.data_note || 'Aggregate workflow metadata only.'));
  }

  function renderMasterAgent(data) {
    const root = byId('intelligenceMasterAgent');
    root.replaceChildren();
    const runtime = data.runtime || {};
    const grid = node('div', 'admin-stats intelligence-metrics');
    grid.append(
      metric('Runtime', runtime.state === 'enabled' ? 'Enabled' : 'Disabled'),
      metric('Tasks', data.tasks?.total ?? '—'),
      metric('Runs', data.runs?.total ?? '—'),
      metric('Active leases', data.runs?.active_leases ?? '—'),
      metric('Pending approvals', data.approvals?.pending ?? '—'),
      metric('Kill switch', runtime.kill_switch === false ? 'Released' : 'Engaged')
    );
    root.append(grid);
    root.append(node('p', 'hint', runtime.message || 'Runtime status unavailable.'));
    const runtimeDetails = node('section', 'panel intelligence-section');
    runtimeDetails.append(node('h4', '', 'Worker configuration'));
    [
      ['Maximum concurrent runs', runtime.max_concurrent_runs ?? '—'],
      ['Lease duration (seconds)', runtime.lease_seconds ?? '—'],
      ['Configuration updated', runtime.updated_at ? new Date(runtime.updated_at).toLocaleString() : '—'],
      ['Last heartbeat', data.health?.last_heartbeat_at ? new Date(data.health.last_heartbeat_at).toLocaleString() : 'No heartbeat recorded'],
      ['Last successful run', data.health?.last_success_at ? new Date(data.health.last_success_at).toLocaleString() : 'No successful run recorded']
    ].forEach(([label,value]) => {
      const row = node('div', 'intelligence-status-row');
      row.append(node('span', '', label), node('strong', '', value));
      runtimeDetails.append(row);
    });
    root.append(runtimeDetails);
    root.append(statusList('Tasks by status', data.tasks?.by_status));
    root.append(statusList('Runs by status', data.runs?.by_status));
    const events = node('section', 'panel intelligence-section');
    events.append(node('h4', '', 'Recent operational events'));
    const eventList = node('div', 'intelligence-status-list');
    (data.health?.recent_events || []).forEach(event => {
      const row = node('div', 'intelligence-status-row');
      row.append(node('span', '', keyLabel(event.event_type)),
        node('strong', '', event.created_at ? new Date(event.created_at).toLocaleString() : '—'));
      eventList.append(row);
    });
    if (!eventList.childElementCount) eventList.append(node('p', 'muted', 'No operational events recorded.'));
    events.append(eventList);
    root.append(events);
    const approvals = data.approvals?.recent_pending || [];
    const section = node('section', 'panel intelligence-section');
    section.append(node('h4', '', 'Owner approvals'));
    if (!approvals.length) {
      section.append(node('p', 'muted', 'No pending approvals.'));
    } else {
      const list = node('div', 'intelligence-status-list');
      approvals.forEach(item => {
        const line = node('div', 'intelligence-status-row');
        line.append(node('span', '', keyLabel(item.action_type)), node('strong', '', item.status));
        list.append(line);
      });
      section.append(list);
    }
    root.append(section);
    const checklist = node('ul', 'hint');
    (data.setup_checklist || []).forEach(item => checklist.append(node('li', '', item)));
    root.append(checklist, node('p', 'hint', data.data_note || 'Operational metadata only.'));
  }

  function showMessage(type, message) {
    const el = byId('intelligenceMessage');
    el.className = 'status-msg is-' + type;
    el.textContent = message;
  }
  async function refresh() {
    const button = byId('intelligenceRefresh');
    if (!client || !isAdmin()) { showMessage('error','Administrator access required.'); return; }
    if (button) { button.disabled = true; button.textContent = 'Refreshing…'; }
    showMessage('info','Loading read-only operational summaries…');
    try {
      const results = await Promise.all(ACTIONS.map(async ([action]) => {
        const { data, error } = await client.functions.invoke('ocued-intelligence', { body: { action } });
        if (error) throw error;
        if (!data || data.ok !== true || data.action !== action) throw new Error('Unexpected gateway response.');
        return data.data;
      }));
      renderDashboard(results[0]);
      renderConferences(results[1]);
      renderPublication(results[2]);
      renderMasterAgent(results[3]);
      const stamp = new Date().toLocaleString();
      showMessage('success','Connected to OcuEd Intelligence · Last refreshed ' + stamp + '. Read-only mode.');
    } catch (error) {
      console.error('OcuEd Intelligence refresh failed:', error);
      showMessage('error','Unable to connect to the Intelligence gateway. Confirm this site is pointed at the staging Supabase project and that its URL is allowed by OCUED_ALLOWED_ORIGINS. No data was changed.');
    } finally {
      if (button) { button.disabled = false; button.textContent = 'Refresh Intelligence'; }
    }
  }
  function configure(supabaseClient, adminCheck) {
    client = supabaseClient;
    isAdmin = typeof adminCheck === 'function' ? adminCheck : () => false;
    const button = byId('intelligenceRefresh');
    if (button && !button.dataset.bound) {
      button.dataset.bound = '1';
      button.addEventListener('click', refresh);
    }
  }
  global.OcuEdIntelligence = { configure, refresh };
})(window);
