/* OcuEd Intelligence — admin-only, read-only overview.
 * Every query uses the signed-in user's Supabase client and existing RLS.
 * No service-role key, writes, external AI calls, or student-level fields.
 */
(function (global) {
  'use strict';
  const byId = id => document.getElementById(id);
  let busy = false;

  function show(id, value) {
    const el = byId(id);
    if (el) el.textContent = value;
  }

  function renderMetric(id, value) {
    show(id, value == null ? 'Unavailable' : String(value));
  }

  async function count(client, table) {
    const { count, error } = await client.from(table).select('id', { count: 'exact', head: true });
    if (error) throw error;
    return Number(count || 0);
  }

  async function refreshGuardian() {
    const status = byId('guardianStatus');
    try {
      const response = await fetch('https://ocued-autopublisher.eeyeboizz.workers.dev/guardian/status', {
        method: 'GET', cache: 'no-store', credentials: 'omit', headers: { 'Accept': 'application/json' }
      });
      if (!response.ok) throw new Error('Guardian status unavailable');
      const payload = await response.json();
      const checks = payload && payload.checks;
      if (!checks) throw new Error('Guardian status response incomplete');
      const paint = (id, timeId, item) => {
        const state = item && ['UP', 'DOWN', 'UNKNOWN'].includes(item.status) ? item.status : 'UNKNOWN';
        renderMetric(id, state);
        const node = byId(id);
        if (node) { node.classList.toggle('is-success', state === 'UP'); node.classList.toggle('is-error', state === 'DOWN'); }
        const stamp = item && item.last_checked ? new Date(item.last_checked).toLocaleString() : 'No check recorded';
        show(timeId, stamp);
      };
      paint('guardianWebsite', 'guardianWebsiteTime', checks.website);
      paint('guardianSupabase', 'guardianSupabaseTime', checks.supabase_auth);
      show('guardianUpdated', payload.generated_at ? 'Read at ' + new Date(payload.generated_at).toLocaleTimeString() : 'Read just now');
      if (status) status.textContent = 'Read-only status from Cloudflare Guardian. Checks run every 15 minutes; this is the last recorded result, not a continuous probe.';
    } catch (_) {
      show('guardianWebsite', 'Unavailable');
      show('guardianSupabase', 'Unavailable');
      show('guardianWebsiteTime', 'Status feed unavailable');
      show('guardianSupabaseTime', 'Status feed unavailable');
      show('guardianUpdated', 'Unavailable');
      if (status) status.textContent = 'Guardian status could not be retrieved. The website and authentication services have not been marked down based on this dashboard request.';
    }
  }

  async function refresh(client, isAdmin) {
    if (busy) return;
    const status = byId('intelligenceStatus');
    const button = byId('intelligenceRefresh');
    if (!client || !isAdmin) {
      if (status) status.textContent = 'Administrator access required.';
      return;
    }
    busy = true;
    if (button) { button.disabled = true; button.textContent = 'Refreshing…'; }
    if (status) status.textContent = 'Reading aggregate operational counts…';
    await refreshGuardian();
    const sources = [
      ['intelligenceRequests', 'thesis_requests'],
      ['intelligenceStudents', 'profiles'],
      ['intelligenceProjects', 'manual_thesis_projects'],
      ['intelligencePayments', 'payments']
    ];
    const results = await Promise.all(sources.map(async ([id, table]) => {
      try { renderMetric(id, await count(client, table)); }
      catch (_) { renderMetric(id, null); }
    }));
    if (status) status.textContent = 'Read-only summary · Refreshed ' + new Date().toLocaleString() +
      '. Counts are limited to rows visible under the signed-in administrator’s existing RLS policies.';
    if (button) { button.disabled = false; button.textContent = 'Refresh Intelligence'; }
    busy = false;
  }

  function init(client, isAdmin) {
    const button = byId('intelligenceRefresh');
    if (button && !button.dataset.bound) {
      button.dataset.bound = '1';
      button.addEventListener('click', () => refresh(client, isAdmin()));
    }
    refresh(client, isAdmin());
  }

  global.OcuEdIntelligence = { init, refresh, refreshGuardian };
})(window);
