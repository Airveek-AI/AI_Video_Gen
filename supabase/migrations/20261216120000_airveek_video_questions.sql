begin;

-- Answers and questions for a video, a draft picture while it is edited, and the names the creator spelled out.
alter table public.airveek_videos
  add column answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  add column questions jsonb null check (questions is null or jsonb_typeof(questions) = 'array'),
  add column preview text null check (preview is null or char_length(preview) <= 300000),
  add column preview_at timestamptz null;

create table public.airveek_names (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 30 and name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);
create unique index airveek_names_unique on public.airveek_names (user_id, lower(name));
create index airveek_names_newest on public.airveek_names (user_id, created_at desc);

alter table public.airveek_names enable row level security;
revoke all on public.airveek_names from public, anon, authenticated;
grant select (user_id, name, created_at) on public.airveek_names to authenticated;
grant select, insert, update, delete on public.airveek_names to service_role;
create policy airveek_names_select_own on public.airveek_names
  for select to authenticated using (user_id = (select auth.uid()));

grant select (answers, questions, preview, preview_at) on public.airveek_videos to authenticated;

-- A video that ends, fails or is deleted drops its draft picture. A video queued again after a lost lease also
-- drops its questions and the answers to them, so the next worker asks again.
create function public.airveek_videos_reset_preview()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'failed', 'deleting') then
    new.preview := null;
    new.preview_at := null;
  end if;
  if old.status = 'processing' and new.status = 'queued' then
    new.preview := null;
    new.preview_at := null;
    new.questions := null;
    new.answers := new.answers - 'q1' - 'q2' - 'q3';
  end if;
  return new;
end $$;

create trigger airveek_videos_reset_preview before update of status on public.airveek_videos
  for each row when (old.status is distinct from new.status)
  execute function public.airveek_videos_reset_preview();

-- The creator's answers. Only while the video is still open. A name answer is also kept in airveek_names (max 30 per user).
create function public.airveek_answer_video(p_user uuid, p_video uuid, p_answers jsonb)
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
  if key_count not between 1 and 6 then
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
    if answer_key not in ('goal', 'look', 'length', 'q1', 'q2', 'q3') or jsonb_typeof(answer_value) is distinct from 'string' then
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

-- The worker writes the questions once (1 to 3, ids q1..q3 in order). A second write is refused.
create function public.airveek_ask_video(p_video uuid, p_claim uuid, p_questions jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  n integer;
  item_kind text;
begin
  if p_questions is null or jsonb_typeof(p_questions) is distinct from 'array' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if jsonb_array_length(p_questions) not between 1 and 3 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;

  for item, n in select f.value, f.ord from jsonb_array_elements(p_questions) with ordinality as f(value, ord) loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if not (item ? 'id' and item ? 'kind' and item ? 'text' and item ? 'options') then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_object_keys(item) as k where k not in ('id', 'kind', 'text', 'options', 'heard')) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if jsonb_typeof(item->'id') is distinct from 'string' or item->>'id' is distinct from ('q' || n::text) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if jsonb_typeof(item->'kind') is distinct from 'string' or item->>'kind' not in ('name', 'choice') then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    item_kind := item->>'kind';
    if jsonb_typeof(item->'text') is distinct from 'string' or char_length(item->>'text') not between 5 and 140 then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if jsonb_typeof(item->'options') is distinct from 'array' or jsonb_array_length(item->'options') not between 2 and 4 then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(item->'options') as o(value)
               where jsonb_typeof(o.value) is distinct from 'string' or char_length(o.value #>> '{}') not between 1 and 40) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if (select count(distinct o.value #>> '{}') from jsonb_array_elements(item->'options') as o(value))
       <> jsonb_array_length(item->'options') then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    if item_kind = 'name' then
      if jsonb_typeof(item->'heard') is distinct from 'string' or char_length(item->>'heard') not between 1 and 60 then
        raise exception 'invalid_request' using errcode = '22023';
      end if;
    elsif item ? 'heard' then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  end loop;

  update public.airveek_videos set questions = p_questions, updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing' and questions is null;
  return found;
end $$;

-- The draft picture while the video is edited. Only a JPEG data URL of at most 300000 characters.
create function public.airveek_preview_video(p_video uuid, p_claim uuid, p_preview text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_preview is null or char_length(p_preview) > 300000 or p_preview !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_videos set preview = p_preview, preview_at = now(), updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing';
  return found;
end $$;

-- What the worker needs for names and answers. Null when the claim is not valid.
create function public.airveek_video_context(p_video uuid, p_claim uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
begin
  select * into video from public.airveek_videos as v where v.id = p_video and v.claim = p_claim and v.status = 'processing';
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'answers', video.answers,
    'names', coalesce((
      select jsonb_agg(n.name order by n.created_at desc, n.name desc) from public.airveek_names as n where n.user_id = video.user_id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.airveek_videos_reset_preview() from public, anon, authenticated;
revoke all on function public.airveek_answer_video(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_ask_video(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_preview_video(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_video_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.airveek_answer_video(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_ask_video(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_preview_video(uuid, uuid, text) to service_role;
grant execute on function public.airveek_video_context(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
