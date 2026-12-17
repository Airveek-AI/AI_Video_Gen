begin;

-- Quality: how strong the planning of a video is (normal, medium or high). Existing videos are normal.
alter table public.airveek_videos
  add column quality text not null default 'normal' constraint airveek_videos_quality check (quality in ('normal', 'medium', 'high'));

grant select (quality) on public.airveek_videos to authenticated;

-- The 5-argument form is replaced: the new function has quality as its last argument, so the old call shape still resolves.
drop function public.airveek_create_video(uuid, text, text, jsonb, bigint);

-- Adds p_quality (last, default normal): null or an unknown value is invalid_request; the video stores it.
create function public.airveek_create_video(p_user uuid, p_prompt text, p_style text, p_files jsonb, p_total_cap bigint, p_quality text default 'normal')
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

  if p_user is null or p_total_cap is null or p_total_cap < 1 or p_quality is null or p_quality not in ('normal', 'medium', 'high') then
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

  insert into public.airveek_videos (id, user_id, title, prompt, style, quality)
  values (new_video_id, p_user, video_title, prompt_text, p_style, p_quality);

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

-- Copies the quality of the parent: a change keeps the quality of its video.
create or replace function public.airveek_change_video(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  parent_row public.airveek_videos;
  change_text text := btrim(coalesce(p_text, ''));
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

  select * into parent_row from public.airveek_videos as v where v.id = p_parent and v.user_id = p_user for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if parent_row.status <> 'done' or not parent_row.changeable then
    raise exception 'not_changeable' using errcode = 'P0001';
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

  insert into public.airveek_videos (id, user_id, title, prompt, style, status, submitted_at, parent, root, quality)
  values (new_video_id, p_user, parent_row.title, change_text, parent_row.style, 'queued', now(), parent_row.id, chat_id, parent_row.quality);

  return new_video_id;
end $$;

-- Adds quality to the claim, so the worker knows the quality of the video it claims.
create or replace function public.airveek_claim_video()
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
  order by (v.parent is null), v.submitted_at, v.id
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
    'quality', video.quality,
    'parent', video.parent,
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text) from public, anon, authenticated;
grant execute on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text) to service_role;

notify pgrst, 'reload schema';
commit;
