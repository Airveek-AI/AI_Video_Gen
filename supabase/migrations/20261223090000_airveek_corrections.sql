begin;

-- The corrections ledger: lasting preferences a creator stated in a note ("never punch zooms"), kept per account.
-- There is no team id yet; user_id is the key. Written only by the worker (service role), readable by its owner.
create table public.airveek_corrections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rule jsonb not null check (jsonb_typeof(rule) = 'object' and pg_column_size(rule) <= 2000),
  said text not null default '' check (char_length(said) <= 300),
  times integer not null default 1 check (times >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index airveek_corrections_rule on public.airveek_corrections (user_id, ((rule)::text));
create index airveek_corrections_top on public.airveek_corrections (user_id, times desc, updated_at desc);

alter table public.airveek_corrections enable row level security;
revoke all on public.airveek_corrections from public, anon, authenticated;
grant select (id, user_id, rule, said, times, created_at, updated_at) on public.airveek_corrections to authenticated;
grant select, insert, update, delete on public.airveek_corrections to service_role;
create policy airveek_corrections_select_own on public.airveek_corrections
  for select to authenticated using (user_id = (select auth.uid()));

-- What the worker needs for names, answers and corrections. Null when the claim is not valid.
create or replace function public.airveek_video_context(p_video uuid, p_claim uuid)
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
    ), '[]'::jsonb),
    'corrections', coalesce((
      select jsonb_agg(jsonb_build_object('rule', c.rule, 'said', c.said, 'times', c.times) order by c.times desc, c.updated_at desc)
      from (
        select k.rule, k.said, k.times, k.updated_at from public.airveek_corrections as k
        where k.user_id = video.user_id order by k.times desc, k.updated_at desc limit 20
      ) as c
    ), '[]'::jsonb)
  );
end $$;

-- The worker saves one remembered rule. The same rule again only counts up (times + 1). Only 100 rules per account are kept
-- (the least used and oldest go). Returns the times of the rule, or null when the claim is not valid.
create function public.airveek_add_correction(p_video uuid, p_claim uuid, p_rule jsonb, p_said text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  video public.airveek_videos;
  kept integer;
begin
  if p_rule is null or jsonb_typeof(p_rule) is distinct from 'object' or pg_column_size(p_rule) > 2000
     or p_rule->>'kind' is null or p_rule->>'kind' not in ('ban', 'set', 'limit')
     or jsonb_typeof(p_rule->'what') is distinct from 'string' or char_length(p_rule->>'what') not between 2 and 60 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  select * into video from public.airveek_videos as v where v.id = p_video and v.claim = p_claim and v.status = 'processing';
  if not found then
    return null;
  end if;
  insert into public.airveek_corrections as c (user_id, rule, said)
  values (video.user_id, p_rule, left(btrim(coalesce(p_said, '')), 300))
  on conflict (user_id, ((rule)::text)) do update
    set times = c.times + 1, said = excluded.said, updated_at = now()
  returning c.times into kept;
  delete from public.airveek_corrections as c
  where c.user_id = video.user_id and c.id in (
    select k.id from public.airveek_corrections as k where k.user_id = video.user_id
    order by k.times desc, k.updated_at desc offset 100
  );
  return kept;
end $$;

revoke all on function public.airveek_video_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.airveek_add_correction(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.airveek_video_context(uuid, uuid) to service_role;
grant execute on function public.airveek_add_correction(uuid, uuid, jsonb, text) to service_role;

notify pgrst, 'reload schema';
commit;
