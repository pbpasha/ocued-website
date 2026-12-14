-- OPTIONAL ORIE scheduler setup. Run only after migration 009 and after deploying
-- orie-conference-scheduler with Verify JWT OFF and ORIE_SCHEDULER_HMAC_SECRET configured.
-- Before running this file, enable pg_cron, pg_net, pgcrypto and Vault in Database -> Extensions.
-- Store these values in Supabase Vault (never commit real values):
--   project_url                 = https://<project-ref>.supabase.co
--   publishable_key             = sb_publishable_... (or the project's legacy anon key)
--   orie_scheduler_hmac_secret  = the exact high-entropy HMAC secret configured on the Edge Function
--
-- Example Vault commands (run separately in SQL Editor, replacing placeholders):
-- select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
-- select vault.create_secret('<publishable-key>', 'publishable_key');
-- select vault.create_secret('<random-32+-byte-secret>', 'orie_scheduler_hmac_secret');
--
-- The raw secret is NEVER sent in request headers. pg_net stores only a short-lived HMAC signature.
-- Every six hours at minute 17 UTC. Each invocation handles at most one due source and up to three URLs.
-- Fail before changing Cron if any required Vault secret is missing or too short.
do $preflight$
declare v_url text; v_key text; v_secret text;
begin
  if to_regclass('cron.job') is null or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Enable pg_cron and Vault before installing the ORIE scheduler';
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'publishable_key';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'orie_scheduler_hmac_secret';
  if coalesce(v_url, '') !~ '^https://[a-z0-9]{20}\\.supabase\\.co
    raise exception 'Vault must contain a valid project_url, publishable_key and 32+ character HMAC secret';
  end if;
  if to_regprocedure('extensions.hmac(bytea,bytea,text)') is null then
    raise exception 'Enable pgcrypto in the extensions schema before installing the ORIE scheduler';
  end if;
end $preflight$;

-- Safe to re-run: remove the previous named job before creating the current schedule.
select cron.unschedule(jobid) from cron.job where jobname = 'orie-conference-scheduler';
select cron.schedule(
  'orie-conference-scheduler',
  '17 */6 * * *',
  $job$
    with tick as (
      select floor(extract(epoch from clock_timestamp()))::bigint as ts,
             gen_random_uuid() as tick_id,
             (select decrypted_secret from vault.decrypted_secrets where name = 'orie_scheduler_hmac_secret') as secret,
             (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') as project_url,
             (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key') as publishable_key
    ),
    signed as (
      select *, encode(extensions.hmac(
        convert_to(ts::text || '.' || tick_id::text, 'UTF8'),
        convert_to(secret, 'UTF8'), 'sha256'), 'hex') as signature
      from tick
    )
    select net.http_post(
      url := project_url || '/functions/v1/orie-conference-scheduler',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', publishable_key,
        'Authorization', 'Bearer ' || publishable_key,
        'x-orie-timestamp', ts::text,
        'x-orie-signature', signature
      ),
      body := jsonb_build_object('tick_id', tick_id),
      timeout_milliseconds := 120000
    ) as request_id
    from signed;
  $job$
);

     or coalesce(v_key, '') = '' or char_length(coalesce(v_secret, '')) < 32 then
    raise exception 'Vault must contain a valid project_url, publishable_key and 32+ character HMAC secret';
  end if;
  if to_regprocedure('extensions.hmac(bytea,bytea,text)') is null then
    raise exception 'Enable pgcrypto in the extensions schema before installing the ORIE scheduler';
  end if;
end $preflight$;

-- Safe to re-run: remove the previous named job before creating the current schedule.
select cron.unschedule(jobid) from cron.job where jobname = 'orie-conference-scheduler';
select cron.schedule(
  'orie-conference-scheduler',
  '17 */6 * * *',
  $job$
    with tick as (
      select floor(extract(epoch from clock_timestamp()))::bigint as ts,
             gen_random_uuid() as tick_id,
             (select decrypted_secret from vault.decrypted_secrets where name = 'orie_scheduler_hmac_secret') as secret,
             (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') as project_url,
             (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key') as publishable_key
    ),
    signed as (
      select *, encode(extensions.hmac(
        convert_to(ts::text || '.' || tick_id::text, 'UTF8'),
        convert_to(secret, 'UTF8'), 'sha256'), 'hex') as signature
      from tick
    )
    select net.http_post(
      url := project_url || '/functions/v1/orie-conference-scheduler',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', publishable_key,
        'Authorization', 'Bearer ' || publishable_key,
        'x-orie-timestamp', ts::text,
        'x-orie-signature', signature
      ),
      body := jsonb_build_object('tick_id', tick_id),
      timeout_milliseconds := 120000
    ) as request_id
    from signed;
  $job$
);
