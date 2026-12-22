begin;

-- The daily limit goes from 10 to 50 videos and changes per person in any rolling 24 hours. Only the number changes:
-- the trigger and the grants from 20261224090000_airveek_daily_limit.sql stay as they are (create or replace keeps them).
create or replace function public.airveek_daily_video_limit()
returns integer language sql immutable set search_path = '' as $$
  select 50;
$$;

commit;
