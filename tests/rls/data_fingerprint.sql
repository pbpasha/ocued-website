-- Data-only part of fingerprint.sql (the deploy adds objects, so only data is compared across it).
select line from (
  select 'data profiles ' || md5(coalesce(string_agg(to_jsonb(p)::text, '|' order by p.id), '')) as line from public.profiles p
  union all
  select 'data thesis_requests ' || md5(coalesce(string_agg((to_jsonb(r) - 'quotation_accepted_amount' - 'quotation_responded_at' - 'admin_archived_at')::text, '|' order by r.id), ''))
    from public.thesis_requests r
  union all
  select 'data admin_users ' || md5(coalesce(string_agg(to_jsonb(a)::text, '|' order by a.user_id), '')) from public.admin_users a
) d order by line;
