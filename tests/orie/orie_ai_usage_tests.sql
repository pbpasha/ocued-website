-- ORIE AI Council usage log (migration 041): admin-only, append-only, no text stored, daily counts.
select tests.superuser();
delete from public.orie_ai_usage;
select tests.anon();
select tests.check('ai usage: anonymous visitors cannot record or read usage',
  tests.try($q$select public.orie_ai_record_usage('gemini', 'm', 'presentation', 'draft', 'ok', 10, 10, null)$q$) <> 'OK'
  and tests.try($q$select public.orie_ai_usage_today()$q$) <> 'OK'
  and tests.try($q$select count(*) from public.orie_ai_usage$q$) <> 'OK');
select tests.login('00000000-0000-0000-0000-0000000000b1');
select tests.check('ai usage: a student cannot record or read usage',
  tests.try($q$select public.orie_ai_record_usage('gemini', 'm', 'presentation', 'draft', 'ok', 10, 10, null)$q$) <> 'OK'
  and tests.try($q$select public.orie_ai_usage_today()$q$) <> 'OK'
  and tests.count($q$select 1 from public.orie_ai_usage$q$) = 0);
select tests.login('00000000-0000-0000-0000-0000000000a1');
select tests.check('ai usage: an administrator records calls',
  tests.try($q$select public.orie_ai_record_usage('gemini', 'gemini-flash-latest', 'presentation', 'draft', 'ok', 1200, 800, null)$q$) = 'OK'
  and tests.try($q$select public.orie_ai_record_usage('gemini', 'gemini-flash-latest', 'presentation', 'synthesize', 'error', 1200, 0, 'quota')$q$) = 'OK'
  and tests.try($q$select public.orie_ai_record_usage('groq', 'openai/gpt-oss-120b', 'ideas', 'draft', 'ok', 500, 400, null)$q$) = 'OK');
select tests.check('ai usage: today''s counts per provider include failed calls',
  tests.val($q$select public.orie_ai_usage_today()->>'gemini'$q$) = '2' and tests.val($q$select public.orie_ai_usage_today()->>'groq'$q$) = '1');
select tests.check('ai usage: unknown providers, tasks and error kinds are refused',
  tests.try($q$select public.orie_ai_record_usage('paid-ai', 'x', 'presentation', 'draft', 'ok', 1, 1, null)$q$) <> 'OK'
  and tests.try($q$select public.orie_ai_record_usage('groq', 'x', 'write-anything', 'draft', 'ok', 1, 1, null)$q$) <> 'OK'
  and tests.try($q$select public.orie_ai_record_usage('groq', 'x', 'ideas', 'draft', 'error', 1, 1, 'whatever')$q$) <> 'OK');
select tests.check('ai usage: the log is append-only for administrators too',
  tests.try($q$update public.orie_ai_usage set status = 'ok'$q$) <> 'OK' or tests.affected($q$update public.orie_ai_usage set status = 'ok'$q$) = 0);
select tests.check('ai usage: rows cannot be deleted or inserted directly',
  (tests.try($q$delete from public.orie_ai_usage$q$) <> 'OK' or tests.affected($q$delete from public.orie_ai_usage$q$) = 0)
  and tests.try($q$insert into public.orie_ai_usage(provider, task, stage, status) values ('groq', 'ideas', 'draft', 'ok')$q$) <> 'OK');
select tests.check('ai usage: the caller is recorded from the login, not from arguments',
  (select bool_and(created_by = '00000000-0000-0000-0000-0000000000a1') from public.orie_ai_usage));
select tests.superuser();
select tests.check('ai usage: the table has no column that could hold prompt or answer text',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'orie_ai_usage'
              and column_name ~ '(prompt|answer|text|topic|content|body|key)'));
insert into public.orie_ai_usage(created_by, provider, task, stage, status, created_at)
  values ('00000000-0000-0000-0000-0000000000a1', 'groq', 'ideas', 'draft', 'ok', now() - interval '2 days');
select tests.login('00000000-0000-0000-0000-0000000000a1');
select tests.check('ai usage: old rows excluded from the daily count',
  tests.val($q$select public.orie_ai_usage_today()->>'groq'$q$) = '1');
select tests.superuser();
select tests.login('00000000-0000-0000-0000-0000000000a1');
select tests.check('ai usage (042): AI help calls are recorded and counted',
  tests.try($q$select public.orie_ai_record_usage('gemini', 'gemini-flash-latest', 'assist', 'chapter_draft', 'ok', 900, 700, null)$q$) = 'OK'
  and tests.try($q$select public.orie_ai_record_usage('groq', 'x', 'assist', 'write_anything', 'ok', 1, 1, null)$q$) <> 'OK');
select tests.superuser();
