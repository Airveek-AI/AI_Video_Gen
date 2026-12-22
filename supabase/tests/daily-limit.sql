-- Regression test for the daily limit on airveek_videos. Uses only synthetic accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/daily-limit.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000d00' || n)::uuid
$$;

create function pg_temp.expect(actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'Expected [%] but got [%]', expected, actual;
  end if;
end $$;

create function pg_temp.try_sql(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

-- Adds n rows for a user, created p_age ago.
create function pg_temp.add(p_user uuid, n integer, p_age interval default '0') returns void language sql as $$
  insert into public.airveek_videos (user_id, title, created_at)
  select p_user, 'T' || i, now() - p_age from generate_series(1, n) as i
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'daily-limit-' || n || '@example.invalid', now() from generate_series(1, 5) as n;
insert into public.airveek_team (user_id, role) values (pg_temp.u(2), 'member');

select pg_temp.expect(public.airveek_daily_video_limit()::text, '50');

-- A normal user: fifty inserts pass, the fifty-first is daily_limit, and so is every later one.
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 50)', pg_temp.u(1))), 'OK');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(1))), 'P0001 daily_limit');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(1))), 'P0001 daily_limit');
select pg_temp.expect((select count(*)::text from public.airveek_videos where user_id = pg_temp.u(1)), '50');

-- Other users are not affected by it.
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(3))), 'OK');

-- A single statement that adds fifty-one rows fails as a whole.
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 51)', pg_temp.u(4))), 'P0001 daily_limit');
select pg_temp.expect((select count(*)::text from public.airveek_videos where user_id = pg_temp.u(4)), '0');

-- A team member is exempt.
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 75)', pg_temp.u(2))), 'OK');
select pg_temp.expect((select count(*)::text from public.airveek_videos where user_id = pg_temp.u(2)), '75');

-- Rows older than 24 hours do not count; rows just inside the window do.
select pg_temp.add(pg_temp.u(5), 50, interval '25 hours');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 50)', pg_temp.u(5))), 'OK');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(5))), 'P0001 daily_limit');
delete from public.airveek_videos where user_id = pg_temp.u(5);
select pg_temp.add(pg_temp.u(5), 49, interval '23 hours');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(5))), 'OK');
select pg_temp.expect(pg_temp.try_sql(format('select pg_temp.add(%L, 1)', pg_temp.u(5))), 'P0001 daily_limit');

-- The worker's updates are not blocked for a user at the limit.
set local role service_role;
select pg_temp.expect(pg_temp.try_sql(format($q$update public.airveek_videos set step = 'Starting', updated_at = now() where user_id = %L$q$, pg_temp.u(1))), 'OK');
reset role;

-- Nobody but the database itself may call the trigger function.
set local role authenticated;
select pg_temp.expect(pg_temp.try_sql('select public.airveek_daily_video_limit()'), '42501 permission denied for function airveek_daily_video_limit');
reset role;

rollback;
