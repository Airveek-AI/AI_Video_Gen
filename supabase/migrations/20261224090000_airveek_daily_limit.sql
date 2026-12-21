begin;

-- Daily limit: one person who is not on the team may add at most airveek_daily_video_limit() rows to airveek_videos in any
-- rolling 24 hours. Every new upload, change, chat follow-up and template video inserts a row (all through the airveek_*
-- functions, which are user-initiated; the worker only updates rows), so one trigger covers all of them.
-- Change the number here, in one place (and DAILY_VIDEO_LIMIT in app/_lib/video-rules.ts, which only words the message).
create function public.airveek_daily_video_limit()
returns integer language sql immutable set search_path = '' as $$
  select 10;
$$;

create function public.airveek_enforce_daily_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.airveek_team as t where t.user_id = new.user_id) then
    return new;
  end if;
  -- One insert per person at a time, so two quick requests cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('airveek_daily_limit:' || new.user_id::text, 0));
  if (select count(*) from public.airveek_videos as v
      where v.user_id = new.user_id and v.created_at > now() - interval '24 hours') >= public.airveek_daily_video_limit() then
    raise exception 'daily_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke all on function public.airveek_daily_video_limit(), public.airveek_enforce_daily_limit() from public, anon, authenticated;
grant execute on function public.airveek_daily_video_limit() to service_role;

create trigger airveek_videos_daily_limit before insert on public.airveek_videos
  for each row execute function public.airveek_enforce_daily_limit();

commit;
