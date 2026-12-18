begin;

-- What each AI model spent on each video, one row per call and model. Written by the editing computer
-- through airveek_record_usage; nobody signed in can read it. Cost is null when the provider does not report it.
create table public.airveek_video_usage (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.airveek_videos (id) on delete cascade,
  seq integer not null,
  step text not null,
  model text not null,
  input_tokens bigint not null default 0,
  cache_read_tokens bigint not null default 0,
  cache_write_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric,
  seconds numeric,
  created_at timestamptz not null default now(),
  constraint airveek_video_usage_seq unique (video_id, seq)
);

alter table public.airveek_video_usage enable row level security;
revoke all on public.airveek_video_usage from public, anon, authenticated;
grant select, insert, update, delete on public.airveek_video_usage to service_role;

-- Stores the rows of one video (guarded by its claim, like airveek_progress_video). A resend of the same seq is ignored.
-- Returns true when the claim is valid, false when it is not.
create function public.airveek_record_usage(p_video uuid, p_claim uuid, p_rows jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  perform 1 from public.airveek_videos as v where v.id = p_video and v.claim = p_claim and v.status = 'processing';
  if not found then
    return false;
  end if;
  insert into public.airveek_video_usage (video_id, seq, step, model, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, seconds)
  select p_video, (r->>'seq')::integer, left(coalesce(r->>'step', ''), 40), left(coalesce(r->>'model', ''), 100),
    greatest(0, coalesce((r->>'input')::bigint, 0)), greatest(0, coalesce((r->>'cache_read')::bigint, 0)),
    greatest(0, coalesce((r->>'cache_write')::bigint, 0)), greatest(0, coalesce((r->>'output')::bigint, 0)),
    (r->>'usd')::numeric, (r->>'secs')::numeric
  from jsonb_array_elements(p_rows) as r
  where (r->>'seq') is not null
  on conflict (video_id, seq) do nothing;
  return true;
end $$;

-- Per video and model: calls and totals. For the owner, read with the service key.
create view public.airveek_video_usage_totals with (security_invoker = true) as
select video_id, model, count(*) as calls, sum(input_tokens) as input_tokens, sum(cache_read_tokens) as cache_read_tokens,
  sum(cache_write_tokens) as cache_write_tokens, sum(output_tokens) as output_tokens, sum(cost_usd) as cost_usd
from public.airveek_video_usage
group by video_id, model;

revoke all on public.airveek_video_usage_totals from public, anon, authenticated;
grant select on public.airveek_video_usage_totals to service_role;

revoke all on function public.airveek_record_usage(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.airveek_record_usage(uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
