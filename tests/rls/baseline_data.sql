-- "Existing website" data, inserted on the live-like baseline BEFORE any OcuEd migration.
-- Used by run_rls_tests.sh --deploy-file to prove the deploy (and the rollback) keep it intact.
-- Fixed UUIDs: legacy students 91, 92 · legacy requests 93-95.
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000091', 'legacy1@example.test', '{"full_name": "Legacy One"}'),
  ('00000000-0000-0000-0000-000000000092', 'legacy2@example.test', '{"full_name": "Legacy Two"}');
update public.profiles set mobile = '+910000000001', course = 'MS', college = 'Legacy College', university = 'Legacy University'
 where id = '00000000-0000-0000-0000-000000000091';
insert into public.thesis_requests(id, student_id, service_type, thesis_topic, requirements, deadline, status, quotation) values
  ('00000000-0000-0000-0000-000000000093', '00000000-0000-0000-0000-000000000091', 'Full Thesis Support', 'Legacy topic', 'legacy notes', '2027-01-31', 'submitted', null),
  ('00000000-0000-0000-0000-000000000094', '00000000-0000-0000-0000-000000000091', 'Statistical Analysis', 'Legacy quoted', null, null, 'quoted', 4500),
  ('00000000-0000-0000-0000-000000000095', '00000000-0000-0000-0000-000000000092', 'Synopsis Preparation', 'Legacy odd status', null, null, 'pending', null);
