-- OcuEd Master Agent Phase 1: durable, admin-only control-plane state.
-- This migration does not enable an agent runtime, scheduler, external API call, or production action.
begin;

create table if not exists public.ocued_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 180),
  description text check (description is null or length(description) <= 8000),
  status text not null default 'queued'
    check (status in ('queued','in_progress','blocked','completed','cancelled')),
  priority text not null default 'normal'
    check (priority in ('low','normal','high','urgent')),
  source text not null default 'manual'
    check (source in ('manual','agent','scheduled','system')),
  requested_by uuid references auth.users(id) on delete set null,
  idempotency_key text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 16384),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ocued_agent_tasks_idempotency_uidx
  on public.ocued_agent_tasks(idempotency_key) where idempotency_key is not null;
create index if not exists ocued_agent_tasks_status_created_idx
  on public.ocued_agent_tasks(status, created_at desc);

create table if not exists public.ocued_agent_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ocued_agent_tasks(id) on delete restrict,
  status text not null default 'queued'
    check (status in ('queued','running','succeeded','failed','cancelled')),
  attempt integer not null default 1 check (attempt between 1 and 100),
  trigger_source text not null default 'manual'
    check (trigger_source in ('manual','scheduled','webhook','resume')),
  started_at timestamptz,
  finished_at timestamptz,
  summary text check (summary is null or length(summary) <= 4000),
  error_code text check (error_code is null or length(error_code) <= 120),
  idempotency_key text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 16384),
  created_at timestamptz not null default now(),
  check ((status in ('queued','running') and finished_at is null)
      or (status in ('succeeded','failed','cancelled') and finished_at is not null))
);
create unique index if not exists ocued_agent_runs_idempotency_uidx
  on public.ocued_agent_runs(idempotency_key) where idempotency_key is not null;
create index if not exists ocued_agent_runs_task_created_idx
  on public.ocued_agent_runs(task_id, created_at desc);

create table if not exists public.ocued_agent_events (
  id bigint generated always as identity primary key,
  task_id uuid references public.ocued_agent_tasks(id) on delete restrict,
  run_id uuid references public.ocued_agent_runs(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null default 'system'
    check (actor_kind in ('admin','agent','system')),
  event_type text not null check (event_type ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384),
  idempotency_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists ocued_agent_events_idempotency_uidx
  on public.ocued_agent_events(idempotency_key) where idempotency_key is not null;
create index if not exists ocued_agent_events_task_created_idx
  on public.ocued_agent_events(task_id, created_at desc);

create table if not exists public.ocued_agent_approvals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ocued_agent_tasks(id) on delete restrict,
  run_id uuid references public.ocued_agent_runs(id) on delete restrict,
  action_type text not null check (action_type in (
    'production_merge','production_deploy','production_migration',
    'security_policy_change','secret_change','destructive_operation',
    'billing_change','external_data_transfer','enable_thesis_ai'
  )),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','expired','cancelled')),
  requested_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  idempotency_key text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 16384),
  check ((status = 'pending' and decided_at is null and decided_by is null)
      or (status <> 'pending' and decided_at is not null))
);
create unique index if not exists ocued_agent_approvals_idempotency_uidx
  on public.ocued_agent_approvals(idempotency_key) where idempotency_key is not null;
create index if not exists ocued_agent_approvals_status_created_idx
  on public.ocued_agent_approvals(status, requested_at desc);

alter table public.ocued_agent_tasks enable row level security;
alter table public.ocued_agent_runs enable row level security;
alter table public.ocued_agent_events enable row level security;
alter table public.ocued_agent_approvals enable row level security;

drop policy if exists "ocued admins read agent tasks" on public.ocued_agent_tasks;
create policy "ocued admins read agent tasks" on public.ocued_agent_tasks
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins create agent tasks" on public.ocued_agent_tasks;
create policy "ocued admins create agent tasks" on public.ocued_agent_tasks
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins update agent tasks" on public.ocued_agent_tasks;
create policy "ocued admins update agent tasks" on public.ocued_agent_tasks
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

drop policy if exists "ocued admins read agent runs" on public.ocued_agent_runs;
create policy "ocued admins read agent runs" on public.ocued_agent_runs
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins create agent runs" on public.ocued_agent_runs;
create policy "ocued admins create agent runs" on public.ocued_agent_runs
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins update agent runs" on public.ocued_agent_runs;
create policy "ocued admins update agent runs" on public.ocued_agent_runs
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

drop policy if exists "ocued admins read agent events" on public.ocued_agent_events;
create policy "ocued admins read agent events" on public.ocued_agent_events
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins append agent events" on public.ocued_agent_events;
create policy "ocued admins append agent events" on public.ocued_agent_events
  for insert to authenticated with check (public.is_ocued_admin());

drop policy if exists "ocued admins read agent approvals" on public.ocued_agent_approvals;
create policy "ocued admins read agent approvals" on public.ocued_agent_approvals
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins create agent approvals" on public.ocued_agent_approvals;
create policy "ocued admins create agent approvals" on public.ocued_agent_approvals
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins update agent approvals" on public.ocued_agent_approvals;
create policy "ocued admins update agent approvals" on public.ocued_agent_approvals
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.ocued_agent_tasks, public.ocued_agent_runs,
  public.ocued_agent_events, public.ocued_agent_approvals from anon, authenticated;
grant select, insert, update on public.ocued_agent_tasks,
  public.ocued_agent_runs, public.ocued_agent_approvals to authenticated;
grant select, insert on public.ocued_agent_events to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke delete on public.ocued_agent_tasks, public.ocued_agent_runs,
  public.ocued_agent_events, public.ocued_agent_approvals from anon, authenticated;

comment on table public.ocued_agent_tasks is 'Admin-only durable task queue for the OcuEd Master Agent; no student or manuscript content.';
comment on table public.ocued_agent_runs is 'Admin-only execution attempt records; agent execution remains disabled until separately configured.';
comment on table public.ocued_agent_events is 'Append-only admin-visible operational events; do not store secrets, student data, or manuscript text.';
comment on table public.ocued_agent_approvals is 'Explicit owner approval records for privileged actions; approval does not itself execute the action.';

commit;
