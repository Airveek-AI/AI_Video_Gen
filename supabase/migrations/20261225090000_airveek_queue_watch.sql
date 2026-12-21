-- Every 10 minutes the database itself checks that videos are moving and tells Healthchecks.io.
-- It runs outside the editing server, so it still raises the alarm when that server has crashed,
-- is asleep and was not woken, or lost a job. Healthchecks emails the team when:
--   * this check reports a stuck video (a "fail" ping), or
--   * no ping arrives at all for 15 minutes (the check itself stopped, or the ping URL is missing).
-- The ping URL is a secret kept in Supabase Vault under the name 'healthchecks_ping_url'; the team adds it.

create extension if not exists pg_net with schema extensions;

create or replace function public.airveek_queue_watch()
returns void language plpgsql security definer set search_path = '' as $$
declare
  ping text;
  stuck uuid[];
begin
  select s.decrypted_secret into ping from vault.decrypted_secrets as s where s.name = 'healthchecks_ping_url' limit 1;
  if ping is null or btrim(ping) = '' then return; end if; -- no ping: Healthchecks alerts after its grace time

  -- Stuck: waiting too long to start, a running job whose heartbeat (every 30 s) stopped, a job running far too long,
  -- or a job the database gave up on because its server went silent (the server never reports those itself).
  select coalesce(array_agg(v.id order by v.submitted_at), '{}') into stuck
  from public.airveek_videos as v
  where (v.status = 'queued' and v.submitted_at < now() - interval '15 minutes')
     or (v.status = 'processing' and v.heartbeat_at < now() - interval '3 minutes')
     or (v.status = 'processing' and v.submitted_at < now() - interval '45 minutes')
     or (v.status = 'failed' and v.finished_at > now() - interval '10 minutes'
         and v.error like 'Editing stopped unexpectedly%');

  perform net.http_post(
    url := rtrim(btrim(ping), '/') || case when cardinality(stuck) > 0 then '/fail' else '' end,
    body := jsonb_build_object('stuck', cardinality(stuck), 'videos', to_jsonb(stuck[1:5])),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;

revoke all on function public.airveek_queue_watch() from public, anon, authenticated;

select cron.unschedule('airveek-queue-watch') where exists (select 1 from cron.job where jobname = 'airveek-queue-watch');
select cron.schedule('airveek-queue-watch', '*/10 * * * *', 'select public.airveek_queue_watch()');
