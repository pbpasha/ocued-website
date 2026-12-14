create or replace function public.orie_attach_thesis_reference(
  p_project_reference_id uuid,
  p_reference_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  pr record;
begin
  perform public.orie_require_admin();
  select id, project_id into pr
    from public.production_references
   where id = p_project_reference_id;
  if not found then
    raise exception 'Thesis reference not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.orie_references where id = p_reference_id) then
    raise exception 'ORIE verification record not found' using errcode = 'P0002';
  end if;
  update public.production_references
     set orie_reference_id = p_reference_id
   where id = p_project_reference_id;
  perform public.ocued_audit_write(
    'production_references', p_project_reference_id, 'orie_verification_record_attached', null,
    jsonb_build_object('orie_reference_id', p_reference_id, 'project_id', pr.project_id)
  );
end
$function$;

revoke all on function public.orie_attach_thesis_reference(uuid,uuid) from public, anon;
grant execute on function public.orie_attach_thesis_reference(uuid,uuid) to authenticated;