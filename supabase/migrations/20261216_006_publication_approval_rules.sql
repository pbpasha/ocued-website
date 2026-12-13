-- OcuEd migration 006: stricter server-side rules for publication approval and reference verification
-- ------------------------------------------------------------------
-- Apply after 001-005. One transaction; safe to re-run. ADDS functions and triggers only:
-- no existing table, column, row, policy, permission or function is changed or removed.
--
-- Found in the production review of 005 (the browser checked these, the server did not):
--   1. A package could be approved when only ONE thesis stage was approved. Now every stage
--      that the article type's sections are built from must be approved (same map as the page).
--   2. References were checked only by DOI / PMID. A manuscript without a reference list, or
--      with entries that are not verified references of the project, could be approved.
--      Now the "References" list must exist and every entry must match a verified project
--      reference (by DOI, by PMID, or by its full citation text).
--   3. The author submission checklist was checked only in the browser. Now all 12 items must
--      be confirmed in the saved package.
--   4. Journal requirements were never confirmed. Now the administrator must confirm that the
--      requirements were entered from the journal's current Instructions for Authors and give
--      their address. OcuEd itself holds no journal limits.
--   5. An approved package could be recorded as submitted after a stage or reference it relies
--      on changed. The checks are now repeated when recording the submission.
--   6. Ticking or unticking the checklist of an APPROVED package now returns it to draft.
--   7. A project reference could be marked verified or rejected without any note (the
--      Knowledge Base already required one). Now a note of at least 3 characters is required.
-- Students and visitors still have no access to any of this (RLS and grants from 003 / 005).

begin;

do $$
begin
  if to_regprocedure('public.prod_pub_validate(uuid,text)') is null or to_regclass('public.production_publications') is null then
    raise exception 'OcuEd 006: apply 20261215_005_knowledge_publication.sql first';
  end if;
end $$;

-- Stages whose approved text builds each article type's sections (must match PUB_MAP in index.html).
create or replace function public.prod_pub_required_stages(p_article_type text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_article_type
    when 'brief_report' then array['question_objectives','methodology','sample_size_statistics','results','discussion_conclusion']
    when 'case_series'  then array['question_objectives','literature_review','methodology','results','discussion_conclusion']
    when 'case_report'  then array['literature_review','results','discussion_conclusion']
    when 'review'       then array['question_objectives','literature_review','discussion_conclusion']
    when 'letter'       then array['discussion_conclusion']
    else array['question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion']
  end
$$;

-- The author submission checklist (must match PUB_CHECKLIST in index.html).
create or replace function public.prod_pub_checklist_keys()
returns text[] language sql immutable set search_path = '' as $$
  select array['ethics','consent','authorship','coi','funding','guideline','registration','title_page',
               'blinded','figures','identifiable','instructions']
$$;

-- The manuscript's reference list: present, and every entry a verified reference of the project.
create or replace function public.prod_pub_reference_check(p_project_id uuid, p_manuscript text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_lines text[] := regexp_split_to_array(replace(coalesce(p_manuscript, ''), E'\r', ''), E'\n');
  v_n int := coalesce(array_length(v_lines, 1), 0);
  v_start int;
  v_entries text[] := '{}';
  v_bad text[] := '{}';
  v_line text;
  v_m text[];
  v_prev_blank boolean := true;
  v_entry text;
  v_norm text;
begin
  for i in reverse v_n .. 1 loop
    if v_lines[i] ~* '^\s*(references|reference list|bibliography)\s*:?\s*$' then v_start := i; exit; end if;
  end loop;
  if v_start is not null then
    for i in v_start + 1 .. v_n loop
      v_line := trim(v_lines[i]);
      if v_line = '' then v_prev_blank := true; continue; end if;
      exit when v_line ~* '^(tables?|figures?|figure legends?|appendix|appendices|supplementary)\M';   -- list ends
      v_m := regexp_match(v_line, '^\[?(\d{1,3})[\].)]?\s+(.+)$');
      if v_m is not null then
        v_entries := v_entries || v_m[2];
      elsif v_prev_blank or cardinality(v_entries) = 0 then
        v_entries := v_entries || v_line;                      -- unnumbered (author-year) entry
      else
        v_entries[cardinality(v_entries)] := v_entries[cardinality(v_entries)] || ' ' || v_line;   -- wrapped line
      end if;
      v_prev_blank := false;
    end loop;
  end if;
  foreach v_entry in array v_entries loop
    v_norm := lower(regexp_replace(v_entry, '[^[:alnum:]]+', '', 'g'));
    if not exists (
      select 1 from public.production_references r
       where r.project_id = p_project_id and r.verification_status = 'verified'
         and ((r.doi is not null and position(lower(regexp_replace(trim(r.doi), '\.+$', '')) in lower(v_entry)) > 0)
           or (r.pmid is not null and v_entry ~* ('PMID:?\s*' || r.pmid || '([^0-9]|$)'))
           or (char_length(lower(regexp_replace(r.citation, '[^[:alnum:]]+', '', 'g'))) >= 20
               and position(lower(regexp_replace(r.citation, '[^[:alnum:]]+', '', 'g')) in v_norm) > 0))) then
      v_bad := v_bad || left(v_entry, 120);
    end if;
  end loop;
  return jsonb_build_object(
    'reference_list', v_start is not null and cardinality(v_entries) > 0,
    'reference_entries', cardinality(v_entries),
    'unmatched_references', to_jsonb(v_bad));
end $$;

-- Everything an approval needs beyond 005's placeholder and DOI / PMID checks.
create or replace function public.prod_pub_rules(p_project_id uuid, p_article_type text, p_manuscript text,
                                                 p_requirements jsonb, p_checklist jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_refs jsonb := public.prod_pub_reference_check(p_project_id, p_manuscript);
  v_stages text[];
  v_open text[];
  v_req boolean;
begin
  select coalesce(array_agg(k order by k), '{}') into v_stages
    from unnest(public.prod_pub_required_stages(p_article_type)) k
   where not exists (select 1 from public.production_stages s
                      where s.project_id = p_project_id and s.stage_key = k and s.status = 'approved');
  select coalesce(array_agg(k order by k), '{}') into v_open
    from unnest(public.prod_pub_checklist_keys()) k
   where coalesce(p_checklist, '{}'::jsonb) ->> k is distinct from 'true';
  v_req := coalesce(p_requirements, '{}'::jsonb) ->> 'confirmed' = 'true'
           and coalesce(p_requirements ->> 'instructions_url', '') ~* '^https?://\S+$';
  return v_refs || jsonb_build_object(
    'unapproved_stages', to_jsonb(v_stages),
    'checklist_open', to_jsonb(v_open),
    'requirements_confirmed', v_req,
    'rules_blocking', cardinality(v_stages) > 0 or cardinality(v_open) > 0 or not v_req
                      or not (v_refs ->> 'reference_list')::boolean
                      or jsonb_array_length(v_refs -> 'unmatched_references') > 0,
    'rules_checked_at', now());
end $$;

-- Plain-language reasons, for the refusal message.
create or replace function public.prod_pub_rules_message(p_validation jsonb)
returns text language sql immutable set search_path = '' as $$
  select concat_ws('; ',
    case when coalesce((p_validation ->> 'placeholders')::int, 0) > 0
         then (p_validation ->> 'placeholders') || ' placeholder(s) such as [data needed: …] remain' end,
    case when jsonb_array_length(coalesce(p_validation -> 'unverified_dois', '[]')) + jsonb_array_length(coalesce(p_validation -> 'unverified_pmids', '[]')) > 0
         then 'DOI / PMID not verified for this project: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(
              coalesce(p_validation -> 'unverified_dois', '[]') || coalesce(p_validation -> 'unverified_pmids', '[]')) x) end,
    case when jsonb_array_length(coalesce(p_validation -> 'unapproved_stages', '[]')) > 0
         then 'thesis stages not approved: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(p_validation -> 'unapproved_stages') x) end,
    case when not coalesce((p_validation ->> 'reference_list')::boolean, false)
         then 'no reference list (a "References" heading followed by the entries)' end,
    case when jsonb_array_length(coalesce(p_validation -> 'unmatched_references', '[]')) > 0
         then jsonb_array_length(p_validation -> 'unmatched_references') || ' reference(s) do not match a verified project reference' end,
    case when jsonb_array_length(coalesce(p_validation -> 'checklist_open', '[]')) > 0
         then jsonb_array_length(p_validation -> 'checklist_open') || ' submission checklist item(s) not confirmed' end,
    case when not coalesce((p_validation ->> 'requirements_confirmed')::boolean, false)
         then 'journal requirements not confirmed from the journal''s author instructions (address needed)' end)
$$;

create or replace function public.prod_pub_approval_rules()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_rules jsonb;
begin
  -- The checklist is part of what was approved.
  if tg_op = 'UPDATE' and old.status = 'approved' and new.status = 'approved'
     and new.checklist is distinct from old.checklist then
    new.status := 'draft';
    new.approved_by := null; new.approved_at := null; new.approval_notes := null;
  end if;
  v_rules := public.prod_pub_rules(new.project_id, new.article_type, new.manuscript, new.requirements, new.checklist);
  new.validation := coalesce(new.validation, '{}'::jsonb) || v_rules || jsonb_build_object('has_blocking',
    coalesce((new.validation ->> 'has_blocking')::boolean, true) or (v_rules ->> 'rules_blocking')::boolean);
  if tg_op = 'UPDATE' and new.status = 'approved' and old.status is distinct from 'approved'
     and (new.validation ->> 'has_blocking')::boolean then
    raise exception 'Approval refused: %', public.prod_pub_rules_message(new.validation) using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.status = 'submitted' and old.status = 'approved'
     and (new.validation ->> 'has_blocking')::boolean then
    raise exception 'Something changed since approval (%). Return the package to draft and approve it again.',
      public.prod_pub_rules_message(new.validation) using errcode = '22023';
  end if;
  return new;
end $$;
-- Fires after prod_guard_publication (triggers run in name order), so it sees the recomputed
-- 005 validation and the final status.
drop trigger if exists prod_pub_approval_rules on public.production_publications;
create trigger prod_pub_approval_rules before insert or update on public.production_publications
  for each row execute function public.prod_pub_approval_rules();

-- Project references: a verification or rejection must say how the source was checked.
create or replace function public.prod_reference_note_rule()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.verification_status in ('verified', 'rejected')
     and (new.verification_status is distinct from old.verification_status
          or new.verification_notes is distinct from old.verification_notes)
     and char_length(trim(coalesce(new.verification_notes, ''))) < 3 then
    raise exception 'Record how the reference was checked (a note of at least 3 characters)' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists prod_reference_note_rule on public.production_references;
create trigger prod_reference_note_rule before update on public.production_references
  for each row execute function public.prod_reference_note_rule();

revoke all on function public.prod_pub_approval_rules() from public, anon, authenticated;
revoke all on function public.prod_reference_note_rule() from public, anon, authenticated;
revoke all on function public.prod_pub_required_stages(text) from public, anon;
revoke all on function public.prod_pub_checklist_keys() from public, anon;
revoke all on function public.prod_pub_reference_check(uuid, text) from public, anon;
revoke all on function public.prod_pub_rules(uuid, text, text, jsonb, jsonb) from public, anon;
revoke all on function public.prod_pub_rules_message(jsonb) from public, anon;
grant execute on function public.prod_pub_required_stages(text) to authenticated;
grant execute on function public.prod_pub_checklist_keys() to authenticated;
grant execute on function public.prod_pub_reference_check(uuid, text) to authenticated;
grant execute on function public.prod_pub_rules(uuid, text, text, jsonb, jsonb) to authenticated;
grant execute on function public.prod_pub_rules_message(jsonb) to authenticated;

commit;
