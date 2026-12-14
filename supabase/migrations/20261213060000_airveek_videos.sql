begin;

create table public.airveek_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  prompt text not null default '' check (char_length(prompt) <= 4000),
  style text check (style ~ '^[a-z0-9-]{1,40}$'),
  status text not null default 'uploading' check (status in ('uploading', 'queued', 'processing', 'done', 'failed', 'deleting')),
  step text check (char_length(step) <= 200),
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  claim uuid,
  attempts smallint not null default 0 check (attempts >= 0),
  heartbeat_at timestamptz,
  finished_at timestamptz,
  result_path text unique,
  result_size bigint check (result_size is null or result_size >= 1),
  result_seconds numeric(7,2) check (result_seconds is null or result_seconds >= 0),
  notes text check (char_length(notes) <= 1000)
);
create index airveek_videos_by_user on public.airveek_videos (user_id, created_at desc);
create index airveek_videos_queued on public.airveek_videos (submitted_at) where status = 'queued';

create table public.airveek_video_files (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.airveek_videos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  position smallint not null check (position >= 0),
  path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime text not null,
  size bigint not null check (size between 1 and 524288000),
  upload_id text null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  unique (video_id, position)
);
create index airveek_video_files_by_user on public.airveek_video_files (user_id);

alter table public.airveek_videos enable row level security;
alter table public.airveek_video_files enable row level security;
revoke all on public.airveek_videos, public.airveek_video_files from public, anon, authenticated;
grant select (id, user_id, title, prompt, style, status, step, error, created_at, updated_at, submitted_at, finished_at, result_seconds, notes)
  on public.airveek_videos to authenticated;
grant select (id, video_id, user_id, position, file_name, mime, size, created_at, removed_at) on public.airveek_video_files to authenticated;
grant select, insert, update, delete on public.airveek_videos, public.airveek_video_files to service_role;

create policy airveek_videos_select_own on public.airveek_videos
  for select to authenticated using (user_id = (select auth.uid()) and status <> 'deleting');
create policy airveek_video_files_select_own on public.airveek_video_files
  for select to authenticated using (user_id = (select auth.uid()));

-- Only the Edge Functions call these, with the service role, after they verify the user.
create function public.airveek_create_video(p_user uuid, p_prompt text, p_style text, p_files jsonb, p_total_cap bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prompt_text text := btrim(coalesce(p_prompt, ''));
  active_count integer;
  video_title text;
  new_video_id uuid := gen_random_uuid();
  item jsonb;
  n bigint;
  ext text;
  file_id uuid;
  user_total bigint;
  project_total bigint;
begin
  perform pg_advisory_xact_lock(198340, 1);
  perform pg_advisory_xact_lock(198339, hashtext(p_user::text));

  if p_user is null or p_total_cap is null or p_total_cap < 1 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if jsonb_array_length(p_files) not between 1 and 10 or char_length(prompt_text) > 4000
     or (p_style is not null and p_style !~ '^[a-z0-9-]{1,40}$')
     or not exists (select 1 from jsonb_array_elements(p_files) as e(value) where e.value->>'mime' like 'video/%') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  select count(*) into active_count from public.airveek_videos as v
  where v.user_id = p_user and (v.status in ('queued', 'processing')
    or (v.status = 'uploading' and v.created_at >= now() - interval '24 hours'));
  if active_count >= 3 then
    raise exception 'video_limit' using errcode = 'P0001';
  end if;

  select coalesce(nullif(btrim(left(regexp_replace(split_part(regexp_replace(prompt_text, '^\s+', ''), E'\n', 1), '\s+', ' ', 'g'), 80)), ''),
    (select btrim(left(regexp_replace(regexp_replace(btrim(e.value->>'name'), '\.[^.]*$', ''), '\s+', ' ', 'g'), 80))
     from jsonb_array_elements(p_files) with ordinality as e(value, ord)
     where e.value->>'mime' like 'video/%' order by e.ord limit 1),
    'Untitled video')
  into video_title;
  video_title := coalesce(nullif(video_title, ''), 'Untitled video');

  insert into public.airveek_videos (id, user_id, title, prompt, style)
  values (new_video_id, p_user, video_title, prompt_text, p_style);

  for item, n in select f.value, f.ord from jsonb_array_elements(p_files) with ordinality as f(value, ord) loop
    if jsonb_typeof(item) <> 'object' or not (item ? 'name' and item ? 'size' and item ? 'mime')
       or jsonb_typeof(item->'name') <> 'string' or jsonb_typeof(item->'size') <> 'number' or jsonb_typeof(item->'mime') <> 'string' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    ext := case item->>'mime'
      when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' when 'video/x-m4v' then 'm4v'
      when 'audio/mpeg' then 'mp3' when 'audio/wav' then 'wav' when 'audio/mp4' then 'm4a'
      when 'image/png' then 'png' when 'image/jpeg' then 'jpg' when 'image/webp' then 'webp' when 'image/gif' then 'gif'
      when 'image/heic' then 'heic' when 'image/avif' then 'avif'
    end;
    if ext is null or char_length(btrim(item->>'name')) not between 1 and 255 or item->>'name' ~ '[[:cntrl:]]'
       or item->>'size' !~ '^[0-9]{1,12}$' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if (item->>'size')::bigint not between 1 and 524288000 then
      raise exception 'invalid_request' using errcode = '22023';
    end if;

    file_id := gen_random_uuid();
    insert into public.airveek_video_files (id, video_id, user_id, position, path, file_name, mime, size)
    values (file_id, new_video_id, p_user, (n - 1)::smallint,
      p_user::text || '/' || new_video_id::text || '/' || file_id::text || '.' || ext,
      btrim(item->>'name'), item->>'mime', (item->>'size')::bigint);
  end loop;

  -- Files of uploads older than 24 hours are dropped by R2 itself, so they do not count. Removed originals do not count.
  select coalesce(sum(f.size) filter (where f.user_id = p_user), 0), coalesce(sum(f.size), 0)
  into user_total, project_total
  from public.airveek_video_files as f join public.airveek_videos as v on v.id = f.video_id
  where f.removed_at is null and not (v.status = 'uploading' and v.created_at < now() - interval '24 hours');
  -- Every finished result counts in full.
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

  return jsonb_build_object('id', new_video_id, 'files', (
    select jsonb_agg(jsonb_build_object('id', f.id, 'position', f.position, 'path', f.path, 'mime', f.mime, 'size', f.size) order by f.position)
    from public.airveek_video_files as f where f.video_id = new_video_id
  ));
end $$;

create function public.airveek_submit_video(p_user uuid, p_video uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
begin
  select * into video from public.airveek_videos as v where v.id = p_video and v.user_id = p_user for update;
  if not found or video.status = 'deleting' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if video.status <> 'uploading' then
    return video.status;
  end if;
  if video.created_at < now() - interval '24 hours' then
    raise exception 'upload_incomplete' using errcode = 'P0001';
  end if;

  update public.airveek_videos set status = 'queued', submitted_at = now(), updated_at = now() where id = video.id;
  return 'queued';
end $$;

-- Marks the video as deleting and returns its R2 object paths and multipart ids, then its result object. Safe to repeat.
create function public.airveek_begin_delete_video(p_user uuid, p_video uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
begin
  select * into video from public.airveek_videos as v where v.id = p_video and v.user_id = p_user for update;
  if not found then
    return '[]'::jsonb;
  end if;
  if video.status = 'processing' then
    raise exception 'video_busy' using errcode = 'P0001';
  end if;

  update public.airveek_videos set status = 'deleting', updated_at = now() where id = video.id;
  return coalesce((
    select jsonb_agg(jsonb_build_object('path', f.path, 'upload_id', f.upload_id) order by f.position)
    from public.airveek_video_files as f where f.video_id = video.id
  ), '[]'::jsonb) || case when video.result_path is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('path', video.result_path, 'upload_id', null)) end;
end $$;

-- Removes the row only after begin_delete marked it deleting; the files go with it by cascade.
create function public.airveek_finish_delete_video(p_user uuid, p_video uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.airveek_videos where id = p_video and user_id = p_user and status = 'deleting';
end $$;

-- Worker functions. The worker calls them with the service role; a claim is a random id that must match on every call,
-- so a worker whose claim was taken back (stale lease) gets false and must stop.
create function public.airveek_claim_video()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  new_claim uuid := gen_random_uuid();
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
  order by v.submitted_at, v.id
  for update skip locked
  limit 1;
  if not found then
    return null;
  end if;

  update public.airveek_videos set status = 'processing', claim = new_claim, attempts = attempts + 1,
    heartbeat_at = now(), step = 'Starting', error = null, updated_at = now()
  where id = video.id;

  return jsonb_build_object(
    'id', video.id,
    'user_id', video.user_id,
    'claim', new_claim,
    'prompt', video.prompt,
    'style', video.style,
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

-- Heartbeat and step text. A null step keeps the current one.
create function public.airveek_progress_video(p_video uuid, p_claim uuid, p_step text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_videos set heartbeat_at = now(), step = coalesce(left(p_step, 200), step), updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing';
  return found;
end $$;

create function public.airveek_complete_video(p_video uuid, p_claim uuid, p_path text, p_size bigint, p_seconds numeric, p_notes text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
begin
  select * into video from public.airveek_videos as v where v.id = p_video and v.claim = p_claim for update;
  if not found then
    return false;
  end if;
  if p_path is distinct from video.user_id::text || '/' || video.id::text || '/result-' || p_claim::text || '.mp4' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if video.status <> 'processing' then
    return false;
  end if;

  update public.airveek_videos set status = 'done', result_path = p_path, result_size = p_size, result_seconds = p_seconds,
    notes = left(p_notes, 1000), step = null, claim = null, error = null, finished_at = now(), updated_at = now()
  where id = video.id;
  return true;
end $$;

create function public.airveek_fail_video(p_video uuid, p_claim uuid, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_videos set status = 'failed', error = left(p_error, 500), step = null, claim = null,
    finished_at = now(), updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing';
  return found;
end $$;

-- Sweep: uploads older than 25 hours start deleting, and deleting rows that stalled for an hour are retried. Up to 20 per call.
create function public.airveek_expired_videos()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  due uuid[];
begin
  select coalesce(array_agg(picked.id), '{}'::uuid[]) into due
  from (
    select v.id from public.airveek_videos as v
    where (v.status = 'uploading' and v.created_at < now() - interval '25 hours')
       or (v.status = 'deleting' and v.updated_at < now() - interval '1 hour')
    order by v.updated_at, v.id
    limit 20
    for update skip locked
  ) as picked;

  -- The new updated_at also makes a row that keeps failing wait an hour, so it cannot block the others.
  update public.airveek_videos set status = 'deleting', updated_at = now() where id = any(due);

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'user_id', v.user_id, 'objects',
      coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'upload_id', f.upload_id) order by f.position)
        from public.airveek_video_files as f where f.video_id = v.id), '[]'::jsonb)
      || case when v.result_path is null then '[]'::jsonb
         else jsonb_build_array(jsonb_build_object('path', v.result_path, 'upload_id', null)) end
    ) order by v.updated_at, v.id)
    from public.airveek_videos as v where v.id = any(due)
  ), '[]'::jsonb);
end $$;

-- Originals of finished videos are removed 24 hours after they finished. Up to 100 per call.
create function public.airveek_expired_originals()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', picked.id, 'path', picked.path))
    from (
      select f.id, f.path from public.airveek_video_files as f
      join public.airveek_videos as v on v.id = f.video_id
      where f.removed_at is null and v.status in ('done', 'failed') and v.finished_at < now() - interval '24 hours'
      order by v.finished_at, f.id
      limit 100
    ) as picked
  ), '[]'::jsonb);
end $$;

create function public.airveek_mark_originals_removed(p_files uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_video_files as f set removed_at = now()
  from public.airveek_videos as v
  where v.id = f.video_id and f.id = any(p_files) and f.removed_at is null and v.status in ('done', 'failed');
end $$;

revoke all on function public.airveek_create_video(uuid, text, text, jsonb, bigint) from public, anon, authenticated;
revoke all on function public.airveek_submit_video(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_begin_delete_video(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_finish_delete_video(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
revoke all on function public.airveek_progress_video(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_complete_video(uuid, uuid, text, bigint, numeric, text) from public, anon, authenticated;
revoke all on function public.airveek_fail_video(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_expired_videos() from public, anon, authenticated;
revoke all on function public.airveek_expired_originals() from public, anon, authenticated;
revoke all on function public.airveek_mark_originals_removed(uuid[]) from public, anon, authenticated;
grant execute on function public.airveek_create_video(uuid, text, text, jsonb, bigint) to service_role;
grant execute on function public.airveek_submit_video(uuid, uuid) to service_role;
grant execute on function public.airveek_begin_delete_video(uuid, uuid) to service_role;
grant execute on function public.airveek_finish_delete_video(uuid, uuid) to service_role;
grant execute on function public.airveek_claim_video() to service_role;
grant execute on function public.airveek_progress_video(uuid, uuid, text) to service_role;
grant execute on function public.airveek_complete_video(uuid, uuid, text, bigint, numeric, text) to service_role;
grant execute on function public.airveek_fail_video(uuid, uuid, text) to service_role;
grant execute on function public.airveek_expired_videos() to service_role;
grant execute on function public.airveek_expired_originals() to service_role;
grant execute on function public.airveek_mark_originals_removed(uuid[]) to service_role;

notify pgrst, 'reload schema';
commit;
