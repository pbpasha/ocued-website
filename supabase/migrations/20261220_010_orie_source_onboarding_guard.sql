-- Enforce the conference source onboarding gate in the database, not only in the admin UI.
-- A source cannot be enabled until an administrator has attested the official source and
-- recorded affirmative robots.txt and terms-of-use reviews. Changing its URLs invalidates
-- those reviews and automatically disables the source (preserved from migration 008).
begin;

create or replace function public.orie_source_guard()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  u text;
  h text;
begin
  new.allowed_hosts := (
    select coalesce(array_agg(distinct lower(trim(x))), '{}')
    from unnest(new.allowed_hosts) x
  );

  if exists (
    select 1 from unnest(new.allowed_hosts) x
    where not public.orie_host_ok(x)
  ) then
    raise exception 'Allowed hosts must be public DNS names (no IP addresses, ports or local names)'
      using errcode = '22023';
  end if;

  foreach u in array array[new.base_url, new.feed_url] || new.scan_urls loop
    continue when u is null;
    h := public.orie_https_host(u);
    if h is null or not h = any(new.allowed_hosts) then
      raise exception 'Every source URL must be https:// on an allowed host (%)', left(u, 200)
        using errcode = '22023';
    end if;
  end loop;

  if tg_op = 'UPDATE'
     and (new.base_url, new.allowed_hosts, new.feed_url, new.scan_urls)
         is distinct from (old.base_url, old.allowed_hosts, old.feed_url, old.scan_urls) then
    new.enabled := false;
    new.is_official := false;
    new.official_evidence := null;
    new.official_verified_by := null;
    new.official_verified_at := null;
    new.robots_allows := null;
    new.robots_notes := null;
    new.terms_allow := null;
    new.terms_notes := null;
    new.policy_reviewed_by := null;
    new.policy_reviewed_at := null;
  end if;

  if new.enabled is true and (
       new.is_official is not true
       or char_length(trim(coalesce(new.official_evidence, ''))) < 10
       or new.official_verified_by is null
       or new.official_verified_at is null
       or new.robots_allows is not true
       or new.terms_allow is not true
       or new.policy_reviewed_by is null
       or new.policy_reviewed_at is null
     ) then
    raise exception 'Source cannot be enabled until official attestation and affirmative robots.txt and terms reviews are recorded'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' and public.ocued_is_api_call() then
    new.enabled := false;
    new.is_official := false;
    new.robots_allows := null;
    new.terms_allow := null;
    new.created_by := auth.uid();
  end if;

  return new;
end
$function$;

commit;
