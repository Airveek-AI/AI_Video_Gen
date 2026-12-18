begin;

-- Template library and edit settings.
-- Nothing here is readable through the API except airveek_templates_list(), the public gallery. The `templates` Edge
-- Function (team), `video-upload` (settings and logo) and the worker call the functions below with the service role,
-- after they check the caller. Storage paths are R2 keys, never URLs.

-- The Airveek team: the people who build the template library, and the Explore admins who hide shares (owner or admin).
-- The owner adds and removes people in the SQL editor for now:
--   insert into public.airveek_team (user_id, role) select id, 'member' from auth.users where email = 'name@example.com';
--   delete from public.airveek_team where user_id = (select id from auth.users where email = 'name@example.com');
create table public.airveek_team (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  added_at timestamptz not null default now()
);

-- The gallery's category chips, in position order. The owner edits them in the SQL editor.
create table public.airveek_template_categories (
  id text primary key check (id ~ '^[a-z0-9-]{1,30}$'),
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  position smallint not null default 0
);
insert into public.airveek_template_categories (id, name, position) values
  ('talking-head', 'Talking head', 10), ('explainer', 'Explainer', 20), ('tutorial', 'Tutorial', 30),
  ('podcast', 'Podcast', 40), ('promo', 'Promo', 50), ('vlog', 'Vlog', 60), ('other', 'Other', 100);

-- A template is a named look; its slug is what airveek_videos.style holds. Every team run makes an immutable version, and
-- users get the live one. draft: team only; published: in the gallery; archived: put away. Any team member may publish,
-- unpublish or archive. owner null is a team template; a user id is that user's private theme (later, unused for now).
-- The reference video is private at templates/<id>/reference.<ext> and is removed 30 days after the first publish.
create table public.airveek_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^t-[a-z0-9-]{1,38}$'),
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  category text not null default 'other' references public.airveek_template_categories(id) on update cascade,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  owner uuid references auth.users(id) on delete cascade,
  live_version integer,
  uses integer not null default 0 check (uses >= 0),
  reference_path text unique,
  reference_mime text,
  reference_size bigint check (reference_size between 1 and 314572800),
  reference_upload_id text,
  reference_removed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  status_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint airveek_templates_live check (status <> 'published' or live_version is not null),
  constraint airveek_templates_reference check (reference_path is null
    or reference_path ~ ('^templates/' || id::text || '/reference\.(mp4|mov|webm|m4v)$'))
);
create index airveek_templates_by_status on public.airveek_templates (status, published_at desc);

-- One version of a template. Private files: templates/<id>/v<n>/preview.mp4, loop.mp4 and poster.jpg. Publishing a
-- version copies the loop and poster to public/templates/<slug>/v<n>/. Only the publish fields change after insert.
create table public.airveek_template_versions (
  template_id uuid not null references public.airveek_templates(id) on delete cascade,
  n integer not null check (n between 1 and 9999),
  kind text not null check (kind in ('extract', 'tweak', 'seed')),
  style jsonb not null check (jsonb_typeof(style) = 'object' and octet_length(style::text) <= 16384),
  style_md text not null default '' check (octet_length(style_md) <= 8192),
  request text not null default '' check (char_length(request) <= 1000),
  usd numeric(10,4) check (usd >= 0),
  preview_path text,
  loop_path text,
  poster_path text,
  public_loop_path text,
  public_poster_path text,
  run_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  primary key (template_id, n),
  constraint airveek_template_versions_files check (
    (preview_path is null or preview_path = 'templates/' || template_id::text || '/v' || n::text || '/preview.mp4')
    and (loop_path is null or loop_path = 'templates/' || template_id::text || '/v' || n::text || '/loop.mp4')
    and (poster_path is null or poster_path = 'templates/' || template_id::text || '/v' || n::text || '/poster.jpg')
    and (public_loop_path is null or public_loop_path ~ ('^public/templates/t-[a-z0-9-]{1,38}/v' || n::text || '/loop\.mp4$'))
    and (public_poster_path is null or public_poster_path ~ ('^public/templates/t-[a-z0-9-]{1,38}/v' || n::text || '/poster\.jpg$')))
);
alter table public.airveek_templates add constraint airveek_templates_live_version
  foreign key (id, live_version) references public.airveek_template_versions(template_id, n);

-- A team job on a template: extract (reference to style and preview) or tweak (a request on a version). It uses the same
-- claim and heartbeat as videos. One run per template at a time; the claim sets the version number it will make.
create table public.airveek_template_runs (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.airveek_templates(id) on delete cascade,
  kind text not null check (kind in ('extract', 'tweak')),
  base_version integer,
  request text not null default '' check (char_length(request) <= 1000),
  status text not null default 'queued' check (status in ('queued', 'processing', 'done', 'failed')),
  step text check (char_length(step) <= 200),
  error text check (char_length(error) <= 500),
  version integer,
  usd numeric(10,4) check (usd >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  claim uuid,
  attempts smallint not null default 0 check (attempts >= 0),
  heartbeat_at timestamptz,
  finished_at timestamptz,
  constraint airveek_template_runs_base foreign key (template_id, base_version)
    references public.airveek_template_versions(template_id, n)
);
create index airveek_template_runs_queued on public.airveek_template_runs (created_at) where status = 'queued';
create index airveek_template_runs_by_template on public.airveek_template_runs (template_id, created_at desc);

-- Edit settings of a chat (its first video): captions, graphics, sfx, music, pictures, logo and library, all booleans.
create table public.airveek_chat_settings (
  chat uuid primary key references public.airveek_videos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 1024),
  updated_at timestamptz not null default now()
);
create index airveek_chat_settings_by_user on public.airveek_chat_settings (user_id);

-- last_settings: the switches the creator set last, so a new chat starts from them. logo_path: users/<user>/logo.<ext>.
-- Signed-in users read their own row already; they cannot write these columns.
alter table public.airveek_profiles
  add column last_settings jsonb
    check (last_settings is null or (jsonb_typeof(last_settings) = 'object' and octet_length(last_settings::text) <= 1024)),
  add column logo_path text check (logo_path is null or logo_path ~ ('^users/' || user_id::text || '/logo\.(png|jpg|webp)$'));

-- A video pins the template version it is made with, and keeps a snapshot of its chat's settings, taken at create and
-- change and refreshed while it has not started. Videos made before this migration have neither (null).
alter table public.airveek_videos
  add column template_id uuid,
  add column template_version integer,
  add column settings jsonb check (settings is null or (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 1024)),
  add constraint airveek_videos_template check ((template_id is null) = (template_version is null)),
  add constraint airveek_videos_template_version foreign key (template_id, template_version)
    references public.airveek_template_versions(template_id, n) on delete set null;
create index airveek_videos_by_template on public.airveek_videos (template_id, template_version) where template_id is not null;
grant select (template_version, settings) on public.airveek_videos to authenticated;

alter table public.airveek_team enable row level security;
alter table public.airveek_template_categories enable row level security;
alter table public.airveek_templates enable row level security;
alter table public.airveek_template_versions enable row level security;
alter table public.airveek_template_runs enable row level security;
alter table public.airveek_chat_settings enable row level security;
revoke all on public.airveek_team, public.airveek_template_categories, public.airveek_templates, public.airveek_template_versions,
  public.airveek_template_runs, public.airveek_chat_settings from public, anon, authenticated;

-- Versions never change once made; only the publish fields (and a deleted account's created_by) may.
create function public.airveek_template_versions_frozen()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.template_id, new.n, new.kind, new.style, new.style_md, new.request, new.usd, new.preview_path, new.loop_path,
      new.poster_path, new.run_id, new.created_at)
     is distinct from (old.template_id, old.n, old.kind, old.style, old.style_md, old.request, old.usd, old.preview_path,
      old.loop_path, old.poster_path, old.run_id, old.created_at) then
    raise exception 'version_frozen' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger airveek_template_versions_frozen before update on public.airveek_template_versions
  for each row execute function public.airveek_template_versions_frozen();

-- The caller's team role (owner, admin or member), or null when not on the team.
create function public.airveek_team_role(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select t.role from public.airveek_team as t where t.user_id = p_user;
$$;

-- Internal: refuses anyone not on the team.
create function public.airveek_team_required(p_user uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null or not exists (select 1 from public.airveek_team as t where t.user_id = p_user) then
    raise exception 'not_team' using errcode = '42501';
  end if;
end $$;

-- Internal: the complete settings of a chat. Everything is on unless switched off; the logo is on when a logo is saved.
-- A chat with no row of its own (made before this migration, or the next new chat when p_chat is null) starts from the
-- creator's last settings.
create function public.airveek_settings_for(p_user uuid, p_chat uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('captions', true, 'graphics', true, 'sfx', true, 'music', true, 'pictures', true, 'library', true,
      'logo', exists (select 1 from public.airveek_profiles as p where p.user_id = p_user and p.logo_path is not null))
    || coalesce(
      (select c.settings from public.airveek_chat_settings as c where c.chat = p_chat and c.user_id = p_user),
      (select p.last_settings from public.airveek_profiles as p where p.user_id = p_user),
      '{}'::jsonb);
$$;

-- The settings of a chat (p_chat: any video of the chat) or, with p_chat null, of the creator's next new chat.
create function public.airveek_get_settings(p_user uuid, p_chat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  chat_id uuid;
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
  end if;
  return public.airveek_settings_for(p_user, chat_id);
end $$;

-- Sets some switches (known keys, booleans, at most 1 KB) of a chat (p_chat: any video of the chat), or with p_chat null
-- only of the next new chat. Also merges them into the creator's last settings. Edits of the chat that have not started
-- (uploading or queued) take the new settings too. Returns the complete settings.
create function public.airveek_set_chat_settings(p_user uuid, p_chat uuid, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  chat_id uuid;
  merged jsonb;
begin
  if p_user is null or p_settings is null or jsonb_typeof(p_settings) is distinct from 'object' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if octet_length(p_settings::text) > 1024 or p_settings = '{}'::jsonb or exists (
       select 1 from jsonb_each(p_settings) as e
       where e.key not in ('captions', 'graphics', 'sfx', 'music', 'pictures', 'logo', 'library') or jsonb_typeof(e.value) <> 'boolean') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  -- The same per-user lock as airveek_create_video and airveek_change_video, so a snapshot never misses a change.
  perform pg_advisory_xact_lock(198339, hashtext(p_user::text));

  if p_chat is not null then
    select coalesce(v.root, v.id) into chat_id from public.airveek_videos as v
    where v.id = p_chat and v.user_id = p_user and v.status <> 'deleting';
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    merged := public.airveek_settings_for(p_user, chat_id) || p_settings;
  end if;

  insert into public.airveek_profiles as p (user_id, last_settings) values (p_user, p_settings)
  on conflict (user_id) do update set last_settings = coalesce(p.last_settings, '{}'::jsonb) || excluded.last_settings;
  if chat_id is null then
    return public.airveek_settings_for(p_user, null);
  end if;

  insert into public.airveek_chat_settings as c (chat, user_id, settings) values (chat_id, p_user, merged)
  on conflict (chat) do update set settings = excluded.settings, updated_at = now();
  update public.airveek_videos as v set settings = merged
  where (v.id = chat_id or v.root = chat_id) and v.status in ('uploading', 'queued') and v.settings is distinct from merged;
  return merged;
end $$;

-- The creator's logo (users/<user>/logo.png, .jpg or .webp), or null to remove it. Returns the key it replaces (or null),
-- so the caller deletes that object when it differs from the new one.
create function public.airveek_set_logo(p_user uuid, p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  old_path text;
begin
  if p_user is null or (p_path is not null and p_path !~ ('^users/' || p_user::text || '/logo\.(png|jpg|webp)$')) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select p.logo_path into old_path from public.airveek_profiles as p where p.user_id = p_user for update;
  insert into public.airveek_profiles as p (user_id, logo_path) values (p_user, p_path)
  on conflict (user_id) do update set logo_path = excluded.logo_path;
  return old_path;
end $$;

drop function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid);

-- Adds p_template_version (last, default null). A style starting with t- must be a published team template: the video pins
-- its live version, or p_template_version when given (a version that was published, for a chat's own or an Explore share's
-- version); otherwise style_unavailable. The template counts one use. The video also takes its chat's settings (a new
-- chat: the creator's last settings), and a new chat gets its own settings row.
create function public.airveek_create_video(p_user uuid, p_prompt text, p_style text, p_files jsonb, p_total_cap bigint,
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
    select * into tpl from public.airveek_templates as t where t.slug = p_style and t.owner is null and t.status = 'published';
    if not found then
      raise exception 'style_unavailable' using errcode = 'P0001';
    end if;
    pinned := coalesce(p_template_version, tpl.live_version);
    if not exists (select 1 from public.airveek_template_versions as tv
                   where tv.template_id = tpl.id and tv.n = pinned and tv.published_at is not null) then
      raise exception 'style_unavailable' using errcode = 'P0001';
    end if;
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

-- A change also copies its parent's template version and takes the chat's settings as they are now.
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

  insert into public.airveek_videos (id, user_id, title, prompt, style, status, submitted_at, parent, root, quality,
    template_id, template_version, settings)
  values (new_video_id, p_user, parent_row.title, change_text, parent_row.style, 'queued', now(), parent_row.id, chat_id, parent_row.quality,
    parent_row.template_id, parent_row.template_version, public.airveek_settings_for(p_user, chat_id));

  return new_video_id;
end $$;

-- Adds 'settings' (the video's snapshot; null for videos made before settings existed), 'logo' (the creator's logo key
-- when the snapshot has the logo on) and 'template' (the pinned version's slug, version, style and style_md, or null).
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
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('position', f.position, 'path', f.path, 'file_name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.position)
      from public.airveek_video_files as f where f.video_id = video.id and f.removed_at is null
    ), '[]'::jsonb)
  );
end $$;

-- The public gallery: published team templates and their categories, safe fields only. loop and poster are public R2 keys.
create function public.airveek_templates_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  with live as (
    select t.slug, t.name, t.category, t.live_version, t.uses, t.published_at, v.public_loop_path, v.public_poster_path
    from public.airveek_templates as t
    join public.airveek_template_versions as v on v.template_id = t.id and v.n = t.live_version
    where t.status = 'published' and t.owner is null
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.position, c.id)
      from public.airveek_template_categories as c where exists (select 1 from live where live.category = c.id)
    ), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('slug', live.slug, 'name', live.name, 'category', live.category, 'version', live.live_version,
        'loop', live.public_loop_path, 'poster', live.public_poster_path, 'uses', live.uses) order by live.published_at desc, live.slug)
      from live
    ), '[]'::jsonb));
$$;

-- Team: a new draft template with its reference video (mp4, mov, webm or m4v, at most 300 MB) planned at
-- templates/<id>/reference.<ext>. Upload it, then start the extract run.
create function public.airveek_template_create(p_user uuid, p_slug text, p_name text, p_category text, p_mime text, p_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  clean_name text := btrim(coalesce(p_name, ''));
  category_id text := coalesce(p_category, 'other');
  ext text;
  path text;
begin
  perform public.airveek_team_required(p_user);
  ext := case p_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' when 'video/x-m4v' then 'm4v' end;
  if p_slug is null or p_slug !~ '^t-[a-z0-9-]{1,38}$' or char_length(clean_name) not between 1 and 40 or clean_name ~ '[[:cntrl:]]'
     or ext is null or p_size is null or p_size not between 1 and 314572800
     or not exists (select 1 from public.airveek_template_categories as c where c.id = category_id) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  path := 'templates/' || new_id::text || '/reference.' || ext;
  begin
    insert into public.airveek_templates (id, slug, name, category, reference_path, reference_mime, reference_size, created_by, status_by)
    values (new_id, p_slug, clean_name, category_id, path, p_mime, p_size, p_user, p_user);
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = 'P0001';
  end;
  return jsonb_build_object('id', new_id, 'slug', p_slug, 'reference_path', path);
end $$;

-- Team: rename a template or move it to another category. Null keeps the current value.
create function public.airveek_template_edit(p_user uuid, p_template uuid, p_name text, p_category text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  clean_name text := btrim(p_name);
begin
  perform public.airveek_team_required(p_user);
  if (clean_name is not null and (char_length(clean_name) not between 1 and 40 or clean_name ~ '[[:cntrl:]]'))
     or (p_category is not null and not exists (select 1 from public.airveek_template_categories as c where c.id = p_category)) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_templates as t set name = coalesce(clean_name, t.name), category = coalesce(p_category, t.category), updated_at = now()
  where t.id = p_template and t.owner is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end $$;

-- Team: queue a run. extract needs the reference (not yet removed); tweak needs a request and starts from p_base_version,
-- or the newest version when null. One run per template at a time. Returns the run id.
create function public.airveek_template_run(p_user uuid, p_template uuid, p_kind text, p_request text, p_base_version integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  tpl public.airveek_templates;
  request_text text := btrim(coalesce(p_request, ''));
  base integer := p_base_version;
  new_run uuid;
begin
  perform public.airveek_team_required(p_user);
  if p_kind is null or p_kind not in ('extract', 'tweak') or char_length(request_text) > 1000
     or (p_kind = 'tweak' and request_text = '') or (p_kind = 'extract' and base is not null) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into tpl from public.airveek_templates as t where t.id = p_template and t.owner is null for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.airveek_template_runs as r where r.template_id = tpl.id and r.status in ('queued', 'processing')) then
    raise exception 'template_busy' using errcode = 'P0001';
  end if;
  if p_kind = 'extract' then
    if tpl.reference_path is null or tpl.reference_removed_at is not null then
      raise exception 'no_reference' using errcode = 'P0001';
    end if;
  else
    if base is null then
      select max(v.n) into base from public.airveek_template_versions as v where v.template_id = tpl.id;
    end if;
    if base is null or not exists (select 1 from public.airveek_template_versions as v where v.template_id = tpl.id and v.n = base) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  end if;
  insert into public.airveek_template_runs (template_id, kind, base_version, request, created_by)
  values (tpl.id, p_kind, base, request_text, p_user)
  returning id into new_run;
  update public.airveek_templates set updated_at = now() where id = tpl.id;
  return new_run;
end $$;

-- Team: make a version the live one and put the template in the gallery (also to go back to an older version). Returns the
-- slug, the version and the copies to make: the private loop and poster to their public keys.
create function public.airveek_template_publish(p_user uuid, p_template uuid, p_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tpl public.airveek_templates;
  ver public.airveek_template_versions;
  public_prefix text;
begin
  perform public.airveek_team_required(p_user);
  select * into tpl from public.airveek_templates as t where t.id = p_template and t.owner is null for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into ver from public.airveek_template_versions as v where v.template_id = tpl.id and v.n = p_version for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if ver.preview_path is null or ver.loop_path is null or ver.poster_path is null then
    raise exception 'no_preview' using errcode = 'P0001';
  end if;
  public_prefix := 'public/templates/' || tpl.slug || '/v' || ver.n::text || '/';
  update public.airveek_template_versions as v set published_at = coalesce(v.published_at, now()),
    public_loop_path = public_prefix || 'loop.mp4', public_poster_path = public_prefix || 'poster.jpg'
  where v.template_id = tpl.id and v.n = ver.n;
  update public.airveek_templates as t set status = 'published', live_version = ver.n, published_at = coalesce(t.published_at, now()),
    status_by = p_user, updated_at = now()
  where t.id = tpl.id;
  return jsonb_build_object('slug', tpl.slug, 'version', ver.n, 'copy', jsonb_build_array(
    jsonb_build_object('from', ver.loop_path, 'to', public_prefix || 'loop.mp4'),
    jsonb_build_object('from', ver.poster_path, 'to', public_prefix || 'poster.jpg')));
end $$;

-- Team: unpublish (draft) or archive a template. Videos already made with it keep their version.
create function public.airveek_template_set_status(p_user uuid, p_template uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.airveek_team_required(p_user);
  if p_status is null or p_status not in ('draft', 'archived') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_templates as t set status = p_status, status_by = p_user, updated_at = now()
  where t.id = p_template and t.owner is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end $$;

-- Team: every team template, newest change first, with its newest version's private poster key and its newest run.
create function public.airveek_template_team_list(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.airveek_team_required(p_user);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'category', t.category, 'status', t.status,
      'live_version', t.live_version, 'latest_version', latest.n, 'poster', latest.poster_path, 'uses', t.uses,
      'updated_at', t.updated_at, 'run', last_run.info) order by t.updated_at desc, t.id)
    from public.airveek_templates as t
    left join lateral (
      select v.n, v.poster_path from public.airveek_template_versions as v where v.template_id = t.id order by v.n desc limit 1
    ) as latest on true
    left join lateral (
      select jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'step', r.step, 'error', r.error) as info
      from public.airveek_template_runs as r where r.template_id = t.id order by r.created_at desc, r.id desc limit 1
    ) as last_run on true
    where t.owner is null
  ), '[]'::jsonb);
end $$;

-- Team: one template with every version (newest first) and its 20 newest runs. Keys are private R2 keys.
create function public.airveek_template_team_get(p_user uuid, p_template uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform public.airveek_team_required(p_user);
  select jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'category', t.category, 'status', t.status,
    'live_version', t.live_version, 'uses', t.uses, 'created_at', t.created_at, 'updated_at', t.updated_at, 'published_at', t.published_at,
    'reference', case when t.reference_removed_at is null then t.reference_path end,
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object('n', v.n, 'kind', v.kind, 'request', v.request, 'usd', v.usd, 'style', v.style,
        'style_md', v.style_md, 'preview', v.preview_path, 'loop', v.loop_path, 'poster', v.poster_path,
        'created_at', v.created_at, 'published_at', v.published_at) order by v.n desc)
      from public.airveek_template_versions as v where v.template_id = t.id
    ), '[]'::jsonb),
    'runs', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'step', r.step, 'error', r.error,
        'request', r.request, 'base_version', r.base_version, 'version', r.version, 'usd', r.usd,
        'created_at', r.created_at, 'finished_at', r.finished_at) order by r.created_at desc, r.id desc)
      from (
        select * from public.airveek_template_runs as x where x.template_id = t.id order by x.created_at desc, x.id desc limit 20
      ) as r
    ), '[]'::jsonb))
  into result
  from public.airveek_templates as t where t.id = p_template and t.owner is null;
  if result is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return result;
end $$;

-- Worker: claims the oldest queued run, like airveek_claim_video. 'version' is the version the run makes; its files go
-- under 'prefix' (preview.mp4, loop.mp4, poster.jpg). 'base' is the version a tweak starts from; 'reference' is the
-- private reference key while it is kept.
create function public.airveek_claim_template_run()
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
      jsonb_build_object('version', base.n, 'style', base.style, 'style_md', base.style_md) end,
    'version', next_n,
    'prefix', 'templates/' || tpl.id::text || '/v' || next_n::text || '/'
  );
end $$;

-- Worker: heartbeat and step text. A null step keeps the current one.
create function public.airveek_progress_template_run(p_run uuid, p_claim uuid, p_step text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_template_runs set heartbeat_at = now(), step = coalesce(left(p_step, 200), step), updated_at = now()
  where id = p_run and claim = p_claim and status = 'processing';
  return found;
end $$;

-- Worker: saves the version the run made (its files already uploaded under the claim's prefix). Returns its number, or
-- null when the claim is no longer valid.
create function public.airveek_complete_template_run(p_run uuid, p_claim uuid, p_style jsonb, p_style_md text, p_usd numeric)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  run public.airveek_template_runs;
  prefix text;
begin
  if p_style is null or jsonb_typeof(p_style) is distinct from 'object' or octet_length(p_style::text) > 16384
     or octet_length(coalesce(p_style_md, '')) > 8192 or p_usd < 0 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into run from public.airveek_template_runs as r where r.id = p_run and r.claim = p_claim and r.status = 'processing' for update;
  if not found then
    return null;
  end if;
  prefix := 'templates/' || run.template_id::text || '/v' || run.version::text || '/';
  insert into public.airveek_template_versions (template_id, n, kind, style, style_md, request, usd, preview_path, loop_path, poster_path,
    run_id, created_by)
  values (run.template_id, run.version, run.kind, p_style, coalesce(p_style_md, ''), run.request, p_usd,
    prefix || 'preview.mp4', prefix || 'loop.mp4', prefix || 'poster.jpg', run.id, run.created_by);
  update public.airveek_template_runs set status = 'done', usd = p_usd, step = null, claim = null, error = null,
    finished_at = now(), updated_at = now()
  where id = run.id;
  update public.airveek_templates set updated_at = now() where id = run.template_id;
  return run.version;
end $$;

create function public.airveek_fail_template_run(p_run uuid, p_claim uuid, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_template_runs set status = 'failed', error = left(p_error, 500), step = null, claim = null,
    finished_at = now(), updated_at = now()
  where id = p_run and claim = p_claim and status = 'processing';
  return found;
end $$;

-- Sweep: references of templates first published over 30 days ago. Up to 50 per call; mark them removed once deleted.
create function public.airveek_expired_template_references()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', picked.id, 'path', picked.reference_path, 'upload_id', picked.reference_upload_id)
    order by picked.published_at, picked.id), '[]'::jsonb)
  from (
    select t.id, t.reference_path, t.reference_upload_id, t.published_at from public.airveek_templates as t
    where t.reference_path is not null and t.reference_removed_at is null and t.published_at < now() - interval '30 days'
    order by t.published_at, t.id
    limit 50
  ) as picked;
$$;

create function public.airveek_mark_template_references_removed(p_templates uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_templates set reference_removed_at = now()
  where id = any(p_templates) and reference_removed_at is null and published_at < now() - interval '30 days';
end $$;

revoke all on function public.airveek_template_versions_frozen() from public, anon, authenticated;
revoke all on function public.airveek_team_role(uuid) from public, anon, authenticated;
revoke all on function public.airveek_team_required(uuid) from public, anon, authenticated;
revoke all on function public.airveek_settings_for(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_get_settings(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_set_chat_settings(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_set_logo(uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.airveek_change_video(uuid, uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
revoke all on function public.airveek_templates_list() from public;
revoke all on function public.airveek_template_create(uuid, text, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.airveek_template_edit(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.airveek_template_run(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.airveek_template_publish(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.airveek_template_set_status(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_template_team_list(uuid) from public, anon, authenticated;
revoke all on function public.airveek_template_team_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_claim_template_run() from public, anon, authenticated;
revoke all on function public.airveek_progress_template_run(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric) from public, anon, authenticated;
revoke all on function public.airveek_fail_template_run(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_expired_template_references() from public, anon, authenticated;
revoke all on function public.airveek_mark_template_references_removed(uuid[]) from public, anon, authenticated;
grant execute on function public.airveek_templates_list() to anon, authenticated, service_role;
grant execute on function public.airveek_team_role(uuid) to service_role;
grant execute on function public.airveek_get_settings(uuid, uuid) to service_role;
grant execute on function public.airveek_set_chat_settings(uuid, uuid, jsonb) to service_role;
grant execute on function public.airveek_set_logo(uuid, text) to service_role;
grant execute on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid, integer) to service_role;
grant execute on function public.airveek_change_video(uuid, uuid, text, bigint) to service_role;
grant execute on function public.airveek_claim_video() to service_role;
grant execute on function public.airveek_template_create(uuid, text, text, text, text, bigint) to service_role;
grant execute on function public.airveek_template_edit(uuid, uuid, text, text) to service_role;
grant execute on function public.airveek_template_run(uuid, uuid, text, text, integer) to service_role;
grant execute on function public.airveek_template_publish(uuid, uuid, integer) to service_role;
grant execute on function public.airveek_template_set_status(uuid, uuid, text) to service_role;
grant execute on function public.airveek_template_team_list(uuid) to service_role;
grant execute on function public.airveek_template_team_get(uuid, uuid) to service_role;
grant execute on function public.airveek_claim_template_run() to service_role;
grant execute on function public.airveek_progress_template_run(uuid, uuid, text) to service_role;
grant execute on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric) to service_role;
grant execute on function public.airveek_fail_template_run(uuid, uuid, text) to service_role;
grant execute on function public.airveek_expired_template_references() to service_role;
grant execute on function public.airveek_mark_template_references_removed(uuid[]) to service_role;

notify pgrst, 'reload schema';
commit;

-- The templates function reads these tables directly and saves the reference upload id.
grant select on public.airveek_team, public.airveek_template_categories to service_role;
grant select, update on public.airveek_templates to service_role;
-- The worker reads these over REST: queued template runs for the wake check, and the template, version and profile for its own-claim path.
grant select on public.airveek_template_runs, public.airveek_template_versions, public.airveek_profiles to service_role;
