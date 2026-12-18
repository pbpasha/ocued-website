-- Deleting thesis requests (migration 041).
select tests.superuser();
insert into public.thesis_requests(id, student_id, service_type, thesis_topic, status) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', 'Synopsis Preparation', 'Delete me', 'submitted'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b1', 'Full Thesis Support', 'Has a payment', 'completed');
insert into public.thesis_messages(request_id, sender_role, sender_id, body) values
  ('00000000-0000-0000-0000-0000000000d1', 'student', '00000000-0000-0000-0000-0000000000b1', 'hello');
insert into public.payments(request_id, amount, status) values ('00000000-0000-0000-0000-0000000000d2', 1000, 'received');

select tests.login(tests.id('b1'));
select tests.check('delete request: a student cannot delete a request, even their own',
  tests.try($q$select public.ocued_admin_delete_request('00000000-0000-0000-0000-0000000000d1')$q$) = '42501'
  and tests.try($q$select public.ocued_admin_restore_request('00000000-0000-0000-0000-0000000000d2')$q$) = '42501');
select tests.anon();
select tests.check('delete request: visitors cannot call it',
  tests.try($q$select public.ocued_admin_delete_request('00000000-0000-0000-0000-0000000000d1')$q$) <> 'OK');

select tests.login(tests.id('a1'));
select tests.check('delete request: a request with no thesis work is deleted for good',
  tests.val($q$select public.ocued_admin_delete_request('00000000-0000-0000-0000-0000000000d1')$q$) = 'deleted');
select tests.superuser();
select tests.check('delete request: its row and messages are gone',
  tests.count($q$select 1 from public.thesis_requests where id = '00000000-0000-0000-0000-0000000000d1'$q$) = 0
  and tests.count($q$select 1 from public.thesis_messages where request_id = '00000000-0000-0000-0000-0000000000d1'$q$) = 0);

select tests.login(tests.id('a1'));
select tests.check('delete request: a request with a payment is kept but removed from the admin lists',
  tests.val($q$select public.ocued_admin_delete_request('00000000-0000-0000-0000-0000000000d2')$q$) = 'removed');
select tests.superuser();
select tests.check('delete request: the removed request and its payment still exist',
  tests.count($q$select 1 from public.thesis_requests where id = '00000000-0000-0000-0000-0000000000d2' and admin_archived_at is not null$q$) = 1
  and tests.count($q$select 1 from public.payments where request_id = '00000000-0000-0000-0000-0000000000d2'$q$) = 1);
select tests.login(tests.id('a1'));
select tests.check('delete request: an administrator can restore it',
  tests.try($q$select public.ocued_admin_restore_request('00000000-0000-0000-0000-0000000000d2')$q$) = 'OK');
select tests.superuser();
select tests.check('delete request: restored request is back in the lists',
  tests.count($q$select 1 from public.thesis_requests where id = '00000000-0000-0000-0000-0000000000d2' and admin_archived_at is null$q$) = 1);
select tests.login(tests.id('a1'));
select tests.check('delete request: a missing request is reported',
  tests.try($q$select public.ocued_admin_delete_request('00000000-0000-0000-0000-0000000000d9')$q$) = 'P0002');
select tests.superuser();
