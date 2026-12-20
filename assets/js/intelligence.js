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

  global.OcuEdIntelligence = { init, refresh };
})(window);
