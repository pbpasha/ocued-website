-- OcuEd REAL PostgreSQL RLS / privilege tests.
-- Every assertion states the SECURE expectation. Run against migration 001 alone,
-- failures are evidence of 001's weaknesses; against 001+002(+003) all must pass.
-- tests.id('xx') maps a short name to the fixed UUIDs used in seed.sql.
create or replace function tests.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || lpad(p, 2, '0'))::uuid
$$;
grant execute on function tests.id(text) to anon, authenticated;

-- =====================================================================
-- [Quiz answer protection]  (finding F1)
-- =====================================================================
-- Daily window (migration 034): the released question went live at midnight today (India), so it is live now
-- whatever time the tests run; one question ended yesterday and one opens later.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quiz_questions' and column_name = 'live_time') then
    update public.quiz_questions set publish_date = public.ocued_today(), live_time = '00:00' where id = tests.id('e1');
    insert into public.quiz_questions(id, question, option_a, option_b, option_c, option_d, correct_option, explanation, publish_date, live_time, published) values
      (tests.id('e4'), 'Ended question', 'a', 'b', 'c', 'd', 'D', 'ended key', public.ocued_today() - 2, '00:00', true),
      (tests.id('e5'), 'Later question', 'a', 'b', 'c', 'd', 'D', 'later key', public.ocued_today() + 1, '00:00', true);
  end if;
  -- Previous quizzes (migration 040): e4 ended before the archive started; e6 closed yesterday and is in the archive.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quiz_questions' and column_name = 'in_archive') then
    update public.quiz_questions set in_archive = false where id = tests.id('e4');
    insert into public.quiz_questions(id, question, option_a, option_b, option_c, option_d, correct_option, explanation, publish_date, live_time, published, in_archive) values
      (tests.id('e6'), 'Archived question', 'a', 'b', 'c', 'd', 'C', 'archived key', public.ocued_today() - 1, '00:00', true, true);
  end if;
end $$;
select tests.anon();
select tests.check('quiz: anon cannot read correct_option from quiz_questions',
  tests.count($q$select correct_option from public.quiz_questions$q$) <= 0,
  'rows=' || tests.count($q$select correct_option from public.quiz_questions$q$));
select tests.check('quiz: anon cannot read explanation from quiz_questions',
  tests.count($q$select explanation from public.quiz_questions where explanation like 'SECRET%'$q$) <= 0);
select tests.check('quiz: anon lists exactly the released question via ocued_released_quiz()',
  tests.count($q$select * from public.ocued_released_quiz(5)$q$) = 1,
  'rows=' || tests.count($q$select * from public.ocued_released_quiz(5)$q$));
select tests.check('quiz: ocued_released_quiz() has no correct_option column',
  tests.try($q$select correct_option from public.ocued_released_quiz(5)$q$) <> 'OK');
select tests.check('quiz: ocued_released_quiz() has no explanation column',
  tests.try($q$select explanation from public.ocued_released_quiz(5)$q$) <> 'OK');
select tests.check('quiz window: a question whose 24 hours have passed is no longer shown',
  tests.count($q$select 1 from public.ocued_released_quiz(20) where id = tests.id('e4')$q$) = 0);
select tests.check('quiz window: a scheduled question is not shown before it goes live',
  tests.count($q$select 1 from public.ocued_released_quiz(20) where id = tests.id('e5')$q$) = 0);
select tests.check('quiz window: the live question reports when it closes (24 hours after going live)',
  tests.val($q$select (live_until - live_from = interval '24 hours')::text from public.ocued_released_quiz(5) where id = tests.id('e1')$q$) = 'true');
select tests.check('quiz window: the next scheduled go-live time is available (time only)',
  tests.val($q$select (public.ocued_next_quiz_at() = public.ocued_quiz_live_from(public.ocued_today() + 1, '00:00'))::text$q$) = 'true');
select tests.check('quiz window: 9:00 am India is 03:30 UTC',
  tests.val($q$select to_char(public.ocued_quiz_live_from(date '2027-01-05', '09:00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI')$q$) = '2027-01-05 03:30');
select tests.check('previous quizzes: yesterday''s closed quiz is listed by date; the pre-archive day is not',
  tests.count($q$select 1 from public.ocued_quiz_archive_days() where quiz_date = public.ocued_today() - 1$q$) = 1
  and tests.count($q$select 1 from public.ocued_quiz_archive_days() where quiz_date = public.ocued_today() - 2$q$) = 0
  and tests.count($q$select 1 from public.ocued_quiz_archive_days() where quiz_date >= public.ocued_today()$q$) = 0);
select tests.check('previous quizzes: a day''s questions come without the answer key or explanation',
  tests.count($q$select 1 from public.ocued_archived_quiz(public.ocued_today() - 1) where id = tests.id('e6')$q$) = 1
  and tests.try($q$select correct_option from public.ocued_archived_quiz(public.ocued_today() - 1)$q$) <> 'OK'
  and tests.try($q$select explanation from public.ocued_archived_quiz(public.ocued_today() - 1)$q$) <> 'OK');
select tests.check('previous quizzes: live and scheduled questions are not in the archive',
  tests.count($q$select 1 from public.ocued_archived_quiz(public.ocued_today())$q$) = 0
  and tests.count($q$select 1 from public.ocued_archived_quiz(public.ocued_today() + 1)$q$) = 0);
select tests.check('quiz: visitors (not signed in) cannot answer — attempts belong to a person',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e1'), 'B')$q$) <> 'OK');
select tests.login(tests.id('b1'));
select tests.check('quiz: future question cannot be checked (no early answer key)',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e2'), 'A')$q$) = 'P0002');
select tests.check('quiz: unpublished question cannot be checked',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e3'), 'A')$q$) = 'P0002');
select tests.check('quiz: invalid option rejected',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e1'), 'Z')$q$) = '22023');
select tests.check('quiz window: a closed question that is not in the archive cannot be answered',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e4'), 'D')$q$) = 'P0002');
select tests.check('quiz window: a scheduled question cannot be answered before it opens',
  tests.try($q$select * from public.ocued_check_quiz_answer(tests.id('e5'), 'D')$q$) = 'P0002');
select tests.check('quiz: no attempt is recorded for refused answers',
  tests.count($q$select 1 from public.quiz_attempts$q$) = 0);
select tests.check('quiz: first answer (wrong, A) is marked incorrect and the key is revealed',
  tests.val($q$select (not correct)::text || correct_option from public.ocued_check_quiz_answer(tests.id('e1'), 'A')$q$) = 'trueB');
select tests.check('quiz: a second try with the right answer still returns the first (final) result',
  tests.val($q$select correct::text from public.ocued_check_quiz_answer(tests.id('e1'), 'B')$q$) = 'false');
select tests.check('quiz: exactly one attempt is stored, with the first answer',
  tests.val($q$select count(*)::text || string_agg(answer, '') from public.quiz_attempts$q$) = '1A');
select tests.check('quiz: the student sees their own attempt with the key',
  tests.val($q$select answer || correct_option || correct::text from public.ocued_my_quiz_attempts()$q$) = 'ABfalse');
select tests.check('quiz: students cannot write attempts directly',
  tests.try($q$insert into public.quiz_attempts(question_id, student_id, answer, correct) values (tests.id('e1'), tests.id('b1'), 'B', true)$q$) <> 'OK'
  and tests.try($q$update public.quiz_attempts set answer = 'B', correct = true$q$) <> 'OK'
  and tests.try($q$delete from public.quiz_attempts$q$) <> 'OK');
select tests.check('quiz: attempt unchanged after the refused writes',
  tests.val($q$select answer from public.quiz_attempts$q$) = 'A');
select tests.check('previous quizzes: a closed question in the archive can be answered once, then shows the key',
  tests.val($q$select correct::text || correct_option from public.ocued_check_quiz_answer(tests.id('e6'), 'C')$q$) = 'trueC'
  and tests.val($q$select correct::text from public.ocued_check_quiz_answer(tests.id('e6'), 'A')$q$) = 'true'
  and tests.count($q$select 1 from public.quiz_attempts where question_id = tests.id('e6')$q$) = 1);
select tests.login(tests.id('b2'));
select tests.check('quiz: another student does not see the first student''s attempt',
  tests.count($q$select 1 from public.quiz_attempts$q$) = 0 and tests.count($q$select 1 from public.ocued_my_quiz_attempts()$q$) = 0);
select tests.check('quiz: another student gets their own single attempt (right answer B)',
  tests.val($q$select correct::text from public.ocued_check_quiz_answer(tests.id('e1'), 'b')$q$) = 'true');
select tests.login(tests.id('b1'));
select tests.check('quiz: student cannot read answer keys from quiz_questions',
  tests.count($q$select correct_option from public.quiz_questions$q$) <= 0);
select tests.check('quiz: student cannot insert quiz questions',
  tests.try($q$insert into public.quiz_questions(question, option_a, option_b, option_c, option_d, correct_option) values ('x','a','b','c','d','A')$q$) <> 'OK');
select tests.login(tests.id('a1'));
select tests.check('quiz: admin reads all questions including keys',
  tests.count($q$select correct_option from public.quiz_questions$q$) >= 3 and tests.count($q$select 1 from public.quiz_questions where correct_option is null$q$) = 0);

-- =====================================================================
-- [Cross-student isolation]  (student b1 vs student b2)
-- =====================================================================
select tests.login(tests.id('b1'));
select tests.check('isolation: student sees only own thesis requests',
  tests.count($q$select 1 from public.thesis_requests$q$) = 2
  and tests.count($q$select 1 from public.thesis_requests where student_id = tests.id('b2')$q$) = 0);
select tests.check('isolation: student cannot read another student''s profile',
  tests.count($q$select 1 from public.profiles where id = tests.id('b2')$q$) = 0);
select tests.check('isolation: student sees only own PUBLISHED progress updates',
  tests.count($q$select 1 from public.thesis_updates$q$) = 1);
select tests.check('isolation: student cannot read another student''s messages',
  tests.count($q$select 1 from public.thesis_messages where request_id = tests.id('c2')$q$) = 0
  and tests.count($q$select 1 from public.thesis_messages where request_id = tests.id('c1')$q$) = 1);
select tests.check('isolation: student cannot read another student''s payments',
  tests.count($q$select 1 from public.payments where request_id = tests.id('c2')$q$) = 0
  and tests.count($q$select 1 from public.payments$q$) = 2);
select tests.check('isolation: student cannot message on another student''s request',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c2'), 'student', tests.id('b1'), 'x')$q$) = '42501');
select tests.check('isolation: student cannot update another student''s request',
  tests.affected($q$update public.thesis_requests set thesis_topic = 'hacked' where id = tests.id('c2')$q$) <= 0);

-- =====================================================================
-- [Messaging: impersonation and tampering]  (findings F6, F11)
-- =====================================================================
select tests.login(tests.id('b1'));
select tests.check('messages: student cannot post as sender_role admin',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c1'), 'admin', tests.id('b1'), 'x')$q$) <> 'OK');
select tests.check('messages: student cannot post with another sender_id',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c1'), 'student', tests.id('a1'), 'x')$q$) <> 'OK');
select tests.check('messages: student cannot pre-mark a message as read',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body, admin_read) values (tests.id('c1'), 'student', tests.id('b1'), 'x', true)$q$) <> 'OK');
select tests.check('messages: student cannot back-date created_at',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body, created_at) values (tests.id('c1'), 'student', tests.id('b1'), 'x', '2020-01-01')$q$) <> 'OK');
select tests.check('messages: student can send a normal message on own request',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, kind, body) values (tests.id('c1'), 'student', tests.id('b1'), 'change_request', 'Please revise chapter 2')$q$) = 'OK');
select tests.check('messages: student cannot edit messages',
  tests.affected($q$update public.thesis_messages set body = 'edited' where id = tests.id('f1')$q$) <= 0);
select tests.check('messages: student cannot delete messages',
  tests.affected($q$delete from public.thesis_messages where id = tests.id('f1')$q$) <= 0);
select tests.check('messages: student cannot mark messages read',
  tests.affected($q$update public.thesis_messages set admin_read = true where request_id = tests.id('c1')$q$) <= 0);
select tests.login(tests.id('a1'));
select tests.check('messages: admin cannot post as a student',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c1'), 'student', tests.id('b1'), 'fake student message')$q$) <> 'OK');
select tests.check('messages: admin cannot post under another sender_id',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c1'), 'admin', tests.id('b2'), 'x')$q$) <> 'OK');
select tests.check('messages: admin can reply as themselves',
  tests.try($q$insert into public.thesis_messages(request_id, sender_role, sender_id, body) values (tests.id('c1'), 'admin', tests.id('a1'), 'Reply')$q$) = 'OK');
select tests.check('messages: admin cannot rewrite a student''s message body',
  tests.affected($q$update public.thesis_messages set body = 'rewritten' where id = tests.id('f1')$q$) <= 0);
select tests.check('messages: admin cannot delete messages',
  tests.affected($q$delete from public.thesis_messages where id = tests.id('f2')$q$) <= 0);
select tests.check('messages: admin can mark student messages read (unread handling)',
  tests.affected($q$update public.thesis_messages set admin_read = true where request_id = tests.id('c1') and sender_role = 'student' and admin_read = false$q$) >= 1);
select tests.login(tests.id('b1'));
select tests.check('messages: unread flag change is not visible as an edit to the body',
  tests.val($q$select body from public.thesis_messages where id = tests.id('f1')$q$) = 's1 question');

-- =====================================================================
-- [Progress updates]  (requirement B)
-- =====================================================================
select tests.login(tests.id('b1'));
select tests.check('updates: student cannot create progress updates',
  tests.try($q$insert into public.thesis_updates(request_id, title, visible_to_student) values (tests.id('c1'), 'fake', true)$q$) <> 'OK');
select tests.check('updates: student cannot publish an internal draft',
  tests.affected($q$update public.thesis_updates set visible_to_student = true where id = tests.id('72')$q$) <= 0);
select tests.check('updates: student cannot delete updates',
  tests.affected($q$delete from public.thesis_updates where id = tests.id('71')$q$) <= 0);
select tests.login(tests.id('a1'));
select tests.check('updates: admin can post an update',
  tests.try($q$insert into public.thesis_updates(request_id, stage, progress, title) values (tests.id('c1'), 'writing', 70, 'Chapter 3')$q$) = 'OK');
select tests.check('updates: admin cannot forge created_by',
  tests.try($q$insert into public.thesis_updates(request_id, title, created_by) values (tests.id('c1'), 'x', tests.id('b2'))$q$) <> 'OK');

-- =====================================================================
-- [thesis_requests guard]  (finding F4)
-- A permissive "students update own request" policy is plausible on the live
-- table (unknown). The guard must hold even if one exists.
-- =====================================================================
select tests.superuser();
create policy "TEST risky student update own request" on public.thesis_requests
  for update to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
-- 004 limits client UPDATE columns; grant one non-financial column for this probe only.
grant update (requirements) on public.thesis_requests to authenticated;
select tests.login(tests.id('b1'));
select tests.check('guard: student cannot self-accept by setting status directly',
  tests.affected($q$update public.thesis_requests set status = 'accepted' where id = tests.id('c1')$q$) <= 0);
select tests.check('guard: student cannot lower their own quotation',
  tests.affected($q$update public.thesis_requests set quotation = 1 where id = tests.id('c1')$q$) <= 0);
select tests.check('guard: student can still edit non-financial fields if a policy allows it',
  tests.affected($q$update public.thesis_requests set requirements = 'more detail' where id = tests.id('c3')$q$) = 1);
select tests.superuser();
drop policy "TEST risky student update own request" on public.thesis_requests;
revoke update (requirements) on public.thesis_requests from authenticated;
do $$ begin if to_regclass('public.production_projects') is null then grant update on public.thesis_requests to authenticated; end if; end $$;  -- 001-only mode: restore default
select tests.login(tests.id('b1'));
select tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic, status, quotation) values (tests.id('b1'), 'x', 'guard forged insert', 'accepted', 1)$q$);
select tests.check('guard: a student request sent as accepted is stored as submitted',
  coalesce(tests.val($q$select status from public.thesis_requests where thesis_topic = 'guard forged insert'$q$), 'refused (004 column grants)') in ('submitted', 'refused (004 column grants)'));
select tests.check('guard: a student request sent with a quotation is stored without one',
  tests.val($q$select coalesce(quotation::text, 'null') from public.thesis_requests where thesis_topic = 'guard forged insert'$q$) is distinct from '1.00');
select tests.superuser();
alter table public.thesis_requests alter column status set default 'pending';
select tests.login(tests.id('b1'));
select tests.check('guard: student request works whatever the live status default is (default pending -> submitted)',
  tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic) values (tests.id('b1'), 'x', 'guard default test')$q$) = 'OK'
  and tests.val($q$select status from public.thesis_requests where thesis_topic = 'guard default test'$q$) = 'submitted');
select tests.superuser();
alter table public.thesis_requests alter column status set default 'submitted';
select tests.login(tests.id('b1'));
select tests.check('guard: student cannot create a request for another student',
  tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic) values (tests.id('b2'), 'x', 'y')$q$) <> 'OK');
select tests.check('guard: normal student request is accepted with status submitted',
  tests.try($q$insert into public.thesis_requests(student_id, service_type, thesis_topic) values (tests.id('b1'), 'Synopsis Preparation', 'Guard test topic')$q$) = 'OK'
  and tests.val($q$select status from public.thesis_requests where thesis_topic = 'Guard test topic'$q$) = 'submitted');

-- =====================================================================
-- [Quotation RPC]  (finding F5)
-- =====================================================================
select tests.check('rpc: anon has no EXECUTE on respond_to_quotation',
  not exists (select 1 from pg_proc p where p.proname = 'respond_to_quotation'
              and has_function_privilege('anon', p.oid, 'execute')));
select tests.anon();
select tests.check('rpc: anon call is refused',
  tests.try($q$select public.respond_to_quotation(tests.id('c1'), true)$q$) <> 'OK');
select tests.login(tests.id('b1'));
select tests.check('rpc: student cannot respond to another student''s quotation',
  tests.try($q$select public.respond_to_quotation(tests.id('c2'), true)$q$) = '42501');
select tests.check('rpc: stale amount rejected (quotation changed since the student saw it)',
  tests.try($q$select public.respond_to_quotation(tests.id('c1'), true, null, 7000)$q$) = '22023'
  and tests.val($q$select status from public.thesis_requests where id = tests.id('c1')$q$) = 'quoted');
select tests.check('rpc: no response possible while request is only submitted',
  tests.try($q$select public.respond_to_quotation(tests.id('c3'), false, 'x')$q$) = '22023');
select tests.check('rpc: student accepts own quotation at the amount shown',
  tests.val($q$select public.respond_to_quotation(tests.id('c1'), true, 'Thanks', 8000)$q$) = 'accepted');
select tests.check('rpc: accepted amount and response time are recorded',
  tests.val($q$select quotation_accepted_amount::int::text || ':' || (quotation_responded_at is not null)::text from public.thesis_requests where id = tests.id('c1')$q$) = '8000:true');
select tests.check('rpc: acceptance message recorded as the student',
  tests.count($q$select 1 from public.thesis_messages where request_id = tests.id('c1') and sender_role = 'student' and body like 'Quotation of INR 8000% accepted%'$q$) = 1);
select tests.check('rpc: cannot accept twice',
  tests.try($q$select public.respond_to_quotation(tests.id('c1'), true)$q$) = '22023');
select tests.login(tests.id('a1'));
select tests.check('rpc: admin may revise the quotation later without losing the accepted amount',
  tests.affected($q$update public.thesis_requests set quotation = 9000 where id = tests.id('c1')$q$) = 1
  and tests.val($q$select quotation_accepted_amount::int::text from public.thesis_requests where id = tests.id('c1')$q$) = '8000');
select tests.check('audit: quotation/status changes are logged',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'thesis_requests' and row_id = tests.id('c1')$q$) >= 2);
select tests.login(tests.id('b1'));
select tests.check('audit: students cannot read the audit log',
  tests.count($q$select 1 from public.ocued_audit_log$q$) <= 0);
select tests.check('audit: students cannot write to the audit log',
  tests.try($q$insert into public.ocued_audit_log(table_name, action) values ('payments', 'fake')$q$) <> 'OK');

-- =====================================================================
-- [Payments]  (findings F7, F8)
-- =====================================================================
select tests.login(tests.id('b1'));
select tests.check('payments: student cannot record a payment',
  tests.try($q$insert into public.payments(request_id, amount, status) values (tests.id('c1'), 99999, 'received')$q$) <> 'OK');
select tests.check('payments: student cannot change a payment',
  tests.affected($q$update public.payments set amount = 1 where id = tests.id('d1')$q$) <= 0);
select tests.check('payments: student cannot void a payment',
  tests.try($q$select public.ocued_void_payment(tests.id('d1'), 'mine now')$q$) <> 'OK');
select tests.login(tests.id('a1'));
select tests.check('payments: admin records a payment',
  tests.try($q$insert into public.payments(request_id, amount, status, method) values (tests.id('c1'), 3000, 'received', 'UPI')$q$) = 'OK');
select tests.check('payments: admin cannot forge created_by',
  tests.try($q$insert into public.payments(request_id, amount, created_by) values (tests.id('c1'), 1, tests.id('b1'))$q$) <> 'OK');
select tests.check('payments: admin cannot delete a payment record',
  tests.affected($q$delete from public.payments where id = tests.id('d3')$q$) <= 0
  and tests.count($q$select 1 from public.payments where id = tests.id('d3')$q$) = 1);
select tests.check('payments: admin cannot silently change an amount',
  tests.affected($q$update public.payments set amount = 1 where id = tests.id('d1')$q$) <= 0
  and tests.val($q$select amount::int::text from public.payments where id = tests.id('d1')$q$) = '5000');
select tests.check('payments: void needs a reason',
  tests.try($q$select public.ocued_void_payment(tests.id('d3'), '')$q$) = '22023');
select tests.check('payments: admin voids a mistaken payment with a reason',
  tests.try($q$select public.ocued_void_payment(tests.id('d3'), 'Duplicate entry')$q$) = 'OK'
  and tests.val($q$select (voided_at is not null)::text || void_reason from public.payments where id = tests.id('d3')$q$) = 'trueDuplicate entry');
select tests.check('payments: a voided payment cannot be voided again',
  tests.try($q$select public.ocued_void_payment(tests.id('d3'), 'again')$q$) = 'P0002');
select tests.check('audit: payment insert and void are logged',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'payments' and row_id = tests.id('d3') and action = 'void'$q$) = 1);
select tests.login(tests.id('b1'));
select tests.check('payments: student sees the voided record (transparency)',
  tests.val($q$select (voided_at is not null)::text from public.payments where id = tests.id('d3')$q$) = 'true');

-- =====================================================================
-- [Published content visibility]
-- =====================================================================
select tests.anon();
select tests.check('content: anon sees published digest only',
  tests.count($q$select 1 from public.digest_posts$q$) = 1);
select tests.check('content: anon sees published conferences only',
  tests.count($q$select 1 from public.conferences$q$) = 1);
select tests.check('content: anon cannot write conferences',
  tests.try($q$insert into public.conferences(name, start_date) values ('spam', current_date)$q$) <> 'OK');
select tests.login(tests.id('b1'));
select tests.check('content: student cannot publish a draft digest post',
  tests.affected($q$update public.digest_posts set published = true$q$) <= 0);
select tests.check('content: student cannot delete conferences',
  tests.affected($q$delete from public.conferences$q$) <= 0);

-- =====================================================================
-- [Grants and SECURITY DEFINER hygiene]  (findings F2, F3, F9)
-- =====================================================================
select tests.superuser();
select tests.check('grants: anon has no write privilege on thesis_messages / payments / thesis_updates',
  not (has_table_privilege('anon', 'public.thesis_messages', 'INSERT')
    or has_table_privilege('anon', 'public.payments', 'INSERT')
    or has_table_privilege('anon', 'public.thesis_updates', 'UPDATE')
    or has_table_privilege('anon', 'public.payments', 'DELETE')));
select tests.check('grants: anon has no table privilege on quiz_questions',
  not has_table_privilege('anon', 'public.quiz_questions', 'SELECT'));
select tests.check('grants: authenticated has no TRUNCATE on OcuEd tables (TRUNCATE bypasses RLS)',
  not (has_table_privilege('authenticated', 'public.payments', 'TRUNCATE')
    or has_table_privilege('authenticated', 'public.thesis_messages', 'TRUNCATE')));
select tests.check('grants: authenticated has no client DELETE on payments',
  not has_table_privilege('authenticated', 'public.payments', 'DELETE'));
select tests.check('grants: anon cannot execute ocued_owns_request()',
  not has_function_privilege('anon', 'public.ocued_owns_request(uuid)', 'execute'));
select tests.check('definer: every OcuEd SECURITY DEFINER function pins search_path to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prosecdef
                and (p.proname like 'ocued%' or p.proname = 'respond_to_quotation')
                and not coalesce(p.proconfig, '{}') @> array['search_path=""']),
  (select string_agg(p.proname || '=' || coalesce(array_to_string(p.proconfig, ','), 'none'), '; ')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (p.proname like 'ocued%' or p.proname = 'respond_to_quotation')
      and not coalesce(p.proconfig, '{}') @> array['search_path=""']));
select tests.check('definer: audit writer is not callable by API roles',
  to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)') is not null
  and not has_function_privilege('authenticated', 'public.ocued_audit_write(text,uuid,text,jsonb,jsonb)', 'execute'));

-- Last: deleting a thesis request must not silently destroy its payment history.
-- ON DELETE RESTRICT reports 23001 on PostgreSQL 18 and 23503 on 14-17; both mean the delete was blocked.
select tests.check('payments: deleting a thesis request cannot cascade-delete its payments',
  tests.try($q$delete from public.thesis_requests where id = tests.id('c2')$q$) in ('23001','23503')
  and tests.count($q$select 1 from public.payments where id = tests.id('d2')$q$) = 1,
  'delete SQLSTATE=' || tests.try($q$delete from public.thesis_requests where id = tests.id('c2')$q$)
  || ', payment rows=' || tests.count($q$select 1 from public.payments where id = tests.id('d2')$q$));
