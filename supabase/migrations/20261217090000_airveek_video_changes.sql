begin;

-- Quick changes. A change is a video row made from a finished video (parent) by one change text. A chat is its first
-- version (root) and every version made from it. Changes have no files of their own.
alter table public.airveek_videos
  add column parent uuid null references public.airveek_videos(id) on delete cascade,
  add column root uuid null references public.airveek_videos(id) on delete cascade,
  add column changeable boolean not null default false,
  add constraint airveek_videos_parent_root check ((parent is null) = (root is null));
create index airveek_videos_by_root on public.airveek_videos (root);
create index airveek_videos_by_parent on public.airveek_videos (parent);

grant select (parent, root, changeable) on public.airveek_videos to authenticated;

-- Starts a change from a finished video of the user that the worker kept (changeable). Same limits as airveek_create_video.
create function public.airveek_change_video(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint)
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

  insert into public.airveek_videos (id, user_id, title, prompt, style, status, submitted_at, parent, root)
  values (new_video_id, p_user, parent_row.title, change_text, parent_row.style, 'queued', now(), parent_row.id, chat_id);

  return new_video_id;
end $$;

-- Worker claim. Changes come before other queued videos; the result also says which video a change starts from.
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
    'parent', video.parent,
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

-- Deletes the video and every version made from it, at any depth. Marks all of them deleting and returns their objects:
-- the originals first, then each result. Refused while any of them is being made. Safe to repeat.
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
    union all
    select c.id from public.airveek_videos as c join tree on c.parent = tree.id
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

-- Sweep: uploads older than 25 hours start deleting, and deleting rows that stalled for an hour are retried. Up to 20 per call.
-- The list comes back newest first, so a version is always before the video it was made from.
create or replace function public.airveek_expired_videos()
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
    ) order by v.created_at desc, v.id)
    from public.airveek_videos as v where v.id = any(due)
  ), '[]'::jsonb);
end $$;

-- Worker: a finished video gets a kept project. Only the worker sets the flag, while its claim is valid.
create function public.airveek_mark_changeable(p_video uuid, p_claim uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_videos set changeable = true
  where id = p_video and claim = p_claim and status = 'processing';
  return found;
end $$;

-- Worker: the given videos that still exist and are done, so the worker keeps only their project folders.
create function public.airveek_kept_projects(p_videos uuid[])
returns uuid[] language plpgsql security definer set search_path = '' as $$
begin
  return coalesce((
    select array_agg(v.id order by v.id) from public.airveek_videos as v
    where v.id = any(p_videos) and v.status = 'done'
  ), '{}'::uuid[]);
end $$;

-- Worker: the given videos can no longer be changed (their project folder was removed).
create function public.airveek_drop_projects(p_videos uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_videos set changeable = false where id = any(p_videos);
end $$;

-- Worker: a name the creator corrected in a change. The wrong spelling (may be null) goes from the saved names, the right
-- one is saved in its place (the same letters in another case are replaced). Only the 30 newest names of a user are kept.
create function public.airveek_correct_name(p_video uuid, p_claim uuid, p_wrong text, p_right text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  right_name text := btrim(coalesce(p_right, ''));
  wrong_name text := btrim(p_wrong);
begin
  if char_length(right_name) not between 2 and 30 or right_name ~ '[[:cntrl:]]' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  select * into video from public.airveek_videos as v where v.id = p_video and v.claim = p_claim and v.status = 'processing';
  if not found then
    return false;
  end if;

  delete from public.airveek_names as n where n.user_id = video.user_id and lower(n.name) = lower(wrong_name);
  delete from public.airveek_names as n where n.user_id = video.user_id and lower(n.name) = lower(right_name);
  insert into public.airveek_names (user_id, name, created_at) values (video.user_id, right_name, clock_timestamp());

  delete from public.airveek_names as n
  where n.user_id = video.user_id and not exists (
    select 1 from (
      select k.name from public.airveek_names as k
      where k.user_id = video.user_id
      order by k.created_at desc, k.name desc
      limit 30
    ) as keep
    where keep.name = n.name
  );

  return true;
end $$;

revoke all on function public.airveek_change_video(uuid, uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
revoke all on function public.airveek_begin_delete_video(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_expired_videos() from public, anon, authenticated;
revoke all on function public.airveek_mark_changeable(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_kept_projects(uuid[]) from public, anon, authenticated;
revoke all on function public.airveek_drop_projects(uuid[]) from public, anon, authenticated;
revoke all on function public.airveek_correct_name(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.airveek_change_video(uuid, uuid, text, bigint) to service_role;
grant execute on function public.airveek_claim_video() to service_role;
grant execute on function public.airveek_begin_delete_video(uuid, uuid) to service_role;
grant execute on function public.airveek_expired_videos() to service_role;
grant execute on function public.airveek_mark_changeable(uuid, uuid) to service_role;
grant execute on function public.airveek_kept_projects(uuid[]) to service_role;
grant execute on function public.airveek_drop_projects(uuid[]) to service_role;
grant execute on function public.airveek_correct_name(uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
