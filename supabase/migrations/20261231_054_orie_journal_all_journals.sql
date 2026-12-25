-- ORIE journal updates (migration 054): no administrator approval for articles from general journals.
-- Owner decision, 25 December 2026. The daily release now takes articles from every journal. For a general journal the
-- title must be about the eye, because PubMed's broad eye-disease match also returns unrelated papers (Parkinson
-- disease, dementia, rheumatology). Those are never shown to students unless an administrator publishes them.
-- The daily limit, the order (labelled studies first) and the 90-day window are unchanged.
begin;

create or replace function public.orie__journal_is_eye_article(p_journal text, p_title text) returns boolean
language sql immutable set search_path = '' as $$
  select public.orie__journal_is_eye_journal(p_journal)
    or coalesce(p_title, '') ~* '(\meyes?\M|\meyelid|ocular|ophthalm|\mretin(a|al|itis|opath|oblast|oschisis)|\mmacul(a|ar|opath)|cornea|kerat(itis|oconus|opath|ectom|oplast|otom|omileusis)|conjunctiv|glaucoma|cataract|phacoemuls|optic (nerve|neur|canal|disc)|amblyop|strabism|myopi|hyperopi|astigmat|presbyop|uveiti|uveal|scleritis|pterygi|lacrimal|blephar|vitre(ous|ct|or)|choroid(al|iti|er)|visual (acuity|field|impair)|low vision)'
$$;
revoke all on function public.orie__journal_is_eye_article(text, text) from public, anon, authenticated, service_role;

create or replace function public.orie__journal_release_daily() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_limit integer; v_done integer; v_id uuid; v_n integer := 0;
begin
  -- The row lock makes two lookups at the same moment share one daily limit.
  select daily_limit into v_limit from public.orie_journal_settings where id and auto_publish for update;
  if not found then return 0; end if;
  -- reviewed_by is empty for automatic publication; articles an administrator publishes do not use up the limit.
  select count(*) into v_done from public.orie_journal_items
   where status = 'published' and reviewed_by is null and (reviewed_at at time zone 'Asia/Kolkata')::date = public.ocued_today();
  for v_id in
    select j.id from public.orie_journal_items j
     where j.status = 'new' and public.orie__journal_is_eye_article(j.journal, j.title)
       and j.pub_date > public.ocued_today() - 90
     order by (j.pub_types && array['Randomized Controlled Trial','Meta-Analysis','Systematic Review','Practice Guideline','Guideline','Clinical Trial','Multicenter Study','Review']) desc,
              j.pub_date desc, j.pmid desc
     limit greatest(v_limit - v_done, 0)
  loop
    perform public.orie__journal_publish(v_id, null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.orie__journal_release_daily() from public, anon, authenticated, service_role;

commit;
