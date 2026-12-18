-- Integration regression test for the chat editor: timelines, change specs and the stay-awake lease. Uses only synthetic
-- accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/chat-editor.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000ce' || lpad(n::text, 3, '0'))::uuid
$$;

create function pg_temp.a(n text) returns uuid language sql as $$
  select current_setting('test.' || n)::uuid
$$;

create function pg_temp.j(n text) returns jsonb language sql as $$
  select current_setting('test.' || n)::jsonb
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

create function pg_temp.video(p_user uuid) returns uuid language sql as $$
  select (public.airveek_create_video(p_user, 'Hello', null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'::jsonb,
    1000000000000000)->>'id')::uuid
$$;

-- A timeline as the engine writes it (trimmed). p_words adds that many words, to reach a size.
create function pg_temp.tl(p_plan text, p_editable boolean, p_words integer default 1) returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'plan', p_plan, 'duration', 27.18, 'mode', case when p_editable then 'designed' else 'free' end,
    'editable', p_editable, 'scenes', '[]'::jsonb,
    'words', (select jsonb_agg(jsonb_build_object('i', i, 'text', 'word', 't0', 1.25, 't1', 1.5)) from generate_series(1, p_words) as i))
$$;

create function pg_temp.spec(p_base text, p_ops jsonb default '[{"op":"text","at":"0-13","field":"title","value":"Hi"}]',
  p_ask jsonb default null) returns jsonb language sql as $$
  select jsonb_build_object('v', 1, 'base', p_base, 'ops', p_ops, 'ask', coalesce(p_ask, 'null'::jsonb))
$$;

-- The size of a jsonb value as compact JSON (JSON.stringify), for values whose strings hold no ': ' or ', '.
create function pg_temp.compact(p jsonb) returns integer language sql as $$
  select octet_length(replace(replace(p::text, ': ', ':'), ', ', ','))
$$;

-- Tries a change with a spec and always undoes it: 'OK', or the error it raised.
create function pg_temp.try_change(p_user uuid, p_parent uuid, p_spec jsonb) returns text language plpgsql as $$
begin
  begin
    perform public.airveek_change_video(p_user => p_user, p_parent => p_parent, p_text => 'Quick edits',
      p_total_cap => 1000000000000000, p_spec => p_spec);
    raise exception 'dry_run' using errcode = 'P0999';
  exception when sqlstate 'P0999' then
    return 'OK';
  end;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_timeline(p_video uuid, p_claim uuid, p_timeline jsonb, p_strip text) returns text language plpgsql as $$
begin
  return public.airveek_set_timeline(p_video, p_claim, p_timeline, p_strip)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.try_backfill(p_video uuid, p_timeline jsonb, p_strip text) returns text language plpgsql as $$
begin
  return public.airveek_backfill_timeline(p_video, p_timeline, p_strip)::text;
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

select set_config('test.plan', '9f2c4a1b7e0d3c55', true);
select set_config('test.strip', 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', true);

-- Users 1 to 3 have a chat each, user 4 opens the editor, user 5 has only a video that cannot be changed, user 6 has none.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'chat-editor-' || n || '@example.invalid', now() from generate_series(1, 6) as n;

-- The API roles cannot read the lease, the spec or call the new functions. Signed-in users read timeline and strip only.
set local role anon;
select pg_temp.expect(pg_temp.try_sql('select timeline from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_warm'), '42501 permission denied for table airveek_warm');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_warm_editor(%L)', pg_temp.u(1))), '42501 permission denied for function airveek_warm_editor');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect(pg_temp.try_sql('select timeline, strip from public.airveek_videos'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select change_spec from public.airveek_videos'), '42501 permission denied for table airveek_videos');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_warm'), '42501 permission denied for table airveek_warm');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_warm_editor(%L)', pg_temp.u(1))), '42501 permission denied for function airveek_warm_editor');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_set_timeline(gen_random_uuid(), gen_random_uuid(), ''{}'', null)'),
  '42501 permission denied for function airveek_set_timeline');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_backfill_timeline(gen_random_uuid(), ''{}'', null)'),
  '42501 permission denied for function airveek_backfill_timeline');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_change_video(%L, gen_random_uuid(), 'x', 1, '{}')$q$, pg_temp.u(1))),
  '42501 permission denied for function airveek_change_video');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_drop_projects(array[gen_random_uuid()])'), '42501 permission denied for function airveek_drop_projects');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_timeline_ok(''{}'', null)'), '42501 permission denied for function airveek_timeline_ok');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_change_spec_ok(''{}'')'), '42501 permission denied for function airveek_change_spec_ok');
reset role;

-- One airveek_change_video only (PostgREST cannot choose between overloads), with the spec last.
select pg_temp.expect((select string_agg(pg_get_function_identity_arguments(p.oid), ' / ') from pg_proc as p
  join pg_namespace as n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'airveek_change_video'),
  'p_user uuid, p_parent uuid, p_text text, p_total_cap bigint, p_spec jsonb');

-- Finished versions: p1, p2, p3 and p4 are kept (changeable), p5 is not.
set local role service_role;
select set_config('test.p' || n, pg_temp.video(pg_temp.u(n))::text, true) from generate_series(1, 5) as n;
reset role;
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true
where id in (pg_temp.a('p1'), pg_temp.a('p2'), pg_temp.a('p3'), pg_temp.a('p4'));
update public.airveek_videos set status = 'done', finished_at = now() where id = pg_temp.a('p5');

set local role service_role;
-- Backfill: only a timeline the editor can use, only on a done and kept version, never over an existing one.
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true) || '{"v":2}', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true) || '{"v":"1"}', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl('9F2C4A1B7E0D3C55', true), null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl('9f2c4a1b', true), null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl('', true), null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true) - 'editable', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true) || '{"editable":"yes"}', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true) - 'plan', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), '[]', null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), null, null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true), 'data:image/png;base64,AAAA'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true), 'data:image/jpeg;base64,AA AA'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true), 'data:image/jpeg;base64,'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true),
  'data:image/jpeg;base64,' || repeat('A', 199978)), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p5'), pg_temp.tl(current_setting('test.plan'), true), null), 'false');
select pg_temp.expect(pg_temp.try_backfill(gen_random_uuid(), pg_temp.tl(current_setting('test.plan'), true), null), 'false');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl(current_setting('test.plan'), true), current_setting('test.strip')), 'true');
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p1'), pg_temp.tl('0123456789abcdef', true), null), 'false');
-- A High video: words only, not editable, no plan. The strip may be up to 200 000 characters.
select pg_temp.expect(pg_temp.try_backfill(pg_temp.a('p3'), pg_temp.tl('', false), 'data:image/jpeg;base64,' || repeat('A', 199977)), 'true');
reset role;
select pg_temp.expect((select (timeline->>'plan') || '|' || strip from public.airveek_videos where id = pg_temp.a('p1')),
  current_setting('test.plan') || '|' || current_setting('test.strip'));
select pg_temp.expect((select (timeline->>'editable') || '|' || char_length(strip) from public.airveek_videos where id = pg_temp.a('p3')), 'false|200000');

set local role service_role;
-- A spec is checked for shape: exactly v, base, ops and ask; v 1; base 16 hex; 0-20 ops, each an object; ask null or an
-- object; at least one op or an ask.
select set_config('test.spec', pg_temp.spec(current_setting('test.plan'))::text, true);
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec')), 'OK');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') || '{"v":2}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') || '{"x":1}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') - 'ask'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec('9f2c4a1b7e0d3c5')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec('9f2c4a1b7e0d3c5g')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') || '{"base":12}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') || '{"ops":{}}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'), '[1]')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'),
  (select jsonb_agg(jsonb_build_object('op', 'highlight', 'words', i::text, 'on', true)) from generate_series(1, 21) as i))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'),
  (select jsonb_agg(jsonb_build_object('op', 'highlight', 'words', i::text, 'on', true)) from generate_series(1, 20) as i))), 'OK');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'), '[]')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'), '[]',
  '{"text":"Make it shorter","target":null}')), 'OK');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec') || '{"ask":"Make it shorter"}'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), '[]'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec(current_setting('test.plan'), '[]',
  jsonb_build_object('text', repeat('a', 11000), 'target', null))), '22023 invalid_request');
-- Any spec within the Edge Function's 8 KB of compact JSON fits, though Postgres' text form of it is longer.
select set_config('test.big', pg_temp.spec(current_setting('test.plan'),
  (select jsonb_agg(jsonb_build_object('op', 'text', 'at', '15-22', 'field', 'items.0.text', 'value', repeat('漢', 90))) from generate_series(1, 20)),
  jsonb_build_object('text', repeat('漢', 470), 'target', jsonb_build_object('kind', 'scene', 'words', '15-22', 'scene', 'w15-22',
    't0', 5.1, 't1', 9.75, 'element', null)))::text, true);
select pg_temp.expect((pg_temp.compact(pg_temp.j('big')) <= 8192 and octet_length(pg_temp.j('big')::text) > 8192)::text, 'true');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('big')), 'OK');
-- A JSON null spec is a plain change.
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), 'null'), 'OK');

-- The parent: someone else's is not found; one without a timeline, or with a read-only one (High), is not changeable with
-- a spec; a spec made on another plan is stale.
select pg_temp.expect(pg_temp.try_change(pg_temp.u(2), pg_temp.a('p1'), pg_temp.j('spec')), 'P0002 not_found');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(2), pg_temp.a('p2'), pg_temp.j('spec')), 'P0001 not_changeable');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(3), pg_temp.a('p3'), pg_temp.j('spec')), 'P0001 not_changeable');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(5), pg_temp.a('p5'), pg_temp.j('spec')), 'P0001 not_changeable');
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.spec('0123456789abcdef')), 'P0001 stale_selection');

-- A change with a spec keeps it on the new version; the history line is the prompt.
select set_config('test.k1', public.airveek_change_video(p_user => pg_temp.u(1), p_parent => pg_temp.a('p1'),
  p_text => 'Quick edits: scene 1 title', p_total_cap => 1000000000000000, p_spec => pg_temp.j('spec'))::text, true);
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), pg_temp.j('spec')), 'P0001 video_busy');
-- A plain change still works with the 4 named arguments the Edge Function sends, and positionally.
select set_config('test.k2', public.airveek_change_video(p_user => pg_temp.u(2), p_parent => pg_temp.a('p2'), p_text => 'Shorter',
  p_total_cap => 1000000000000000)::text, true);
select set_config('test.k3', public.airveek_change_video(pg_temp.u(3), pg_temp.a('p3'), 'Red', 1000000000000000)::text, true);
reset role;
select pg_temp.expect((select status || '|' || prompt || '|' || parent || '|' || change_spec::text from public.airveek_videos where id = pg_temp.a('k1')),
  'queued|Quick edits: scene 1 title|' || pg_temp.a('p1') || '|' || pg_temp.j('spec')::text);
select pg_temp.expect((select string_agg(coalesce(change_spec::text, 'null'), ',' order by prompt) from public.airveek_videos
  where id in (pg_temp.a('k2'), pg_temp.a('k3'))), 'null,null');

-- The claim carries the spec as 'change' (null for a plain change), next to everything it carried before.
update public.airveek_videos set submitted_at = timestamptz '2000-01-01 00:00:00+00' + (n || ' days')::interval
from (values ('k1', 0), ('k2', 1), ('k3', 2)) as o(k, n) where id = pg_temp.a(o.k);
set local role service_role;
select set_config('test.c1', public.airveek_claim_video()::text, true);
select set_config('test.c2', public.airveek_claim_video()::text, true);
select set_config('test.c3', public.airveek_claim_video()::text, true);
select pg_temp.expect((pg_temp.j('c1')->>'id') || '|' || (pg_temp.j('c2')->>'id') || '|' || (pg_temp.j('c3')->>'id'),
  pg_temp.a('k1') || '|' || pg_temp.a('k2') || '|' || pg_temp.a('k3'));
select pg_temp.expect((pg_temp.j('c1')->'change')::text, pg_temp.j('spec')::text);
select pg_temp.expect(jsonb_typeof(pg_temp.j('c2')->'change'), 'null');
select pg_temp.expect((select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.j('c1')) as k),
  'assets_from,change,claim,files,id,logo,parent,prompt,quality,root,settings,style,template,user_id');

-- set_timeline: only under a valid claim, only a timeline the editor can use.
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), gen_random_uuid(), pg_temp.tl('aaaaaaaaaaaaaaaa', true), current_setting('test.strip')), 'false');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid, pg_temp.tl('aaaaaaaaaaaaaaaa', true),
  'data:image/png;base64,AAAA'), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid, pg_temp.tl('aaaaaaaaaaaaaaaa', true) || '{"v":2}',
  null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid, null, null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid, pg_temp.tl('aaaaaaaaaaaaaaaa', true),
  current_setting('test.strip')), 'true');
-- Any timeline within the engine's 96 KB of compact JSON fits; one far over is refused.
select pg_temp.expect((pg_temp.compact(pg_temp.tl('bbbbbbbbbbbbbbbb', true, 2200)) <= 98304
  and octet_length(pg_temp.tl('bbbbbbbbbbbbbbbb', true, 2200)::text) > 98304)::text, 'true');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k2'), (pg_temp.j('c2')->>'claim')::uuid, pg_temp.tl('bbbbbbbbbbbbbbbb', true, 2200),
  current_setting('test.strip')), 'true');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k2'), (pg_temp.j('c2')->>'claim')::uuid, pg_temp.tl('bbbbbbbbbbbbbbbb', true, 3000),
  null), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k3'), (pg_temp.j('c3')->>'claim')::uuid, pg_temp.tl('cccccccccccccccc', true),
  current_setting('test.strip')), 'true');

-- Done keeps the timeline (it is saved just before done); afterwards set_timeline no longer applies.
select pg_temp.expect(public.airveek_complete_video(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid,
  pg_temp.u(1) || '/' || pg_temp.a('k1') || '/result-' || (pg_temp.j('c1')->>'claim') || '.mp4', 500, 27.18, null)::text, 'true');
select pg_temp.expect(pg_temp.try_timeline(pg_temp.a('k1'), (pg_temp.j('c1')->>'claim')::uuid, pg_temp.tl('dddddddddddddddd', true), null), 'false');
-- Failure drops it.
select pg_temp.expect(public.airveek_fail_video(pg_temp.a('k2'), (pg_temp.j('c2')->>'claim')::uuid, 'Broken')::text, 'true');
reset role;
select pg_temp.expect((select status || '|' || (timeline->>'plan') || '|' || strip from public.airveek_videos where id = pg_temp.a('k1')),
  'done|aaaaaaaaaaaaaaaa|' || current_setting('test.strip'));
select pg_temp.expect((select status || '|' || (timeline is null)::text || '|' || (strip is null)::text from public.airveek_videos where id = pg_temp.a('k2')),
  'failed|true|true');

-- A lost lease puts the video back in the queue without its timeline.
update public.airveek_videos set heartbeat_at = now() - interval '11 minutes' where id = pg_temp.a('k3');
set local role service_role;
select public.airveek_claim_video();
reset role;
select pg_temp.expect((select (timeline is null)::text || '|' || (strip is null)::text || '|' || (claim is distinct from (pg_temp.j('c3')->>'claim')::uuid)::text
  from public.airveek_videos where id = pg_temp.a('k3')), 'true|true|true');
-- Deleting drops it.
update public.airveek_videos set status = 'deleting' where id = pg_temp.a('p3');
select pg_temp.expect((select (timeline is null)::text || '|' || (strip is null)::text from public.airveek_videos where id = pg_temp.a('p3')), 'true|true');

-- Dropping a kept project drops the timeline with it; other versions keep theirs.
set local role service_role;
select public.airveek_drop_projects(array[pg_temp.a('p1')]);
select pg_temp.expect(pg_temp.try_change(pg_temp.u(1), pg_temp.a('p1'), null), 'P0001 not_changeable');
reset role;
select pg_temp.expect((select changeable::text || '|' || (timeline is null)::text || '|' || (strip is null)::text from public.airveek_videos where id = pg_temp.a('p1')),
  'false|true|true');
select pg_temp.expect((select timeline->>'plan' from public.airveek_videos where id = pg_temp.a('k1')), 'aaaaaaaaaaaaaaaa');

-- The columns refuse what the functions refuse.
select pg_temp.expect(left(pg_temp.try_sql(format($q$update public.airveek_videos set strip = 'x' where id = %L$q$, pg_temp.a('k1'))), 5), '23514');
select pg_temp.expect(left(pg_temp.try_sql(format($q$update public.airveek_videos set timeline = '[]' where id = %L$q$, pg_temp.a('k1'))), 5), '23514');
select pg_temp.expect(left(pg_temp.try_sql(format($q$update public.airveek_videos set change_spec = jsonb_build_object('x', repeat('a', 10240)) where id = %L$q$,
  pg_temp.a('k1'))), 5), '23514');

-- Signed-in creators read the timeline and strip of their own versions only.
set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.expect((select (timeline->>'plan') || '|' || strip from public.airveek_videos where id = pg_temp.a('k1')),
  'aaaaaaaaaaaaaaaa|' || current_setting('test.strip'));
select pg_temp.expect((select count(*)::text from public.airveek_videos where timeline is not null), '1');
select pg_temp.as_user(pg_temp.u(6));
select pg_temp.expect((select count(*)::text from public.airveek_videos where id in (pg_temp.a('k1'), pg_temp.a('p1'))), '0');
reset role;

set local role service_role;
-- Warm: no done, changeable version gives nothing and writes nothing.
select pg_temp.expect(pg_temp.try_sql('select public.airveek_warm_editor(null)'), '22023 invalid_request');
select pg_temp.expect((public.airveek_warm_editor(pg_temp.u(5)) = '{"until":null,"wake":false}'::jsonb)::text, 'true');
select pg_temp.expect((public.airveek_warm_editor(pg_temp.u(6)) = '{"until":null,"wake":false}'::jsonb)::text, 'true');
select pg_temp.expect((select count(*)::text from public.airveek_warm where user_id in (pg_temp.u(5), pg_temp.u(6))), '0');
-- The first ping wakes the server and keeps it awake 10 minutes.
select set_config('test.w1', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w1')->>'wake') || '|' || ((pg_temp.j('w1')->>'until')::timestamptz = now() + interval '10 minutes')::text, 'true|true');
reset role;
select pg_temp.expect((select used_seconds || '|' || (day = (now() at time zone 'utc')::date)::text from public.airveek_warm where user_id = pg_temp.u(4)), '600|true');
select set_config('test.row', (select ctid::text from public.airveek_warm where user_id = pg_temp.u(4)), true);
-- A second ping within 2 minutes writes nothing.
set local role service_role;
select set_config('test.w2', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w2')->>'wake') || '|' || ((pg_temp.j('w2')->>'until') = (pg_temp.j('w1')->>'until'))::text, 'false|true');
reset role;
select pg_temp.expect((select ctid::text || '|' || used_seconds from public.airveek_warm where user_id = pg_temp.u(4)), current_setting('test.row') || '|600');
-- With 5 minutes left, a ping adds 5 minutes, and only those count; the server is still awake.
update public.airveek_warm set until = now() + interval '5 minutes' where user_id = pg_temp.u(4);
set local role service_role;
select set_config('test.w3', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w3')->>'wake') || '|' || ((pg_temp.j('w3')->>'until')::timestamptz = now() + interval '10 minutes')::text, 'false|true');
reset role;
select pg_temp.expect((select used_seconds::text from public.airveek_warm where user_id = pg_temp.u(4)), '900');
-- After the lease ran out, a ping wakes the server again.
update public.airveek_warm set until = now() - interval '1 minute' where user_id = pg_temp.u(4);
set local role service_role;
select pg_temp.expect(public.airveek_warm_editor(pg_temp.u(4))->>'wake', 'true');
reset role;
select pg_temp.expect((select used_seconds::text from public.airveek_warm where user_id = pg_temp.u(4)), '1500');
-- The daily cap holds at 3600 seconds: the last lease is cut short, then pings change nothing.
update public.airveek_warm set until = now() - interval '1 minute', used_seconds = 3300 where user_id = pg_temp.u(4);
set local role service_role;
select set_config('test.w4', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w4')->>'wake') || '|' || ((pg_temp.j('w4')->>'until')::timestamptz = now() + interval '300 seconds')::text, 'true|true');
reset role;
select pg_temp.expect((select used_seconds::text from public.airveek_warm where user_id = pg_temp.u(4)), '3600');
select set_config('test.row', (select ctid::text from public.airveek_warm where user_id = pg_temp.u(4)), true);
set local role service_role;
select set_config('test.w5', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w5')->>'wake') || '|' || ((pg_temp.j('w5')->>'until') = (pg_temp.j('w4')->>'until'))::text, 'false|true');
reset role;
select pg_temp.expect((select ctid::text || '|' || used_seconds from public.airveek_warm where user_id = pg_temp.u(4)), current_setting('test.row') || '|3600');
update public.airveek_warm set until = now() - interval '1 minute' where user_id = pg_temp.u(4);
set local role service_role;
select set_config('test.w6', public.airveek_warm_editor(pg_temp.u(4))::text, true);
select pg_temp.expect((pg_temp.j('w6')->>'wake') || '|' || ((pg_temp.j('w6')->>'until')::timestamptz = now() - interval '1 minute')::text, 'false|true');
reset role;
select pg_temp.expect((select used_seconds::text from public.airveek_warm where user_id = pg_temp.u(4)), '3600');
-- A new (UTC) day starts from zero.
update public.airveek_warm set day = (now() at time zone 'utc')::date - 1, until = now() - interval '1 hour' where user_id = pg_temp.u(4);
set local role service_role;
select pg_temp.expect(public.airveek_warm_editor(pg_temp.u(4))->>'wake', 'true');
reset role;
select pg_temp.expect((select used_seconds || '|' || (day = (now() at time zone 'utc')::date)::text from public.airveek_warm where user_id = pg_temp.u(4)), '600|true');

-- The worker reads the newest live lease over REST, for everyone or for its test users only.
set local role service_role;
select pg_temp.expect(pg_temp.try_sql('select until from public.airveek_warm where until > now() order by until desc limit 1'), 'OK');
select pg_temp.expect(((select until from public.airveek_warm where until > now() and user_id = pg_temp.u(4) order by until desc limit 1)
  = now() + interval '10 minutes')::text, 'true');
select pg_temp.expect(pg_temp.try_sql('select timeline, strip, change_spec from public.airveek_videos limit 1'), 'OK');
reset role;

-- Deleting an account takes its lease.
delete from auth.users where id = pg_temp.u(4);
select pg_temp.expect((select count(*)::text from public.airveek_warm where user_id = pg_temp.u(4)), '0');

rollback;
