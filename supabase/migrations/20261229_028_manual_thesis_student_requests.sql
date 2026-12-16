-- OcuEd migration 028: every accepted Full Thesis Support request gets a Manual Thesis project.
-- Additive. When a student accepts the quotation (status accepted / in_progress / completed), an admin-only
-- Manual Thesis project is created with the THESIS AC-1 chapter outline. Text already written for the same
-- request in Thesis Production Studio is copied in once, as revision 1 of the matching chapter; the
-- original Studio content is never changed. Existing accepted requests are back-filled.
-- Requires 021, 022 and 027. Safe to run more than once.
begin;

create unique index if not exists manual_thesis_projects_request_uidx
  on public.manual_thesis_projects(request_id) where request_id is not null;

create or replace function public.manual_thesis_text_escape(t text) returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(coalesce(t,''),'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;') $$;

-- Plain text from Thesis Production Studio -> Manual Thesis chapter HTML.
create or replace function public.manual_thesis_text_to_html(src text) returns text language plpgsql immutable set search_path = '' as $$
declare
  lines text[]; ln text; nxt text; prv text; out text := ''; i int; n int;
  in_table bool := false; in_list bool := false; caption text := null; cells text[]; c text; row_html text; j int;
begin
  lines := regexp_split_to_array(replace(coalesce(src,''), E'\r', ''), E'\n');
  n := coalesce(array_length(lines,1),0);
  for i in 1..n loop
    ln := btrim(replace(lines[i], chr(160), ' '));
    nxt := case when i < n then btrim(lines[i+1]) else '' end;
    prv := case when i > 1 then btrim(lines[i-1]) else '' end;
    -- close table / list when the pattern ends
    if in_table and (position(E'\t' in lines[i]) = 0 or ln ~ '^(?:•|▪|◦|\*|-|–)\s+') then out := out || '</tbody></table>'; in_table := false; end if;
    if in_list and ln !~ '^(?:•|▪|◦|\*|-|–)\s+' then out := out || '</ul>'; in_list := false; end if;
    if ln = '' then continue; end if;
    if ln ~ '^(?:•|▪|◦|\*|-|–)\s+' then
      if not in_list then out := out || '<ul>'; in_list := true; end if;
      out := out || '<li>' || public.manual_thesis_text_escape(regexp_replace(ln, '^(?:•|▪|◦|\*|-|–)\s+', '')) || '</li>';
      continue;
    end if;
    if position(E'\t' in lines[i]) > 0 then
      cells := regexp_split_to_array(btrim(lines[i]), E'\t+');
      row_html := '';
      if not in_table then
        out := out || '<table>' || case when caption is not null then '<caption>' || public.manual_thesis_text_escape(caption) || '</caption>' else '' end || '<thead><tr>';
        foreach c in array cells loop out := out || '<th>' || public.manual_thesis_text_escape(btrim(c)) || '</th>'; end loop;
        out := out || '</tr></thead><tbody>'; in_table := true; caption := null;
      else
        foreach c in array cells loop row_html := row_html || '<td>' || public.manual_thesis_text_escape(btrim(c)) || '</td>'; end loop;
        out := out || '<tr>' || row_html || '</tr>';
      end if;
      continue;
    end if;
    if caption is not null then out := out || '<p><strong>' || public.manual_thesis_text_escape(caption) || '</strong></p>'; caption := null; end if;
    if ln ~* '^table\s*\d+\s*[:.\-–—]' then
      j := i + 1;
      while j <= n and btrim(lines[j]) = '' loop j := j + 1; end loop;
      if j <= n and position(E'\t' in lines[j]) > 0 and btrim(lines[j]) !~ '^(?:•|▪|◦|\*|-|–)\s+' then caption := ln; continue; end if;
      out := out || '<p><strong>' || public.manual_thesis_text_escape(ln) || '</strong></p>';
      continue;
    end if;
    if ln ~* '^(figure|fig\.?)\s*\d*\s*[:.\-–—]' then
      out := out || '<figure data-manual-placeholder="1"><p>[Figure placeholder: insert image from the Image Gallery]</p><figcaption>'
        || public.manual_thesis_text_escape(regexp_replace(ln, '^(?:[Ff]igure|[Ff]ig\.?)\s*\d*\s*[:.\-–—]\s*', 'Figure 1 — ')) || '</figcaption></figure>';
      continue;
    end if;
    -- heading: short line, no closing punctuation, starts with a capital, not a numbered reference
    if char_length(ln) <= 80 and ln !~ '[.,;:?)]$' and ln ~ '^[A-Z]' and ln !~ '^\d' and array_length(regexp_split_to_array(ln,'\s+'),1) <= 10
       and (nxt = '' or prv = '' or i = 1 or array_length(regexp_split_to_array(ln,'\s+'),1) <= 3) then
      out := out || '<h2>' || public.manual_thesis_text_escape(ln) || '</h2>';
      continue;
    end if;
    out := out || '<p>' || public.manual_thesis_text_escape(ln) || '</p>';
  end loop;
  if in_table then out := out || '</tbody></table>'; end if;
  if in_list then out := out || '</ul>'; end if;
  if caption is not null then out := out || '<p><strong>' || public.manual_thesis_text_escape(caption) || '</strong></p>'; end if;
  return out;
end $$;

-- Split a stage text at standalone uppercase chapter headings. Returns (title, body) parts in order.
create or replace function public.manual_thesis_split_text(src text, default_title text) returns table(ord int, title text, body text) language plpgsql immutable set search_path = '' as $$
declare lines text[]; ln text; cur_title text := default_title; cur text := ''; k int := 0; i int;
  heads text := '^(INTRODUCTION|AIMS? AND OBJECTIVES(?: OF THE STUDY)?|REVIEW OF LITERATURE|MATERIALS AND METHODS|RESULTS|OBSERVATIONS(?: AND RESULTS)?|DISCUSSION|CONCLUSIONS?|SUMMARY|BIBLIOGRAPHY|REFERENCES|ANNEXURES?|LIST OF ABBREVIATIONS|ABBREVIATIONS|WRITTEN INFORMED CONSENT FORM|CASE SHEET PROFORMA|MASTER CHART|KEY TO MASTER CHART|ACKNOWLEDGEMENTS?|ABSTRACT)$';
begin
  lines := regexp_split_to_array(replace(coalesce(src,''), E'\r',''), E'\n');
  for i in 1..coalesce(array_length(lines,1),0) loop
    ln := btrim(lines[i]);
    if ln ~ heads then
      if btrim(cur) <> '' then k := k + 1; ord := k; title := cur_title; body := cur; return next; end if;
      cur_title := initcap(lower(ln)); cur := '';
      cur_title := replace(replace(replace(cur_title,' And ',' and '),' Of ',' of '),' The ',' the ');
    else
      cur := cur || lines[i] || E'\n';
    end if;
  end loop;
  if btrim(cur) <> '' then k := k + 1; ord := k; title := cur_title; body := cur; return next; end if;
end $$;

revoke all on function public.manual_thesis_text_escape(text) from public, anon, authenticated;
revoke all on function public.manual_thesis_text_to_html(text) from public, anon, authenticated;
revoke all on function public.manual_thesis_split_text(text, text) from public, anon, authenticated;

create or replace function public.manual_thesis_chapter_key(p_title text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(btrim(regexp_replace(lower(coalesce(p_title,'')), '[^a-z0-9]+', '-', 'g'), '-'), 80), ''), 'chapter') $$;
revoke all on function public.manual_thesis_chapter_key(text) from public, anon, authenticated;

-- Creates (once) the Manual Thesis project for a thesis request. Returns the project id.
create or replace function public.manual_thesis_ensure_project(p_request_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_req record; v_project uuid; v_owner uuid; v_studio uuid; v_name text;
  v_outline text[] := array['Introduction','Aims and Objectives','Review of Literature','Materials and Methods','Results',
    'Discussion','Conclusion','Summary','Bibliography','Written Informed Consent Form','Case Sheet Proforma','Annexures'];
  v_title text; v_key text; v_order int := 0; v_stage record; v_part record; v_html text; v_chapter uuid; v_default text;
begin
  select r.id, r.thesis_topic, r.student_id, r.service_type into v_req from public.thesis_requests r where r.id = p_request_id;
  if not found or v_req.service_type is distinct from 'Full Thesis Support' then return null; end if;
  select id into v_project from public.manual_thesis_projects where request_id = p_request_id;
  if v_project is not null then return v_project; end if;

  v_owner := coalesce((select user_id from public.admin_users where active order by created_at limit 1), auth.uid());
  if v_owner is null then return null; end if;
  select left(nullif(btrim(full_name), ''), 200) into v_name from public.profiles where id = v_req.student_id;

  insert into public.manual_thesis_projects (title, student_name, student_id, request_id, status, internal_notes, created_by)
  values (left(coalesce(nullif(btrim(v_req.thesis_topic), ''), 'Thesis'), 300), v_name, v_req.student_id, p_request_id, 'in_progress',
          'Created automatically when the student accepted the quotation.', v_owner)
  on conflict (request_id) where request_id is not null do nothing
  returning id into v_project;
  if v_project is null then
    select id into v_project from public.manual_thesis_projects where request_id = p_request_id;
    return v_project;
  end if;

  foreach v_title in array v_outline loop
    v_order := v_order + 10;
    insert into public.manual_thesis_chapters (project_id, chapter_key, title, sort_order, content_html, version_no, created_by)
    values (v_project, public.manual_thesis_chapter_key(v_title), v_title, v_order, '', 0, v_owner)
    on conflict (project_id, chapter_key) do nothing;
  end loop;

  -- Copy text already written for this request in Thesis Production Studio (latest approved, else latest version).
  select id into v_studio from public.production_projects where request_id = p_request_id order by created_at limit 1;
  if v_studio is not null then
    for v_stage in
      select s.stage_key, s.position, v.content
        from public.production_stages s
        join public.production_versions v on v.id = coalesce(s.approved_version_id,
             (select v2.id from public.production_versions v2 where v2.stage_id = s.id order by v2.version_no desc limit 1))
       where s.project_id = v_studio and btrim(coalesce(v.content, '')) <> ''
         and coalesce(v.content, '') !~* '^\s*TEST DRAFT'
       order by s.position
    loop
      v_default := case v_stage.stage_key
        when 'question_objectives' then 'Aims and Objectives' when 'literature_review' then 'Review of Literature'
        when 'methodology' then 'Materials and Methods' when 'sample_size_statistics' then 'Materials and Methods'
        when 'results' then 'Results' when 'discussion_conclusion' then 'Discussion' when 'final_compilation' then 'Bibliography'
        else 'Research Protocol (imported)' end;
      for v_part in select * from public.manual_thesis_split_text(v_stage.content, v_default) order by ord loop
        v_title := case
          when v_part.title ~* '^aims?( and objectives?)?( of the study)?$' then 'Aims and Objectives'
          when v_part.title ~* '^(references|bibliography)$' then 'Bibliography'
          when v_part.title ~* '^conclusions?$' then 'Conclusion'
          when v_part.title ~* '^annexures?$' then 'Annexures'
          when v_part.title ~* '^observations( and results)?$' then 'Results'
          else v_part.title end;
        v_key := public.manual_thesis_chapter_key(v_title);
        v_html := public.manual_thesis_text_to_html(v_part.body);
        if btrim(v_html) = '' then continue; end if;
        select id into v_chapter from public.manual_thesis_chapters where project_id = v_project and chapter_key = v_key;
        if v_chapter is null then
          v_order := v_order + 10;
          insert into public.manual_thesis_chapters (project_id, chapter_key, title, sort_order, content_html, version_no, created_by, archived_at)
          values (v_project, v_key, v_title, v_order, '', 0, v_owner,
                  case when v_title = 'Research Protocol (imported)' then now() end)
          returning id into v_chapter;
        end if;
        update public.manual_thesis_chapters
           set content_html = left(case when btrim(content_html) = '' then v_html else content_html || v_html end, 1000000),
               version_no = version_no + 1
         where id = v_chapter
         returning version_no, content_html into v_order, v_html;
        insert into public.manual_thesis_chapter_versions (chapter_id, version_no, title, content_html, change_note, saved_by)
        values (v_chapter, v_order, v_title, v_html, 'Imported from Thesis Production Studio (' || v_stage.stage_key || ')', v_owner);
        select max(sort_order) into v_order from public.manual_thesis_chapters where project_id = v_project;
      end loop;
    end loop;
  end if;
  return v_project;
end $$;
revoke all on function public.manual_thesis_ensure_project(uuid) from public, anon, authenticated;

-- Trigger: a thesis request accepted by the student (or moved on by an admin) gets its project.
-- Never blocks the request update: a failure is logged as a warning and the admin can retry.
create or replace function public.manual_thesis_request_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('accepted','in_progress','completed') and new.service_type = 'Full Thesis Support'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    begin
      perform public.manual_thesis_ensure_project(new.id);
    exception when others then
      raise warning 'Manual Thesis project could not be created for request %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end $$;
revoke all on function public.manual_thesis_request_trigger() from public, anon, authenticated;
drop trigger if exists manual_thesis_request_project on public.thesis_requests;
create trigger manual_thesis_request_project after insert or update of status on public.thesis_requests
  for each row execute function public.manual_thesis_request_trigger();

-- Admin action: create the project for a request now (for example after changing its service type).
create or replace function public.manual_thesis_project_for_request(p_request_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  return public.manual_thesis_ensure_project(p_request_id);
end $$;
revoke all on function public.manual_thesis_project_for_request(uuid) from public, anon;
grant execute on function public.manual_thesis_project_for_request(uuid) to authenticated;

-- Back-fill requests that were already accepted.
do $$
declare r record;
begin
  for r in select id from public.thesis_requests
            where status in ('accepted','in_progress','completed') and service_type = 'Full Thesis Support' order by created_at
  loop
    perform public.manual_thesis_ensure_project(r.id);
  end loop;
end $$;

commit;
