-- Integration regression test for templates, the team and edit settings. Uses only synthetic accounts and rolls back all changes.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/templates.sql
begin;

create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-00000000f' || lpad(n::text, 3, '0'))::uuid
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

create function pg_temp.video(p_user uuid, p_style text, p_version integer default null, p_chat uuid default null) returns uuid language sql as $$
  select (public.airveek_create_video(p_user, 'Hello', p_style, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]'::jsonb, 9663676416,
    'normal', p_chat, p_version)->>'id')::uuid
$$;

create function pg_temp.try_video(p_user uuid, p_style text, p_version integer default null) returns text language plpgsql as $$
begin
  perform pg_temp.video(p_user, p_style, p_version);
  return 'OK';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

-- User 1 owns the team, user 2 is a member, users 3 to 5 are creators.
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'templates-' || n || '@example.invalid', now() from generate_series(1, 5) as n;
insert into public.airveek_team (user_id, role) values (pg_temp.u(1), 'owner'), (pg_temp.u(2), 'member');

-- Nothing is readable or callable by the API roles, except the gallery list.
set local role anon;
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_team'), '42501 permission denied for table airveek_team');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_templates'), '42501 permission denied for table airveek_templates');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_template_versions'), '42501 permission denied for table airveek_template_versions');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_template_runs'), '42501 permission denied for table airveek_template_runs');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_template_categories'), '42501 permission denied for table airveek_template_categories');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_chat_settings'), '42501 permission denied for table airveek_chat_settings');
select pg_temp.expect(left(pg_temp.try_sql(format('select public.airveek_team_role(%L)', pg_temp.u(1))), 5), '42501');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_templates_list()'), 'OK');
reset role;

set local role authenticated;
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_templates'), '42501 permission denied for table airveek_templates');
select pg_temp.expect(pg_temp.try_sql('select 1 from public.airveek_chat_settings'), '42501 permission denied for table airveek_chat_settings');
select pg_temp.expect(left(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-x'', ''X'', null, ''video/mp4'', 1)', pg_temp.u(1))), 5), '42501');
select pg_temp.expect(left(pg_temp.try_sql(format('select public.airveek_set_chat_settings(%L, null, ''{"captions":false}'')', pg_temp.u(3))), 5), '42501');
select pg_temp.expect(left(pg_temp.try_sql(format('select public.airveek_set_logo(%L, null)', pg_temp.u(3))), 5), '42501');
select pg_temp.expect(left(pg_temp.try_sql('select public.airveek_claim_template_run()'), 5), '42501');
select pg_temp.expect(left(pg_temp.try_sql(format('select public.airveek_settings_for(%L, null)', pg_temp.u(3))), 5), '42501');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_templates_list()'), 'OK');
-- Creators read their own new columns but cannot write them.
select pg_temp.expect(pg_temp.try_sql('select last_settings, logo_path from public.airveek_profiles'), 'OK');
select pg_temp.expect(pg_temp.try_sql($q$update public.airveek_profiles set last_settings = '{}'$q$), '42501 permission denied for table airveek_profiles');
select pg_temp.expect(pg_temp.try_sql('select template_version, settings from public.airveek_videos'), 'OK');
select pg_temp.expect(pg_temp.try_sql('select template_id from public.airveek_videos'), '42501 permission denied for table airveek_videos');
reset role;

set local role service_role;
-- Team: the role, and everyone else is refused.
select pg_temp.expect(public.airveek_team_role(pg_temp.u(1)), 'owner');
select pg_temp.expect(public.airveek_team_role(pg_temp.u(2)), 'member');
select pg_temp.expect(public.airveek_team_role(pg_temp.u(3)), null);
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-x'', ''X'', null, ''video/mp4'', 1)', pg_temp.u(3))), '42501 not_team');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_team_list(%L)', pg_temp.u(3))), '42501 not_team');
select pg_temp.expect(pg_temp.try_sql('select public.airveek_template_team_list(null)'), '42501 not_team');

-- Create: slug, name, category, type and size are checked; the reference key is planned; a taken slug is refused.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''bold'', ''Bold'', null, ''video/mp4'', 1)', pg_temp.u(2))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-Bold'', ''Bold'', null, ''video/mp4'', 1)', pg_temp.u(2))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-bold'', ''  '', null, ''video/mp4'', 1)', pg_temp.u(2))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-bold'', ''Bold'', ''nope'', ''video/mp4'', 1)', pg_temp.u(2))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-bold'', ''Bold'', null, ''image/png'', 1)', pg_temp.u(2))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-bold'', ''Bold'', null, ''video/mp4'', 314572801)', pg_temp.u(2))), '22023 invalid_request');
select set_config('test.t1c', public.airveek_template_create(pg_temp.u(2), 't-bold-pop', ' Bold Pop ', 'promo', 'video/mp4', 314572800)::text, true);
select set_config('test.t1', pg_temp.j('t1c')->>'id', true);
select pg_temp.expect(pg_temp.j('t1c')->>'reference_path', 'templates/' || pg_temp.a('t1') || '/reference.mp4');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_create(%L, ''t-bold-pop'', ''Other'', null, ''video/webm'', 1)', pg_temp.u(1))), 'P0001 slug_taken');
reset role;
select pg_temp.expect((select name || '|' || category || '|' || status || '|' || reference_path from public.airveek_templates where id = pg_temp.a('t1')),
  'Bold Pop|promo|draft|templates/' || pg_temp.a('t1') || '/reference.mp4');

set local role service_role;
-- Runs: a tweak needs a request and a version; extract queues; one run per template at a time.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''tweak'', ''bigger'')', pg_temp.u(1), pg_temp.a('t1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''tweak'', ''  '')', pg_temp.u(1), pg_temp.a('t1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''extract'', '''', 1)', pg_temp.u(1), pg_temp.a('t1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''extract'', '''')', pg_temp.u(1), gen_random_uuid())), 'P0002 not_found');
select set_config('test.r1', public.airveek_template_run(pg_temp.u(1), pg_temp.a('t1'), 'extract', null)::text, true);
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''extract'', '''')', pg_temp.u(2), pg_temp.a('t1'))), 'P0001 template_busy');

-- The worker claims it: version 1, its files under the prefix, the reference key.
select set_config('test.c1', public.airveek_claim_template_run()::text, true);
select pg_temp.expect(pg_temp.j('c1')->>'id', pg_temp.a('r1')::text);
select pg_temp.expect((pg_temp.j('c1')->>'kind') || '|' || (pg_temp.j('c1')->>'version') || '|' || (pg_temp.j('c1')->>'slug') || '|' || coalesce(pg_temp.j('c1')->>'base', 'null'),
  'extract|1|t-bold-pop|null');
select pg_temp.expect(pg_temp.j('c1')->>'prefix', 'templates/' || pg_temp.a('t1') || '/v1/');
select pg_temp.expect(pg_temp.j('c1')->>'reference', 'templates/' || pg_temp.a('t1') || '/reference.mp4');
select pg_temp.expect((public.airveek_claim_template_run() is null)::text, 'true');
select pg_temp.expect(public.airveek_progress_template_run(pg_temp.a('r1'), gen_random_uuid(), 'Extracting')::text, 'false');
select pg_temp.expect(public.airveek_progress_template_run(pg_temp.a('r1'), (pg_temp.j('c1')->>'claim')::uuid, 'Extracting')::text, 'true');
select pg_temp.expect(public.airveek_complete_template_run(pg_temp.a('r1'), gen_random_uuid(), '{"base":"pop"}', '', 0.3)::text, null);
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_complete_template_run(%L, %L, '[1]', '', 0.3)$q$, pg_temp.a('r1'), pg_temp.j('c1')->>'claim')), '22023 invalid_request');
select pg_temp.expect(public.airveek_complete_template_run(pg_temp.a('r1'), (pg_temp.j('c1')->>'claim')::uuid, '{"base":"pop"}', '# Bold', 0.31)::text, '1');
select pg_temp.expect(public.airveek_complete_template_run(pg_temp.a('r1'), (pg_temp.j('c1')->>'claim')::uuid, '{"base":"pop"}', '# Bold', 0.31)::text, null);
reset role;
select pg_temp.expect((select status || '|' || usd || '|' || version || '|' || (claim is null)::text from public.airveek_template_runs where id = pg_temp.a('r1')), 'done|0.3100|1|true');
select pg_temp.expect((select kind || '|' || style_md || '|' || preview_path || '|' || loop_path || '|' || poster_path || '|' || created_by
  from public.airveek_template_versions where template_id = pg_temp.a('t1') and n = 1),
  'extract|# Bold|templates/' || pg_temp.a('t1') || '/v1/preview.mp4|templates/' || pg_temp.a('t1') || '/v1/loop.mp4|templates/' || pg_temp.a('t1') || '/v1/poster.jpg|' || pg_temp.u(1));

-- Versions never change; only the publish fields may.
select pg_temp.expect(pg_temp.try_sql(format($q$update public.airveek_template_versions set style = '{"base":"premium"}' where template_id = %L$q$, pg_temp.a('t1'))), 'P0001 version_frozen');
select pg_temp.expect(pg_temp.try_sql(format($q$update public.airveek_template_versions set loop_path = null where template_id = %L$q$, pg_temp.a('t1'))), 'P0001 version_frozen');

set local role service_role;
-- A tweak starts from the newest version and makes the next one. A lost lease is retried once, then the run fails.
select set_config('test.r2', public.airveek_template_run(pg_temp.u(2), pg_temp.a('t1'), 'tweak', 'Bigger captions')::text, true);
select set_config('test.c2', public.airveek_claim_template_run()::text, true);
select pg_temp.expect((pg_temp.j('c2')->>'version') || '|' || (pg_temp.j('c2')->'base'->>'version') || '|' || (pg_temp.j('c2')->'base'->'style'->>'base') || '|' || (pg_temp.j('c2')->>'request'),
  '2|1|pop|Bigger captions');
reset role;
update public.airveek_template_runs set heartbeat_at = now() - interval '11 minutes' where id = pg_temp.a('r2');
set local role service_role;
select set_config('test.c3', public.airveek_claim_template_run()::text, true);
select pg_temp.expect((pg_temp.j('c3')->>'id') || '|' || (pg_temp.j('c3')->>'version'), pg_temp.a('r2') || '|2');
select pg_temp.expect(public.airveek_progress_template_run(pg_temp.a('r2'), (pg_temp.j('c2')->>'claim')::uuid, null)::text, 'false');
select pg_temp.expect(public.airveek_complete_template_run(pg_temp.a('r2'), (pg_temp.j('c3')->>'claim')::uuid, '{"base":"pop","captions":{"size":1.2}}', '', 0.01)::text, '2');
select set_config('test.r3', public.airveek_template_run(pg_temp.u(2), pg_temp.a('t1'), 'tweak', 'Slower', 1)::text, true);
select set_config('test.c4', public.airveek_claim_template_run()::text, true);
select pg_temp.expect((pg_temp.j('c4')->>'version') || '|' || (pg_temp.j('c4')->'base'->>'version'), '3|1');
reset role;
update public.airveek_template_runs set heartbeat_at = now() - interval '11 minutes', attempts = 2 where id = pg_temp.a('r3');
set local role service_role;
select pg_temp.expect((public.airveek_claim_template_run() is null)::text, 'true');
reset role;
select pg_temp.expect((select status || '|' || error from public.airveek_template_runs where id = pg_temp.a('r3')), 'failed|The run stopped unexpectedly. Start it again.');
-- The worker fails a run: a lost claim gives false, the error is cut to 500 characters, and no version is made.
set local role service_role;
select set_config('test.r4', public.airveek_template_run(pg_temp.u(1), pg_temp.a('t1'), 'tweak', 'Warmer')::text, true);
select set_config('test.c5', public.airveek_claim_template_run()::text, true);
select pg_temp.expect(public.airveek_fail_template_run(pg_temp.a('r4'), gen_random_uuid(), 'x')::text, 'false');
select pg_temp.expect(public.airveek_fail_template_run(pg_temp.a('r4'), (pg_temp.j('c5')->>'claim')::uuid, repeat('e', 600))::text, 'true');
select pg_temp.expect(public.airveek_fail_template_run(pg_temp.a('r4'), (pg_temp.j('c5')->>'claim')::uuid, 'again')::text, 'false');
reset role;
select pg_temp.expect((select status || '|' || char_length(error) || '|' || (claim is null)::text from public.airveek_template_runs where id = pg_temp.a('r4')), 'failed|500|true');

set local role anon;
-- Drafts are not in the gallery.
select pg_temp.expect(public.airveek_templates_list()::text, '{"templates": [], "categories": []}');
reset role;

set local role service_role;
-- Publishing needs a version with its preview; it fills the public keys and returns the copies to make.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_publish(%L, %L, 9)', pg_temp.u(2), pg_temp.a('t1'))), 'P0002 not_found');
select set_config('test.p2', public.airveek_template_publish(pg_temp.u(2), pg_temp.a('t1'), 2)::text, true);
select pg_temp.expect(pg_temp.j('p2')->'copy'->0->>'from', 'templates/' || pg_temp.a('t1') || '/v2/loop.mp4');
select pg_temp.expect(pg_temp.j('p2')->'copy'->0->>'to', 'public/templates/t-bold-pop/v2/loop.mp4');
select pg_temp.expect(pg_temp.j('p2')->'copy'->1->>'to', 'public/templates/t-bold-pop/v2/poster.jpg');
reset role;
select pg_temp.expect((select status || '|' || live_version || '|' || status_by || '|' || (published_at is not null)::text from public.airveek_templates where id = pg_temp.a('t1')),
  'published|2|' || pg_temp.u(2) || '|true');

-- The gallery, for anyone: published templates and their categories, safe fields only.
set local role anon;
select pg_temp.expect((select string_agg(k, ',' order by k) from jsonb_object_keys(public.airveek_templates_list()) as k), 'categories,templates');
select pg_temp.expect((select string_agg(k, ',' order by k) from jsonb_object_keys(public.airveek_templates_list()->'templates'->0) as k),
  'category,loop,name,poster,slug,uses,version');
select pg_temp.expect(public.airveek_templates_list()->'templates'->0->>'loop', 'public/templates/t-bold-pop/v2/loop.mp4');
select pg_temp.expect((public.airveek_templates_list()->'categories')::text, '[{"id": "promo", "name": "Promo"}]');
reset role;

set local role service_role;
-- Videos: a template style pins the live version and counts a use. An explicit version must have been published.
-- Unknown styles are refused; a version on a style that is not a template is invalid.
select set_config('test.va', pg_temp.video(pg_temp.u(3), 't-bold-pop')::text, true);
select pg_temp.expect(pg_temp.try_video(pg_temp.u(3), 't-bold-pop', 1), 'P0001 style_unavailable');
select pg_temp.expect(pg_temp.try_video(pg_temp.u(3), 't-missing'), 'P0001 style_unavailable');
select pg_temp.expect(pg_temp.try_video(pg_temp.u(3), 'quick-class', 1), '22023 invalid_request');
-- Going back to version 1 makes it live; version 2 stays usable on request (a chat's or an Explore share's own version).
select pg_temp.expect(public.airveek_template_publish(pg_temp.u(1), pg_temp.a('t1'), 1)->>'version', '1');
select set_config('test.vb', pg_temp.video(pg_temp.u(3), 't-bold-pop')::text, true);
select set_config('test.vc', pg_temp.video(pg_temp.u(3), 't-bold-pop', 2)::text, true);
reset role;
select pg_temp.expect((select template_version from public.airveek_videos where id = pg_temp.a('va')) || ','
  || (select template_version from public.airveek_videos where id = pg_temp.a('vb')) || ','
  || (select template_version from public.airveek_videos where id = pg_temp.a('vc')), '2,1,2');
select pg_temp.expect((select count(*)::text from public.airveek_videos where template_id = pg_temp.a('t1')), '3');
select pg_temp.expect((select uses::text from public.airveek_templates where id = pg_temp.a('t1')), '3');
select pg_temp.expect((select (published_at is not null)::text from public.airveek_template_versions where template_id = pg_temp.a('t1') and n = 3), null);

-- A private theme of a user is neither in the team's list nor usable by others.
insert into public.airveek_templates (slug, name, status, owner) values ('t-mine', 'Mine', 'draft', pg_temp.u(5));
set local role service_role;
select pg_temp.expect(pg_temp.try_video(pg_temp.u(4), 't-mine'), 'P0001 style_unavailable');
select pg_temp.expect(jsonb_array_length(public.airveek_template_team_list(pg_temp.u(1)))::text, '1');

-- Any team member unpublishes: gone from the gallery, new videos refused, videos already made keep their version.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_set_status(%L, %L, ''published'')', pg_temp.u(1), pg_temp.a('t1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_set_status(%L, %L, ''draft'')', pg_temp.u(1), pg_temp.a('t1'))), 'OK');
select pg_temp.expect(jsonb_array_length(public.airveek_templates_list()->'templates')::text, '0');
select pg_temp.expect(pg_temp.try_video(pg_temp.u(4), 't-bold-pop'), 'P0001 style_unavailable');
reset role;
select pg_temp.expect((select status || '|' || status_by from public.airveek_templates where id = pg_temp.a('t1')), 'draft|' || pg_temp.u(1));
select pg_temp.expect((select template_version::text from public.airveek_videos where id = pg_temp.a('va')), '2');

-- Team list and detail. (Runs made in one transaction share a time; spread them so "newest" is defined.)
update public.airveek_template_runs set created_at = now() - interval '3 minutes' where id = pg_temp.a('r1');
update public.airveek_template_runs set created_at = now() - interval '2 minutes' where id = pg_temp.a('r2');
set local role service_role;
select pg_temp.expect((select (e->>'slug') || '|' || (e->>'latest_version') || '|' || (e->>'live_version') || '|' || (e->'run'->>'status')
  from jsonb_array_elements(public.airveek_template_team_list(pg_temp.u(2))) as e), 't-bold-pop|2|1|failed');
select set_config('test.g1', public.airveek_template_team_get(pg_temp.u(2), pg_temp.a('t1'))::text, true);
select pg_temp.expect(jsonb_array_length(pg_temp.j('g1')->'versions') || '|' || (pg_temp.j('g1')->'versions'->0->>'n') || '|' || jsonb_array_length(pg_temp.j('g1')->'runs'), '2|2|4');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_team_get(%L, %L)', pg_temp.u(2), gen_random_uuid())), 'P0002 not_found');
-- Rename and move; null keeps; a bad category is refused.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_edit(%L, %L, ''Bold Pop II'', null)', pg_temp.u(2), pg_temp.a('t1'))), 'OK');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_edit(%L, %L, null, ''nope'')', pg_temp.u(2), pg_temp.a('t1'))), '22023 invalid_request');
select pg_temp.expect(public.airveek_template_team_get(pg_temp.u(2), pg_temp.a('t1'))->>'name', 'Bold Pop II');

-- The reference goes 30 days after the first publish; then extract is refused.
select pg_temp.expect(public.airveek_expired_template_references()::text, '[]');
reset role;
update public.airveek_templates set published_at = now() - interval '31 days', reference_upload_id = 'up-1' where id = pg_temp.a('t1');
set local role service_role;
select pg_temp.expect(public.airveek_expired_template_references()::text,
  jsonb_build_array(jsonb_build_object('id', pg_temp.a('t1'), 'path', 'templates/' || pg_temp.a('t1') || '/reference.mp4', 'upload_id', 'up-1'))::text);
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_mark_template_references_removed(array[%L]::uuid[])', pg_temp.a('t1'))), 'OK');
select pg_temp.expect(public.airveek_expired_template_references()::text, '[]');
select pg_temp.expect(public.airveek_template_team_get(pg_temp.u(2), pg_temp.a('t1'))->>'reference', null);
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_template_run(%L, %L, ''extract'', '''')', pg_temp.u(2), pg_temp.a('t1'))), 'P0001 no_reference');

-- Settings. A first video starts with everything on and no logo, and its chat gets its own row.
select set_config('test.s1', pg_temp.video(pg_temp.u(4), null)::text, true);
select pg_temp.expect(public.airveek_get_settings(pg_temp.u(4), pg_temp.a('s1'))::text,
  '{"sfx": true, "logo": false, "music": true, "library": true, "captions": true, "graphics": true, "pictures": true}');
select pg_temp.expect(public.airveek_get_settings(pg_temp.u(4), null)::text, public.airveek_get_settings(pg_temp.u(4), pg_temp.a('s1'))::text);
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_get_settings(%L, %L)', pg_temp.u(3), pg_temp.a('s1'))), 'P0002 not_found');
reset role;
select pg_temp.expect((select (settings = (select c.settings from public.airveek_chat_settings as c where c.chat = pg_temp.a('s1')))::text
  from public.airveek_videos where id = pg_temp.a('s1')), 'true');
select pg_temp.expect((select count(*)::text from public.airveek_profiles where user_id = pg_temp.u(4)), '0');

set local role service_role;
-- Only known keys with booleans; never someone else's chat.
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_set_chat_settings(%L, %L, '{}')$q$, pg_temp.u(4), pg_temp.a('s1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_set_chat_settings(%L, %L, '{"captions":"no"}')$q$, pg_temp.u(4), pg_temp.a('s1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_set_chat_settings(%L, %L, '{"style":true}')$q$, pg_temp.u(4), pg_temp.a('s1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_set_chat_settings(%L, %L, '[true]')$q$, pg_temp.u(4), pg_temp.a('s1'))), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_set_chat_settings(%L, %L, '{"captions":false}')$q$, pg_temp.u(3), pg_temp.a('s1'))), 'P0002 not_found');
-- A switch changes the chat, the creator's last settings and the edit not started yet (the upload of the first video).
select pg_temp.expect(public.airveek_set_chat_settings(pg_temp.u(4), pg_temp.a('s1'), '{"captions":false}')->>'captions', 'false');
reset role;
select pg_temp.expect((select (settings->>'captions') || '|' || (settings->>'music') from public.airveek_videos where id = pg_temp.a('s1')), 'false|true');
select pg_temp.expect((select last_settings::text from public.airveek_profiles where user_id = pg_temp.u(4)), '{"captions": false}');

set local role service_role;
-- The logo: only the creator's own key; replacing it returns the old key.
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_set_logo(%L, %L)', pg_temp.u(4), 'users/' || pg_temp.u(3) || '/logo.png')), '22023 invalid_request');
select pg_temp.expect(pg_temp.try_sql(format('select public.airveek_set_logo(%L, %L)', pg_temp.u(4), 'users/' || pg_temp.u(4) || '/logo.svg')), '22023 invalid_request');
select pg_temp.expect(public.airveek_set_logo(pg_temp.u(4), 'users/' || pg_temp.u(4) || '/logo.png'), null);
select pg_temp.expect(public.airveek_set_logo(pg_temp.u(4), 'users/' || pg_temp.u(4) || '/logo.webp'), 'users/' || pg_temp.u(4) || '/logo.png');
-- A new chat now starts from the last settings, with the logo on; the existing chat keeps its own.
select pg_temp.expect((public.airveek_get_settings(pg_temp.u(4), null)->>'captions') || '|' || (public.airveek_get_settings(pg_temp.u(4), null)->>'logo'), 'false|true');
select pg_temp.expect(public.airveek_get_settings(pg_temp.u(4), pg_temp.a('s1'))->>'logo', 'false');
-- With no chat, a switch only changes the next new chat.
select pg_temp.expect(public.airveek_set_chat_settings(pg_temp.u(4), null, '{"pictures":false}')->>'pictures', 'false');
select pg_temp.expect(public.airveek_get_settings(pg_temp.u(4), pg_temp.a('s1'))->>'pictures', 'true');
reset role;

-- The first video is done: it keeps its snapshot. A change and an upload sent in the chat take the chat's settings.
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true where id = pg_temp.a('s1');
set local role service_role;
select pg_temp.expect(public.airveek_set_chat_settings(pg_temp.u(4), pg_temp.a('s1'), '{"music":false}')->>'music', 'false');
select set_config('test.k1', public.airveek_change_video(pg_temp.u(4), pg_temp.a('s1'), 'Shorter', 9663676416)::text, true);
select set_config('test.f1', pg_temp.video(pg_temp.u(4), null, null, pg_temp.a('s1'))::text, true);
reset role;
select pg_temp.expect((select settings->>'music' from public.airveek_videos where id = pg_temp.a('s1')), 'true');
select pg_temp.expect((select string_agg((settings->>'captions') || (settings->>'music') || (settings->>'pictures'), ',' order by created_at, id)
  from public.airveek_videos where id in (pg_temp.a('k1'), pg_temp.a('f1'))), 'falsefalsetrue,falsefalsetrue');
select pg_temp.expect((select count(*)::text from public.airveek_chat_settings where chat in (pg_temp.a('k1'), pg_temp.a('f1'))), '0');

-- Claims carry the snapshot, the logo key when the logo is on, and the pinned style. Older videos carry nulls.
insert into public.airveek_videos (id, user_id, title, status, submitted_at) values (pg_temp.u(900), pg_temp.u(5), 'Old', 'queued', now() + interval '1 minute');
set local role service_role;
select pg_temp.expect(public.airveek_submit_video(pg_temp.u(3), pg_temp.a('va')), 'queued');
select pg_temp.expect(public.airveek_set_chat_settings(pg_temp.u(4), pg_temp.a('f1'), '{"logo":true}')->>'logo', 'true');
select set_config('test.q1', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('q1')->>'id', pg_temp.a('k1')::text);
select pg_temp.expect((pg_temp.j('q1')->'settings'->>'music') || '|' || (pg_temp.j('q1')->'settings'->>'logo') || '|' || (pg_temp.j('q1')->>'logo') || '|' || coalesce(pg_temp.j('q1')->>'template', 'null'),
  'false|true|users/' || pg_temp.u(4) || '/logo.webp|null');
-- Once claimed, a video keeps its snapshot; the upload not started yet takes the switch.
select pg_temp.expect(public.airveek_set_chat_settings(pg_temp.u(4), pg_temp.a('s1'), '{"graphics":false}')->>'graphics', 'false');
reset role;
select pg_temp.expect((select settings->>'graphics' from public.airveek_videos where id = pg_temp.a('k1')) || ','
  || (select settings->>'graphics' from public.airveek_videos where id = pg_temp.a('f1')), 'true,false');
set local role service_role;
select set_config('test.q2', public.airveek_claim_video()::text, true);
select pg_temp.expect(pg_temp.j('q2')->>'id', pg_temp.a('va')::text);
select pg_temp.expect((pg_temp.j('q2')->'template'->>'slug') || '|' || (pg_temp.j('q2')->'template'->>'version') || '|' || (pg_temp.j('q2')->'template'->'style'->'captions'->>'size')
  || '|' || coalesce(pg_temp.j('q2')->>'logo', 'null') || '|' || (pg_temp.j('q2')->'settings'->>'logo'), 't-bold-pop|2|1.2|null|false');
select set_config('test.q3', public.airveek_claim_video()::text, true);
select pg_temp.expect((pg_temp.j('q3')->>'id') || '|' || coalesce(pg_temp.j('q3')->>'settings', 'null') || '|' || coalesce(pg_temp.j('q3')->>'logo', 'null') || '|' || coalesce(pg_temp.j('q3')->>'template', 'null'),
  pg_temp.u(900) || '|null|null|null');
reset role;

-- A change copies the pinned version of its parent, even after the template was unpublished.
update public.airveek_videos set status = 'done', finished_at = now(), changeable = true, claim = null where id = pg_temp.a('va');
set local role service_role;
select set_config('test.k2', public.airveek_change_video(pg_temp.u(3), pg_temp.a('va'), 'Red', 9663676416)::text, true);
reset role;
select pg_temp.expect((select template_id || '|' || template_version || '|' || style from public.airveek_videos where id = pg_temp.a('k2')), pg_temp.a('t1') || '|2|t-bold-pop');

-- The call shapes the website and older tests use still work.
set local role service_role;
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_create_video(p_user => %L, p_prompt => 'x', p_style => null,
  p_files => '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]', p_total_cap => 9663676416, p_quality => 'medium')$q$, pg_temp.u(5))), 'OK');
select pg_temp.expect(pg_temp.try_sql(format($q$select public.airveek_create_video(%L, 'x', null, '[{"name":"a.mp4","size":1,"mime":"video/mp4"}]', 9663676416)$q$, pg_temp.u(5))), 'OK');
reset role;

-- Saving a profile as the signed-in user still works and leaves the settings alone.
set local role authenticated;
select pg_temp.as_user(pg_temp.u(4));
select pg_temp.expect(public.airveek_save_profile(pg_temp.u(4), 'name', 'Mo')->>'display_name', 'Mo');
reset role;
select pg_temp.expect((select (last_settings->>'captions') || '|' || logo_path from public.airveek_profiles where user_id = pg_temp.u(4)), 'false|users/' || pg_temp.u(4) || '/logo.webp');

-- Deleting a chat takes its settings row. Deleting a template (SQL editor only) clears the pins and keeps the slug.
delete from public.airveek_videos where id = pg_temp.a('s1');
select pg_temp.expect((select count(*)::text from public.airveek_chat_settings where chat = pg_temp.a('s1')), '0');
delete from public.airveek_templates where id = pg_temp.a('t1');
select pg_temp.expect((select coalesce(template_id::text, 'null') || '|' || coalesce(template_version::text, 'null') || '|' || style
  from public.airveek_videos where id = pg_temp.a('va')), 'null|null|t-bold-pop');
select pg_temp.expect((select count(*)::text from public.airveek_template_versions where template_id = pg_temp.a('t1')), '0');

rollback;
