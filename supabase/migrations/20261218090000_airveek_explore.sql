begin;

-- Explore: finished videos that creators share so others can watch them and use their style.
-- Nothing here is readable through the API. The `explore` Edge Function calls the functions below with the service role,
-- after it checks the caller. Public ids are share ids: video ids, user ids, prompts and storage paths never leave
-- through the public actions (the creator's own `mine` list carries the ids of the creator's own videos).

-- One share per chat (family: the chat's first video). Sharing a newer version of the chat replaces the video in place,
-- so the share keeps its id, uses, likes and reports. A share is live at once; 3 reports send it to review (hidden).
-- The admin hides a share in the SQL editor: update public.airveek_explore_shares set status = 'hidden', hidden_reason = '…'.
create table public.airveek_explore_shares (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null unique references public.airveek_videos(id) on delete cascade,
  family uuid not null unique references public.airveek_videos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'live' check (status in ('live', 'pending', 'hidden', 'review')),
  style text check (style ~ '^[a-z0-9-]{1,40}$'),
  title text not null check (char_length(title) between 1 and 80),
  uses integer not null default 0 check (uses >= 0),
  likes integer not null default 0 check (likes >= 0),
  reports integer not null default 0 check (reports >= 0),
  shared_at timestamptz not null default now(),
  consent_version text not null check (consent_version ~ '^explore-v[0-9]{1,3}$'),
  hidden_reason text check (char_length(hidden_reason) <= 500)
);
create index airveek_explore_shares_newest on public.airveek_explore_shares (status, shared_at desc, id desc);
create index airveek_explore_shares_by_user on public.airveek_explore_shares (user_id);

-- Consent record and audit log. No link to the video or share rows, so it outlives unsharing and deleting.
create table public.airveek_explore_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  family uuid not null,
  share_id uuid,
  action text not null check (action in ('share', 'unshare', 'report', 'review', 'hide', 'unhide')),
  consent_version text,
  at timestamptz not null default now()
);
create index airveek_explore_events_by_family on public.airveek_explore_events (family, at desc);

create table public.airveek_explore_reports (
  id bigint generated always as identity primary key,
  share_id uuid not null references public.airveek_explore_shares(id) on delete cascade,
  reporter uuid references auth.users(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{16,64}$'),
  reason text not null check (reason in ('me_without_consent', 'nudity', 'violence', 'hate', 'spam', 'copyright', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
-- One report per person and share: by account when signed in, by network otherwise.
create unique index airveek_explore_reports_once on public.airveek_explore_reports (share_id, (coalesce(reporter::text, ip_hash)));

create table public.airveek_explore_likes (
  share_id uuid not null references public.airveek_explore_shares(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (share_id, user_id)
);
create index airveek_explore_likes_by_user on public.airveek_explore_likes (user_id);

-- Hourly counters for the call limits, by hashed network or by user. Old hours are purged as new calls come in.
create table public.airveek_explore_hits (
  bucket text not null check (char_length(bucket) between 1 and 100),
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, window_start)
);

alter table public.airveek_explore_shares enable row level security;
alter table public.airveek_explore_events enable row level security;
alter table public.airveek_explore_reports enable row level security;
alter table public.airveek_explore_likes enable row level security;
alter table public.airveek_explore_hits enable row level security;
revoke all on public.airveek_explore_shares, public.airveek_explore_events, public.airveek_explore_reports,
  public.airveek_explore_likes, public.airveek_explore_hits from public, anon, authenticated;

-- Every status change is logged, including the admin's own updates in the SQL editor.
create function public.airveek_explore_log_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    insert into public.airveek_explore_events (family, share_id, action)
    values (new.family, new.id, case new.status when 'live' then 'unhide' when 'review' then 'review' else 'hide' end);
  end if;
  return new;
end $$;
create trigger airveek_explore_status_logged after update of status on public.airveek_explore_shares
  for each row execute function public.airveek_explore_log_status();

-- The public fields of one share. Internal: only the functions below call it.
create function public.airveek_explore_item(p_share uuid, p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'style', s.style,
    'creator', coalesce(nullif(p.display_name, ''), 'Airveek creator'),
    'uses', s.uses,
    'likes', s.likes,
    'liked', p_user is not null and exists (
      select 1 from public.airveek_explore_likes as l where l.share_id = s.id and l.user_id = p_user),
    'shared_at', s.shared_at)
  from public.airveek_explore_shares as s
  left join public.airveek_profiles as p on p.user_id = s.user_id
  where s.id = p_share;
$$;

-- Live shares of finished videos, newest first. p_user is the signed-in viewer (for `liked`) or null.
create function public.airveek_explore_list(p_user uuid, p_before timestamptz, p_limit integer default 24)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.airveek_explore_item(page.id, p_user) order by page.shared_at desc, page.id desc), '[]'::jsonb)
  from (
    select s.id, s.shared_at
    from public.airveek_explore_shares as s
    join public.airveek_videos as v on v.id = s.video_id
    where s.status = 'live' and v.status = 'done' and (p_before is null or s.shared_at < p_before)
    order by s.shared_at desc, s.id desc
    limit least(greatest(coalesce(p_limit, 24), 1), 48)
  ) as page;
$$;

-- Null unless the share is live.
create function public.airveek_explore_get(p_user uuid, p_share uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.airveek_explore_item(s.id, p_user)
  from public.airveek_explore_shares as s
  join public.airveek_videos as v on v.id = s.video_id
  where s.id = p_share and s.status = 'live' and v.status = 'done';
$$;

-- Storage paths of the final files of the live shares among p_shares, by share id. For signing short links only.
create function public.airveek_explore_watch(p_shares uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.id, v.result_path), '{}'::jsonb)
  from public.airveek_explore_shares as s
  join public.airveek_videos as v on v.id = s.video_id
  where s.id = any(p_shares) and s.status = 'live' and v.status = 'done' and v.result_path is not null;
$$;

-- The creator's own shares, whatever their status, so each can still be removed.
create function public.airveek_explore_mine(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'video', s.video_id, 'family', s.family) order by s.shared_at desc), '[]'::jsonb)
  from public.airveek_explore_shares as s
  where s.user_id = p_user;
$$;

-- Shares a finished video of the user. A newer version of the same chat replaces the chat's share in place.
-- A chat whose share was sent to review or hidden comes back in review, even after unsharing, until the admin sets it live.
create function public.airveek_explore_share(p_user uuid, p_video uuid, p_consent_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  chat uuid;
  existing public.airveek_explore_shares;
  last_flag text;
  new_share uuid;
begin
  if p_user is null or p_video is null or p_consent_version is null or p_consent_version !~ '^explore-v[0-9]{1,3}$' then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into video from public.airveek_videos as v where v.id = p_video and v.user_id = p_user for share;
  if not found or video.status = 'deleting' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if video.status <> 'done' or video.result_path is null then
    raise exception 'not_shareable' using errcode = 'P0001';
  end if;
  chat := coalesce(video.root, video.id);
  perform pg_advisory_xact_lock(198341, hashtext(chat::text));

  select * into existing from public.airveek_explore_shares as s where s.family = chat for update;
  if found then
    update public.airveek_explore_shares as s set
      video_id = video.id, title = video.title, style = video.style, consent_version = p_consent_version,
      shared_at = case when existing.video_id = video.id then existing.shared_at else now() end
    where s.id = existing.id;
    new_share := existing.id;
  else
    select e.action into last_flag from public.airveek_explore_events as e
    where e.family = chat and e.action in ('review', 'hide', 'unhide')
    order by e.at desc, e.id desc
    limit 1;
    insert into public.airveek_explore_shares (video_id, family, user_id, status, style, title, consent_version)
    values (video.id, chat, p_user, case when last_flag in ('review', 'hide') then 'review' else 'live' end,
      video.style, video.title, p_consent_version)
    returning id into new_share;
  end if;

  insert into public.airveek_explore_events (user_id, family, share_id, action, consent_version)
  values (p_user, chat, new_share, 'share', p_consent_version);
  return jsonb_build_object('id', new_share, 'video', video.id, 'family', chat);
end $$;

-- Gone from Explore at once, with its likes and reports. False when it is not the user's share.
create function public.airveek_explore_unshare(p_user uuid, p_share uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  removed public.airveek_explore_shares;
begin
  delete from public.airveek_explore_shares as s where s.id = p_share and s.user_id = p_user returning * into removed;
  if not found then
    return false;
  end if;
  insert into public.airveek_explore_events (user_id, family, share_id, action) values (p_user, removed.family, removed.id, 'unshare');
  return true;
end $$;

-- A report of a live share. A repeat by the same person changes nothing. The third report sends the share to review.
-- False when the share is not live.
create function public.airveek_explore_report(p_share uuid, p_reporter uuid, p_ip_hash text, p_reason text, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target public.airveek_explore_shares;
  note_text text := btrim(coalesce(p_note, ''));
begin
  if p_share is null or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{16,64}$' or char_length(note_text) > 500
     or p_reason is null or p_reason not in ('me_without_consent', 'nudity', 'violence', 'hate', 'spam', 'copyright', 'other') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into target from public.airveek_explore_shares as s where s.id = p_share and s.status = 'live' for update;
  if not found then
    return false;
  end if;
  insert into public.airveek_explore_reports (share_id, reporter, ip_hash, reason, note)
  values (target.id, p_reporter, p_ip_hash, p_reason, note_text)
  on conflict do nothing;
  if not found then
    return true;
  end if;
  insert into public.airveek_explore_events (user_id, family, share_id, action) values (p_reporter, target.family, target.id, 'report');
  update public.airveek_explore_shares as s set
    reports = s.reports + 1,
    status = case when s.reports + 1 >= 3 then 'review' else s.status end,
    hidden_reason = case when s.reports + 1 >= 3 then 'Reported 3 times' else s.hidden_reason end
  where s.id = target.id;
  return true;
end $$;

-- One like per person and share. The owner's own like is kept but not counted. Null when the share is not live.
create function public.airveek_explore_set_like(p_user uuid, p_share uuid, p_like boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target public.airveek_explore_shares;
  changed boolean;
  like_count integer;
begin
  if p_user is null or p_share is null or p_like is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into target from public.airveek_explore_shares as s where s.id = p_share and s.status = 'live' for update;
  if not found then
    return null;
  end if;
  if p_like then
    insert into public.airveek_explore_likes (share_id, user_id) values (target.id, p_user) on conflict do nothing;
  else
    delete from public.airveek_explore_likes as l where l.share_id = target.id and l.user_id = p_user;
  end if;
  changed := found;
  like_count := target.likes;
  if changed and target.user_id <> p_user then
    update public.airveek_explore_shares as s set likes = greatest(s.likes + case when p_like then 1 else -1 end, 0)
    where s.id = target.id
    returning s.likes into like_count;
  end if;
  return jsonb_build_object('likes', like_count, 'liked', p_like);
end $$;

create function public.airveek_explore_like(p_user uuid, p_share uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.airveek_explore_set_like(p_user, p_share, true);
$$;

create function public.airveek_explore_unlike(p_user uuid, p_share uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.airveek_explore_set_like(p_user, p_share, false);
$$;

-- "Use this style": a new video started from a live share counts one use. The owner's own videos do not count.
create function public.airveek_explore_use(p_user uuid, p_share uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.airveek_explore_shares as s set uses = s.uses + 1
  where s.id = p_share and s.status = 'live' and s.user_id is distinct from p_user;
  return found;
end $$;

-- Counts one call in this hour's window of the bucket. True while the count is within p_limit.
create function public.airveek_explore_hit(p_bucket text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  this_hour timestamptz := date_trunc('hour', now());
  total integer;
begin
  if p_bucket is null or char_length(p_bucket) not between 1 and 100 or p_limit is null or p_limit < 1 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if random() < 0.01 then
    delete from public.airveek_explore_hits as h where h.window_start < this_hour - interval '1 day';
  end if;
  insert into public.airveek_explore_hits as h (bucket, window_start, count) values (p_bucket, this_hour, 1)
  on conflict (bucket, window_start) do update set count = h.count + 1
  returning h.count into total;
  return total <= p_limit;
end $$;

revoke all on function public.airveek_explore_log_status() from public, anon, authenticated;
revoke all on function public.airveek_explore_item(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_set_like(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.airveek_explore_list(uuid, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.airveek_explore_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_watch(uuid[]) from public, anon, authenticated;
revoke all on function public.airveek_explore_mine(uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_share(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.airveek_explore_unshare(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_report(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.airveek_explore_like(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_unlike(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_use(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_explore_hit(text, integer) from public, anon, authenticated;
grant execute on function public.airveek_explore_list(uuid, timestamptz, integer) to service_role;
grant execute on function public.airveek_explore_get(uuid, uuid) to service_role;
grant execute on function public.airveek_explore_watch(uuid[]) to service_role;
grant execute on function public.airveek_explore_mine(uuid) to service_role;
grant execute on function public.airveek_explore_share(uuid, uuid, text) to service_role;
grant execute on function public.airveek_explore_unshare(uuid, uuid) to service_role;
grant execute on function public.airveek_explore_report(uuid, uuid, text, text, text) to service_role;
grant execute on function public.airveek_explore_like(uuid, uuid) to service_role;
grant execute on function public.airveek_explore_unlike(uuid, uuid) to service_role;
grant execute on function public.airveek_explore_use(uuid, uuid) to service_role;
grant execute on function public.airveek_explore_hit(text, integer) to service_role;

notify pgrst, 'reload schema';
commit;
