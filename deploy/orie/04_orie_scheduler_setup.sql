-- OPTIONAL ORIE scheduler setup. Run only after migration 009 and after deploying
-- orie-conference-scheduler with Verify JWT OFF and ORIE_SCHEDULER_SECRET configured.
-- Before running this file, enable pg_cron and pg_net in Database -> Extensions.
-- Store these three values in Supabase Vault (never commit real values):
--   project_url          = https://<project-ref>.supabase.co
--   publishable_key      = sb_publishable_... (or the project's legacy anon key)
--   orie_scheduler_secret = the exact high-entropy value configured as the Edge Function secret
--
-- Example Vault commands (run separately in SQL Editor, replacing placeholders):
-- select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
-- select vault.create_secret('<publishable-key>', 'publishable_key');
-- select vault.create_secret('<random-32+-byte-secret>', 'orie_scheduler_secret');
--
-- Daily at 02:17 UTC. Each invocation handles at most three sources which are actually due.
-- Re-running cron.schedule with this same job name updates the existing job.
select cron.schedule(
  'orie-conference-scheduler',
  '17 2 * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
             || '/functions/v1/orie-conference-scheduler',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key'),
        'x-orie-scheduler-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'orie_scheduler_secret')
      ),
      body := jsonb_build_object('trigger', 'cron'),
      timeout_milliseconds := 20000
    ) as request_id;
  $job$
);
