begin;

-- Template edit logic (QUALITY-RULES Q13 in the engine): a template version can carry logic.json, the reference's edit
-- grammar moment by moment (what the hook does, what each kind of moment gets on screen, how long it holds, the pace
-- curve, the jump cuts). The engine's extract run makes it next to the style; the worker saves it with the version and
-- gives it to every video made with that version. Old versions and old workers keep working: logic stays null.

alter table public.airveek_template_versions
  add column logic jsonb check (logic is null or (jsonb_typeof(logic) = 'object' and octet_length(logic::text) <= 8192));

-- Versions never change once made; only the publish fields (and a deleted account's created_by) may. Now with logic.
create or replace function public.airveek_template_versions_frozen()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.template_id, new.n, new.kind, new.style, new.style_md, new.logic, new.request, new.usd, new.preview_path, new.loop_path,
      new.poster_path, new.run_id, new.created_at)
     is distinct from (old.template_id, old.n, old.kind, old.style, old.style_md, old.logic, old.request, old.usd, old.preview_path,
      old.loop_path, old.poster_path, old.run_id, old.created_at) then
    raise exception 'version_frozen' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Worker: saves the version the run made, now with its edit logic (p_logic, null when the run made none). The old
-- five-argument call stays and saves no logic, so a worker that is not yet updated keeps working.
create function public.airveek_complete_template_run(p_run uuid, p_claim uuid, p_style jsonb, p_style_md text, p_usd numeric,
  p_logic jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  run public.airveek_template_runs;
  prefix text;
begin
  if p_style is null or jsonb_typeof(p_style) is distinct from 'object' or octet_length(p_style::text) > 16384
     or octet_length(coalesce(p_style_md, '')) > 8192 or p_usd < 0
     or (p_logic is not null and (jsonb_typeof(p_logic) is distinct from 'object' or octet_length(p_logic::text) > 8192)) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into run from public.airveek_template_runs as r where r.id = p_run and r.claim = p_claim and r.status = 'processing' for update;
  if not found then
    return null;
  end if;
  prefix := 'templates/' || run.template_id::text || '/v' || run.version::text || '/';
  insert into public.airveek_template_versions (template_id, n, kind, style, style_md, logic, request, usd, preview_path, loop_path,
    poster_path, run_id, created_by)
  values (run.template_id, run.version, run.kind, p_style, coalesce(p_style_md, ''), p_logic, run.request, p_usd,
    prefix || 'preview.mp4', prefix || 'loop.mp4', prefix || 'poster.jpg', run.id, run.created_by);
  update public.airveek_template_runs set status = 'done', usd = p_usd, step = null, claim = null, error = null,
    finished_at = now(), updated_at = now()
  where id = run.id;
  update public.airveek_templates set updated_at = now() where id = run.template_id;
  return run.version;
end $$;

-- A tweak run keeps its base version's edit logic: 'base' now carries it ('logic': null when the base has none).
create or replace function public.airveek_claim_template_run()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  run public.airveek_template_runs;
  tpl public.airveek_templates;
  base public.airveek_template_versions;
  new_claim uuid := gen_random_uuid();
  next_n integer;
begin
  -- A worker that stopped sending heartbeats loses its run: once is retried, twice fails.
  update public.airveek_template_runs set
    status = case when attempts >= 2 then 'failed' else 'queued' end,
    error = case when attempts >= 2 then 'The run stopped unexpectedly. Start it again.' else error end,
    finished_at = case when attempts >= 2 then now() else finished_at end,
    claim = null,
    step = null,
    updated_at = now()
  where status = 'processing' and heartbeat_at < now() - interval '10 minutes';

  select * into run from public.airveek_template_runs as r
  where r.status = 'queued'
  order by r.created_at, r.id
  for update skip locked
  limit 1;
  if not found then
    return null;
  end if;

  select * into tpl from public.airveek_templates as t where t.id = run.template_id;
  select coalesce(max(v.n), 0) + 1 into next_n from public.airveek_template_versions as v where v.template_id = run.template_id;
  if run.base_version is not null then
    select * into base from public.airveek_template_versions as v where v.template_id = run.template_id and v.n = run.base_version;
  end if;

  update public.airveek_template_runs set status = 'processing', claim = new_claim, attempts = attempts + 1, version = next_n,
    heartbeat_at = now(), step = 'Starting', error = null, updated_at = now()
  where id = run.id;

  return jsonb_build_object(
    'id', run.id,
    'claim', new_claim,
    'kind', run.kind,
    'request', run.request,
    'template_id', tpl.id,
    'slug', tpl.slug,
    'name', tpl.name,
    'category', tpl.category,
    'reference', case when tpl.reference_removed_at is null then tpl.reference_path end,
    'base', case when run.base_version is not null then
      jsonb_build_object('version', base.n, 'style', base.style, 'style_md', base.style_md, 'logic', base.logic) end,
    'version', next_n,
    'prefix', 'templates/' || tpl.id::text || '/v' || next_n::text || '/'
  );
end $$;

-- The feel version, with the pinned version's edit logic in 'template' ('logic': null when the version has none).
create or replace function public.airveek_claim_video()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  new_claim uuid := gen_random_uuid();
  assets uuid;
  pinned_style jsonb;
begin
  -- A worker that stopped sending heartbeats loses its video: once is retried, twice fails.
  update public.airveek_videos set
    status = case when attempts >= 2 then 'failed' else 'queued' end,
    error = case when attempts >= 2 then 'Editing stopped unexpectedly. Delete this video and send it again.' else error end,
    finished_at = case when attempts >= 2 then now() else finished_at end,
    claim = null,
    step = null,
    updated_at = now()
  where status = 'processing' and heartbeat_at < now() - interval '10 minutes';

  select * into video from public.airveek_videos as v
  where v.status = 'queued'
  order by (v.parent is null), v.submitted_at, v.id
  for update skip locked
  limit 1;
  if not found then
    return null;
  end if;

  update public.airveek_videos set status = 'processing', claim = new_claim, attempts = attempts + 1,
    heartbeat_at = now(), step = 'Starting', error = null, updated_at = now()
  where id = video.id;

  if video.parent is null and video.root is not null then
    select v.id into assets from public.airveek_videos as v
    where (v.id = video.root or v.root = video.root) and v.id <> video.id and v.status = 'done' and v.changeable
    order by v.finished_at desc nulls last, v.created_at desc, v.id desc
    limit 1;
  end if;

  if video.template_id is not null then
    select jsonb_build_object('id', t.id, 'slug', t.slug, 'version', tv.n, 'style', tv.style, 'style_md', tv.style_md,
      'logic', tv.logic)
    into pinned_style
    from public.airveek_template_versions as tv join public.airveek_templates as t on t.id = tv.template_id
    where tv.template_id = video.template_id and tv.n = video.template_version;
  end if;

  return jsonb_build_object(
    'id', video.id,
    'user_id', video.user_id,
    'claim', new_claim,
    'prompt', video.prompt,
    'style', video.style,
    'quality', video.quality,
    'parent', video.parent,
    'root', video.root,
    'assets_from', assets,
    'settings', video.settings,
    'logo', case when video.settings->>'logo' = 'true' then
      (select p.logo_path from public.airveek_profiles as p where p.user_id = video.user_id) end,
    'template', pinned_style,
    'change', video.change_spec,
    'chat_feel', (select c.feel from public.airveek_chat_settings as c where c.chat = coalesce(video.root, video.id)),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.airveek_template_versions_frozen() from public, anon, authenticated;
revoke all on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_claim_template_run() from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
grant execute on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric, jsonb) to service_role;
grant execute on function public.airveek_claim_template_run() to service_role;
grant execute on function public.airveek_claim_video() to service_role;

notify pgrst, 'reload schema';
commit;
