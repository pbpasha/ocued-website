-- Behavioral regression tests for the Master Agent worker RPCs.
-- Executed by run_rls_tests.sh against its disposable local PostgreSQL cluster only.
-- All task/run rows created here are synthetic and are discarded with that cluster.
-- The ORIE PostgreSQL workflow also targets the PR #72 foundation base so these stacked tests execute.

select tests.superuser();

-- The runtime must fail closed before any task is eligible.
select tests.check(
  'worker runtime initializes disabled with kill switch engaged',
  tests.val($q$select (enabled = false and kill_switch = true)::text
            from public.ocued_agent_runtime_config where singleton = true$q$) = 'true'
);

-- Anonymous execution is denied by function ACLs for all lifecycle RPCs.
select tests.anon();
select tests.check(
  'anon cannot execute worker claim RPC',
  tests.try($q$select public.ocued_agent_claim_next('anon-probe','anon-key')$q$) = '42501'
);
select tests.check(
  'anon cannot execute worker heartbeat RPC',
  tests.try($q$select public.ocued_agent_heartbeat(
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003'
  )$q$) = '42501'
);
select tests.check(
  'anon cannot execute worker finish RPC',
  tests.try($q$select public.ocued_agent_finish(
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    'completed', 'anon probe', null
  )$q$) = '42501'
);

-- Authenticated non-admin users have EXECUTE by design, but the RPC bodies reject them.
select tests.login(tests.id('b1'));
select tests.check(
  'ordinary student cannot claim a worker task',
  tests.try($q$select public.ocued_agent_claim_next('student-probe','student-probe-key')$q$) = '42501'
);
select tests.check(
  'ordinary student cannot heartbeat a worker run',
  tests.try($q$select public.ocued_agent_heartbeat(
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003'
  )$q$) = '42501'
);
select tests.check(
  'ordinary student cannot finish a worker run',
  tests.try($q$select public.ocued_agent_finish(
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    'completed', 'student probe', null
  )$q$) = '42501'
);

-- Even an administrator cannot claim while the runtime gate is closed.
select tests.login(tests.id('a1'));
select tests.check(
  'worker claim returns runtime_disabled while kill switch is engaged',
  tests.val($q$select public.ocued_agent_claim_next('worker-test','disabled-probe')->>'reason'$q$) = 'runtime_disabled'
);

-- Enable only inside this throwaway test database, as its owner.
select tests.superuser();
update public.ocued_agent_runtime_config
   set enabled = true, kill_switch = false, max_concurrent_runs = 1, lease_seconds = 60
 where singleton = true;

insert into public.ocued_agent_tasks(id, title, status, priority, source, task_type, retry_after)
values ('10000000-0000-4000-8000-000000000001', 'Synthetic worker success test',
        'queued', 'normal', 'manual', 'documentation', now()),
       ('10000000-0000-4000-8000-000000000004', 'Synthetic concurrency ceiling test',
        'queued', 'normal', 'manual', 'documentation', now());

select tests.login(tests.id('a1'));
select set_config('test.ma_claim', public.ocued_agent_claim_next('worker-test','worker-idem-0001')::text, false);
select tests.check(
  'worker claims one eligible allowlisted task',
  current_setting('test.ma_claim')::jsonb->>'claimed' = 'true'
  and current_setting('test.ma_claim')::jsonb->>'task_type' = 'documentation'
);
select set_config('test.ma_claim_retry', public.ocued_agent_claim_next('worker-test','worker-idem-0001')::text, false);
select tests.check(
  'same worker and idempotency key replay the same active claim',
  current_setting('test.ma_claim')::jsonb->>'run_id'
    = current_setting('test.ma_claim_retry')::jsonb->>'run_id'
  and current_setting('test.ma_claim')::jsonb->>'claim_token'
    = current_setting('test.ma_claim_retry')::jsonb->>'claim_token'
);
select tests.check(
  'idempotent replay does not create a duplicate run',
  tests.count($q$select id from public.ocued_agent_runs
              where task_id = '10000000-0000-4000-8000-000000000001'$q$) = 1
);
select tests.check(
  'another worker cannot reuse an active worker idempotency key',
  tests.val($q$select public.ocued_agent_claim_next('different-worker','worker-idem-0001')->>'reason'$q$) = 'idempotency_key_already_used'
);
select tests.check(
  'concurrency ceiling prevents a second active claim',
  tests.val($q$select public.ocued_agent_claim_next('second-worker','worker-concurrency-0004')->>'reason'$q$) = 'concurrency_limit'
  and tests.count($q$select id from public.ocued_agent_runs where status = 'running'$q$) = 1
);

-- The concurrency fixture intentionally remains queued after the limit assertion.
-- Remove it from the disposable queue so the following retry test claims task ...0002.
select tests.superuser();
update public.ocued_agent_tasks
   set status = 'cancelled', updated_at = now()
 where id = '10000000-0000-4000-8000-000000000004';
select tests.login(tests.id('a1'));

select set_config(
  'test.ma_heartbeat',
  public.ocued_agent_heartbeat(
    (current_setting('test.ma_claim')::jsonb->>'task_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'run_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'claim_token')::uuid
  )::text,
  false
);
select tests.check(
  'heartbeat extends a valid claim and records an event',
  current_setting('test.ma_heartbeat')::timestamptz > now()
  and tests.count($q$select id from public.ocued_agent_events
                  where task_id = '10000000-0000-4000-8000-000000000001'
                    and event_type = 'task.heartbeat'$q$) = 1
);

select tests.check(
  'finish rejects a mismatched run identifier',
  tests.try($q$select public.ocued_agent_finish(
    (current_setting('test.ma_claim')::jsonb->>'task_id')::uuid,
    '30000000-0000-4000-8000-000000000099'::uuid,
    (current_setting('test.ma_claim')::jsonb->>'claim_token')::uuid,
    'succeeded')$q$) = '55000'
);
select set_config(
  'test.ma_finish',
  public.ocued_agent_finish(
    (current_setting('test.ma_claim')::jsonb->>'task_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'run_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'claim_token')::uuid,
    'succeeded',
    'Synthetic success path'
  )::text,
  false
);
select tests.check(
  'successful finish closes the run and completes the task',
  current_setting('test.ma_finish')::jsonb->>'task_status' = 'completed'
  and tests.val($q$select status from public.ocued_agent_tasks
                where id = '10000000-0000-4000-8000-000000000001'$q$) = 'completed'
  and tests.val($q$select status from public.ocued_agent_runs
                where task_id = '10000000-0000-4000-8000-000000000001'$q$) = 'succeeded'
);

select tests.check(
  'a terminal idempotency key cannot be reused after successful finish',
  tests.val($q$select public.ocued_agent_claim_next('worker-test','worker-idem-0001')->>'reason'$q$) = 'idempotency_key_already_used'
);

select tests.check(
  'completed claims cannot be heartbeated again',
  tests.try($q$select public.ocued_agent_heartbeat(
    (current_setting('test.ma_claim')::jsonb->>'task_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'run_id')::uuid,
    (current_setting('test.ma_claim')::jsonb->>'claim_token')::uuid)$q$) = '55000'
);

-- A failed attempt must return to the queue with a future retry time.
select tests.superuser();
insert into public.ocued_agent_tasks(id, title, status, priority, source, task_type, retry_after, max_attempts)
values ('10000000-0000-4000-8000-000000000002', 'Synthetic worker retry test',
        'queued', 'normal', 'manual', 'documentation', now(), 3);

select tests.login(tests.id('a1'));
select set_config('test.ma_failed_claim', public.ocued_agent_claim_next('worker-test','worker-idem-0002')::text, false);
select set_config(
  'test.ma_failed_finish',
  public.ocued_agent_finish(
    (current_setting('test.ma_failed_claim')::jsonb->>'task_id')::uuid,
    (current_setting('test.ma_failed_claim')::jsonb->>'run_id')::uuid,
    (current_setting('test.ma_failed_claim')::jsonb->>'claim_token')::uuid,
    'failed',
    'Synthetic retry path',
    'synthetic_failure'
  )::text,
  false
);
select tests.check(
  'failed attempt is re-queued with bounded delayed retry',
  current_setting('test.ma_failed_finish')::jsonb->>'task_status' = 'queued'
  and tests.val($q$select (retry_after > now())::text from public.ocued_agent_tasks
                where id = '10000000-0000-4000-8000-000000000002'$q$) = 'true'
  and tests.val($q$select last_error_code from public.ocued_agent_tasks
                where id = '10000000-0000-4000-8000-000000000002'$q$) = 'synthetic_failure'
);

-- The kill switch must stop new claims even when enabled=true.
select tests.superuser();
update public.ocued_agent_runtime_config set enabled = true, kill_switch = true where singleton = true;
select tests.login(tests.id('a1'));
select tests.check(
  'kill switch blocks new claims',
  tests.val($q$select public.ocued_agent_claim_next('worker-test','worker-killswitch-0001')->>'reason'$q$) = 'runtime_disabled'
);

-- Simulate a worker crash by inserting an expired in-progress lease. Claiming the
-- next task must mark its old run failed and recover the task with a retry delay.
select tests.superuser();
update public.ocued_agent_runtime_config set enabled = true, kill_switch = false where singleton = true;
insert into public.ocued_agent_tasks(
  id, title, status, priority, source, task_type, attempt_count, max_attempts,
  retry_after, claimed_by, claim_token, lease_expires_at, heartbeat_at
) values (
  '10000000-0000-4000-8000-000000000003', 'Synthetic expired lease recovery test',
  'in_progress', 'normal', 'manual', 'documentation', 1, 3,
  now() - interval '1 minute', 'worker-crashed',
  '20000000-0000-4000-8000-000000000003',
  now() - interval '1 minute', now() - interval '2 minutes'
);
insert into public.ocued_agent_runs(
  id, task_id, status, attempt, trigger_source, started_at, idempotency_key,
  worker_id, claim_token, lease_expires_at, heartbeat_at
) values (
  '30000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000003',
  'running', 1, 'resume', now() - interval '2 minutes', 'expired-run-idem-0003',
  'worker-crashed', '20000000-0000-4000-8000-000000000003',
  now() - interval '1 minute', now() - interval '2 minutes'
);

select tests.login(tests.id('a1'));
select tests.val($q$select public.ocued_agent_claim_next('worker-test','worker-idem-recovery-0003')->>'reason'$q$);
select tests.check(
  'expired lease is recovered and its active run is closed',
  tests.val($q$select status from public.ocued_agent_tasks
            where id = '10000000-0000-4000-8000-000000000003'$q$) = 'queued'
  and tests.val($q$select status from public.ocued_agent_runs
                where id = '30000000-0000-4000-8000-000000000003'$q$) = 'failed'
  and tests.count($q$select id from public.ocued_agent_events
                  where task_id = '10000000-0000-4000-8000-000000000003'
                    and event_type = 'task.lease_expired'$q$) = 1
);
select tests.check(
  'expired lease recovery applies a future retry delay',
  tests.val($q$select (retry_after > now())::text from public.ocued_agent_tasks
            where id = '10000000-0000-4000-8000-000000000003'$q$) = 'true'
);
