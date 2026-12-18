begin;

-- A new upload sent inside an open chat belongs to that chat: root is the chat, parent stays null (it is a new edit of
-- new footage, not a change of a version, so the worker edits it from its files). Changes still have both.
alter table public.airveek_videos drop constraint airveek_videos_parent_root;
alter table public.airveek_videos add constraint airveek_videos_parent_root check (parent is null or root is not null);

drop function public.airveek_create_video(uuid, text, text, jsonb, bigint, text);

-- Adds p_chat (last, default null): the chat (a root video of the user) this upload is sent in. The new video gets that
-- root and starts with the creator's answers to the first questions (goal, look, length) from the newest video of the chat
-- that has them, so they are not asked again. Style and quality come from the page, which shows the chat's own.
create function public.airveek_create_video(p_user uuid, p_prompt text, p_style text, p_files jsonb, p_total_cap bigint,
  p_quality text default 'normal', p_chat uuid default null)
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
  chat_row public.airveek_videos;
  first_answers jsonb := '{}'::jsonb;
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

  if p_chat is not null then
    select * into chat_row from public.airveek_videos as v where v.id = p_chat and v.user_id = p_user and v.root is null for update;
    if not found or chat_row.status in ('uploading', 'deleting') then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    select coalesce((
      select jsonb_object_agg(e.key, e.value) from jsonb_each(v.answers) as e where e.key in ('goal', 'look', 'length')
    ), '{}'::jsonb) into first_answers
    from public.airveek_videos as v
    where (v.id = p_chat or v.root = p_chat) and v.parent is null and v.status <> 'deleting' and v.answers ?| array['goal', 'look', 'length']
    order by v.created_at desc, v.id desc
    limit 1;
    first_answers := coalesce(first_answers, '{}'::jsonb);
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

  insert into public.airveek_videos (id, user_id, title, prompt, style, quality, root, answers)
  values (new_video_id, p_user, video_title, prompt_text, p_style, p_quality, p_chat, first_answers);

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

-- Deleting a chat's first video deletes every video of the chat: versions (by parent) and uploads sent in it (by root).
create or replace function public.airveek_begin_delete_video(p_user uuid, p_video uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  ids uuid[];
begin
  select * into video from public.airveek_videos as v where v.id = p_video and v.user_id = p_user for update;
  if not found then
    return '[]'::jsonb;
  end if;

  with recursive tree as (
    select v.id from public.airveek_videos as v where v.id = video.id
    union
    select c.id from public.airveek_videos as c join tree on c.parent = tree.id or c.root = tree.id
  )
  select coalesce(array_agg(tree.id), '{}'::uuid[]) into ids from tree;

  perform 1 from public.airveek_videos as v where v.id = any(ids) order by v.id for update;
  if exists (select 1 from public.airveek_videos as v where v.id = any(ids) and v.status = 'processing') then
    raise exception 'video_busy' using errcode = 'P0001';
  end if;

  update public.airveek_videos set status = 'deleting', updated_at = now() where id = any(ids);
  return coalesce((
    select jsonb_agg(item.value order by item.group_order, item.sort_video, item.sort_position)
    from (
      select jsonb_build_object('path', f.path, 'upload_id', f.upload_id) as value, 0 as group_order,
        f.video_id::text as sort_video, f.position as sort_position
      from public.airveek_video_files as f where f.video_id = any(ids)
      union all
      select jsonb_build_object('path', v.result_path, 'upload_id', null), 1, v.id::text, 0
      from public.airveek_videos as v where v.id = any(ids) and v.result_path is not null
    ) as item
  ), '[]'::jsonb);
end $$;

-- Adds 'root' and 'assets_from' to the claim. assets_from: for a new upload sent in a chat, the newest finished version of
-- that chat that can still be changed, so the worker can bring its logo into the new edit. Null otherwise.
create or replace function public.airveek_claim_video()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  new_claim uuid := gen_random_uuid();
  assets uuid;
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
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
