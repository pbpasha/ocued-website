-- Test data (inserted as the database owner, after the migrations).
-- Fixed UUIDs:  admin a1 · students b1, b2 · requests c1–c3 · payments d1–d3
--               quiz e1–e3 · messages f1–f2 · updates 71–73
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 's2@example.test');
insert into public.admin_users(user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.profiles(id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'Student One', 's1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'Student Two', 's2@example.test')
on conflict (id) do update set full_name = excluded.full_name;  -- rows already created by on_auth_user_created

insert into public.thesis_requests(id, student_id, service_type, thesis_topic, status, quotation) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Full Thesis Support', 'Glaucoma', 'quoted', 8000),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b2', 'Statistical Analysis', 'Cornea', 'quoted', 5000),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b1', 'Synopsis Preparation', 'Retina', 'submitted', null);

insert into public.thesis_updates(id, request_id, stage, progress, title, visible_to_student) values
  ('00000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-0000000000c1', 'synopsis', 30, 'Published to s1', true),
  ('00000000-0000-0000-0000-000000000072', '00000000-0000-0000-0000-0000000000c1', 'analysis', 60, 'Internal draft', false),
  ('00000000-0000-0000-0000-000000000073', '00000000-0000-0000-0000-0000000000c2', 'intake', 5, 'Published to s2', true);

insert into public.thesis_messages(id, request_id, sender_role, sender_id, body) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'student', '00000000-0000-0000-0000-0000000000b1', 's1 question'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c2', 'student', '00000000-0000-0000-0000-0000000000b2', 's2 private question');

insert into public.payments(id, request_id, amount, status) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 5000, 'received'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', 2000, 'received'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c1', 100, 'pending');

insert into public.quiz_questions(id, question, option_a, option_b, option_c, option_d, correct_option, explanation, publish_date, published) values
  ('00000000-0000-0000-0000-0000000000e1', 'Superior oblique nerve?', 'III', 'IV', 'VI', 'V', 'B', 'SECRET explanation: trochlear', current_date - 1, true),
  ('00000000-0000-0000-0000-0000000000e2', 'Future question', 'a', 'b', 'c', 'd', 'A', 'future key', current_date + 3, true),
  ('00000000-0000-0000-0000-0000000000e3', 'Unpublished question', 'a', 'b', 'c', 'd', 'C', 'draft key', current_date - 1, false);

insert into public.digest_posts(title, body, publish_date, published) values
  ('Published pearl', 'RAPD', current_date - 1, true),
  ('Draft post', 'hidden', current_date - 1, false);
insert into public.conferences(name, start_date, published) values
  ('Published conference', current_date + 30, true),
  ('Draft conference', current_date + 40, false);
