-- Admin Ask AI daily limit (migration 042).
select tests.anon();
select tests.check('ai chat: visitors cannot take AI questions',
  tests.try($q$select public.ocued_ai_chat_take_quota()$q$) <> 'OK');
select tests.login(tests.id('b1'));
select tests.check('ai chat: students cannot use the AI chat',
  tests.try($q$select public.ocued_ai_chat_take_quota()$q$) = '42501');
select tests.check('ai chat: students cannot read or write usage counts',
  tests.count($q$select 1 from public.ocued_ai_chat_usage$q$) = 0
  and tests.try($q$insert into public.ocued_ai_chat_usage(day, user_id, questions) values (current_date, auth.uid(), 0)$q$) <> 'OK');
select tests.login(tests.id('a1'));
select tests.check('ai chat: an administrator takes one question and sees how many are left',
  tests.val($q$select public.ocued_ai_chat_take_quota()$q$)::int = 59
  and tests.val($q$select public.ocued_ai_chat_take_quota()$q$)::int = 58);
select tests.check('ai chat: administrators cannot change the counts directly',
  tests.try($q$update public.ocued_ai_chat_usage set questions = 0$q$) <> 'OK' or tests.val($q$select sum(questions)::text from public.ocued_ai_chat_usage$q$) = '2');
select tests.superuser();
update public.ocued_ai_chat_usage set questions = 60 where user_id = tests.id('a1');
select tests.login(tests.id('a1'));
select tests.check('ai chat: the shared daily limit stops further questions',
  tests.try($q$select public.ocued_ai_chat_take_quota()$q$) = 'P0001');
select tests.superuser();
delete from public.ocued_ai_chat_usage;
