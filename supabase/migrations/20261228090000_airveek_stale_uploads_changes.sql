-- The stale-upload rule of 20261227090000 (an upload with no progress for 60 minutes no longer counts toward the 3-active-videos cap),
-- now also in airveek_change_video. It is the only other function that counts active videos; the rest of its body is unchanged.
create or replace function public.airveek_change_video(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint, p_spec jsonb default null)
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
    or (v.status = 'uploading' and v.updated_at >= now() - interval '60 minutes'));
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
