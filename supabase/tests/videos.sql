-- Integration regression test for video jobs. Uses only synthetic accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/videos.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000e00' || n)::uuid
$$;

create function pg_temp.a(n text) returns uuid language sql as $$
  select current_setting('test.' || n)::uuid
$$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'videos-' || n || '@example.invalid', now() from generate_series(1, 9) as n;

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.expect(actual text, expected text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'Expected [%] but got [%]', expected, actual;
  end if;
end $$;

create function pg_temp.expect_like(actual text, pattern text) returns void language plpgsql as $$
begin
  if actual not like pattern then
    raise exception 'Expected like [%] but got [%]', pattern, actual;
  end if;
end $$;

create function pg_temp.try_sql(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.create_video(p_user uuid, p_files text, p_prompt text default 'Hello', p_style text default null, p_cap bigint default 9663676416)
returns jsonb language plpgsql as $$
begin
  return public.airveek_create_video(p_user, p_prompt, p_style, p_files::jsonb, p_cap);
end $$;

create function pg_temp.try_create(p_user uuid, p_files text, p_prompt text default 'Hello', p_style text default null, p_cap bigint default 9663676416)
returns text language plpgsql as $$
begin
  perform public.airveek_create_video(p_user, p_prompt, p_style, p_files::jsonb, p_cap);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_submit(p_user uuid, p_video uuid) returns text language plpgsql as $$
begin
  return public.airveek_submit_video(p_user, p_video);
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_begin(p_user uuid, p_video uuid) returns text language plpgsql as $$
begin
  return public.airveek_begin_delete_video(p_user, p_video)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_finish(p_user uuid, p_video uuid) returns text language plpgsql as $$
begin
  perform public.airveek_finish_delete_video(p_user, p_video);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

-- Bytes that count toward the limits: uploads older than 24 hours are excluded.
create function pg_temp.live_bytes() returns bigint language sql as $$
  select coalesce(sum(f.size), 0) from public.airveek_video_files as f
  join public.airveek_videos as v on v.id = f.video_id
  where not (v.status = 'uploading' and v.created_at < now() - interval '24 hours')
$$;

-- Only the service role may call the four RPCs. Anonymous and signed-in users cannot read upload ids or paths.
set local role anon;
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_create_video(gen_random_uuid(), 'x', null, '[]'::jsonb, 1)$q$), '42501 permission denied for function airveek_create_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_submit_video(gen_random_uuid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_submit_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_begin_delete_video(gen_random_uuid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_begin_delete_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_finish_delete_video(gen_random_uuid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_finish_delete_video');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_video_files'), '42501 permission denied for table airveek_video_files');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_create_video(auth.uid(), 'x', null, '[]'::jsonb, 1)$q$), '42501 permission denied for function airveek_create_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_submit_video(auth.uid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_submit_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_begin_delete_video(auth.uid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_begin_delete_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_finish_delete_video(auth.uid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_finish_delete_video');
select pg_temp.expect(pg_temp.try_sql('select upload_id from public.airveek_video_files'), '42501 permission denied for table airveek_video_files');
select pg_temp.expect(pg_temp.try_sql('select path from public.airveek_video_files'), '42501 permission denied for table airveek_video_files');
select pg_temp.expect(pg_temp.try_sql('select * from public.airveek_video_files'), '42501 permission denied for table airveek_video_files');
select pg_temp.expect(pg_temp.try_sql('select id, video_id, user_id, position, file_name, mime, size, created_at from public.airveek_video_files'), 'OK');
select pg_temp.expect(pg_temp.try_sql($q$insert into public.airveek_videos (user_id, title) values (auth.uid(), 'x')$q$), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql($q$update public.airveek_videos set title = 'x'$q$), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql($q$delete from public.airveek_videos$q$), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql($q$insert into public.airveek_video_files (video_id, user_id, position, path, file_name, mime, size) values (gen_random_uuid(), auth.uid(), 0, gen_random_uuid()::text, 'x', 'video/mp4', 1)$q$), '42501 permission denied for table airveek_video_files');
select pg_temp.expect(pg_temp.try_sql($q$update public.airveek_video_files set file_name = 'x'$q$), '42501 permission denied for table airveek_video_files');
select pg_temp.expect(pg_temp.try_sql($q$delete from public.airveek_video_files$q$), '42501 permission denied for table airveek_video_files');
reset role;

-- Creation: trimmed prompt, style, two files ordered by position, planned paths and returned fields.
set local role service_role;
select set_config('test.a1', (pg_temp.create_video(pg_temp.u(1), '[{"name":"clip one.mp4","size":1000,"mime":"video/mp4"},{"name":"logo.png","size":200,"mime":"image/png"}]', '  Make a sunset  ', 'cinematic')->>'id'), true);
select pg_temp.expect((select title || '|' || prompt || '|' || style || '|' || status from public.airveek_videos where id = pg_temp.a('a1')), 'Make a sunset|Make a sunset|cinematic|uploading');
select pg_temp.expect((select string_agg(position::text || ':' || (path ~ ('^' || pg_temp.u(1)::text || '/' || pg_temp.a('a1')::text || '/[0-9a-f-]{36}\.(mp4|png)$'))::text, ',' order by position)
  from public.airveek_video_files where video_id = pg_temp.a('a1')), '0:true,1:true');
reset role;

-- Invalid input is refused with invalid_request and creates nothing.
set local role service_role;
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), (select jsonb_agg(jsonb_build_object('name', 'f' || i || '.mp4', 'size', 1, 'mime', 'video/mp4'))::text from generate_series(1, 11) as i)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":0,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":524288001,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":"abc","mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":1.5,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.pdf","size":1,"mime":"application/pdf"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp3","size":1,"mime":"audio/mpeg"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a\u0007.mp4","size":1,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]', repeat('a', 4001)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '{"name":"a.mp4","size":1,"mime":"video/mp4"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '["a.mp4"]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), 'null'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"   ","size":1,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"' || repeat('n', 256) || '.mp4","size":1,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]', 'Hello', null, null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]', 'Hello', null, 0), '22023 invalid_request');
reset role;

-- Video limit: a fourth active video is refused.
set local role service_role;
select set_config('test.a2', (pg_temp.create_video(pg_temp.u(1), '[{"name":"two.mp4","size":1,"mime":"video/mp4"}]', 'Second')->>'id'), true);
select set_config('test.a3', (pg_temp.create_video(pg_temp.u(1), '[{"name":"three.mp4","size":1,"mime":"video/mp4"}]', 'Third')->>'id'), true);
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"four.mp4","size":1,"mime":"video/mp4"}]'), 'P0001 video_limit');

-- Submit: a video queues once its row is uploading; a repeat returns queued; other owners get not_found.
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(1), pg_temp.a('a1')), 'queued');
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(1), pg_temp.a('a1')), 'queued');
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(2), pg_temp.a('a2')), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(1), gen_random_uuid()), 'P0002 not_found');
reset role;

-- Queued videos still count toward the limit, and a processing video cannot be deleted.
update public.airveek_videos set status = 'processing' where id = pg_temp.a('a1');
set local role service_role;
select pg_temp.expect(pg_temp.try_begin(pg_temp.u(1), pg_temp.a('a1')), 'P0001 video_busy');
reset role;
update public.airveek_videos set status = 'queued' where id = pg_temp.a('a1');

-- Stale uploads (older than 24 hours) cannot be submitted, and stop counting toward the video limit.
update public.airveek_videos set created_at = now() - interval '25 hours' where id = pg_temp.a('a3');
set local role service_role;
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(1), pg_temp.a('a3')), 'P0001 upload_incomplete');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(1), '[{"name":"after.mp4","size":1,"mime":"video/mp4"}]'), 'OK');
reset role;
update public.airveek_videos set created_at = now() where id = pg_temp.a('a3');

-- Begin and finish delete: other owners see an empty list, missing rows return an empty list, and busy is refused.
set local role service_role;
select pg_temp.expect(pg_temp.try_begin(pg_temp.u(2), pg_temp.a('a1')), '[]');
select pg_temp.expect(pg_temp.try_begin(pg_temp.u(1), gen_random_uuid()), '[]');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('a1')), 'queued');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(1), pg_temp.a('a2')), 'OK');
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a2'))::text, '1');
reset role;

update public.airveek_video_files set upload_id = 'up-a1-0' where video_id = pg_temp.a('a1') and position = 0;

set local role service_role;
select pg_temp.expect((select public.airveek_begin_delete_video(pg_temp.u(1), pg_temp.a('a1'))->0->>'upload_id'), 'up-a1-0');
select pg_temp.expect((select jsonb_array_length(public.airveek_begin_delete_video(pg_temp.u(1), pg_temp.a('a1')))::text), '2');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('a1')), 'deleting');
select pg_temp.expect(pg_temp.try_submit(pg_temp.u(1), pg_temp.a('a1')), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(2), pg_temp.a('a1')), 'OK');
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a1'))::text, '1');
reset role;

-- A deleting video is hidden from its owner; other rows stay visible to the owner.
set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a1'))::text, '0');
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a2'))::text, '1');
reset role;

-- Finish removes only the row that is deleting, and removes its files by cascade. Repeats and missing rows are fine.
set local role service_role;
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(1), pg_temp.a('a2')), 'OK');
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a2'))::text, '1');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(1), pg_temp.a('a1')), 'OK');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(1), pg_temp.a('a1')), 'OK');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(1), gen_random_uuid()), 'OK');
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('a1'))::text, '0');
select pg_temp.expect((select count(*) from public.airveek_video_files where video_id = pg_temp.a('a1'))::text, '0');
reset role;

-- Limits: an uploading row older than 24 hours does not count toward the video limit.
set local role service_role;
select set_config('test.c1', (pg_temp.create_video(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]', 'C one')->>'id'), true);
select pg_temp.create_video(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]', 'C two');
select pg_temp.create_video(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]', 'C three');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]'), 'P0001 video_limit');
update public.airveek_videos set created_at = now() - interval '25 hours' where id = pg_temp.a('c1');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]'), 'OK');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(3), '[{"name":"c.mp4","size":1,"mime":"video/mp4"}]'), 'P0001 video_limit');
reset role;

-- Per-user storage: exactly 2 GiB is allowed, one byte more is storage_limit.
set local role service_role;
select pg_temp.create_video(pg_temp.u(4), (select jsonb_agg(jsonb_build_object('name', 'big' || i || '.mp4', 'size', 524288000, 'mime', 'video/mp4'))::text from generate_series(1, 4) as i), 'Big');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(4), '[{"name":"exact.mp4","size":50331648,"mime":"video/mp4"}]'), 'OK');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(4), '[{"name":"over.mp4","size":1,"mime":"video/mp4"}]'), 'P0001 storage_limit');
reset role;

-- Project-wide storage: the total may reach the cap exactly, but one byte more is storage_full.
set local role service_role;
select set_config('test.total', pg_temp.live_bytes()::text, true);
select pg_temp.expect(pg_temp.try_create(pg_temp.u(5), '[{"name":"full.mp4","size":100,"mime":"video/mp4"}]', 'Hello', null, current_setting('test.total')::bigint + 99), 'P0001 storage_full');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(5), '[{"name":"fits.mp4","size":100,"mime":"video/mp4"}]', 'Hello', null, current_setting('test.total')::bigint + 100), 'OK');
reset role;

-- Stale uploads do not count toward either sum: a stale 2 GiB upload leaves room for a new video.
set local role service_role;
select pg_temp.create_video(pg_temp.u(6), (select jsonb_agg(jsonb_build_object('name', 'stale' || i || '.mp4', 'size', 524288000, 'mime', 'video/mp4'))::text from generate_series(1, 4) as i), 'Stale');
reset role;
update public.airveek_videos set created_at = now() - interval '25 hours' where user_id = pg_temp.u(6);
set local role service_role;
select pg_temp.expect(pg_temp.try_create(pg_temp.u(6), '[{"name":"after.mp4","size":1,"mime":"video/mp4"}]'), 'OK');
select set_config('test.total', pg_temp.live_bytes()::text, true);
select pg_temp.expect(pg_temp.try_create(pg_temp.u(6), '[{"name":"edge.mp4","size":1,"mime":"video/mp4"}]', 'Hello', null, current_setting('test.total')::bigint + 1), 'OK');
reset role;

-- Titles come from the prompt, then the first video file name, then the fallback.
set local role service_role;
select set_config('test.t1', (pg_temp.create_video(pg_temp.u(7), '[{"name":"x.mp4","size":1,"mime":"video/mp4"}]', E'\n  Line one   with\t spaces \nLine two')->>'id'), true);
select pg_temp.expect((select title from public.airveek_videos where id = pg_temp.a('t1')), 'Line one with spaces');
select set_config('test.t2', (pg_temp.create_video(pg_temp.u(7), '[{"name":"x.mp4","size":1,"mime":"video/mp4"}]', repeat('word ', 30))->>'id'), true);
select pg_temp.expect((select title from public.airveek_videos where id = pg_temp.a('t2')), repeat('word ', 15) || 'word');
select set_config('test.t3', (pg_temp.create_video(pg_temp.u(7), '[{"name":"  My Clip.final.mov  ","size":1,"mime":"video/quicktime"}]', '')->>'id'), true);
select pg_temp.expect((select title from public.airveek_videos where id = pg_temp.a('t3')), 'My Clip.final');
select set_config('test.t4', (pg_temp.create_video(pg_temp.u(8), '[{"name":".mp4","size":1,"mime":"video/mp4"}]', '   ')->>'id'), true);
select pg_temp.expect((select title from public.airveek_videos where id = pg_temp.a('t4')), 'Untitled video');
reset role;

-- Anonymous clients cannot read rows.
set local role anon;
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_video_files'), '42501 permission denied for table airveek_video_files');
reset role;

-- Deleting the auth user removes its video rows and file rows.
select pg_temp.create_video(pg_temp.u(9), '[{"name":"gone.mp4","size":1,"mime":"video/mp4"}]');
delete from auth.users where id = pg_temp.u(9);
select pg_temp.expect((select count(*) from public.airveek_videos where user_id = pg_temp.u(9))::text, '0');
select pg_temp.expect((select count(*) from public.airveek_video_files where user_id = pg_temp.u(9))::text, '0');

-- Worker functions: grants, claims, progress, complete, fail, sweeps, totals and result deletion.
-- The queue starts empty inside this transaction.
update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where status in ('queued', 'processing');

create function pg_temp.add_video(
  p_key text, p_user uuid, p_status text, p_submitted timestamptz,
  p_created timestamptz default now(), p_updated timestamptz default now(),
  p_claim uuid default null, p_attempts smallint default 0, p_heartbeat timestamptz default null, p_finished timestamptz default null
) returns uuid language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into public.airveek_videos (id, user_id, title, prompt, status, submitted_at, created_at, updated_at, claim, attempts, heartbeat_at, finished_at)
  values (v, p_user, 'Title ' || p_key, 'Prompt ' || p_key, p_status, p_submitted, p_created, p_updated, p_claim, p_attempts, p_heartbeat, p_finished);
  insert into public.airveek_video_files (video_id, user_id, position, path, file_name, mime, size)
  values (v, p_user, 0, p_user::text || '/' || v::text || '/' || gen_random_uuid()::text || '.mp4', 'clip.mp4', 'video/mp4', 10);
  perform set_config('test.' || p_key, v::text, true);
  return v;
end $$;

create function pg_temp.j(n text) returns jsonb language sql as $$
  select current_setting('test.' || n)::jsonb
$$;

create function pg_temp.ids(j jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e->>'id'), '{}') from jsonb_array_elements(j) as e
$$;

-- Every byte that counts toward the project cap: live originals plus every result.
create function pg_temp.total_bytes() returns bigint language sql as $$
  select coalesce((select sum(f.size) from public.airveek_video_files as f join public.airveek_videos as v on v.id = f.video_id
    where f.removed_at is null and not (v.status = 'uploading' and v.created_at < now() - interval '24 hours')), 0)
  + coalesce((select sum(v.result_size) from public.airveek_videos as v), 0)
$$;

-- Grants: the worker columns and functions are service-only.
set local role anon;
select pg_temp.expect(pg_temp.try_sql('select claim from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_claim_video()'), '42501 permission denied for function airveek_claim_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_progress_video(gen_random_uuid(), gen_random_uuid(), null)'), '42501 permission denied for function airveek_progress_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_complete_video(gen_random_uuid(), gen_random_uuid(), null, 1, null, null)'), '42501 permission denied for function airveek_complete_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_fail_video(gen_random_uuid(), gen_random_uuid(), null)'), '42501 permission denied for function airveek_fail_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_expired_videos()'), '42501 permission denied for function airveek_expired_videos');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_expired_originals()'), '42501 permission denied for function airveek_expired_originals');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_mark_originals_removed(null)'), '42501 permission denied for function airveek_mark_originals_removed');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect(pg_temp.try_sql('select claim from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select attempts from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select heartbeat_at from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select result_path from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select result_size from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select * from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select id, title, prompt, style, status, step, error, created_at, updated_at, submitted_at, finished_at, result_seconds, notes from public.airveek_videos'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select removed_at from public.airveek_video_files'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_claim_video()'), '42501 permission denied for function airveek_claim_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_progress_video(gen_random_uuid(), gen_random_uuid(), null)'), '42501 permission denied for function airveek_progress_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_complete_video(gen_random_uuid(), gen_random_uuid(), null, 1, null, null)'), '42501 permission denied for function airveek_complete_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_fail_video(gen_random_uuid(), gen_random_uuid(), null)'), '42501 permission denied for function airveek_fail_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_expired_videos()'), '42501 permission denied for function airveek_expired_videos');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_expired_originals()'), '42501 permission denied for function airveek_expired_originals');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_mark_originals_removed(null)'), '42501 permission denied for function airveek_mark_originals_removed');
reset role;

-- Claims: oldest queued first, two claims never share a row, uploading rows are not claimed, empty queue gives null.
set local role service_role;
select pg_temp.add_video('q_new', pg_temp.u(2), 'queued', now() - interval '1 hour');
select pg_temp.add_video('q_old', pg_temp.u(1), 'queued', now() - interval '3 hours');
select pg_temp.add_video('q_wait', pg_temp.u(3), 'uploading', now() - interval '4 hours');
select set_config('test.j1', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('j1')->>'id', pg_temp.a('q_old')::text);
select pg_temp.expect(pg_temp.j('j1')->>'user_id', pg_temp.u(1)::text);
select pg_temp.expect(jsonb_array_length(pg_temp.j('j1')->'files')::text || '|' || (pg_temp.j('j1')->'files'->0->>'file_name') || '|' || (pg_temp.j('j1')->'files'->0->>'mime'), '1|clip.mp4|video/mp4');
select pg_temp.expect(pg_temp.j('j1')->>'prompt', 'Prompt q_old');
select pg_temp.expect((select status || '|' || attempts || '|' || step || '|' || (claim = (pg_temp.j('j1')->>'claim')::uuid)::text || '|' || (heartbeat_at > now() - interval '1 minute')::text
  from public.airveek_videos where id = pg_temp.a('q_old')), 'processing|1|Starting|true|true');
select set_config('test.j2', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('j2')->>'id', pg_temp.a('q_new')::text);
select pg_temp.expect((public.airveek_claim_video() is null)::text, 'true');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('q_wait')), 'uploading');

-- Progress: heartbeat and step; null keeps the step; step text is cut to 200; a lost or wrong claim gives false.
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, 'Cutting')::text, 'true');
select pg_temp.expect((select step from public.airveek_videos where id = pg_temp.a('q_old')), 'Cutting');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, null)::text, 'true');
select pg_temp.expect((select step from public.airveek_videos where id = pg_temp.a('q_old')), 'Cutting');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, repeat('s', 300))::text, 'true');
select pg_temp.expect((select char_length(step)::text from public.airveek_videos where id = pg_temp.a('q_old')), '200');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), gen_random_uuid(), 'Other')::text, 'false');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), null, 'Other')::text, 'false');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_new'), (pg_temp.j('j1')->>'claim')::uuid, 'Other')::text, 'false');
select pg_temp.expect(public.airveek_progress_video(gen_random_uuid(), (pg_temp.j('j1')->>'claim')::uuid, 'Other')::text, 'false');

-- Complete: the path must be exactly <user>/<video>/result-<claim>.mp4; a lost claim gives false and changes nothing.
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_complete_video(%L, %L, %L, 500, 42.5, null)$q$, pg_temp.a('q_old'), pg_temp.j('j1')->>'claim', pg_temp.u(2)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_complete_video(%L, %L, %L, 500, 42.5, null)$q$, pg_temp.a('q_old'), pg_temp.j('j1')->>'claim', pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4x')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_complete_video(%L, %L, %L, 500, 42.5, null)$q$, pg_temp.a('q_old'), pg_temp.j('j1')->>'claim', 'result.mp4')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_complete_video(%L, %L, %L, 0, 42.5, null)$q$, pg_temp.a('q_old'), pg_temp.j('j1')->>'claim', pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4')), '22023 invalid_request');
select pg_temp.expect(public.airveek_complete_video(pg_temp.a('q_old'), gen_random_uuid(), pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || gen_random_uuid()::text || '.mp4', 500, 42.5, null)::text, 'false');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('q_old')), 'processing');
select pg_temp.expect(public.airveek_complete_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4', 500, 42.5, repeat('n', 1500))::text, 'true');
select pg_temp.expect((select status || '|' || result_size || '|' || result_seconds || '|' || char_length(notes) || '|' || coalesce(step, 'null') || '|' || coalesce(claim::text, 'null') || '|' || (finished_at is not null)::text
  || '|' || (result_path = pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4')::text
  from public.airveek_videos where id = pg_temp.a('q_old')), 'done|500|42.50|1000|null|null|true|true');
select pg_temp.expect(public.airveek_complete_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, pg_temp.u(1)::text || '/' || pg_temp.a('q_old')::text || '/result-' || (pg_temp.j('j1')->>'claim') || '.mp4', 500, 42.5, null)::text, 'false');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('q_old'), (pg_temp.j('j1')->>'claim')::uuid, 'Late')::text, 'false');

-- Fail: a lost claim gives false; the error is cut to 500 characters and the video is failed.
select pg_temp.expect(public.airveek_fail_video(pg_temp.a('q_new'), gen_random_uuid(), 'Nope')::text, 'false');
select pg_temp.expect(public.airveek_fail_video(pg_temp.a('q_new'), (pg_temp.j('j2')->>'claim')::uuid, repeat('e', 600))::text, 'true');
select pg_temp.expect((select status || '|' || char_length(error) || '|' || coalesce(step, 'null') || '|' || coalesce(claim::text, 'null') || '|' || (finished_at is not null)::text || '|' || (result_path is null)::text
  from public.airveek_videos where id = pg_temp.a('q_new')), 'failed|500|null|null|true|true');
select pg_temp.expect(public.airveek_fail_video(pg_temp.a('q_new'), (pg_temp.j('j2')->>'claim')::uuid, 'Again')::text, 'false');
reset role;

-- Stale work: once is requeued and claimed again; twice fails; a heartbeat 9 minutes old is left alone.
update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where status in ('queued', 'processing');
set local role service_role;
select pg_temp.add_video('s_once', pg_temp.u(4), 'processing', now() - interval '5 hours', p_claim => '00000000-0000-4000-8000-0000000c1a11', p_attempts => 1::smallint, p_heartbeat => now() - interval '11 minutes');
select pg_temp.add_video('s_twice', pg_temp.u(4), 'processing', now() - interval '4 hours', p_claim => '00000000-0000-4000-8000-0000000c1a12', p_attempts => 2::smallint, p_heartbeat => now() - interval '11 minutes');
select pg_temp.add_video('s_fresh', pg_temp.u(4), 'processing', now() - interval '6 hours', p_claim => '00000000-0000-4000-8000-0000000c1a13', p_attempts => 1::smallint, p_heartbeat => now() - interval '9 minutes');
select set_config('test.j3', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('j3')->>'id', pg_temp.a('s_once')::text);
select pg_temp.expect((select attempts::text from public.airveek_videos where id = pg_temp.a('s_once')), '2');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('s_once'), '00000000-0000-4000-8000-0000000c1a11', 'Old')::text, 'false');
select pg_temp.expect(public.airveek_progress_video(pg_temp.a('s_once'), (pg_temp.j('j3')->>'claim')::uuid, 'New')::text, 'true');
select pg_temp.expect((select status || '|' || coalesce(error, 'null') || '|' || (finished_at is not null)::text || '|' || coalesce(claim::text, 'null') from public.airveek_videos where id = pg_temp.a('s_twice')),
  'failed|Editing stopped unexpectedly. Delete this video and send it again.|true|null');
select pg_temp.expect((select status || '|' || attempts::text || '|' || (claim = '00000000-0000-4000-8000-0000000c1a13'::uuid)::text from public.airveek_videos where id = pg_temp.a('s_fresh')), 'processing|1|true');
select pg_temp.expect((public.airveek_claim_video() is null)::text, 'true');
reset role;

-- Expiry: uploads older than 25 hours and stalled deletions (over 1 hour) are returned; 24h59m and 59m are not.
set local role service_role;
select pg_temp.add_video('e_up_old', pg_temp.u(5), 'uploading', null, p_created => now() - interval '25 hours 1 minute', p_updated => now() - interval '25 hours 1 minute');
select pg_temp.add_video('e_up_edge', pg_temp.u(5), 'uploading', null, p_created => now() - interval '24 hours 59 minutes', p_updated => now() - interval '24 hours 59 minutes');
select pg_temp.add_video('e_del_old', pg_temp.u(5), 'deleting', null, p_created => now() - interval '2 hours', p_updated => now() - interval '61 minutes');
select pg_temp.add_video('e_del_new', pg_temp.u(5), 'deleting', null, p_created => now() - interval '2 hours', p_updated => now() - interval '59 minutes');
select pg_temp.add_video('e_done', pg_temp.u(5), 'done', null, p_created => now() - interval '30 hours', p_updated => now() - interval '30 hours', p_finished => now() - interval '30 hours');
update public.airveek_videos set result_path = pg_temp.u(5)::text || '/' || pg_temp.a('e_del_old')::text || '/result-aaaa.mp4', result_size = 77 where id = pg_temp.a('e_del_old');
update public.airveek_video_files set upload_id = 'up-e' where video_id = pg_temp.a('e_up_old');
select set_config('test.x1', public.airveek_expired_videos()::text, true);
select pg_temp.expect((pg_temp.a('e_up_old')::text = any(pg_temp.ids(pg_temp.j('x1'))))::text, 'true');
select pg_temp.expect((pg_temp.a('e_del_old')::text = any(pg_temp.ids(pg_temp.j('x1'))))::text, 'true');
select pg_temp.expect((pg_temp.a('e_up_edge')::text = any(pg_temp.ids(pg_temp.j('x1'))))::text, 'false');
select pg_temp.expect((pg_temp.a('e_del_new')::text = any(pg_temp.ids(pg_temp.j('x1'))))::text, 'false');
select pg_temp.expect((pg_temp.a('e_done')::text = any(pg_temp.ids(pg_temp.j('x1'))))::text, 'false');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('e_up_old')), 'deleting');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('e_up_edge')), 'uploading');
select pg_temp.expect((select e->'objects'->0->>'upload_id' from jsonb_array_elements(pg_temp.j('x1')) e where e->>'id' = pg_temp.a('e_up_old')::text), 'up-e');
select pg_temp.expect((select e->'objects'->-1->>'path' || '|' || jsonb_typeof(e->'objects'->-1->'upload_id') || '|' || jsonb_array_length(e->'objects')::text
  from jsonb_array_elements(pg_temp.j('x1')) e where e->>'id' = pg_temp.a('e_del_old')::text), pg_temp.u(5)::text || '/' || pg_temp.a('e_del_old')::text || '/result-aaaa.mp4|null|2');

-- At most 20 per call; the next call returns the rest, never the same ones.
select pg_temp.add_video('bulk' || i::text, pg_temp.u(6), 'uploading', null, p_created => now() - interval '26 hours', p_updated => now() - interval '26 hours')
from generate_series(1, 22) as i;
select set_config('test.x2', public.airveek_expired_videos()::text, true);
select pg_temp.expect(jsonb_array_length(pg_temp.j('x2'))::text, '20');
select set_config('test.x3', public.airveek_expired_videos()::text, true);
select pg_temp.expect((select count(*) from unnest(pg_temp.ids(pg_temp.j('x2'))) as a where a = any(pg_temp.ids(pg_temp.j('x3'))))::text, '0');
select pg_temp.expect((jsonb_array_length(pg_temp.j('x3')) >= 1)::text, 'true');

-- Originals: removed 24 hours after a video finished (23h59m stays, 24h01m goes), failed videos too, removed files and uploads never.
select pg_temp.add_video('o_old', pg_temp.u(7), 'done', now() - interval '3 hours', p_finished => now() - interval '24 hours 1 minute');
select pg_temp.add_video('o_edge', pg_temp.u(7), 'done', now() - interval '3 hours', p_finished => now() - interval '23 hours 59 minutes');
select pg_temp.add_video('o_failed', pg_temp.u(7), 'failed', now() - interval '3 hours', p_finished => now() - interval '25 hours');
select pg_temp.add_video('o_removed', pg_temp.u(7), 'done', now() - interval '3 hours', p_finished => now() - interval '25 hours');
update public.airveek_video_files set removed_at = now() - interval '1 hour' where video_id = pg_temp.a('o_removed');
select pg_temp.add_video('o_up', pg_temp.u(7), 'uploading', null);
select pg_temp.add_video('o_many', pg_temp.u(8), 'done', now() - interval '3 hours', p_finished => now() - interval '30 hours');
insert into public.airveek_video_files (video_id, user_id, position, path, file_name, mime, size)
select pg_temp.a('o_many'), pg_temp.u(8), i, pg_temp.u(8)::text || '/' || pg_temp.a('o_many')::text || '/' || gen_random_uuid()::text || '.mp4', 'more.mp4', 'video/mp4', 10
from generate_series(1, 100) as i;
select set_config('test.y1', public.airveek_expired_originals()::text, true);
select pg_temp.expect(jsonb_array_length(pg_temp.j('y1'))::text, '100');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y1')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_edge')))::text, '0');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y1')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_removed')))::text, '0');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y1')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_up')))::text, '0');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y1')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_old')))::text, '0');
select pg_temp.expect(public.airveek_mark_originals_removed(array(select (e->>'id')::uuid from jsonb_array_elements(pg_temp.j('y1')) e))::text, '');
select set_config('test.y2', public.airveek_expired_originals()::text, true);
-- Two 30-hour-old originals of o_many and e_done were in the first batch's tie; the rest are these four.
select pg_temp.expect(jsonb_array_length(pg_temp.j('y2'))::text, '4');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y2')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_old')))::text, '1');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('y2')) e where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('o_failed')))::text, '1');
select pg_temp.expect(public.airveek_mark_originals_removed(array(select (e->>'id')::uuid from jsonb_array_elements(pg_temp.j('y2')) e))::text, '');
select pg_temp.expect((select count(*) from public.airveek_video_files where removed_at is null and video_id in (pg_temp.a('o_old'), pg_temp.a('o_failed')))::text, '0');
-- Marking is only for done or failed videos: an uploading file stays.
select pg_temp.expect(public.airveek_mark_originals_removed(array(select id from public.airveek_video_files where video_id = pg_temp.a('o_up')))::text, '');
select pg_temp.expect((select count(*) from public.airveek_video_files where video_id = pg_temp.a('o_up') and removed_at is null)::text, '1');
reset role;

-- Totals: results count in full and removed originals do not.
set local role service_role;
select pg_temp.add_video('d_res', pg_temp.u(2), 'done', now() - interval '2 hours', p_finished => now() - interval '1 hour');
update public.airveek_videos set result_path = pg_temp.u(2)::text || '/' || pg_temp.a('d_res')::text || '/result-bbbb.mp4', result_size = 1000 where id = pg_temp.a('d_res');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(5), '[{"name":"capped.mp4","size":1,"mime":"video/mp4"}]', 'Hello', null, pg_temp.total_bytes()), 'P0001 storage_full');
select pg_temp.expect(pg_temp.try_create(pg_temp.u(5), '[{"name":"capped.mp4","size":1,"mime":"video/mp4"}]', 'Hello', null, pg_temp.total_bytes() + 1), 'OK');
select pg_temp.expect((select count(*) from public.airveek_videos where user_id = pg_temp.u(2) and result_size = 1000)::text, '1');

-- Begin delete returns the originals first, then the result object, and a delete is refused for a processing video.
select pg_temp.expect((select jsonb_array_length(public.airveek_begin_delete_video(pg_temp.u(2), pg_temp.a('d_res')))::text), '2');
select pg_temp.expect(((public.airveek_begin_delete_video(pg_temp.u(2), pg_temp.a('d_res'))->-1)->>'path' like '%/result-bbbb.mp4')::text, 'true');
select pg_temp.expect(jsonb_typeof(public.airveek_begin_delete_video(pg_temp.u(2), pg_temp.a('d_res'))->-1->'upload_id'), 'null');
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('d_res')), 'deleting');
select pg_temp.expect(pg_temp.try_finish(pg_temp.u(2), pg_temp.a('d_res')), 'OK');
reset role;

-- The owner sees the finished video and its result fields (the result path stays hidden, checked above).
set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect((select count(*) from public.airveek_videos where id = pg_temp.a('q_old'))::text, '1');
select pg_temp.expect((select (result_seconds::text || '|' || (notes is not null)::text) from public.airveek_videos where id = pg_temp.a('q_old')), '42.50|true');
reset role;

-- Questions, answers, names and draft pictures. Users v(1) and v(2) exist only in this transaction.
create function pg_temp.v(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000f00' || n)::uuid
$$;

create function pg_temp.good_questions() returns text language sql immutable as $$
  select '[{"id":"q1","kind":"name","text":"How do you spell your company name?","options":["Lumora","Lumorra"],"heard":"Lumorra"},{"id":"q2","kind":"choice","text":"Which product do you show?","options":["Shoes","Bags"]}]'
$$;

create function pg_temp.try_answer(p_user uuid, p_video uuid, p_answers text) returns text language plpgsql as $$
begin
  perform public.airveek_answer_video(p_user, p_video, p_answers::jsonb);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_ask(p_video uuid, p_claim uuid, p_questions text) returns text language plpgsql as $$
begin
  return public.airveek_ask_video(p_video, p_claim, p_questions::jsonb)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_preview(p_video uuid, p_claim uuid, p_preview text) returns text language plpgsql as $$
begin
  return public.airveek_preview_video(p_video, p_claim, p_preview)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.v(1), 'answers-1@example.invalid', now()),
  (pg_temp.v(2), 'answers-2@example.invalid', now());

-- Only the service role may call the new functions. Signed-in users read their own answers, questions and drafts, and their own names.
set local role anon;
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_answer_video(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb)$q$), '42501 permission denied for function airveek_answer_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_ask_video(gen_random_uuid(), gen_random_uuid(), '[]'::jsonb)$q$), '42501 permission denied for function airveek_ask_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_preview_video(gen_random_uuid(), gen_random_uuid(), null)$q$), '42501 permission denied for function airveek_preview_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_video_context(gen_random_uuid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_video_context');
select pg_temp.expect(pg_temp.try_sql('select user_id from public.airveek_names'), '42501 permission denied for table airveek_names');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.v(1));
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_answer_video(auth.uid(), gen_random_uuid(), '{}'::jsonb)$q$), '42501 permission denied for function airveek_answer_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_ask_video(auth.uid(), gen_random_uuid(), '[]'::jsonb)$q$), '42501 permission denied for function airveek_ask_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_preview_video(auth.uid(), gen_random_uuid(), null)$q$), '42501 permission denied for function airveek_preview_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_video_context(auth.uid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_video_context');
select pg_temp.expect(pg_temp.try_sql('select answers, questions, preview, preview_at from public.airveek_videos'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select claim from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select user_id, name, created_at from public.airveek_names'), 'OK');
select pg_temp.expect(pg_temp.try_sql($q$insert into public.airveek_names (user_id, name) values (auth.uid(), 'Sneaky')$q$), '42501 permission denied for table airveek_names');
select pg_temp.expect(pg_temp.try_sql($q$update public.airveek_videos set answers = '{}'$q$), '42501 permission denied for table airveek_videos');
reset role;

-- Videos for this section: a processing video (n_proc), a finished one, one being deleted, a stale lease, and a second user's processing video.
set local role service_role;
select pg_temp.add_video('n_up', pg_temp.v(1), 'uploading', null);
select pg_temp.add_video('n_proc', pg_temp.v(1), 'processing', now() - interval '1 hour', p_claim => '00000000-0000-4000-8000-0000000a1001', p_attempts => 1::smallint, p_heartbeat => now());
select pg_temp.add_video('n_done', pg_temp.v(1), 'done', now() - interval '2 hours', p_finished => now());
select pg_temp.add_video('n_del', pg_temp.v(1), 'deleting', null);
select pg_temp.add_video('n_stale', pg_temp.v(1), 'processing', now() - interval '2 hours', p_claim => '00000000-0000-4000-8000-0000000a1002', p_attempts => 1::smallint, p_heartbeat => now() - interval '11 minutes');
select pg_temp.add_video('n_other', pg_temp.v(2), 'processing', now() - interval '1 hour', p_claim => '00000000-0000-4000-8000-0000000a1003', p_attempts => 1::smallint, p_heartbeat => now());
select pg_temp.add_video('n_fail', pg_temp.v(2), 'processing', now() - interval '1 hour', p_claim => '00000000-0000-4000-8000-0000000a1004', p_attempts => 1::smallint, p_heartbeat => now());
select pg_temp.add_video('n_queued', pg_temp.v(2), 'queued', now());
select pg_temp.add_video('n_decoy', pg_temp.v(2), 'queued', now() - interval '1 year');
select pg_temp.expect((select answers::text || '|' || (questions is null)::text || '|' || (preview is null)::text from public.airveek_videos where id = pg_temp.a('n_up')), '{}|true|true');

-- Answers: merged, trimmed, an empty answer means "you decide", and a later answer replaces the earlier one for the same key.
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":"Get customers","look":"  Clean and professional  "}'), 'OK');
select pg_temp.expect((select answers->>'look' || '|' || (answers->>'goal') from public.airveek_videos where id = pg_temp.a('n_proc')), 'Clean and professional|Get customers');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"length":"","look":"Bold and energetic"}'), 'OK');
select pg_temp.expect((select (select count(*) from jsonb_object_keys(answers))::text || '|' || (answers->>'length') || '|' || (answers->>'look') || '|' || (answers->>'goal') from public.airveek_videos where id = pg_temp.a('n_proc')), '3||Bold and energetic|Get customers');

-- Bad keys and values are refused with invalid_request and change nothing.
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '[]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '"goal"'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"mood":"calm"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":5}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":null}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":["Get customers"]}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":"' || repeat('a', 201) || '"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":"a\nb"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":"a\u0007b"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"Lumora"}'), '22023 invalid_request');
select pg_temp.expect((select answers->>'goal' from public.airveek_videos where id = pg_temp.a('n_proc')), 'Get customers');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"goal":"' || repeat('a', 200) || '"}'), 'OK');
select pg_temp.expect((select char_length(answers->>'goal')::text from public.airveek_videos where id = pg_temp.a('n_proc')), '200');

-- Another user's video is not_found; a finished, deleting or processing-only-by-claim video is video_busy; uploading accepts answers.
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(2), pg_temp.a('n_proc'), '{"goal":"Teach something"}'), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), gen_random_uuid(), '{"goal":"Teach something"}'), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_done'), '{"goal":"Teach something"}'), 'P0001 video_busy');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_del'), '{"goal":"Teach something"}'), 'P0001 video_busy');
select pg_temp.expect((select answers::text from public.airveek_videos where id = pg_temp.a('n_done')), '{}');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_up'), '{"goal":"Teach something"}'), 'OK');

-- Questions: one to three, ids q1..q3 in order, strict shape. The worker writes them once, with its current claim.
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', (select jsonb_agg(jsonb_build_object('id', 'q' || i, 'kind', 'choice', 'text', 'Question number ' || i, 'options', jsonb_build_array('A', 'B')))::text from generate_series(1, 4) as i)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q2","kind":"choice","text":"Which product do you show?","options":["Shoes","Bags"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"other","text":"Which product do you show?","options":["Shoes","Bags"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Hi","options":["Shoes","Bags"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["A","B","C","D","E"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes","Shoes"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes",""]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes","' || repeat('x', 41) || '"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"name","text":"How do you spell your company name?","options":["Lumora","Lumorra"]}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes","Bags"],"heard":"Bags"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"name","text":"How do you spell your company name?","options":["Lumora","Lumorra"],"heard":"' || repeat('h', 61) || '"}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '[{"id":"q1","kind":"choice","text":"Which product do you show?","options":["Shoes","Bags"],"extra":1}]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', '{"id":"q1"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1099', pg_temp.good_questions()), 'false');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_done'), '00000000-0000-4000-8000-0000000a1001', pg_temp.good_questions()), 'false');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', pg_temp.good_questions()), 'true');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', pg_temp.good_questions()), 'false');
select pg_temp.expect((select jsonb_array_length(questions)::text || '|' || (questions->0->>'heard') from public.airveek_videos where id = pg_temp.a('n_proc')), '2|Lumorra');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_other'), '00000000-0000-4000-8000-0000000a1003', pg_temp.good_questions()), 'true');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(2), pg_temp.a('n_other'), '{"q1":"Zoe Mart","q2":"Bags"}'), 'OK');

-- Names: a name answer is kept once per user (case does not matter), only for name questions, 2 to 30 characters, and only the 30 newest.
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"Lumora"}'), 'OK');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"lumora"}'), 'OK');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1))::text, '1');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"A","q2":"Shoes"}'), 'OK');
-- A corrected answer takes the earlier spelling back; one letter is too short to save.
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1))::text, '0');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":""}'), 'OK');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"' || repeat('m', 31) || '"}'), 'OK');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1))::text, '0');
insert into public.airveek_names (user_id, name, created_at) select pg_temp.v(1), 'Name ' || lpad(i::text, 2, '0'), clock_timestamp() - make_interval(hours => 40 - i) from generate_series(1, 30) as i;
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_proc'), '{"q1":"Name 31"}'), 'OK');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1))::text, '30');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1) and name in ('Lumora', 'Name 01'))::text, '0');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(1) and name = 'Name 31')::text, '1');
reset role;

-- Names are readable only by their owner.
set local role authenticated;
select pg_temp.as_user(pg_temp.v(1));
select pg_temp.expect((select count(*) from public.airveek_names)::text, '30');
select pg_temp.expect((select count(*) from public.airveek_names where user_id = pg_temp.v(2))::text, '0');
select pg_temp.as_user(pg_temp.v(2));
select pg_temp.expect((select count(*) from public.airveek_names)::text, '1');
select pg_temp.expect((select name from public.airveek_names), 'Zoe Mart');
reset role;

-- Context for the worker: answers and the owner's names, newest first; null for a claim that is not valid.
set local role service_role;
select pg_temp.expect((public.airveek_video_context(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1099') is null)::text, 'true');
select pg_temp.expect((public.airveek_video_context(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001')->'answers'->>'look'), 'Bold and energetic');
select pg_temp.expect((public.airveek_video_context(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001')->'names'->>0), 'Name 31');
select pg_temp.expect((select jsonb_array_length(public.airveek_video_context(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001')->'names'))::text, '30');

-- Draft pictures: only the JPEG data URL shape and at most 300000 characters, with the right claim.
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1099', 'data:image/jpeg;base64,AAAA'), 'false');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/png;base64,AAAA'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/jpeg;base64,'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/jpeg;base64,AA AA'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/jpeg;base64,' || repeat('A', 300000)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/jpeg;base64,' || repeat('A', 299977)), 'true');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_proc'), '00000000-0000-4000-8000-0000000a1001', 'data:image/jpeg;base64,AAAA'), 'true');
select pg_temp.expect((select (preview = 'data:image/jpeg;base64,AAAA')::text || '|' || (preview_at is not null)::text from public.airveek_videos where id = pg_temp.a('n_proc')), 'true|true');

-- A preview is cleared when the video is done, failed, deleted, or queued again after a lost lease (questions and their answers go too).
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_other'), '00000000-0000-4000-8000-0000000a1003', 'data:image/jpeg;base64,AAAA'), 'true');
select pg_temp.expect(public.airveek_complete_video(pg_temp.a('n_other'), '00000000-0000-4000-8000-0000000a1003', pg_temp.v(2)::text || '/' || pg_temp.a('n_other')::text || '/result-00000000-0000-4000-8000-0000000a1003.mp4', 500, 10, null)::text, 'true');
select pg_temp.expect((select (preview is null)::text || '|' || (preview_at is null)::text || '|' || status || '|' || (answers->>'q1') from public.airveek_videos where id = pg_temp.a('n_other')), 'true|true|done|Zoe Mart');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_fail'), '00000000-0000-4000-8000-0000000a1004', 'data:image/jpeg;base64,AAAA'), 'true');
select pg_temp.expect(public.airveek_fail_video(pg_temp.a('n_fail'), '00000000-0000-4000-8000-0000000a1004', 'Broken')::text, 'true');
select pg_temp.expect((select (preview is null)::text || '|' || (preview_at is null)::text || '|' || status from public.airveek_videos where id = pg_temp.a('n_fail')), 'true|true|failed');
update public.airveek_videos set preview = 'data:image/jpeg;base64,AAAA', preview_at = now() where id = pg_temp.a('n_queued');
select pg_temp.expect((public.airveek_begin_delete_video(pg_temp.v(2), pg_temp.a('n_queued')) is not null)::text, 'true');
select pg_temp.expect((select (preview is null)::text || '|' || (preview_at is null)::text || '|' || status from public.airveek_videos where id = pg_temp.a('n_queued')), 'true|true|deleting');
select pg_temp.expect(pg_temp.try_ask(pg_temp.a('n_stale'), '00000000-0000-4000-8000-0000000a1002', pg_temp.good_questions()), 'true');
select pg_temp.expect(pg_temp.try_answer(pg_temp.v(1), pg_temp.a('n_stale'), '{"goal":"Teach something","q1":"Stalewood"}'), 'OK');
select pg_temp.expect(pg_temp.try_preview(pg_temp.a('n_stale'), '00000000-0000-4000-8000-0000000a1002', 'data:image/jpeg;base64,AAAA'), 'true');
-- The lease is 11 minutes old: the next claim takes it back and queues it. The decoy is older, so it is claimed instead.
select pg_temp.expect(((public.airveek_claim_video()->>'id') = pg_temp.a('n_decoy')::text)::text, 'true');
select pg_temp.expect((select status || '|' || (preview is null)::text || '|' || (preview_at is null)::text || '|' || (questions is null)::text || '|' || (answers ? 'q1')::text || '|' || (answers->>'goal') from public.airveek_videos where id = pg_temp.a('n_stale')), 'queued|true|true|true|false|Teach something');
reset role;

-- Legacy rows and the old worker: a row written without the new columns gets the defaults, and the answers stay a plain object.
select pg_temp.expect((select answers::text || '|' || (questions is null)::text || '|' || (preview is null)::text from public.airveek_videos where id = pg_temp.a('n_done')), '{}|true|true');

-- Quick changes. Users v(3) to v(6) exist only in this transaction. The queue is emptied first, as in the worker section.
create function pg_temp.try_change(p_user uuid, p_parent uuid, p_text text) returns text language plpgsql as $$
begin
  perform public.airveek_change_video(p_user, p_parent, p_text, 1000000000000000);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_correct(p_video uuid, p_claim uuid, p_wrong text, p_right text) returns text language plpgsql as $$
begin
  return public.airveek_correct_name(p_video, p_claim, p_wrong, p_right)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.v(3), 'changes-3@example.invalid', now()),
  (pg_temp.v(4), 'changes-4@example.invalid', now()),
  (pg_temp.v(5), 'changes-5@example.invalid', now()),
  (pg_temp.v(6), 'changes-6@example.invalid', now());

update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where status in ('queued', 'processing');

-- Grants: the new functions are service-only, and signed-in users can read the three new columns.
set local role anon;
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_change_video(gen_random_uuid(), gen_random_uuid(), 'x', 1)$q$), '42501 permission denied for function airveek_change_video');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_mark_changeable(gen_random_uuid(), gen_random_uuid())$q$), '42501 permission denied for function airveek_mark_changeable');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_kept_projects(array[gen_random_uuid()])$q$), '42501 permission denied for function airveek_kept_projects');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_drop_projects(array[gen_random_uuid()])$q$), '42501 permission denied for function airveek_drop_projects');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_correct_name(gen_random_uuid(), gen_random_uuid(), null, 'Ann')$q$), '42501 permission denied for function airveek_correct_name');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.v(3));
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_change_video(auth.uid(), gen_random_uuid(), 'x', 1)$q$), '42501 permission denied for function airveek_change_video');
select pg_temp.expect(pg_temp.try_sql('select parent, root, changeable from public.airveek_videos'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_kept_projects(array[gen_random_uuid()])'), '42501 permission denied for function airveek_kept_projects');
reset role;

-- The columns must agree: a parent without a root (or the reverse) is refused.
select pg_temp.add_video('k_check', pg_temp.v(3), 'done', now() - interval '1 hour', p_finished => now() - interval '1 hour');
select pg_temp.expect(left(pg_temp.try_sql($q$update public.airveek_videos set parent = id where id = pg_temp.a('k_check')$q$), 5), '23514');

-- A change on a video that is not changeable, a missing video, and another user's video.
select pg_temp.add_video('c_root', pg_temp.v(3), 'done', now() - interval '3 hours', p_finished => now() - interval '3 hours');
set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), 'Make it red'), 'P0001 not_changeable');
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), gen_random_uuid(), 'Make it red'), 'P0002 not_found');
reset role;

update public.airveek_videos set changeable = true, result_path = pg_temp.v(3)::text || '/' || pg_temp.a('c_root')::text || '/result-1111.mp4', result_size = 100
where id = pg_temp.a('c_root');

set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(4), pg_temp.a('c_root'), 'Make it red'), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), '   '), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), repeat('x', 1001)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), null), '22023 invalid_request');
reset role;

-- The fourth active video: three active videos of the user (in another chat) refuse a change.
select pg_temp.add_video('act1', pg_temp.v(3), 'queued', now() - interval '2 hours');
select pg_temp.add_video('act2', pg_temp.v(3), 'processing', now() - interval '2 hours', p_claim => '00000000-0000-4000-8000-0000000d0001', p_attempts => 1::smallint, p_heartbeat => now());
select pg_temp.add_video('act3', pg_temp.v(3), 'uploading', null);
set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), 'Make it red'), 'P0001 video_limit');
reset role;
update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where id in (pg_temp.a('act1'), pg_temp.a('act2'), pg_temp.a('act3'));

-- Storage: a user whose results already pass 2 GiB cannot start a change.
select pg_temp.add_video('st_root', pg_temp.v(4), 'done', now() - interval '2 hours', p_finished => now() - interval '2 hours');
update public.airveek_videos set changeable = true, result_size = 2147483649 where id = pg_temp.a('st_root');
set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(4), pg_temp.a('st_root'), 'Make it red'), 'P0001 storage_limit');
reset role;

-- A change: its fields, then a second change refused while the chat has one in the queue.
set local role service_role;
-- All of Airveek is full: no new version.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_change_video(%L, %L, %L, 1)', pg_temp.v(3), pg_temp.a('c_root'), 'x')), 'P0001 storage_full');
select set_config('test.k1', public.airveek_change_video(pg_temp.v(3), pg_temp.a('c_root'), '  Make it red  ', 1000000000000000)::text, true);
reset role;
select pg_temp.expect((select status || '|' || prompt || '|' || (parent = pg_temp.a('c_root'))::text || '|' || (root = pg_temp.a('c_root'))::text
  || '|' || (title = 'Title c_root')::text || '|' || changeable::text || '|' || (submitted_at is not null)::text
  from public.airveek_videos where id = pg_temp.a('k1')), 'queued|Make it red|true|true|true|false|true');
set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(3), pg_temp.a('c_root'), 'Again'), 'P0001 video_busy');
reset role;

-- A chain: k1 from the root, k2 from k1. Then the first version goes with both versions after it.
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, result_path = pg_temp.v(3)::text || '/' || pg_temp.a('k1')::text || '/result-2222.mp4', result_size = 50
where id = pg_temp.a('k1');
set local role service_role;
select set_config('test.k2', public.airveek_change_video(pg_temp.v(3), pg_temp.a('k1'), 'Second change', 1000000000000000)::text, true);
reset role;
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, result_path = pg_temp.v(3)::text || '/' || pg_temp.a('k2')::text || '/result-3333.mp4', result_size = 60
where id = pg_temp.a('k2');
select pg_temp.expect((select (parent = pg_temp.a('k1'))::text || '|' || (root = pg_temp.a('c_root'))::text from public.airveek_videos where id = pg_temp.a('k2')), 'true|true');

-- Deleting the root: the file, and the results of the root, k1 and k2 come back; all four rows are gone after finish.
update public.airveek_videos set result_path = pg_temp.v(3)::text || '/' || pg_temp.a('c_root')::text || '/result-1111.mp4' where id = pg_temp.a('c_root');
set local role service_role;
select set_config('test.del', public.airveek_begin_delete_video(pg_temp.v(3), pg_temp.a('c_root'))::text, true);
reset role;
select pg_temp.expect((select jsonb_array_length(pg_temp.j('del'))::text), '4');
select pg_temp.expect((select count(*) from jsonb_array_elements(pg_temp.j('del')) e
  where e->>'path' in (select path from public.airveek_video_files where video_id = pg_temp.a('c_root'))
     or e->>'path' in (select result_path from public.airveek_videos where id in (pg_temp.a('c_root'), pg_temp.a('k1'), pg_temp.a('k2'))))::text, '4');
select pg_temp.expect((select string_agg(status, ',' order by id) from public.airveek_videos where id in (pg_temp.a('c_root'), pg_temp.a('k1'), pg_temp.a('k2'))), 'deleting,deleting,deleting');
set local role service_role;
select pg_temp.expect(pg_temp.try_finish(pg_temp.v(3), pg_temp.a('c_root')), 'OK');
reset role;
select pg_temp.expect((select count(*) from public.airveek_videos where id in (pg_temp.a('c_root'), pg_temp.a('k1'), pg_temp.a('k2')))::text, '0');
select pg_temp.expect((select count(*) from public.airveek_video_files where video_id = pg_temp.a('c_root'))::text, '0');

-- A middle version: deleting k1 of a chain takes k2 with it, not the root. A version being made in the chain refuses it.
select pg_temp.add_video('m_root', pg_temp.v(5), 'done', now() - interval '4 hours', p_finished => now() - interval '4 hours');
update public.airveek_videos set changeable = true, result_path = pg_temp.v(5)::text || '/' || pg_temp.a('m_root')::text || '/result-4444.mp4' where id = pg_temp.a('m_root');
set local role service_role;
select set_config('test.m1', public.airveek_change_video(pg_temp.v(5), pg_temp.a('m_root'), 'M one', 1000000000000000)::text, true);
reset role;
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, result_path = pg_temp.v(5)::text || '/' || pg_temp.a('m1')::text || '/result-5555.mp4', result_size = 10 where id = pg_temp.a('m1');
set local role service_role;
select set_config('test.m2', public.airveek_change_video(pg_temp.v(5), pg_temp.a('m1'), 'M two', 1000000000000000)::text, true);
reset role;
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, result_path = pg_temp.v(5)::text || '/' || pg_temp.a('m2')::text || '/result-6666.mp4', result_size = 10 where id = pg_temp.a('m2');
update public.airveek_videos set status = 'processing', claim = '00000000-0000-4000-8000-0000000d0002', heartbeat_at = now() where id = pg_temp.a('m2');
set local role service_role;
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_begin_delete_video(pg_temp.v(5), pg_temp.a('m1'))$q$), 'P0001 video_busy');
reset role;
select pg_temp.expect((select status from public.airveek_videos where id = pg_temp.a('m2')), 'processing');
update public.airveek_videos set status = 'done', claim = null, finished_at = now() where id = pg_temp.a('m2');
set local role service_role;
select set_config('test.del2', public.airveek_begin_delete_video(pg_temp.v(5), pg_temp.a('m1'))::text, true);
reset role;
select pg_temp.expect((select jsonb_array_length(pg_temp.j('del2'))::text), '2');
select pg_temp.expect((select count(*) from public.airveek_videos where status = 'deleting' and id in (pg_temp.a('m1'), pg_temp.a('m2')))::text || '|' || (select status from public.airveek_videos where id = pg_temp.a('m_root')), '2|done');
set local role service_role;
select pg_temp.expect(pg_temp.try_finish(pg_temp.v(5), pg_temp.a('m1')), 'OK');
reset role;
select pg_temp.expect((select string_agg(status, ',' order by id) from public.airveek_videos where id = pg_temp.a('m_root')), 'done');
select pg_temp.expect((select count(*) from public.airveek_videos where id in (pg_temp.a('m1'), pg_temp.a('m2')))::text, '0');

-- Expiry: a version comes before the video it was made from in the returned list.
select pg_temp.add_video('ex_root', pg_temp.v(5), 'deleting', null, p_created => now() - interval '3 hours', p_updated => now() - interval '2 hours');
select pg_temp.add_video('ex_child', pg_temp.v(5), 'deleting', null, p_created => now() - interval '2 hours', p_updated => now() - interval '2 hours');
update public.airveek_videos set parent = pg_temp.a('ex_root'), root = pg_temp.a('ex_root') where id = pg_temp.a('ex_child');
select set_config('test.ex', public.airveek_expired_videos()::text, true);
select pg_temp.expect(((select n from jsonb_array_elements(pg_temp.j('ex')) with ordinality as x(e, n) where e->>'id' = pg_temp.a('ex_child')::text)
  < (select n from jsonb_array_elements(pg_temp.j('ex')) with ordinality as x(e, n) where e->>'id' = pg_temp.a('ex_root')::text))::text, 'true');

-- Claims: a change is claimed before an older normal video, and says which video it starts from.
update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where status in ('queued', 'processing');
select pg_temp.add_video('cl_normal', pg_temp.v(5), 'queued', now() - interval '3 hours');
select pg_temp.add_video('cl_root', pg_temp.v(6), 'done', now() - interval '4 hours', p_finished => now() - interval '4 hours');
update public.airveek_videos set changeable = true where id = pg_temp.a('cl_root');
set local role service_role;
select set_config('test.cl_change', public.airveek_change_video(pg_temp.v(6), pg_temp.a('cl_root'), 'Make it shorter', 1000000000000000)::text, true);
reset role;
set local role service_role;
select set_config('test.cc1', public.airveek_claim_video()::text, true);
reset role;
select pg_temp.expect(pg_temp.j('cc1')->>'id', pg_temp.a('cl_change')::text);
select pg_temp.expect(pg_temp.j('cc1')->>'parent', pg_temp.a('cl_root')::text);
set local role service_role;
select set_config('test.cc2', public.airveek_claim_video()::text, true);
reset role;
select pg_temp.expect(pg_temp.j('cc2')->>'id', pg_temp.a('cl_normal')::text);
select pg_temp.expect(((pg_temp.j('cc2')->>'parent') is null)::text, 'true');

-- Worker writes: mark changeable only with the claim, kept projects are the done ones, dropping ends the change.
set local role service_role;
select pg_temp.expect(public.airveek_mark_changeable(pg_temp.a('cl_change'), '00000000-0000-4000-8000-0000000d0099')::text, 'false');
select pg_temp.expect(public.airveek_mark_changeable(pg_temp.a('cl_change'), (pg_temp.j('cc1')->>'claim')::uuid)::text, 'true');
select pg_temp.expect((select changeable::text from public.airveek_videos where id = pg_temp.a('cl_change')), 'true');
select pg_temp.expect((select public.airveek_kept_projects(array[pg_temp.a('cl_root'), pg_temp.a('cl_change'), gen_random_uuid()]) = array[pg_temp.a('cl_root')])::text, 'true');
select pg_temp.expect((select public.airveek_kept_projects(array[pg_temp.a('cl_change')]) = '{}'::uuid[])::text, 'true');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_drop_projects(array[pg_temp.a('cl_root')])$q$), 'OK');
reset role;
select pg_temp.expect((select changeable::text from public.airveek_videos where id = pg_temp.a('cl_root')), 'false');
set local role service_role;
select pg_temp.expect(pg_temp.try_change(pg_temp.v(6), pg_temp.a('cl_root'), 'Again'), 'P0001 not_changeable');
reset role;

-- Names corrected in a change. v(5) has the names "Lumorra" and "lumora"; the video is being made with claim d0003.
insert into public.airveek_names (user_id, name, created_at) values
  (pg_temp.v(5), 'Lumorra', clock_timestamp() - interval '2 hours'),
  (pg_temp.v(5), 'lumora', clock_timestamp() - interval '1 hour');
select pg_temp.add_video('nm_proc', pg_temp.v(5), 'processing', now() - interval '1 hour', p_claim => '00000000-0000-4000-8000-0000000d0003', p_attempts => 1::smallint, p_heartbeat => now());
set local role service_role;
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0099', 'Lumorra', 'Lumora'), 'false');
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', 'Lumorra', 'A'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', 'Lumorra', repeat('n', 31)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', 'Lumorra', E'Ann\nBee'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', 'Lumorra', 'Lumora'), 'true');
reset role;
select pg_temp.expect((select string_agg(name, ',' order by name) from public.airveek_names where user_id = pg_temp.v(5)), 'Lumora');
set local role service_role;
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', null, 'Zoe Ann'), 'true');
select pg_temp.expect(pg_temp.try_correct(pg_temp.a('nm_proc'), '00000000-0000-4000-8000-0000000d0003', 'ZOE ANN', 'Zoe Anne'), 'true');
reset role;
select pg_temp.expect((select string_agg(name, ',' order by name) from public.airveek_names where user_id = pg_temp.v(5)), 'Lumora,Zoe Anne');


-- Quality: a video is normal unless asked, high is stored and comes back in the claim, null or an unknown value is refused
-- with nothing created, and a change copies its parent's quality. User v(7) exists only in this transaction.
create function pg_temp.try_quality(p_user uuid, p_quality text) returns text language plpgsql as $$
begin
  perform public.airveek_create_video(p_user, 'Hello', null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'::jsonb, 9663676416, p_quality);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

insert into auth.users (id, email, email_confirmed_at) values (pg_temp.v(7), 'quality-7@example.invalid', now());
update public.airveek_videos set status = 'failed', finished_at = now(), error = 'Test setup.' where status in ('queued', 'processing');

set local role service_role;
select pg_temp.expect(pg_temp.try_quality(pg_temp.v(7), null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_quality(pg_temp.v(7), 'ultra'), '22023 invalid_request');
select pg_temp.expect((select count(*)::text from public.airveek_videos where user_id = pg_temp.v(7)), '0');
select set_config('test.q_normal', (public.airveek_create_video(pg_temp.v(7), 'Hello', null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'::jsonb, 9663676416)->>'id'), true);
select set_config('test.q_high', (public.airveek_create_video(pg_temp.v(7), 'Hello', null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'::jsonb, 9663676416, 'high')->>'id'), true);
select pg_temp.expect((select quality from public.airveek_videos where id = pg_temp.a('q_normal')), 'normal');
select pg_temp.expect((select quality from public.airveek_videos where id = pg_temp.a('q_high')), 'high');
select pg_temp.expect(public.airveek_submit_video(pg_temp.v(7), pg_temp.a('q_high')), 'queued');
select set_config('test.q_claim', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('q_claim')->>'quality', 'high');
reset role;

-- The claimed video is finished and kept; its change copies the quality.
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, claim = null where id = pg_temp.a('q_high');
set local role service_role;
select set_config('test.q_change', public.airveek_change_video(pg_temp.v(7), pg_temp.a('q_high'), 'Make it shorter', 9663676416)::text, true);
select pg_temp.expect((select quality from public.airveek_videos where id = pg_temp.a('q_change')), 'high');
reset role;

rollback;
