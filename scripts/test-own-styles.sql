-- Behaviour check of supabase/migrations/20261222090000_airveek_own_styles.sql (own styles, limits and the claim owner check).
-- Run it on a throwaway local Postgres, never on the live project. It needs the Supabase stand-ins (roles anon,
-- authenticated, service_role, schema auth with users) and every migration applied in order, then:
--   psql -v ON_ERROR_STOP=1 -q -o /dev/null -f scripts/test-own-styles.sql
-- It runs in one transaction and rolls back; it stops at the first failed check and ends with the notice
-- "own styles: all checks passed".
begin;

create function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: expected [%] got [%]', label, want, got; end if;
end $$;
-- The error code an expression raises, or 'ok'.
create function pg_temp.err(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;

-- A database that already has queued or running work (videos, style runs) must not change the answers below:
-- put it aside inside this transaction (it is rolled back).
update public.airveek_videos set status = 'failed', finished_at = now() where status in ('queued', 'processing');
update public.airveek_template_runs set status = 'failed', error = 'aside' where status in ('queued', 'processing');

insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-4000-8000-00000000000a', 'a@example.test', now()),
  ('b0000000-0000-4000-8000-00000000000b', 'b@example.test', now()),
  ('c0000000-0000-4000-8000-00000000000c', 'c@example.test', now());
insert into public.airveek_team (user_id, role) values ('c0000000-0000-4000-8000-00000000000c', 'member');

-- ---- categories and industries ----
select pg_temp.expect('new categories', (select count(*)::text from public.airveek_template_categories where position between 10 and 80 and id in
  ('bold','polished','minimal','business','motivational','educational','entertainment','lifestyle')), '8');
select pg_temp.expect('old categories moved', (select min(position)::text from public.airveek_template_categories where id = 'talking-head'), '110');
select pg_temp.expect('7 niches', (select count(*)::text from public.airveek_template_niches), '7');

-- ---- a link style: limits, run, fail codes ----
create temp table made (label text primary key, j jsonb);
insert into made select 'a1', public.airveek_own_style_create('a0000000-0000-4000-8000-00000000000a', 'My style 1',
  'https://www.tiktok.com/@x/video/1', null, null, 'TikTok');
select pg_temp.expect('slug', (select (j->>'slug') ~ '^t-u-[a-z0-9]{10}$' from made where label = 'a1')::text, 'true');
select pg_temp.expect('run owner', (select r.owner::text from public.airveek_template_runs r where r.id = (select (j->>'run')::uuid from made where label='a1')),
  'a0000000-0000-4000-8000-00000000000a');
select pg_temp.expect('template is private + draft', (select t.status || ':' || t.owner::text from public.airveek_templates t
  where t.id = (select (j->>'template')::uuid from made where label='a1')), 'draft:a0000000-0000-4000-8000-00000000000a');
select pg_temp.expect('bad name', pg_temp.err($q$select public.airveek_own_style_create('a0000000-0000-4000-8000-00000000000a', ' ', 'https://youtu.be/abc', null, null, 'YouTube')$q$), 'invalid_request');
select pg_temp.expect('http refused', pg_temp.err($q$select public.airveek_own_style_create('b0000000-0000-4000-8000-00000000000b', 'x', 'http://youtu.be/abc', null, null, 'YouTube')$q$), 'invalid_request');
select pg_temp.expect('big image refused', pg_temp.err($q$select public.airveek_own_style_create('b0000000-0000-4000-8000-00000000000b', 'x', null, 'image/png', 15728641, null)$q$), 'invalid_request');
select pg_temp.expect('odd type refused', pg_temp.err($q$select public.airveek_own_style_create('b0000000-0000-4000-8000-00000000000b', 'x', null, 'application/pdf', 100, null)$q$), 'invalid_request');

-- the worker claims it and sees the link, the site and the owner
create temp table claimed (j jsonb);
insert into claimed select public.airveek_claim_template_run();
select pg_temp.expect('claim: url', (select j->>'reference_url' from claimed), 'https://www.tiktok.com/@x/video/1');
select pg_temp.expect('claim: site', (select j->>'link_site' from claimed), 'TikTok');
select pg_temp.expect('claim: owner', (select j->>'owner' from claimed), 'a0000000-0000-4000-8000-00000000000a');
select pg_temp.expect('claim: no reference yet', (select (j->'reference')::text from claimed), 'null');
-- the fetched file is saved as the reference
select pg_temp.expect('set reference', public.airveek_set_template_reference((select (j->>'id')::uuid from claimed), (select (j->>'claim')::uuid from claimed),
  'templates/' || (select j->>'template_id' from claimed) || '/reference.mp4', 'video/mp4', 1000)::text, 'true');
select pg_temp.expect('set reference: wrong path', pg_temp.err(format($q$select public.airveek_set_template_reference(%L, %L, 'templates/x/reference.mp4', 'video/mp4', 1000)$q$,
  (select j->>'id' from claimed), (select j->>'claim' from claimed))), 'invalid_request');
select pg_temp.expect('fail with code', public.airveek_fail_template_run((select (j->>'id')::uuid from claimed), (select (j->>'claim')::uuid from claimed), 'no', 'link_private')::text, 'true');
select pg_temp.expect('list shows code', (select (public.airveek_own_styles('a0000000-0000-4000-8000-00000000000a')->0->'run'->>'fail_code')), 'link_private');
select pg_temp.expect('list shows tries', (select (public.airveek_own_styles('a0000000-0000-4000-8000-00000000000a')->0->>'tries')), '1');
select pg_temp.expect('B sees none of A''s', (public.airveek_own_styles('b0000000-0000-4000-8000-00000000000b'))::text, '[]');

-- retry once, then no more
select pg_temp.expect('retry ok', (public.airveek_own_style_retry('a0000000-0000-4000-8000-00000000000a', (select (j->>'template')::uuid from made where label='a1')) is not null)::text, 'true');
select pg_temp.expect('retry while running', pg_temp.err(format($q$select public.airveek_own_style_retry('a0000000-0000-4000-8000-00000000000a', %L)$q$, (select j->>'template' from made where label='a1'))), 'invalid_request');
select pg_temp.expect('B cannot retry A''s', pg_temp.err(format($q$select public.airveek_own_style_retry('b0000000-0000-4000-8000-00000000000b', %L)$q$, (select j->>'template' from made where label='a1'))), 'not_found');
select pg_temp.expect('B cannot remove A''s', pg_temp.err(format($q$select public.airveek_own_style_remove('b0000000-0000-4000-8000-00000000000b', %L)$q$, (select j->>'template' from made where label='a1'))), 'not_found');
delete from claimed;
insert into claimed select public.airveek_claim_template_run();
select pg_temp.expect('retry keeps the link', (select j->>'reference_url' from claimed), 'https://www.tiktok.com/@x/video/1');
select public.airveek_fail_template_run((select (j->>'id')::uuid from claimed), (select (j->>'claim')::uuid from claimed), 'no', 'link_failed');

-- ---- a file style: planned path, start is idempotent, completes and goes live ----
insert into made select 'a2', public.airveek_own_style_create('a0000000-0000-4000-8000-00000000000a', 'From a file', null, 'video/mp4', 5000000, null);
select pg_temp.expect('file path', (select j->>'path' from made where label='a2'), 'templates/' || (select j->>'template' from made where label='a2') || '/reference.mp4');
select pg_temp.expect('start twice same run', (public.airveek_own_style_start('a0000000-0000-4000-8000-00000000000a', (select (j->>'template')::uuid from made where label='a2'))
  = public.airveek_own_style_start('a0000000-0000-4000-8000-00000000000a', (select (j->>'template')::uuid from made where label='a2')))::text, 'true');
select pg_temp.expect('B cannot start A''s', pg_temp.err(format($q$select public.airveek_own_style_start('b0000000-0000-4000-8000-00000000000b', %L)$q$, (select j->>'template' from made where label='a2'))), 'not_found');

-- A makes a video with the style while it is being made: it waits, unpinned
insert into public.airveek_profiles (user_id) select 'a0000000-0000-4000-8000-00000000000a' on conflict do nothing;
insert into public.airveek_profiles (user_id) select 'b0000000-0000-4000-8000-00000000000b' on conflict do nothing;
create temp table vids (label text primary key, id uuid);
insert into vids select 'wait', ((public.airveek_create_video('a0000000-0000-4000-8000-00000000000a', 'p', (select j->>'slug' from made where label='a2'),
  '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000))->>'id')::uuid
  from (select 1) s;
select pg_temp.expect('waiting video unpinned', (select (template_id is null)::text from public.airveek_videos where id = (select id from vids where label='wait')), 'true');
update public.airveek_videos set status = 'queued', submitted_at = now() where id = (select id from vids where label='wait');
-- B cannot make a video with A's slug (create-time owner check)
select pg_temp.expect('B create refused', pg_temp.err(format($q$select public.airveek_create_video('b0000000-0000-4000-8000-00000000000b', 'p', %L, '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000)$q$,
  (select j->>'slug' from made where label='a2'))), 'style_unavailable');
-- the waiting video is not claimed; its card says why
select pg_temp.expect('wait: not claimed', (public.airveek_claim_video() is null)::text, 'true');
select pg_temp.expect('wait: step', (select step from public.airveek_videos where id = (select id from vids where label='wait')), 'Waiting for your style to be ready');
select pg_temp.expect('wait: still queued', (select status from public.airveek_videos where id = (select id from vids where label='wait')), 'queued');

-- the style finishes: it is live and private
delete from claimed;
insert into claimed select public.airveek_claim_template_run();
select pg_temp.expect('claim: owner run', (select j->>'owner' from claimed), 'a0000000-0000-4000-8000-00000000000a');
select pg_temp.expect('complete', public.airveek_complete_template_run((select (j->>'id')::uuid from claimed), (select (j->>'claim')::uuid from claimed),
  '{"id":"t","base":"pop"}'::jsonb, '# s', 0.4, null)::text, '1');
select pg_temp.expect('own live', (select status || ':' || live_version::text || ':' || (published_at is not null)::text from public.airveek_templates
  where id = (select (j->>'template')::uuid from made where label='a2')), 'published:1:true');
select pg_temp.expect('version usable', (select (published_at is not null)::text from public.airveek_template_versions where template_id = (select (j->>'template')::uuid from made where label='a2')), 'true');
select pg_temp.expect('never in the public list', (public.airveek_templates_list()->'templates')::text, '[]');
-- the waiting video is now pinned and claimed
select pg_temp.expect('claim pins and returns it', (select c->'template'->>'slug' from (select public.airveek_claim_video() as c) s), (select j->>'slug' from made where label='a2'));
select pg_temp.expect('uses counted', (select uses::text from public.airveek_templates where id = (select (j->>'template')::uuid from made where label='a2')), '1');
-- A can use it directly now, B still cannot
select pg_temp.expect('A create ok', (public.airveek_create_video('a0000000-0000-4000-8000-00000000000a', 'p', (select j->>'slug' from made where label='a2'),
  '[{"name":"b.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000) is not null)::text, 'true');
select pg_temp.expect('A create pins', (select (count(*))::text from public.airveek_videos where user_id = 'a0000000-0000-4000-8000-00000000000a' and template_id is not null and status = 'uploading'), '1');
select pg_temp.expect('B create still refused', pg_temp.err(format($q$select public.airveek_create_video('b0000000-0000-4000-8000-00000000000b', 'p', %L, '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000)$q$,
  (select j->>'slug' from made where label='a2'))), 'style_unavailable');
select pg_temp.expect('B create with a made-up slug refused', pg_temp.err($q$select public.airveek_create_video('b0000000-0000-4000-8000-00000000000b', 'p', 't-u-0000000000', '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000)$q$), 'style_unavailable');

-- ---- the claim owner check: rows written by any other route ----
update public.airveek_videos set status = 'done', finished_at = now() where status = 'processing';
-- B's video pinned to A's template (template_id set directly), and another that only names A's slug
insert into public.airveek_videos (id, user_id, title, style, status, submitted_at, template_id, template_version)
  values ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'forged pin', (select j->>'slug' from made where label='a2'),
    'queued', now(), (select (j->>'template')::uuid from made where label='a2'), 1);
insert into public.airveek_videos (id, user_id, title, style, status, submitted_at)
  values ('b1000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'forged slug', (select j->>'slug' from made where label='a2'),
    'queued', now() - interval '1 minute');
select pg_temp.expect('forged rows are not claimed', (public.airveek_claim_video() is null)::text, 'true');
select pg_temp.expect('forged pin failed', (select status || ':' || error from public.airveek_videos where id = 'b1000000-0000-4000-8000-000000000001'), 'failed:That style isn''t available.');
select pg_temp.expect('forged slug failed', (select status || ':' || error from public.airveek_videos where id = 'b1000000-0000-4000-8000-000000000002'), 'failed:That style isn''t available.');
-- a normal video of B (no style, and a team style) still goes through
insert into public.airveek_videos (id, user_id, title, status, submitted_at) values ('b1000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'plain', 'queued', now());
select pg_temp.expect('plain video claimed', (select c->>'id' from (select public.airveek_claim_video() as c) s), 'b1000000-0000-4000-8000-000000000003');

-- ---- a style that failed fails the waiting video with its own sentence; removed styles too ----
update public.airveek_videos set status = 'done', finished_at = now() where status = 'processing';
insert into made select 'a3', public.airveek_own_style_create('a0000000-0000-4000-8000-00000000000a', 'Third', 'https://vimeo.com/1', null, null, 'Vimeo')
  where false;
-- (the day limit is 3 and A has used 2 of the day's runs plus a retry; use C, who has made none)
insert into public.airveek_profiles (user_id) select 'c0000000-0000-4000-8000-00000000000c' on conflict do nothing;
update public.airveek_template_runs set status = 'done' where owner = 'a0000000-0000-4000-8000-00000000000a' and status in ('queued','processing');
insert into made select 'c1', public.airveek_own_style_create('c0000000-0000-4000-8000-00000000000c', 'C one', 'https://vimeo.com/1', null, null, 'Vimeo');
insert into vids select 'cwait', ((public.airveek_create_video('c0000000-0000-4000-8000-00000000000c', 'p', (select j->>'slug' from made where label='c1'),
  '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000))->>'id')::uuid from (select 1) s;
update public.airveek_videos set status = 'queued', submitted_at = now() where id = (select id from vids where label='cwait');
delete from claimed;
insert into claimed select public.airveek_claim_template_run();
select pg_temp.expect('claimed C''s run', (select j->>'owner' from claimed), 'c0000000-0000-4000-8000-00000000000c');
select public.airveek_fail_template_run((select (j->>'id')::uuid from claimed), (select (j->>'claim')::uuid from claimed), 'x', 'make_failed');
select pg_temp.expect('claim fails the waiting video', (public.airveek_claim_video() is null)::text, 'true');
select pg_temp.expect('sentence', (select status || ':' || error from public.airveek_videos where id = (select id from vids where label='cwait')),
  'failed:Your style couldn''t be made. Pick another style and send again.');
select pg_temp.expect('no usage recorded', (select count(*)::text from public.airveek_video_usage where video_id = (select id from vids where label='cwait')), '0');
-- a removed style: the video waiting for it fails as unavailable
insert into vids select 'cwait2', ((public.airveek_create_video('c0000000-0000-4000-8000-00000000000c', 'p', (select j->>'slug' from made where label='c1'),
  '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000))->>'id')::uuid from (select 1) s
  where false;
select public.airveek_own_style_remove('c0000000-0000-4000-8000-00000000000c', (select (j->>'template')::uuid from made where label='c1'));
select pg_temp.expect('removed is archived', (select status from public.airveek_templates where id = (select (j->>'template')::uuid from made where label='c1')), 'archived');
select pg_temp.expect('removed not listed', (public.airveek_own_styles('c0000000-0000-4000-8000-00000000000c'))::text, '[]');
select pg_temp.expect('removed cannot be used', pg_temp.err(format($q$select public.airveek_create_video('c0000000-0000-4000-8000-00000000000c', 'p', %L, '[{"name":"a.mp4","size":1000,"mime":"video/mp4"}]'::jsonb, 100000000000)$q$,
  (select j->>'slug' from made where label='c1'))), 'style_unavailable');

-- ---- no limits: more than 5 kept styles, more than 3 started in a day, several at once ----
insert into auth.users (id, email, email_confirmed_at) values ('d0000000-0000-4000-8000-00000000000d', 'd@example.test', now());
insert into public.airveek_templates (slug, name, status, owner)
  select 't-u-seed' || i, 'seed ' || i, 'draft', 'd0000000-0000-4000-8000-00000000000d' from generate_series(1, 5) i;
select pg_temp.expect('6th kept allowed', pg_temp.err($q$select public.airveek_own_style_create('d0000000-0000-4000-8000-00000000000d', 'six', 'https://youtu.be/q', null, null, 'YouTube')$q$), 'ok');
insert into auth.users (id, email, email_confirmed_at) values ('e0000000-0000-4000-8000-00000000000e', 'e@example.test', now());
do $$ declare i int; begin
  for i in 1..3 loop
    perform public.airveek_own_style_create('e0000000-0000-4000-8000-00000000000e', 'e' || i, 'https://youtu.be/q' || i, null, null, 'YouTube');
    update public.airveek_template_runs set status = 'done' where owner = 'e0000000-0000-4000-8000-00000000000e';
    update public.airveek_templates set status = 'archived' where owner = 'e0000000-0000-4000-8000-00000000000e';   -- removing gives nothing back
  end loop;
end $$;
select pg_temp.expect('4th in a day allowed', pg_temp.err($q$select public.airveek_own_style_create('e0000000-0000-4000-8000-00000000000e', 'e4', 'https://youtu.be/q9', null, null, 'YouTube')$q$), 'ok');

-- ---- industries: at most 3 per template, team only ----
insert into public.airveek_templates (id, slug, name, status) values ('f0000000-0000-4000-8000-00000000000f', 't-team-one', 'Team one', 'draft');
select public.airveek_template_set_niches('c0000000-0000-4000-8000-00000000000c', 'f0000000-0000-4000-8000-00000000000f', array['coaches','tech','fitness']);
select pg_temp.expect('3 niches saved', (select count(*)::text from public.airveek_template_niche_links where template_id = 'f0000000-0000-4000-8000-00000000000f'), '3');
select pg_temp.expect('4 niches refused', pg_temp.err($q$select public.airveek_template_set_niches('c0000000-0000-4000-8000-00000000000c', 'f0000000-0000-4000-8000-00000000000f', array['coaches','tech','fitness','local'])$q$), 'invalid_request');
select pg_temp.expect('trigger caps direct inserts', pg_temp.err($q$insert into public.airveek_template_niche_links values ('f0000000-0000-4000-8000-00000000000f', 'local')$q$), 'too_many_niches');
select pg_temp.expect('not team refused', pg_temp.err($q$select public.airveek_template_set_niches('a0000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-00000000000f', array['coaches'])$q$), 'not_team');
select pg_temp.expect('unknown niche refused', pg_temp.err($q$select public.airveek_template_set_niches('c0000000-0000-4000-8000-00000000000c', 'f0000000-0000-4000-8000-00000000000f', array['nope'])$q$), 'invalid_request');

-- ---- start works while another style of the same creator is being made ----
insert into auth.users (id, email, email_confirmed_at) values ('90000000-0000-4000-8000-000000000009', 'g@example.test', now());
create temp table gmade (label text primary key, j jsonb);
insert into gmade select 'link', public.airveek_own_style_create('90000000-0000-4000-8000-000000000009', 'G link', 'https://youtu.be/g1', null, null, 'YouTube');
insert into public.airveek_templates (id, slug, name, status, owner, reference_path, reference_mime, reference_size, reference_kind, created_by, status_by)
  values ('91000000-0000-4000-8000-000000000001', 't-u-gfile00001', 'G file', 'draft', '90000000-0000-4000-8000-000000000009',
    'templates/91000000-0000-4000-8000-000000000001/reference.mp4', 'video/mp4', 1000, 'video', '90000000-0000-4000-8000-000000000009', '90000000-0000-4000-8000-000000000009');
select pg_temp.expect('start while another is queued allowed', (public.airveek_own_style_start('90000000-0000-4000-8000-000000000009', '91000000-0000-4000-8000-000000000001') is not null)::text, 'true');
select pg_temp.expect('start queued one run', (select count(*)::text from public.airveek_template_runs where template_id = '91000000-0000-4000-8000-000000000001'), '1');
update public.airveek_template_runs set status = 'failed' where owner = '90000000-0000-4000-8000-000000000009';
select pg_temp.expect('start when idle', (public.airveek_own_style_start('90000000-0000-4000-8000-000000000009', '91000000-0000-4000-8000-000000000001') is not null)::text, 'true');

-- ---- categories: Other stays last ----
select pg_temp.expect('other sorts last', (select id from public.airveek_template_categories order by position desc, id limit 1), 'other');
select pg_temp.expect('new before old', (select (max(position) filter (where id in ('bold','lifestyle')) < min(position) filter (where id in ('talking-head','vlog')))::text
  from public.airveek_template_categories), 'true');

-- ---- the 30-day sweep: removed styles (reference and previews), failed styles (reference), team styles (as before) ----
insert into auth.users (id, email, email_confirmed_at) values ('92000000-0000-4000-8000-000000000002', 'h@example.test', now());
insert into public.airveek_templates (id, slug, name, status, owner, reference_path, reference_mime, reference_size, reference_kind, created_by, status_by) values
  ('92100000-0000-4000-8000-000000000001', 't-u-hremoved01', 'removed', 'archived', '92000000-0000-4000-8000-000000000002', 'templates/92100000-0000-4000-8000-000000000001/reference.mp4', 'video/mp4', 10, 'video', null, null),
  ('92100000-0000-4000-8000-000000000002', 't-u-hfailed001', 'failed', 'draft', '92000000-0000-4000-8000-000000000002', 'templates/92100000-0000-4000-8000-000000000002/reference.mp4', 'video/mp4', 10, 'video', null, null),
  ('92100000-0000-4000-8000-000000000003', 't-u-hfresh0001', 'fresh failed', 'draft', '92000000-0000-4000-8000-000000000002', 'templates/92100000-0000-4000-8000-000000000003/reference.mp4', 'video/mp4', 10, 'video', null, null),
  ('92100000-0000-4000-8000-000000000004', 't-u-hbusy00001', 'being made', 'draft', '92000000-0000-4000-8000-000000000002', 'templates/92100000-0000-4000-8000-000000000004/reference.mp4', 'video/mp4', 10, 'video', null, null);
insert into public.airveek_template_versions (template_id, n, kind, style, preview_path, loop_path, poster_path) values
  ('92100000-0000-4000-8000-000000000001', 1, 'extract', '{}', 'templates/92100000-0000-4000-8000-000000000001/v1/preview.mp4',
   'templates/92100000-0000-4000-8000-000000000001/v1/loop.mp4', 'templates/92100000-0000-4000-8000-000000000001/v1/poster.jpg');
insert into public.airveek_template_runs (template_id, kind, status, owner) values ('92100000-0000-4000-8000-000000000004', 'extract', 'processing', '92000000-0000-4000-8000-000000000002');
update public.airveek_templates set updated_at = now() - interval '31 days'
  where id in ('92100000-0000-4000-8000-000000000001', '92100000-0000-4000-8000-000000000002', '92100000-0000-4000-8000-000000000004');
create temp table swept (j jsonb);
insert into swept select jsonb_array_elements(public.airveek_expired_template_references());
select pg_temp.expect('removed style swept with previews', (select (j->'previews')::text from swept where j->>'id' = '92100000-0000-4000-8000-000000000001'),
  '["templates/92100000-0000-4000-8000-000000000001/v1/loop.mp4", "templates/92100000-0000-4000-8000-000000000001/v1/poster.jpg", "templates/92100000-0000-4000-8000-000000000001/v1/preview.mp4"]');
select pg_temp.expect('removed style reference listed', (select j->>'path' from swept where j->>'id' = '92100000-0000-4000-8000-000000000001'), 'templates/92100000-0000-4000-8000-000000000001/reference.mp4');
select pg_temp.expect('failed style reference listed', (select j->>'path' from swept where j->>'id' = '92100000-0000-4000-8000-000000000002'), 'templates/92100000-0000-4000-8000-000000000002/reference.mp4');
select pg_temp.expect('failed style has no previews', (select (j->'previews')::text from swept where j->>'id' = '92100000-0000-4000-8000-000000000002'), '[]');
select pg_temp.expect('a fresh failed style is kept', (select count(*)::text from swept where j->>'id' = '92100000-0000-4000-8000-000000000003'), '0');
select pg_temp.expect('a style being made is kept', (select count(*)::text from swept where j->>'id' = '92100000-0000-4000-8000-000000000004'), '0');
select public.airveek_mark_template_references_removed(array['92100000-0000-4000-8000-000000000001', '92100000-0000-4000-8000-000000000002', '92100000-0000-4000-8000-000000000003']::uuid[]);
select pg_temp.expect('marked: nothing left to sweep', (select count(*)::text from jsonb_array_elements(public.airveek_expired_template_references()) as e
  where e->>'id' like '92100000-%'), '0');
select pg_temp.expect('fresh style not marked', (select (reference_removed_at is null)::text from public.airveek_templates where id = '92100000-0000-4000-8000-000000000003'), 'true');
select pg_temp.expect('removed style: previews marked', (select (previews_removed_at is not null)::text from public.airveek_templates where id = '92100000-0000-4000-8000-000000000001'), 'true');

-- ---- permissions: nothing here is callable by a signed-in user ----
select pg_temp.expect('niche tables closed to signed-in users', (select count(*)::text from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('airveek_template_niches', 'airveek_template_niche_links') and grantee in ('anon', 'authenticated')), '0');
select pg_temp.expect('no execute for authenticated', (select count(*)::text from information_schema.routine_privileges
  where routine_schema = 'public' and grantee in ('authenticated', 'anon', 'PUBLIC')
    and routine_name in ('airveek_own_style_create', 'airveek_own_style_start', 'airveek_own_style_retry', 'airveek_own_style_remove', 'airveek_own_styles',
      'airveek_own_limits', 'airveek_set_template_reference', 'airveek_template_set_niches', 'airveek_claim_video', 'airveek_claim_template_run',
      'airveek_create_video', 'airveek_fail_template_run')), '0');

-- ---- a failed style can be tried again any number of times ----
insert into auth.users (id, email, email_confirmed_at) values ('93000000-0000-4000-8000-000000000003', 'r@example.test', now());
create temp table rmade (j jsonb);
insert into rmade select public.airveek_own_style_create('93000000-0000-4000-8000-000000000003', 'R one', 'https://youtu.be/r1', null, null, 'YouTube');
update public.airveek_template_runs set status = 'failed' where owner = '93000000-0000-4000-8000-000000000003';
select pg_temp.expect('retry 1 ok', pg_temp.err(format($q$select public.airveek_own_style_retry('93000000-0000-4000-8000-000000000003', %L)$q$, (select j->>'template' from rmade))), 'ok');
update public.airveek_template_runs set status = 'failed' where owner = '93000000-0000-4000-8000-000000000003';
select pg_temp.expect('retry 2 ok (a third try)', pg_temp.err(format($q$select public.airveek_own_style_retry('93000000-0000-4000-8000-000000000003', %L)$q$, (select j->>'template' from rmade))), 'ok');
update public.airveek_template_runs set status = 'failed' where owner = '93000000-0000-4000-8000-000000000003';
select pg_temp.expect('retry 3 ok (a fourth try)', pg_temp.err(format($q$select public.airveek_own_style_retry('93000000-0000-4000-8000-000000000003', %L)$q$, (select j->>'template' from rmade))), 'ok');

do $$ begin raise notice 'own styles: all checks passed'; end $$;
rollback;
