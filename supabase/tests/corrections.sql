-- Regression test for the corrections ledger. Uses only synthetic accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/corrections.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000c00' || n)::uuid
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

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'corrections-' || n || '@example.invalid', now() from generate_series(1, 2) as n;

-- u1 has a processing video, a finished one; u2 has a processing video.
insert into public.airveek_videos (id, user_id, title, prompt, status, submitted_at, claim, attempts, heartbeat_at)
values ('00000000-0000-4000-8000-00000000c101', pg_temp.u(1), 'T1', 'P', 'processing', now(), '00000000-0000-4000-8000-0000000c1a01', 1, now()),
       ('00000000-0000-4000-8000-00000000c102', pg_temp.u(1), 'T2', 'P', 'queued', now(), null, 0, null),
       ('00000000-0000-4000-8000-00000000c103', pg_temp.u(2), 'T3', 'P', 'processing', now(), '00000000-0000-4000-8000-0000000c1a03', 1, now());

-- Only the service role may add rules; the video context of a stranger claim is null.
set local role anon;
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_add_correction(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, 'x')$q$), '42501 permission denied for function airveek_add_correction');
select pg_temp.expect(pg_temp.try_sql('select rule from public.airveek_corrections'), '42501 permission denied for table airveek_corrections');
reset role;
set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_add_correction(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, 'x')$q$), '42501 permission denied for function airveek_add_correction');
select pg_temp.expect(pg_temp.try_sql($q$insert into public.airveek_corrections (user_id, rule) values (auth.uid(), '{"kind":"ban","what":"behind"}')$q$), '42501 permission denied for table airveek_corrections');
reset role;

set local role service_role;
-- A rule is saved once; the same rule again bumps times.
select pg_temp.expect(public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01',
  '{"kind":"ban","what":"zoom:punch","scope":"all"}', 'never punch zooms')::text, '1');
select pg_temp.expect(public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01',
  '{"scope":"all","what":"zoom:punch","kind":"ban"}', 'stop the punch zooms')::text, '2');
select pg_temp.expect(public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01',
  '{"kind":"limit","what":"sfx:pop","max":3,"per":"10s","scope":"all"}', 'few pops')::text, '1');
reset role;
select pg_temp.expect((select count(*)::text || '|' || max(times)::text from public.airveek_corrections where user_id = pg_temp.u(1)), '2|2');

-- A wrong claim, a finished video or a bad rule saves nothing.
set local role service_role;
select pg_temp.expect(coalesce(public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', gen_random_uuid(), '{"kind":"ban","what":"behind"}', 'x')::text, 'null'), 'null');
select pg_temp.expect(coalesce(public.airveek_add_correction('00000000-0000-4000-8000-00000000c102', '00000000-0000-4000-8000-0000000c1a01', '{"kind":"ban","what":"behind"}', 'x')::text, 'null'), 'null');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01', '{"kind":"wipe","what":"behind"}', 'x')$q$), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01', '[]', 'x')$q$), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql($q$select public.airveek_add_correction('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01', '{"kind":"ban"}', 'x')$q$), '22023 invalid_request');

-- The video context returns the corrections of the video's owner only, most used first, at most 20.
select pg_temp.expect(public.airveek_video_context('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01')->'corrections'->0->'rule'->>'what', 'zoom:punch');
select pg_temp.expect(public.airveek_video_context('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01')->'corrections'->0->>'times', '2');
select pg_temp.expect(jsonb_array_length(public.airveek_video_context('00000000-0000-4000-8000-00000000c103', '00000000-0000-4000-8000-0000000c1a03')->'corrections')::text, '0');
select pg_temp.expect((public.airveek_video_context('00000000-0000-4000-8000-00000000c101', gen_random_uuid()) is null)::text, 'true');
reset role;
insert into public.airveek_corrections (user_id, rule, times)
select pg_temp.u(1), jsonb_build_object('kind', 'ban', 'what', 'part:p' || i), 1 from generate_series(1, 30) as i;
set local role service_role;
select pg_temp.expect(jsonb_array_length(public.airveek_video_context('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c1a01')->'corrections')::text, '20');
reset role;

-- The owner reads own rules only; the other account sees none of them.
set local role authenticated;
select pg_temp.as_user(pg_temp.u(2));
select pg_temp.expect((select count(*)::text from public.airveek_corrections), '0');
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect((select (count(*) > 0)::text from public.airveek_corrections), 'true');
reset role;

-- Deleting the account takes its rules.
delete from auth.users where id = pg_temp.u(1);
select pg_temp.expect((select count(*)::text from public.airveek_corrections where user_id = pg_temp.u(1)), '0');

rollback;
