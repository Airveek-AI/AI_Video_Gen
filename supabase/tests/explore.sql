-- Integration regression test for Explore. Uses only synthetic accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/explore.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000e' || lpad(n::text, 3, '0'))::uuid
$$;

create function pg_temp.expect(actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'Expected [%] but got [%]', expected, actual;
  end if;
end $$;

create function pg_temp.expect(actual integer, expected text) returns void language sql as $$
  select pg_temp.expect(actual::text, expected)
$$;

create function pg_temp.try_sql(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

-- Users 1 to 6; user 1 owns the videos and has a display name, user 2 has none.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'explore-' || n || '@example.invalid', now() from generate_series(1, 6) as n;
insert into public.airveek_profiles (user_id, display_name) values (pg_temp.u(1), 'Maya');

-- Video 101 is a chat's first version, 102 a newer version of it; 103 a second chat of user 1; 104 not finished; 105 of user 2.
insert into public.airveek_videos (id, user_id, title, prompt, style, status, result_path, root, parent)
values
  (pg_temp.u(101), pg_temp.u(1), 'Morning routine', 'secret prompt', 'daily-diary', 'done', 'p/101.mp4', null, null),
  (pg_temp.u(103), pg_temp.u(1), 'Desk setup', 'secret prompt', null, 'done', 'p/103.mp4', null, null),
  (pg_temp.u(104), pg_temp.u(1), 'Still editing', 'secret prompt', null, 'processing', null, null, null),
  (pg_temp.u(105), pg_temp.u(2), 'Old games', 'secret prompt', 'retro-screen', 'done', 'p/105.mp4', null, null);
insert into public.airveek_videos (id, user_id, title, prompt, style, status, result_path, root, parent)
values (pg_temp.u(102), pg_temp.u(1), 'Morning routine', 'shorter', 'daily-diary', 'done', 'p/102.mp4', pg_temp.u(101), pg_temp.u(101));

-- Nothing is readable or callable by the API roles.
set local role anon;
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_explore_shares'), '42501 permission denied for table airveek_explore_shares');
select pg_temp.expect(left(pg_temp.try_sql('select public.airveek_explore_list(null, null)'), 5), '42501');
reset role;
set local role authenticated;
select pg_temp.expect(left(pg_temp.try_sql('select public.airveek_explore_mine(''' || pg_temp.u(1) || ''')'), 5), '42501');
select pg_temp.expect(left(pg_temp.try_sql('select 1 from public.airveek_explore_likes'), 5), '42501');
reset role;

set local role service_role;
-- Sharing needs the owner, a finished video and a consent version.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_explore_share(%L, %L, %L)', pg_temp.u(2), pg_temp.u(101), 'explore-v1')), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_explore_share(%L, %L, %L)', pg_temp.u(1), pg_temp.u(104), 'explore-v1')), 'P0001 not_shareable');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_explore_share(%L, %L, %L)', pg_temp.u(1), pg_temp.u(101), 'yes')), '22023 invalid_request');

select set_config('test.s1', public.airveek_explore_share(pg_temp.u(1), pg_temp.u(101), 'explore-v1')->>'id', true);
select set_config('test.s5', public.airveek_explore_share(pg_temp.u(2), pg_temp.u(105), 'explore-v1')->>'id', true);
select pg_temp.expect(jsonb_array_length(public.airveek_explore_list(null, null)), '2');
select pg_temp.expect(public.airveek_explore_get(null, current_setting('test.s1')::uuid)->>'creator', 'Maya');
select pg_temp.expect(public.airveek_explore_get(null, current_setting('test.s5')::uuid)->>'creator', 'Airveek creator');
-- Only public fields.
select pg_temp.expect((select string_agg(k, ',' order by k) from jsonb_object_keys(public.airveek_explore_get(null, current_setting('test.s1')::uuid)) as k),
  'creator,id,liked,likes,shared_at,style,title,uses');
select pg_temp.expect(public.airveek_explore_watch(array[current_setting('test.s1')::uuid, pg_temp.u(999)])::text,
  jsonb_build_object(current_setting('test.s1'), 'p/101.mp4')::text);

-- A newer version replaces the chat's share in place: same id, new video.
select pg_temp.expect(public.airveek_explore_share(pg_temp.u(1), pg_temp.u(102), 'explore-v1')->>'id', current_setting('test.s1'));
select pg_temp.expect((select video_id::text from public.airveek_explore_shares where id = current_setting('test.s1')::uuid), pg_temp.u(102)::text);
select pg_temp.expect((select count(*)::text from public.airveek_explore_shares where user_id = pg_temp.u(1)), '1');
select pg_temp.expect(public.airveek_explore_mine(pg_temp.u(1))->0->>'video', pg_temp.u(102)::text);

-- Likes: one per person, the owner's own like is not counted, unlike takes it back.
select pg_temp.expect(public.airveek_explore_like(pg_temp.u(3), current_setting('test.s1')::uuid)->>'likes', '1');
select pg_temp.expect(public.airveek_explore_like(pg_temp.u(3), current_setting('test.s1')::uuid)->>'likes', '1');
select pg_temp.expect(public.airveek_explore_like(pg_temp.u(1), current_setting('test.s1')::uuid)->>'likes', '1');
select pg_temp.expect(public.airveek_explore_get(pg_temp.u(3), current_setting('test.s1')::uuid)->>'liked', 'true');
select pg_temp.expect(public.airveek_explore_get(pg_temp.u(4), current_setting('test.s1')::uuid)->>'liked', 'false');
select pg_temp.expect(public.airveek_explore_unlike(pg_temp.u(3), current_setting('test.s1')::uuid)->>'likes', '0');
select pg_temp.expect(public.airveek_explore_like(pg_temp.u(3), pg_temp.u(999))::text, null);

-- Uses: someone else's start counts, the owner's does not.
select pg_temp.expect(public.airveek_explore_use(pg_temp.u(3), current_setting('test.s1')::uuid)::text, 'true');
select pg_temp.expect(public.airveek_explore_use(pg_temp.u(1), current_setting('test.s1')::uuid)::text, 'false');
select pg_temp.expect(public.airveek_explore_get(null, current_setting('test.s1')::uuid)->>'uses', '1');

-- Reports: a repeat by the same person or network changes nothing; 3 distinct reports send the share to review.
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, pg_temp.u(3), 'aaaaaaaaaaaaaaaa', 'spam', '')::text, 'true');
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, pg_temp.u(3), 'bbbbbbbbbbbbbbbb', 'spam', '')::text, 'true');
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, null, 'cccccccccccccccc', 'nudity', 'note')::text, 'true');
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, null, 'cccccccccccccccc', 'nudity', '')::text, 'true');
select pg_temp.expect((select reports::text || status from public.airveek_explore_shares where id = current_setting('test.s1')::uuid), '2live');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_explore_report(%L, null, %L, %L, %L)', current_setting('test.s1'), 'dddddddddddddddd', 'boring', '')), '22023 invalid_request');
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, null, 'dddddddddddddddd', 'other', '')::text, 'true');
select pg_temp.expect((select reports::text || status from public.airveek_explore_shares where id = current_setting('test.s1')::uuid), '3review');
select pg_temp.expect(public.airveek_explore_get(null, current_setting('test.s1')::uuid)::text, null);
select pg_temp.expect(public.airveek_explore_watch(array[current_setting('test.s1')::uuid])::text, '{}');
select pg_temp.expect(jsonb_array_length(public.airveek_explore_list(null, null)), '1');
select pg_temp.expect(public.airveek_explore_report(current_setting('test.s1')::uuid, null, 'eeeeeeeeeeeeeeee', 'spam', '')::text, 'false');

-- Unsharing removes it at once; sharing the chat again comes back in review, not live.
select pg_temp.expect(public.airveek_explore_unshare(pg_temp.u(2), current_setting('test.s1')::uuid)::text, 'false');
select pg_temp.expect(public.airveek_explore_unshare(pg_temp.u(1), current_setting('test.s1')::uuid)::text, 'true');
select pg_temp.expect(public.airveek_explore_mine(pg_temp.u(1))::text, '[]');
select set_config('test.s1b', public.airveek_explore_share(pg_temp.u(1), pg_temp.u(101), 'explore-v1')->>'id', true);
select pg_temp.expect((select status from public.airveek_explore_shares where id = current_setting('test.s1b')::uuid), 'review');
-- Another chat of the same user is live as usual; no limit per user.
select set_config('test.s3', public.airveek_explore_share(pg_temp.u(1), pg_temp.u(103), 'explore-v1')->>'id', true);
select pg_temp.expect((select status from public.airveek_explore_shares where id = current_setting('test.s3')::uuid), 'live');
reset role;

-- The admin sets it live in the SQL editor; the change is logged and a later share is live.
update public.airveek_explore_shares set status = 'live' where id = current_setting('test.s1b')::uuid;
select pg_temp.expect((select action from public.airveek_explore_events where share_id = current_setting('test.s1b')::uuid order by id desc limit 1), 'unhide');

set local role service_role;
-- Newest first, with a cursor.
select pg_temp.expect(jsonb_array_length(public.airveek_explore_list(null, null)), '3');
select pg_temp.expect(jsonb_array_length(public.airveek_explore_list(null, now() - interval '1 day')), '0');
select pg_temp.expect(jsonb_array_length(public.airveek_explore_list(null, null, 1)), '1');

-- Hourly limits.
select pg_temp.expect(public.airveek_explore_hit('watch:test', 2)::text, 'true');
select pg_temp.expect(public.airveek_explore_hit('watch:test', 2)::text, 'true');
select pg_temp.expect(public.airveek_explore_hit('watch:test', 2)::text, 'false');
reset role;

-- A deleting video leaves Explore before its row is gone; deleting it removes the share.
update public.airveek_videos set status = 'deleting' where id = pg_temp.u(103);
set local role service_role;
select pg_temp.expect(public.airveek_explore_get(null, current_setting('test.s3')::uuid)::text, null);
reset role;
delete from public.airveek_videos where id = pg_temp.u(103);
select pg_temp.expect((select count(*)::text from public.airveek_explore_shares where id = current_setting('test.s3')::uuid), '0');

rollback;
