begin;

create table public.airveek_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar text,
  updated_at timestamptz not null default now(),
  constraint airveek_profile_name_valid check (
    display_name = btrim(display_name) and char_length(display_name) <= 80
    and display_name !~ '[[:cntrl:]]'
    and strpos(display_name, chr(8232)) = 0 and strpos(display_name, chr(8233)) = 0
  ),
  constraint airveek_profile_avatar_valid check (
    avatar is null or case
      when octet_length(avatar) <= 65560 and avatar ~ '^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$'
      then substring(decode(substr(avatar, 24), 'base64') from 1 for 4) = '\x52494646'::bytea
       and substring(decode(substr(avatar, 24), 'base64') from 9 for 4) = '\x57454250'::bytea
      else false
    end
  )
);

alter table public.airveek_profiles enable row level security;
revoke all on public.airveek_profiles from public, anon, authenticated;
grant select on public.airveek_profiles to authenticated;
grant insert (user_id, display_name, avatar), update (display_name, avatar, updated_at) on public.airveek_profiles to authenticated;

create policy airveek_profiles_select_own on public.airveek_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy airveek_profiles_insert_own on public.airveek_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy airveek_profiles_update_own on public.airveek_profiles
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.airveek_save_profile(p_expected_user uuid, p_field text, p_value text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
  profile public.airveek_profiles;
begin
  if current_user_id is null or p_expected_user is distinct from current_user_id then
    raise exception 'Profile account mismatch' using errcode = '42501';
  end if;
  if p_field = 'name' and p_value is not null then
    insert into public.airveek_profiles (user_id, display_name) values (current_user_id, p_value)
      on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now()
      returning * into profile;
  elsif p_field = 'avatar' then
    insert into public.airveek_profiles (user_id, avatar) values (current_user_id, p_value)
      on conflict (user_id) do update set avatar = excluded.avatar, updated_at = now()
      returning * into profile;
  else
    raise exception 'Unknown profile field' using errcode = '22023';
  end if;
  return jsonb_build_object('display_name', profile.display_name, 'avatar', profile.avatar);
end $$;
revoke all on function public.airveek_save_profile(uuid, text, text) from public, anon, authenticated;
grant execute on function public.airveek_save_profile(uuid, text, text) to authenticated;

-- Internal lookup called only by the delete-account Edge Function after Auth verifies the JWT.
create function public.airveek_recent_delete_session(p_user uuid, p_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions as s
    where s.id = p_session and s.user_id = p_user
      and s.created_at >= now() - interval '5 minutes'
      and (s.not_after is null or s.not_after > now())
  );
$$;
revoke all on function public.airveek_recent_delete_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.airveek_recent_delete_session(uuid, uuid) to service_role;

-- Profiles cascade by user ID; legacy OTP records are keyed by normalized email.
create function airveek_auth.purge_deleted_user_codes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  normalized_email text := lower(btrim(old.email));
begin
  if normalized_email is not null and normalized_email <> '' then
    perform pg_advisory_xact_lock(198337, hashtext(normalized_email));
    delete from airveek_auth.challenges where email = normalized_email;
    delete from airveek_auth.wrong_guesses where email = normalized_email;
  end if;
  return old;
end;
$$;
revoke all on function airveek_auth.purge_deleted_user_codes() from public, anon, authenticated;

create trigger airveek_purge_deleted_user_codes
  after delete on auth.users for each row execute function airveek_auth.purge_deleted_user_codes();

commit;
