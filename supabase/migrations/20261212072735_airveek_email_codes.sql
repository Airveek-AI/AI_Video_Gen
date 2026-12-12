create schema airveek_auth;
revoke all on schema airveek_auth from public, anon, authenticated;

create table airveek_auth.challenges (
  id uuid primary key,
  email text not null,
  mode text not null check (mode in ('login', 'signup')),
  digest bytea,
  network bytea not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null
);
create index on airveek_auth.challenges (email, issued_at desc);
create index on airveek_auth.challenges (issued_at);
create index on airveek_auth.challenges (network, issued_at desc);
alter table airveek_auth.challenges enable row level security;

create table airveek_auth.wrong_guesses (
  email text not null,
  attempted_at timestamptz not null
);
create index on airveek_auth.wrong_guesses (email, attempted_at);
create index on airveek_auth.wrong_guesses (attempted_at);
alter table airveek_auth.wrong_guesses enable row level security;

-- The only callers are the server-side function and the database owner. All
-- non-built-in references are qualified, with no writable schema on search_path.
create function public.airveek_code_reserve(p_id uuid, p_email text, p_mode text, p_digest text, p_project_cap integer, p_network text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t timestamptz;
  hits bigint;
  first_hit timestamptz;
  last_hit timestamptz;
begin
  if p_project_cap is null or p_project_cap not between 5 and 100000 or
     p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or
     p_network is null or p_network !~ '^[0-9a-f]{64}$' or
     p_email is null or p_email <> lower(btrim(p_email)) or length(p_email) > 254 then
    raise exception 'Invalid challenge reservation';
  end if;
  -- serialize same-address changes across tabs/devices; the second lock protects
  -- the optional operational budget across distinct addresses.
  perform pg_advisory_xact_lock(198337, hashtext(p_email));
  perform pg_advisory_xact_lock(198338, 1);
  t := clock_timestamp();
  select count(*), min(issued_at), max(issued_at) into hits, first_hit, last_hit
    from airveek_auth.challenges where email = p_email and issued_at > t - interval '1 hour';
  if last_hit > t - interval '60 seconds' then
    return jsonb_build_object('result', 'cooldown', 'retry_after',
      ceil(extract(epoch from last_hit + interval '60 seconds' - t))::integer);
  end if;
  if hits >= 4 then
    return jsonb_build_object('result', 'address_limit', 'retry_after',
      ceil(extract(epoch from first_hit + interval '1 hour' - t))::integer);
  end if;
  select count(*), min(issued_at) into hits, first_hit from airveek_auth.challenges
    where network = decode(p_network, 'hex') and issued_at > t - interval '5 minutes';
  if hits >= 12 then
    return jsonb_build_object('result', 'network_limit', 'retry_after',
      ceil(extract(epoch from first_hit + interval '5 minutes' - t))::integer);
  end if;
  select count(*) into hits from airveek_auth.challenges where issued_at > t - interval '1 hour';
  if hits >= p_project_cap then
    return jsonb_build_object('result', 'capacity');
  end if;
  -- Keep sent timestamps for throttling, but invalidate all previous codes.
  update airveek_auth.challenges set digest = null where email = p_email and digest is not null;
  insert into airveek_auth.challenges(id, email, mode, digest, network, issued_at, expires_at)
    values (p_id, p_email, p_mode, decode(p_digest, 'hex'), decode(p_network, 'hex'), t, t + interval '5 minutes');
  return jsonb_build_object('result', 'reserved');
end;
$$;

create function public.airveek_code_consume(p_id uuid, p_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  row_data airveek_auth.challenges%rowtype;
  t timestamptz;
  failures bigint;
  first_failure timestamptz;
begin
  if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into row_data from airveek_auth.challenges where id = p_id;
  if not found then return jsonb_build_object('result', 'invalid'); end if;
  perform pg_advisory_xact_lock(198337, hashtext(row_data.email));
  select * into row_data from airveek_auth.challenges where id = p_id for update;
  t := clock_timestamp();
  if not found or row_data.digest is null or row_data.expires_at <= t then
    return jsonb_build_object('result', 'invalid');
  end if;
  select count(*), min(attempted_at) into failures, first_failure from airveek_auth.wrong_guesses
    where email = row_data.email and attempted_at > t - interval '15 minutes';
  if failures >= 5 then
    return jsonb_build_object('result', 'attempt_limit', 'retry_after',
      ceil(extract(epoch from first_failure + interval '15 minutes' - t))::integer);
  end if;
  if row_data.digest <> decode(p_digest, 'hex') then
    insert into airveek_auth.wrong_guesses values (row_data.email, t);
    return jsonb_build_object('result', 'invalid');
  end if;
  update airveek_auth.challenges set digest = null where id = p_id;
  return jsonb_build_object('result', 'verified', 'email', row_data.email, 'mode', row_data.mode);
end;
$$;

create function public.airveek_code_discard(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update airveek_auth.challenges set digest = null where id = p_id;
$$;

create function public.airveek_code_account(p_email text)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', id,
    'blocked', coalesce(banned_until > now(), false)
  )
  from auth.users
  where email = p_email and not is_sso_user and deleted_at is null;
$$;

revoke all on function public.airveek_code_reserve(uuid,text,text,text,integer,text),
  public.airveek_code_consume(uuid,text), public.airveek_code_discard(uuid),
  public.airveek_code_account(text) from public, anon, authenticated;
grant execute on function public.airveek_code_reserve(uuid,text,text,text,integer,text),
  public.airveek_code_consume(uuid,text), public.airveek_code_discard(uuid),
  public.airveek_code_account(text) to service_role;

-- Owner-only maintenance: schedule hourly in Supabase Cron as the migration
-- owner. Neither clients nor the Edge service role may run it through the API.
create function airveek_auth.prune()
returns void language sql set search_path = '' as $$
  update airveek_auth.challenges set digest = null where expires_at < now() and digest is not null;
  delete from airveek_auth.challenges where issued_at < now() - interval '2 hours';
  delete from airveek_auth.wrong_guesses where attempted_at < now() - interval '30 minutes';
$$;
revoke all on function airveek_auth.prune() from public, anon, authenticated, service_role;
