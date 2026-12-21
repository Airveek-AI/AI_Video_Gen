-- An upload that stopped (the page was reloaded, the connection dropped) stays 'uploading' forever. Rows with no progress
-- for 15 minutes no longer count toward the 3-active-videos cap; the app shows them as failed. Nothing is deleted here.
-- Only the cap check of airveek_create_video changes: every other limit (daily 10, storage) is as before.
create or replace function public.airveek_create_video(p_user uuid, p_prompt text, p_style text, p_files jsonb, p_total_cap bigint,
  p_quality text default 'normal', p_chat uuid default null, p_template_version integer default null)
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
  tpl public.airveek_templates;
  pinned integer;
  snapshot jsonb;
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
     or (p_template_version is not null and (p_style is null or p_style !~ '^t-'))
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

  if p_style ~ '^t-' then
    -- A team template must be published. A creator's own style is usable by that creator only (the owner check): any
    -- other user's private slug is the same answer as a missing one.
    select * into tpl from public.airveek_templates as t where t.slug = p_style
      and ((t.owner is null and t.status = 'published') or (t.owner = p_user and t.status <> 'archived'));
    if not found then
      raise exception 'style_unavailable' using errcode = 'P0001';
    end if;
    if tpl.owner is not null and tpl.live_version is null then
      -- The creator's style is still being made: the video is kept unpinned and waits; the claim pins it once it is ready.
      if p_template_version is not null or not exists (
        select 1 from public.airveek_template_runs as r where r.template_id = tpl.id and r.status in ('queued', 'processing')) then
        raise exception 'style_unavailable' using errcode = 'P0001';
      end if;
      pinned := null;
    else
      pinned := coalesce(p_template_version, tpl.live_version);
      if not exists (select 1 from public.airveek_template_versions as tv
                     where tv.template_id = tpl.id and tv.n = pinned and tv.published_at is not null) then
        raise exception 'style_unavailable' using errcode = 'P0001';
      end if;
    end if;
  end if;

  select count(*) into active_count from public.airveek_videos as v
  where v.user_id = p_user and (v.status in ('queued', 'processing')
    or (v.status = 'uploading' and v.updated_at >= now() - interval '60 minutes'));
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

  snapshot := public.airveek_settings_for(p_user, p_chat);
  insert into public.airveek_videos (id, user_id, title, prompt, style, quality, root, answers, template_id, template_version, settings)
  values (new_video_id, p_user, video_title, prompt_text, p_style, p_quality, p_chat, first_answers,
    case when pinned is not null then tpl.id end, pinned, snapshot);
  if p_chat is null then
    insert into public.airveek_chat_settings (chat, user_id, settings) values (new_video_id, p_user, snapshot);
  end if;
  if pinned is not null then
    update public.airveek_templates set uses = uses + 1 where id = tpl.id;
  end if;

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
