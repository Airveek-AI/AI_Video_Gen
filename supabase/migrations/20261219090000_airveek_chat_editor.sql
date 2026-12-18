begin;

-- Chat editor. A finished version carries its timeline (scenes, words, cuts, sound: the engine's timeline.json v1) and a
-- strip picture, both written by the worker before the version is done. A change may carry a spec: quick edits and one
-- scoped ask, made against the parent's plan. The editor keeps the server awake through a capped lease.
-- Sizes are measured on Postgres' own text form of jsonb, which adds a space after every ':' and ','. The limits leave
-- room for that: the engine keeps a timeline under 96 KB and the Edge Function a spec under 8 KB of compact JSON.

-- timeline and strip: readable by the creator (own rows, through airveek_videos_select_own), like preview. change_spec:
-- the worker's only. All three are cleared or kept by airveek_videos_reset_preview and airveek_drop_projects below.
alter table public.airveek_videos
  add column timeline jsonb
    check (timeline is null or (jsonb_typeof(timeline) = 'object' and octet_length(timeline::text) <= 131072)),
  add column strip text
    check (strip is null or (char_length(strip) <= 200000 and strip ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')),
  add column change_spec jsonb
    check (change_spec is null or (jsonb_typeof(change_spec) = 'object' and octet_length(change_spec::text) <= 10240));
grant select (timeline, strip) on public.airveek_videos to authenticated;

-- One stay-awake lease per creator while the editor is open. until: when the server may turn off. used_seconds: lease
-- time given on day (UTC), capped at 3600. The worker reads the newest live until over REST.
create table public.airveek_warm (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz not null,
  day date not null default ((now() at time zone 'utc')::date),
  used_seconds integer not null default 0 check (used_seconds between 0 and 86400)
);
create index airveek_warm_until on public.airveek_warm (until);
alter table public.airveek_warm enable row level security;
revoke all on public.airveek_warm from public, anon, authenticated;
grant select, insert, update, delete on public.airveek_warm to service_role;

-- Internal: a timeline and strip the worker may save. v 1, editable a boolean, plan 16 hex ('' only when not editable),
-- and the column limits.
create function public.airveek_timeline_ok(p_timeline jsonb, p_strip text)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p_timeline is null or jsonb_typeof(p_timeline) <> 'object' or octet_length(p_timeline::text) > 131072 then
    return false;
  end if;
  if p_timeline->'v' is distinct from '1'::jsonb or jsonb_typeof(p_timeline->'editable') is distinct from 'boolean'
     or jsonb_typeof(p_timeline->'plan') is distinct from 'string' then
    return false;
  end if;
  if p_timeline->>'plan' !~ '^[0-9a-f]{16}$' and not (p_timeline->>'plan' = '' and p_timeline->'editable' = 'false'::jsonb) then
    return false;
  end if;
  return p_strip is null or (char_length(p_strip) <= 200000 and p_strip ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$');
end $$;

-- Internal: the shape of a change spec. Exactly v, base, ops and ask; v 1; base 16 hex; 0-20 ops, each an object; ask
-- null or an object; at least one op or an ask. The Edge Function checks every field; the engine checks the meaning.
create function public.airveek_change_spec_ok(p_spec jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p_spec is null or jsonb_typeof(p_spec) <> 'object' or octet_length(p_spec::text) > 10240 then
    return false;
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(p_spec) as k) is distinct from array['ask', 'base', 'ops', 'v'] then
    return false;
  end if;
  if p_spec->'v' is distinct from '1'::jsonb or jsonb_typeof(p_spec->'base') is distinct from 'string'
     or p_spec->>'base' !~ '^[0-9a-f]{16}$' then
    return false;
  end if;
  if jsonb_typeof(p_spec->'ops') is distinct from 'array' or jsonb_typeof(p_spec->'ask') not in ('null', 'object') then
    return false;
  end if;
  if jsonb_array_length(p_spec->'ops') > 20 or (jsonb_array_length(p_spec->'ops') = 0 and jsonb_typeof(p_spec->'ask') = 'null') then
    return false;
  end if;
  return not exists (select 1 from jsonb_array_elements(p_spec->'ops') as e(op) where jsonb_typeof(e.op) <> 'object');
end $$;

-- PostgREST cannot choose between overloads with defaults, so the 4-argument version goes. The Edge Function's call with
-- 4 named arguments (p_user, p_parent, p_text, p_total_cap) reaches the new one unchanged.
drop function public.airveek_change_video(uuid, uuid, text, bigint);

-- The templates version, plus p_spec (last, default null): the editor's change. A spec needs a parent whose timeline is
-- editable (else not_changeable) and made from the same plan (else stale_selection); it is kept on the new version for
-- the worker. p_text stays the history line shown in the chat.
create function public.airveek_change_video(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint, p_spec jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  parent_row public.airveek_videos;
  change_text text := btrim(coalesce(p_text, ''));
  spec jsonb := nullif(p_spec, 'null'::jsonb);
  chat_id uuid;
  active_count integer;
  user_total bigint;
  project_total bigint;
  new_video_id uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(198340, 1);
  perform pg_advisory_xact_lock(198339, hashtext(p_user::text));

  if p_user is null or p_total_cap is null or p_total_cap < 1 or char_length(change_text) not between 1 and 1000 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if spec is not null and not coalesce(public.airveek_change_spec_ok(spec), false) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  select * into parent_row from public.airveek_videos as v where v.id = p_parent and v.user_id = p_user for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if parent_row.status <> 'done' or not parent_row.changeable then
    raise exception 'not_changeable' using errcode = 'P0001';
  end if;
  if spec is not null then
    if parent_row.timeline is null or parent_row.timeline->'editable' is distinct from 'true'::jsonb then
      raise exception 'not_changeable' using errcode = 'P0001';
    end if;
    if spec->>'base' is distinct from parent_row.timeline->>'plan' then
      raise exception 'stale_selection' using errcode = 'P0001';
    end if;
  end if;

  chat_id := coalesce(parent_row.root, parent_row.id);
  -- One change at a time in a chat: the new version would start from a version that is still being made.
  if exists (select 1 from public.airveek_videos as v
             where (v.id = chat_id or v.root = chat_id) and v.status in ('queued', 'processing')) then
    raise exception 'video_busy' using errcode = 'P0001';
  end if;

  select count(*) into active_count from public.airveek_videos as v
  where v.user_id = p_user and (v.status in ('queued', 'processing')
    or (v.status = 'uploading' and v.created_at >= now() - interval '24 hours'));
  if active_count >= 3 then
    raise exception 'video_limit' using errcode = 'P0001';
  end if;

  -- Same totals as airveek_create_video: originals still kept, plus every result.
  select coalesce(sum(f.size) filter (where f.user_id = p_user), 0), coalesce(sum(f.size), 0)
  into user_total, project_total
  from public.airveek_video_files as f join public.airveek_videos as v on v.id = f.video_id
  where f.removed_at is null and not (v.status = 'uploading' and v.created_at < now() - interval '24 hours');
  select user_total + coalesce(sum(v.result_size) filter (where v.user_id = p_user), 0),
         project_total + coalesce(sum(v.result_size), 0)
  into user_total, project_total
  from public.airveek_videos as v;
  if user_total > 2147483648 then
    raise exception 'storage_limit' using errcode = 'P0001';
  end if;
  if project_total > p_total_cap then
    raise exception 'storage_full' using errcode = 'P0001';
  end if;

  insert into public.airveek_videos (id, user_id, title, prompt, style, status, submitted_at, parent, root, quality,
    template_id, template_version, settings, change_spec)
  values (new_video_id, p_user, parent_row.title, change_text, parent_row.style, 'queued', now(), parent_row.id, chat_id, parent_row.quality,
    parent_row.template_id, parent_row.template_version, public.airveek_settings_for(p_user, chat_id), spec);

  return new_video_id;
end $$;

-- The templates version, plus 'change': the video's change spec (null for a plain change and for first edits).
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
    select jsonb_build_object('id', t.id, 'slug', t.slug, 'version', tv.n, 'style', tv.style, 'style_md', tv.style_md)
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
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

-- Worker: the timeline and strip (a JPEG data URL, or null) of the version it is making, saved before it completes.
-- False when the claim is no longer valid; invalid_request when the timeline or strip is not one the editor can use.
create function public.airveek_set_timeline(p_video uuid, p_claim uuid, p_timeline jsonb, p_strip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.airveek_timeline_ok(p_timeline, p_strip), false) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_videos set timeline = p_timeline, strip = p_strip, updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing';
  return found;
end $$;

-- One-off backfill (service-role script on the worker): the timeline and strip of a finished version whose project is
-- still kept, made from that project. Never replaces a timeline. False when the version is not done and changeable, or
-- already has one.
create function public.airveek_backfill_timeline(p_video uuid, p_timeline jsonb, p_strip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.airveek_timeline_ok(p_timeline, p_strip), false) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_videos set timeline = p_timeline, strip = p_strip
  where id = p_video and status = 'done' and changeable and timeline is null;
  return found;
end $$;

-- Worker: the given videos can no longer be changed (their project folder was removed), so their timeline goes too.
create or replace function public.airveek_drop_projects(p_videos uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_videos set changeable = false, timeline = null, strip = null where id = any(p_videos);
end $$;

-- A video that ends, fails or is deleted drops its draft picture. A video queued again after a lost lease also drops its
-- questions and the answers to them, so the next worker asks again. The timeline and strip are saved just before done,
-- so done keeps them; failing, deleting and a lost lease drop them.
create or replace function public.airveek_videos_reset_preview()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'failed', 'deleting') then
    new.preview := null;
    new.preview_at := null;
  end if;
  if new.status in ('failed', 'deleting') then
    new.timeline := null;
    new.strip := null;
  end if;
  if old.status = 'processing' and new.status = 'queued' then
    new.preview := null;
    new.preview_at := null;
    new.questions := null;
    new.answers := new.answers - 'q1' - 'q2' - 'q3';
    new.timeline := null;
    new.strip := null;
  end if;
  return new;
end $$;

-- The editor is open: keep the server awake 10 minutes past now. Returns {until, wake}; wake is true when no lease was
-- live, so the caller wakes the server. Quietly {until: null, wake: false} for a creator with no done, changeable version.
-- A ping when more than 8 minutes are left (one under 2 minutes ago) writes nothing. Lease time is capped at 3600 seconds
-- per creator per UTC day; at the cap the current until comes back with wake false.
create function public.airveek_warm_editor(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  lease public.airveek_warm;
  had_row boolean;
  start_at timestamptz;
  new_until timestamptz;
begin
  if p_user is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.airveek_videos as v where v.user_id = p_user and v.status = 'done' and v.changeable) then
    return jsonb_build_object('until', null, 'wake', false);
  end if;

  insert into public.airveek_warm (user_id, until, day) values (p_user, now(), today) on conflict (user_id) do nothing;
  had_row := not found;
  select * into lease from public.airveek_warm as w where w.user_id = p_user for update;
  if lease.day is distinct from today then
    lease.day := today;
    lease.used_seconds := 0;
  end if;
  if lease.used_seconds >= 3600 or lease.until > now() + interval '8 minutes' then
    return jsonb_build_object('until', lease.until, 'wake', false);
  end if;

  -- Only the time added past the current lease counts, and never past the day's cap.
  start_at := greatest(lease.until, now());
  new_until := least(now() + interval '10 minutes', start_at + make_interval(secs => 3600 - lease.used_seconds));
  update public.airveek_warm set until = new_until, day = lease.day,
    used_seconds = lease.used_seconds + ceil(extract(epoch from new_until - start_at))::integer
  where user_id = p_user;
  return jsonb_build_object('until', new_until, 'wake', not had_row or lease.until < now());
end $$;

revoke all on function public.airveek_timeline_ok(jsonb, text) from public, anon, authenticated;
revoke all on function public.airveek_change_spec_ok(jsonb) from public, anon, authenticated;
revoke all on function public.airveek_change_video(uuid, uuid, text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
revoke all on function public.airveek_set_timeline(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.airveek_backfill_timeline(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.airveek_drop_projects(uuid[]) from public, anon, authenticated;
revoke all on function public.airveek_videos_reset_preview() from public, anon, authenticated;
revoke all on function public.airveek_warm_editor(uuid) from public, anon, authenticated;
grant execute on function public.airveek_change_video(uuid, uuid, text, bigint, jsonb) to service_role;
grant execute on function public.airveek_claim_video() to service_role;
grant execute on function public.airveek_set_timeline(uuid, uuid, jsonb, text) to service_role;
grant execute on function public.airveek_backfill_timeline(uuid, jsonb, text) to service_role;
grant execute on function public.airveek_drop_projects(uuid[]) to service_role;
grant execute on function public.airveek_warm_editor(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
