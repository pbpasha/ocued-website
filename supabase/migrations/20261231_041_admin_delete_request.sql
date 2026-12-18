-- Thesis requests (migration 041): administrators can delete a request.
-- A request with no thesis work attached (no production or manual-thesis project, payment, topic-selection case
-- or research project) is deleted for good, with its messages, progress updates and document record.
-- A request that has thesis work attached is not erased (that work and its review history are kept); it is
-- removed from the administrator's lists instead (admin_archived_at) and can be restored. Students still see it.
begin;

alter table public.thesis_requests add column if not exists admin_archived_at timestamptz;

create or replace function public.ocued_admin_delete_request(p_request_id uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_linked boolean;
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.thesis_requests where id = p_request_id) then
    raise exception 'This request no longer exists' using errcode = 'P0002';
  end if;
  v_linked := exists (select 1 from public.production_projects where request_id = p_request_id)
    or exists (select 1 from public.payments where request_id = p_request_id)
    or exists (select 1 from public.thesis_selection_cases where request_id = p_request_id)
    or exists (select 1 from public.manual_thesis_projects where request_id = p_request_id);
  -- ORIE is an optional module: check its research projects only when it is installed.
  if not v_linked and to_regclass('public.orie_research_projects') is not null then
    execute 'select exists (select 1 from public.orie_research_projects where source_request_id = $1)' into v_linked using p_request_id;
  end if;
  if v_linked then
    update public.thesis_requests set admin_archived_at = now() where id = p_request_id;
    return 'removed';
  end if;
  delete from public.thesis_requests where id = p_request_id;   -- messages, updates and document record cascade
  return 'deleted';
end $$;
revoke all on function public.ocued_admin_delete_request(uuid) from public, anon, service_role;
grant execute on function public.ocued_admin_delete_request(uuid) to authenticated;

create or replace function public.ocued_admin_restore_request(p_request_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.thesis_requests set admin_archived_at = null where id = p_request_id;
end $$;
revoke all on function public.ocued_admin_restore_request(uuid) from public, anon, service_role;
grant execute on function public.ocued_admin_restore_request(uuid) to authenticated;

-- Administrators may remove a student's uploaded document when the request is deleted.
drop policy if exists "admins delete thesis intake documents" on storage.objects;
create policy "admins delete thesis intake documents" on storage.objects for delete to authenticated
  using (bucket_id = 'thesis-intake' and public.is_ocued_admin());

commit;
