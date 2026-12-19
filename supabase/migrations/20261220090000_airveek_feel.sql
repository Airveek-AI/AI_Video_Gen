begin;

-- Feel-first brief. A vague request ("make it more premium") becomes a brief before the plan; when its readings really
-- differ the engine asks one feel question (2-3 meanings as buttons, "You decide", "Something else"). The answer is the
-- 'feel' key of answers. The chosen meaning is remembered per chat as its lean, so a later "more premium" leans the same way.

-- Internal: a feel question the editor can show. {text 5-140, options 2-3 x {label 1-40, hint 0-90}, lean? 1-40}.
-- lean: the chat's remembered choice was used; the editor shows it with a Change link instead of asking.
create function public.airveek_feel_question_ok(p_question jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p_question is null or jsonb_typeof(p_question) is distinct from 'object' or octet_length(p_question::text) > 2048 then
    return false;
  end if;
  if exists (select 1 from jsonb_object_keys(p_question) as k where k not in ('text', 'options', 'lean')) then
    return false;
  end if;
  if jsonb_typeof(p_question->'text') is distinct from 'string' or char_length(p_question->>'text') not between 5 and 140
     or p_question->>'text' ~ '[[:cntrl:]]' then
    return false;
  end if;
  if p_question ? 'lean' and (jsonb_typeof(p_question->'lean') is distinct from 'string'
     or char_length(p_question->>'lean') not between 1 and 40 or p_question->>'lean' ~ '[[:cntrl:]]') then
    return false;
  end if;
  if jsonb_typeof(p_question->'options') is distinct from 'array' or jsonb_array_length(p_question->'options') not between 2 and 3 then
    return false;
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_question->'options') as o(value)
    where jsonb_typeof(o.value) is distinct from 'object'
      or exists (select 1 from jsonb_object_keys(o.value) as k where k not in ('label', 'hint'))
      or jsonb_typeof(o.value->'label') is distinct from 'string' or char_length(o.value->>'label') not between 1 and 40
      or o.value->>'label' ~ '[[:cntrl:]]'
      or (o.value ? 'hint' and (jsonb_typeof(o.value->'hint') is distinct from 'string' or char_length(o.value->>'hint') > 90
          or o.value->>'hint' ~ '[[:cntrl:]]'))
  ) then
    return false;
  end if;
  if (select count(distinct lower(o.value->>'label')) from jsonb_array_elements(p_question->'options') as o(value))
     <> jsonb_array_length(p_question->'options') then
    return false;
  end if;
  return true;
end $$;

-- The video's feel question, written once by the worker (airveek_ask_feel checks its shape). Readable by the creator
-- (own rows), like questions.
alter table public.airveek_videos
  add column feel_question jsonb null
    check (feel_question is null or (jsonb_typeof(feel_question) = 'object' and octet_length(feel_question::text) <= 2048));
grant select (feel_question) on public.airveek_videos to authenticated;

-- The chat's remembered feel: { lean: {label, feel, moves}, request, at }, at most 2 KB. Written by the worker after a
-- choice; reset (null) by the creator from the settings sidebar. Never read by the website directly.
alter table public.airveek_chat_settings
  add column feel jsonb null check (feel is null or (jsonb_typeof(feel) = 'object' and octet_length(feel::text) <= 2048));

-- Worker: the feel question, once per video. False when the claim is not valid or a question was already written.
create function public.airveek_ask_feel(p_video uuid, p_claim uuid, p_question jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.airveek_feel_question_ok(p_question), false) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_videos set feel_question = p_question, updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing' and feel_question is null;
  return found;
end $$;

-- Worker: the chat's lean after the creator chose a meaning (or tapped "You decide"). The chat is the video's root (or the
-- video itself). A chat without a settings row gets one with its settings as they are now, so nothing else changes.
create function public.airveek_set_chat_feel(p_video uuid, p_claim uuid, p_feel jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  chat_id uuid;
begin
  if p_feel is null or jsonb_typeof(p_feel) is distinct from 'object' or octet_length(p_feel::text) > 2048
     or jsonb_typeof(p_feel->'lean') is distinct from 'object'
     or jsonb_typeof(p_feel->'lean'->'label') is distinct from 'string'
     or char_length(p_feel->'lean'->>'label') not between 1 and 40 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into video from public.airveek_videos as v where v.id = p_video and v.claim = p_claim and v.status = 'processing';
  if not found then
    return false;
  end if;
  chat_id := coalesce(video.root, video.id);
  perform pg_advisory_xact_lock(198339, hashtext(video.user_id::text));
  insert into public.airveek_chat_settings as c (chat, user_id, settings, feel)
  values (chat_id, video.user_id, public.airveek_settings_for(video.user_id, chat_id), p_feel)
  on conflict (chat) do update set feel = excluded.feel, updated_at = now();
  return true;
end $$;

-- The settings of a chat as before, plus feel_label: the label of the chat's remembered feel, or null.
create or replace function public.airveek_get_settings(p_user uuid, p_chat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  chat_id uuid;
  label text;
begin
  if p_user is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_chat is not null then
    select coalesce(v.root, v.id) into chat_id from public.airveek_videos as v
    where v.id = p_chat and v.user_id = p_user and v.status <> 'deleting';
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    select c.feel->'lean'->>'label' into label from public.airveek_chat_settings as c where c.chat = chat_id and c.user_id = p_user;
  end if;
  return public.airveek_settings_for(p_user, chat_id) || jsonb_build_object('feel_label', label);
end $$;

-- The creator forgets the chat's feel (settings sidebar, Reset). Returns the settings as airveek_get_settings does.
create function public.airveek_clear_chat_feel(p_user uuid, p_chat uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  chat_id uuid;
begin
  if p_user is null or p_chat is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select coalesce(v.root, v.id) into chat_id from public.airveek_videos as v
  where v.id = p_chat and v.user_id = p_user and v.status <> 'deleting';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.airveek_chat_settings as c set feel = null, updated_at = now() where c.chat = chat_id and c.user_id = p_user;
  return public.airveek_get_settings(p_user, chat_id);
end $$;

-- The creator's answers, now also 'feel' (at most 200 characters) once the video has a feel question.
create or replace function public.airveek_answer_video(p_user uuid, p_video uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  key_count integer;
  answer_key text;
  answer_value jsonb;
  answer text;
  question_kind text;
  cleaned jsonb := '{}'::jsonb;
  merged jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) is distinct from 'object' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select count(*) into key_count from jsonb_object_keys(p_answers);
  if key_count not between 1 and 7 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  select * into video from public.airveek_videos as v where v.id = p_video and v.user_id = p_user for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if video.status not in ('uploading', 'queued', 'processing') then
    raise exception 'video_busy' using errcode = 'P0001';
  end if;

  for answer_key, answer_value in select e.key, e.value from jsonb_each(p_answers) as e loop
    if answer_key not in ('goal', 'look', 'length', 'q1', 'q2', 'q3', 'feel') or jsonb_typeof(answer_value) is distinct from 'string' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    -- The feel answer (a meaning's label, "" for You decide, or the creator's own words) only once the question is there.
    if answer_key = 'feel' and video.feel_question is null then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    answer := btrim(answer_value #>> '{}');
    if char_length(answer) > 200 or answer ~ '[[:cntrl:]]' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if answer_key in ('q1', 'q2', 'q3') then
      select e->>'kind' into question_kind from jsonb_array_elements(coalesce(video.questions, '[]'::jsonb)) as e where e->>'id' = answer_key;
      if not found then
        raise exception 'invalid_request' using errcode = '22023';
      end if;
      -- A corrected answer takes its earlier spelling back, or the wrong one would be used in later videos.
      if question_kind = 'name' and lower(video.answers->>answer_key) is distinct from lower(answer) then
        delete from public.airveek_names as n
        where n.user_id = p_user and lower(n.name) = lower(video.answers->>answer_key) and n.created_at >= video.created_at;
      end if;
      if question_kind = 'name' and char_length(answer) between 2 and 30 then
        insert into public.airveek_names (user_id, name, created_at) values (p_user, answer, clock_timestamp())
        on conflict do nothing;
      end if;
    end if;
    cleaned := cleaned || jsonb_build_object(answer_key, answer);
  end loop;

  update public.airveek_videos set answers = answers || cleaned, updated_at = now()
  where id = video.id
  returning answers into merged;

  -- Only the 30 newest names of a user are kept.
  delete from public.airveek_names as n
  where n.user_id = p_user and not exists (
    select 1 from (
      select k.name from public.airveek_names as k
      where k.user_id = p_user
      order by k.created_at desc, k.name desc
      limit 30
    ) as keep
    where keep.name = n.name
  );

  return merged;
end $$;

-- A video queued again after a lost lease also drops its feel question and the feel answer, so the next worker asks again.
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
    new.feel_question := null;
    new.answers := new.answers - 'q1' - 'q2' - 'q3' - 'feel';
    new.timeline := null;
    new.strip := null;
  end if;
  return new;
end $$;

-- The chat editor's version, plus 'chat_feel': the chat's remembered feel (null when there is none).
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
    'chat_feel', (select c.feel from public.airveek_chat_settings as c where c.chat = coalesce(video.root, video.id)),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.airveek_feel_question_ok(jsonb) from public, anon, authenticated;
revoke all on function public.airveek_ask_feel(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_set_chat_feel(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_get_settings(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_clear_chat_feel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_answer_video(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_videos_reset_preview() from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
grant execute on function public.airveek_ask_feel(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_set_chat_feel(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_get_settings(uuid, uuid) to service_role;
grant execute on function public.airveek_clear_chat_feel(uuid, uuid) to service_role;
grant execute on function public.airveek_answer_video(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_claim_video() to service_role;

notify pgrst, 'reload schema';
commit;
