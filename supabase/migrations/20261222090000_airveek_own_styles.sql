begin;

-- Own styles (editor v3, phase B): a creator makes a private style from a reference video, image or link, and uses it on
-- their own videos. Also the style picker's industries and the new style categories.
-- Nothing here is readable through the API except airveek_templates_list(). The `templates` Edge Function (own actions for
-- any signed-in user, team actions for the team), `video-upload` and the worker call these functions with the service role,
-- after they check the caller. Storage paths are R2 keys, never URLs.
--
-- The owner check (security): a template with an owner may be used only by that owner. It is enforced when a video is
-- created (airveek_create_video) and again when the worker claims it (airveek_claim_video), so a guessed slug, or a row
-- written by any other route, never lets one user use another user's private style.

-- ---------------------------------------------------------------------------------------------------------------------
-- Categories: the style chips. The old rows move after the new ones; the list function hides empty categories.
-- ---------------------------------------------------------------------------------------------------------------------
-- The old rows move to 110-160 and "Other" (100) to 200, so it stays last.
update public.airveek_template_categories set position = case when id = 'other' then 200 else position + 100 end where position <= 100;
insert into public.airveek_template_categories (id, name, position) values
  ('bold', 'Bold', 10), ('polished', 'Polished', 20), ('minimal', 'Minimal', 30), ('business', 'Business', 40),
  ('motivational', 'Motivational', 50), ('educational', 'Educational', 60), ('entertainment', 'Entertainment', 70),
  ('lifestyle', 'Lifestyle', 80)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------------------------------
-- Industries: 7 seeded rows, linked to templates (0 to 3 each). The owner edits them in the SQL editor.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.airveek_template_niches (
  id text primary key check (id ~ '^[a-z0-9-]{1,30}$'),
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  moves text not null default '' check (char_length(moves) <= 60),
  position smallint not null default 0
);
insert into public.airveek_template_niches (id, name, moves, position) values
  ('coaches', 'Coaches & experts', 'Kinetic type · Key points', 10),
  ('creators', 'Podcasts & creators', 'Bold captions · Quote cards', 20),
  ('ecommerce', 'E-commerce', 'Product shots · Spec cards', 30),
  ('tech', 'Tech & SaaS', 'Screen callouts · Feature cards', 40),
  ('realestate', 'Real estate', 'Price tags · Location cards', 50),
  ('fitness', 'Fitness', 'Rep counters · Punchy cuts', 60),
  ('local', 'Local business', 'Map pins · Offer cards', 70);

create table public.airveek_template_niche_links (
  template_id uuid not null references public.airveek_templates(id) on delete cascade,
  niche_id text not null references public.airveek_template_niches(id) on update cascade on delete cascade,
  primary key (template_id, niche_id)
);
create index airveek_template_niche_links_by_niche on public.airveek_template_niche_links (niche_id);
revoke all on public.airveek_template_niches, public.airveek_template_niche_links from anon, authenticated;

create function public.airveek_niche_links_max()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.airveek_template_niche_links as l where l.template_id = new.template_id) >= 3 then
    raise exception 'too_many_niches' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger airveek_niche_links_max before insert on public.airveek_template_niche_links
  for each row execute function public.airveek_niche_links_max();

alter table public.airveek_template_niches enable row level security;
alter table public.airveek_template_niche_links enable row level security;

-- ---------------------------------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------------------------------
-- A reference may be a still picture too. The path of a link's reference is saved by the worker once it has fetched it.
alter table public.airveek_templates
  add column reference_kind text not null default 'video' check (reference_kind in ('video', 'image'));
alter table public.airveek_templates drop constraint airveek_templates_reference;
alter table public.airveek_templates add constraint airveek_templates_reference check (reference_path is null
  or (reference_path ~ ('^templates/' || id::text || '/reference\.(mp4|mov|webm|m4v|jpg|png|webp)$')
      and (reference_kind = 'image') = (reference_path ~ '\.(jpg|png|webp)$')));

-- reference_url: where a link-made style comes from (https). link_site: its label (Instagram, TikTok, ...). fail_code: why
-- an own run failed, for the picker's copy. owner: the template's owner, for the limits (null for team runs).
alter table public.airveek_template_runs
  add column reference_url text check (reference_url is null or (reference_url ~ '^https://[^[:space:]]+$' and char_length(reference_url) <= 600)),
  add column link_site text check (link_site is null or char_length(link_site) between 1 and 40),
  add column fail_code text check (fail_code is null or fail_code in ('link_failed', 'link_private', 'link_too_long', 'link_not_video', 'make_failed')),
  add column owner uuid references auth.users(id) on delete cascade;
create index airveek_template_runs_by_owner on public.airveek_template_runs (owner, created_at desc) where owner is not null;
create index airveek_templates_by_owner on public.airveek_templates (owner, created_at desc) where owner is not null;

-- ---------------------------------------------------------------------------------------------------------------------
-- The public list: now with industries. Still published team templates only (owner is null).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.airveek_templates_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  with live as (
    select t.id, t.slug, t.name, t.category, t.live_version, t.uses, t.published_at, v.public_loop_path, v.public_poster_path
    from public.airveek_templates as t
    join public.airveek_template_versions as v on v.template_id = t.id and v.n = t.live_version
    where t.status = 'published' and t.owner is null
  )
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.position, c.id)
      from public.airveek_template_categories as c where exists (select 1 from live where live.category = c.id)
    ), '[]'::jsonb),
    'niches', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'moves', n.moves) order by n.position, n.id)
      from public.airveek_template_niches as n
      where exists (select 1 from public.airveek_template_niche_links as l join live on live.id = l.template_id where l.niche_id = n.id)
    ), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('slug', live.slug, 'name', live.name, 'category', live.category, 'version', live.live_version,
        'loop', live.public_loop_path, 'poster', live.public_poster_path, 'uses', live.uses,
        'niches', coalesce((select jsonb_agg(l.niche_id order by l.niche_id)
                            from public.airveek_template_niche_links as l where l.template_id = live.id), '[]'::jsonb))
        order by live.published_at desc, live.slug)
      from live
    ), '[]'::jsonb));
$$;

-- Team: set the industries of a team template (0 to 3). Replaces the current set.
create function public.airveek_template_set_niches(p_user uuid, p_template uuid, p_niches text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  ids text[] := coalesce((select array_agg(distinct x) from unnest(coalesce(p_niches, '{}'::text[])) as x), '{}'::text[]);
begin
  perform public.airveek_team_required(p_user);
  if cardinality(ids) > 3 or exists (select 1 from unnest(ids) as x where not exists (select 1 from public.airveek_template_niches as n where n.id = x)) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  perform 1 from public.airveek_templates as t where t.id = p_template and t.owner is null for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  delete from public.airveek_template_niche_links where template_id = p_template;
  insert into public.airveek_template_niche_links (template_id, niche_id) select p_template, x from unnest(ids) as x;
  update public.airveek_templates set updated_at = now() where id = p_template;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Own styles
-- ---------------------------------------------------------------------------------------------------------------------
-- A creator's limits: at most 5 kept (not removed), at most 3 started in any 24 hours, one being made at a time, and
-- at most 2 tries on one style (the first and one retry). Removing a style does not give the day's count back.
create function public.airveek_own_limits(p_user uuid, p_retry boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not p_retry and (select count(*) from public.airveek_templates as t where t.owner = p_user and t.status <> 'archived') >= 5 then
    raise exception 'style_limit' using errcode = 'P0001';
  end if;
  if (select count(*) from public.airveek_template_runs as r where r.owner = p_user and r.created_at > now() - interval '24 hours')
     + (select count(*) from public.airveek_templates as t where t.owner = p_user and t.created_at > now() - interval '24 hours'
          and not exists (select 1 from public.airveek_template_runs as r where r.template_id = t.id)) >= 3 then
    raise exception 'style_day_limit' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.airveek_template_runs as r where r.owner = p_user and r.status in ('queued', 'processing')) then
    raise exception 'style_busy' using errcode = 'P0001';
  end if;
end $$;

-- A new own style from a link (the extract run is queued at once) or from a file (planned at templates/<id>/reference.<ext>;
-- upload it, then call airveek_own_style_start). p_site is the link's label, chosen by the caller from the host.
create function public.airveek_own_style_create(p_user uuid, p_name text, p_url text, p_mime text, p_size bigint, p_site text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  new_id uuid := gen_random_uuid();
  new_slug text;
  new_run uuid;
  ext text;
  kind text;
  max_size bigint;
  path text;
begin
  if p_user is null or char_length(clean_name) not between 1 and 40 or clean_name ~ '[[:cntrl:]]' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if p_url is not null then
    if p_mime is not null or p_size is not null or char_length(p_url) > 600 or p_url !~ '^https://[^[:space:]]+$'
       or p_site is null or char_length(btrim(p_site)) not between 1 and 40 then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  else
    ext := case p_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' when 'video/x-m4v' then 'm4v'
      when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
    kind := case when p_mime like 'image/%' then 'image' else 'video' end;
    max_size := case when kind = 'image' then 15728640 else 314572800 end;
    if ext is null or p_size is null or p_size < 1 or p_size > max_size then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  end if;

  perform pg_advisory_xact_lock(198341, hashtext(p_user::text));
  perform public.airveek_own_limits(p_user);

  for attempt in 1..5 loop
    new_slug := 't-u-' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 10);
    begin
      if p_url is not null then
        insert into public.airveek_templates (id, slug, name, category, status, owner, created_by, status_by)
        values (new_id, new_slug, clean_name, 'other', 'draft', p_user, p_user, p_user);
      else
        path := 'templates/' || new_id::text || '/reference.' || ext;
        insert into public.airveek_templates (id, slug, name, category, status, owner, reference_path, reference_mime, reference_size,
          reference_kind, created_by, status_by)
        values (new_id, new_slug, clean_name, 'other', 'draft', p_user, path, p_mime, p_size, kind, p_user, p_user);
      end if;
      exit;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;

  if p_url is not null then
    insert into public.airveek_template_runs (template_id, kind, created_by, owner, reference_url, link_site, created_at)
    values (new_id, 'extract', p_user, p_user, p_url, btrim(p_site), clock_timestamp())
    returning id into new_run;
    return jsonb_build_object('template', new_id, 'slug', new_slug, 'run', new_run);
  end if;
  return jsonb_build_object('template', new_id, 'slug', new_slug, 'path', path, 'mime', p_mime, 'size', p_size);
end $$;

-- Queues the extract run of an own style made from a file, once its upload is complete. Safe to repeat: it returns the
-- run that exists.
create function public.airveek_own_style_start(p_user uuid, p_template uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  tpl public.airveek_templates;
  existing uuid;
  new_run uuid;
begin
  perform pg_advisory_xact_lock(198341, hashtext(p_user::text));
  select * into tpl from public.airveek_templates as t where t.id = p_template and t.owner = p_user and t.status <> 'archived' for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select r.id into existing from public.airveek_template_runs as r where r.template_id = tpl.id order by r.created_at, r.id limit 1;
  if existing is not null then
    return existing;
  end if;
  if tpl.reference_path is null or tpl.reference_removed_at is not null then
    raise exception 'no_reference' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.airveek_template_runs as r where r.owner = p_user and r.status in ('queued','processing')) then
    raise exception 'style_busy' using errcode = 'P0001';
  end if;
  insert into public.airveek_template_runs (template_id, kind, created_by, owner, created_at)
  values (tpl.id, 'extract', p_user, p_user, clock_timestamp())
  returning id into new_run;
  update public.airveek_templates set updated_at = now() where id = tpl.id;
  return new_run;
end $$;

-- One more try after a failed run (the run is made again from the same link or file). At most 2 tries per style.
create function public.airveek_own_style_retry(p_user uuid, p_template uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  tpl public.airveek_templates;
  last_run public.airveek_template_runs;
  new_run uuid;
begin
  perform pg_advisory_xact_lock(198341, hashtext(p_user::text));
  select * into tpl from public.airveek_templates as t where t.id = p_template and t.owner = p_user and t.status <> 'archived' for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into last_run from public.airveek_template_runs as r where r.template_id = tpl.id order by r.created_at desc, r.id desc limit 1;
  if not found or last_run.status <> 'failed' or tpl.live_version is not null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if (select count(*) from public.airveek_template_runs as r where r.template_id = tpl.id) >= 2 then
    raise exception 'retry_limit' using errcode = 'P0001';
  end if;
  if last_run.reference_url is null and (tpl.reference_path is null or tpl.reference_removed_at is not null) then
    raise exception 'no_reference' using errcode = 'P0001';
  end if;
  perform public.airveek_own_limits(p_user, true);
  insert into public.airveek_template_runs (template_id, kind, created_by, owner, reference_url, link_site, created_at)
  values (tpl.id, 'extract', p_user, p_user, last_run.reference_url, last_run.link_site, clock_timestamp())
  returning id into new_run;
  update public.airveek_templates set updated_at = now() where id = tpl.id;
  return new_run;
end $$;

-- Puts an own style away (archived). Videos already made with it keep their version; a video still waiting for it fails.
-- The reference is swept 30 days later by the existing sweep.
create function public.airveek_own_style_remove(p_user uuid, p_template uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_templates as t set status = 'archived', status_by = p_user, updated_at = now()
  where t.id = p_template and t.owner = p_user and t.status <> 'archived';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end $$;

-- The creator's own styles, newest first, with the newest run and the private keys of the poster and loop (the caller
-- signs them). tries: how many runs the style has had (a retry is allowed while it is below 2).
create function public.airveek_own_styles(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'name', t.name, 'status', t.status, 'live_version', t.live_version,
      'reference_kind', t.reference_kind, 'created_at', t.created_at,
      'poster', latest.poster_path, 'loop', latest.loop_path,
      'tries', (select count(*) from public.airveek_template_runs as c where c.template_id = t.id),
      'run', last_run.info) order by t.created_at desc, t.id), '[]'::jsonb)
  from public.airveek_templates as t
  left join lateral (
    select v.poster_path, v.loop_path from public.airveek_template_versions as v where v.template_id = t.id order by v.n desc limit 1
  ) as latest on true
  left join lateral (
    select jsonb_build_object('id', r.id, 'status', r.status, 'step', r.step, 'error', r.error, 'site', r.link_site,
      'fail_code', case when r.status = 'failed' then coalesce(r.fail_code, 'make_failed') end) as info
    from public.airveek_template_runs as r where r.template_id = t.id order by r.created_at desc, r.id desc limit 1
  ) as last_run on true
  where t.owner = p_user and t.status <> 'archived';
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The worker's side of a run
-- ---------------------------------------------------------------------------------------------------------------------
-- A link run: the worker fetched the video (or picture) and saved it as the reference at templates/<id>/reference.<ext>.
create function public.airveek_set_template_reference(p_run uuid, p_claim uuid, p_path text, p_mime text, p_size bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  run public.airveek_template_runs;
  kind text := case when p_mime like 'image/%' then 'image' else 'video' end;
begin
  select * into run from public.airveek_template_runs as r where r.id = p_run and r.claim = p_claim and r.status = 'processing' for update;
  if not found then
    return false;
  end if;
  if p_mime not in ('video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'image/jpeg', 'image/png', 'image/webp')
     or p_size is null or p_size not between 1 and 314572800
     or p_path !~ ('^templates/' || run.template_id::text || '/reference\.(mp4|mov|webm|m4v|jpg|png|webp)$')
     or (kind = 'image') <> (p_path ~ '\.(jpg|png|webp)$') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_templates set reference_path = p_path, reference_mime = p_mime, reference_size = p_size, reference_kind = kind,
    reference_removed_at = null, updated_at = now()
  where id = run.template_id;
  return true;
end $$;

-- Fails a run; p_code (own runs) is why, for the picker's copy. The old three-argument call still works.
drop function public.airveek_fail_template_run(uuid, uuid, text);
create function public.airveek_fail_template_run(p_run uuid, p_claim uuid, p_error text, p_code text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_template_runs set status = 'failed', error = left(p_error, 500), step = null, claim = null,
    fail_code = case when owner is not null and p_code in ('link_failed', 'link_private', 'link_too_long', 'link_not_video', 'make_failed')
                     then p_code end,
    finished_at = now(), updated_at = now()
  where id = p_run and claim = p_claim and status = 'processing';
  return found;
end $$;

-- The version the run made. A creator's own style is live at once and private: it is never in the public list (owner
-- is not null), and a removed (archived) style stays removed.
create or replace function public.airveek_complete_template_run(p_run uuid, p_claim uuid, p_style jsonb, p_style_md text, p_usd numeric,
  p_logic jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  run public.airveek_template_runs;
  tpl_owner uuid;
  prefix text;
begin
  if p_style is null or jsonb_typeof(p_style) is distinct from 'object' or octet_length(p_style::text) > 16384
     or octet_length(coalesce(p_style_md, '')) > 8192 or p_usd < 0
     or (p_logic is not null and (jsonb_typeof(p_logic) is distinct from 'object' or octet_length(p_logic::text) > 8192)) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into run from public.airveek_template_runs as r where r.id = p_run and r.claim = p_claim and r.status = 'processing' for update;
  if not found then
    return null;
  end if;
  select t.owner into tpl_owner from public.airveek_templates as t where t.id = run.template_id;
  prefix := 'templates/' || run.template_id::text || '/v' || run.version::text || '/';
  insert into public.airveek_template_versions (template_id, n, kind, style, style_md, logic, request, usd, preview_path, loop_path,
    poster_path, run_id, created_by, published_at)
  values (run.template_id, run.version, run.kind, p_style, coalesce(p_style_md, ''), p_logic, run.request, p_usd,
    prefix || 'preview.mp4', prefix || 'loop.mp4', prefix || 'poster.jpg', run.id, run.created_by,
    case when tpl_owner is not null then now() end);
  update public.airveek_template_runs set status = 'done', usd = p_usd, step = null, claim = null, error = null, fail_code = null,
    finished_at = now(), updated_at = now()
  where id = run.id;
  if tpl_owner is not null then
    update public.airveek_templates set live_version = run.version, status = case when status = 'archived' then status else 'published' end,
      published_at = coalesce(published_at, now()), updated_at = now()
    where id = run.template_id;
  else
    update public.airveek_templates set updated_at = now() where id = run.template_id;
  end if;
  return run.version;
end $$;

-- The five-argument call (a worker that is not updated yet) saves the same way, with no logic.
create or replace function public.airveek_complete_template_run(p_run uuid, p_claim uuid, p_style jsonb, p_style_md text, p_usd numeric)
returns integer language sql security definer set search_path = '' as $$
  select public.airveek_complete_template_run(p_run, p_claim, p_style, p_style_md, p_usd, null::jsonb);
$$;

-- The sweep also takes, after 30 days: the reference and the previews (preview, loop, poster of every version) of an own
-- style that was removed, and the reference of an own style that never got made (a draft with no live version, no run
-- queued or running). previews_removed_at says the previews are gone.
alter table public.airveek_templates add column previews_removed_at timestamptz;

create or replace function public.airveek_expired_template_references()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', picked.id, 'path', picked.path, 'upload_id', picked.upload_id,
      'previews', picked.previews) order by picked.since, picked.id), '[]'::jsonb)
  from (
    select t.id,
      case when t.reference_path is not null and t.reference_removed_at is null then t.reference_path end as path,
      case when t.reference_path is not null and t.reference_removed_at is null then t.reference_upload_id end as upload_id,
      case when t.owner is not null and t.status = 'archived' and t.previews_removed_at is null then
        coalesce((select jsonb_agg(f.p order by f.p) from public.airveek_template_versions as v,
          unnest(array[v.preview_path, v.loop_path, v.poster_path]) as f(p) where v.template_id = t.id and f.p is not null), '[]'::jsonb)
        else '[]'::jsonb end as previews,
      coalesce(t.published_at, t.updated_at) as since
    from public.airveek_templates as t
    where t.owner is null and t.reference_path is not null and t.reference_removed_at is null and t.published_at < now() - interval '30 days'
       or t.owner is not null and t.updated_at < now() - interval '30 days'
          and not exists (select 1 from public.airveek_template_runs as r where r.template_id = t.id and r.status in ('queued', 'processing'))
          and ((t.reference_path is not null and t.reference_removed_at is null
                and (t.status = 'archived' or (t.status = 'draft' and t.live_version is null)))
               or (t.status = 'archived' and t.previews_removed_at is null and exists (select 1 from public.airveek_template_versions as v where v.template_id = t.id)))
    order by 5, t.id
    limit 50
  ) as picked;
$$;

create or replace function public.airveek_mark_template_references_removed(p_templates uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_templates set reference_removed_at = now()
  where id = any(p_templates) and reference_path is not null and reference_removed_at is null
    and ((owner is null and published_at < now() - interval '30 days')
      or (owner is not null and updated_at < now() - interval '30 days' and (status = 'archived' or (status = 'draft' and live_version is null))));
  update public.airveek_templates set previews_removed_at = now()
  where id = any(p_templates) and owner is not null and status = 'archived' and previews_removed_at is null
    and updated_at < now() - interval '30 days';
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Video creation and the worker's claims (the owner check lives here)
-- ---------------------------------------------------------------------------------------------------------------------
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

create or replace function public.airveek_claim_video()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  new_claim uuid := gen_random_uuid();
  assets uuid;
  pinned_style jsonb;
  pending record;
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

  -- Creator styles. (1) A video pinned to, or naming, another user's private template is failed, never claimed: the
  -- owner check. (2) A video naming the creator's own style is pinned once the style is live, waits while it is being
  -- made, and fails when the style failed or was removed. No usage is recorded for a failed video.
  update public.airveek_videos as v set status = 'failed', error = 'That style isn''t available.', finished_at = now(),
    claim = null, step = null, updated_at = now()
  where v.status = 'queued' and v.style ~ '^t-' and exists (
    select 1 from public.airveek_templates as t
    where t.owner is not null and t.owner <> v.user_id
      and (case when v.template_id is not null then t.id = v.template_id else t.slug = v.style end));
  for pending in
    select v.id as vid, t.id as tid, t.status as tstatus, t.live_version as live,
      exists (select 1 from public.airveek_template_runs as r where r.template_id = t.id and r.status in ('queued', 'processing')) as making,
      coalesce((select r.status = 'failed' from public.airveek_template_runs as r where r.template_id = t.id
                order by r.created_at desc, r.id desc limit 1), false) as last_failed,
      v.step as vstep
    from public.airveek_videos as v join public.airveek_templates as t on t.slug = v.style and t.owner = v.user_id
    where v.status = 'queued' and v.template_id is null and v.style ~ '^t-'
    order by v.submitted_at, v.id
    for update of v skip locked
  loop
    if pending.tstatus = 'archived' then
      update public.airveek_videos set status = 'failed', error = 'That style isn''t available.', finished_at = now(), claim = null,
        step = null, updated_at = now() where id = pending.vid;
    elsif pending.live is not null and exists (select 1 from public.airveek_template_versions as tv
        where tv.template_id = pending.tid and tv.n = pending.live and tv.published_at is not null) then
      update public.airveek_videos set template_id = pending.tid, template_version = pending.live, step = null, updated_at = now()
      where id = pending.vid;
      update public.airveek_templates set uses = uses + 1 where id = pending.tid;
    elsif pending.making then
      if pending.vstep is distinct from 'Waiting for your style to be ready' then
        update public.airveek_videos set step = 'Waiting for your style to be ready', updated_at = now() where id = pending.vid;
      end if;
    else
      update public.airveek_videos set status = 'failed', finished_at = now(), claim = null, step = null, updated_at = now(),
        error = case when pending.last_failed then 'Your style couldn''t be made. Pick another style and send again.'
                     else 'That style isn''t available.' end
      where id = pending.vid;
    end if;
  end loop;

  select * into video from public.airveek_videos as v
  where v.status = 'queued'
    and not (v.style ~ '^t-' and v.template_id is null and exists (
      select 1 from public.airveek_templates as t where t.slug = v.style and t.owner is not null))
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
    select jsonb_build_object('id', t.id, 'slug', t.slug, 'version', tv.n, 'style', tv.style, 'style_md', tv.style_md,
      'logic', tv.logic)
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

create or replace function public.airveek_claim_template_run()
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
    'reference_kind', tpl.reference_kind,
    'reference_url', run.reference_url,
    'link_site', run.link_site,
    'owner', tpl.owner,
    'base', case when run.base_version is not null then
      jsonb_build_object('version', base.n, 'style', base.style, 'style_md', base.style_md, 'logic', base.logic) end,
    'version', next_n,
    'prefix', 'templates/' || tpl.id::text || '/v' || next_n::text || '/'
  );
end $$;

revoke all on function public.airveek_niche_links_max() from public, anon, authenticated;
revoke all on function public.airveek_template_set_niches(uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function public.airveek_own_limits(uuid, boolean) from public, anon, authenticated;
revoke all on function public.airveek_own_style_create(uuid, text, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.airveek_own_style_start(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_own_style_retry(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_own_style_remove(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_own_styles(uuid) from public, anon, authenticated;
revoke all on function public.airveek_set_template_reference(uuid, uuid, text, text, bigint) from public, anon, authenticated;
revoke all on function public.airveek_fail_template_run(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric) from public, anon, authenticated;
revoke all on function public.airveek_expired_template_references() from public, anon, authenticated;
revoke all on function public.airveek_mark_template_references_removed(uuid[]) from public, anon, authenticated;
revoke all on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.airveek_claim_video() from public, anon, authenticated;
revoke all on function public.airveek_claim_template_run() from public, anon, authenticated;
revoke all on function public.airveek_templates_list() from public;
grant execute on function public.airveek_templates_list() to anon, authenticated, service_role;
grant execute on function public.airveek_template_set_niches(uuid, uuid, text[]) to service_role;
grant execute on function public.airveek_own_style_create(uuid, text, text, text, bigint, text) to service_role;
grant execute on function public.airveek_own_style_start(uuid, uuid) to service_role;
grant execute on function public.airveek_own_style_retry(uuid, uuid) to service_role;
grant execute on function public.airveek_own_style_remove(uuid, uuid) to service_role;
grant execute on function public.airveek_own_styles(uuid) to service_role;
grant execute on function public.airveek_set_template_reference(uuid, uuid, text, text, bigint) to service_role;
grant execute on function public.airveek_fail_template_run(uuid, uuid, text, text) to service_role;
grant execute on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric, jsonb) to service_role;
grant execute on function public.airveek_complete_template_run(uuid, uuid, jsonb, text, numeric) to service_role;
grant execute on function public.airveek_expired_template_references() to service_role;
grant execute on function public.airveek_mark_template_references_removed(uuid[]) to service_role;
grant execute on function public.airveek_create_video(uuid, text, text, jsonb, bigint, text, uuid, integer) to service_role;
grant execute on function public.airveek_claim_video() to service_role;
grant execute on function public.airveek_claim_template_run() to service_role;

-- The templates function reads the categories and niches and the own reference rows directly.
grant select on public.airveek_template_niches, public.airveek_template_niche_links to service_role;

notify pgrst, 'reload schema';
commit;
