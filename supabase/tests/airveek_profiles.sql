-- Execute only against a test database. Every fixture is rolled back.
begin;
insert into auth.users(id,email) values
 ('11111111-1111-4111-8111-111111111111','a-profiles-test@example.invalid'),
 ('22222222-2222-4222-8222-222222222222','b-profiles-test@example.invalid');
insert into auth.sessions(id,user_id,created_at) values
 ('11111111-1111-4111-8111-111111111112','11111111-1111-4111-8111-111111111111',now()),
 ('11111111-1111-4111-8111-111111111113','11111111-1111-4111-8111-111111111111',now()-interval '6 minutes');
insert into airveek_auth.challenges(id,email,mode,network,issued_at,expires_at) values
 ('11111111-1111-4111-8111-111111111114','a-profiles-test@example.invalid','login','\x00',now(),now()+interval '5 minutes');
insert into airveek_auth.wrong_guesses(email,attempted_at) values ('a-profiles-test@example.invalid',now());

set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.airveek_save_profile('11111111-1111-4111-8111-111111111111','name','Airveek QA');
select public.airveek_save_profile('11111111-1111-4111-8111-111111111111','avatar','data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEALmk0mk0iIiIiIgBoSygABc6zbAAA');
do $$
begin
  if not exists(select from public.airveek_profiles where display_name='Airveek QA' and avatar like 'data:image/webp;%') then raise exception 'partial save lost another field'; end if;
  begin
    perform public.airveek_save_profile('22222222-2222-4222-8222-222222222222','name','Intruder');
    raise exception 'updated a different account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.airveek_save_profile('11111111-1111-4111-8111-111111111111','avatar','data:image/svg+xml;base64,dGVzdA==');
    raise exception 'accepted unsafe avatar';
  exception when check_violation then null;
  end;
  if has_function_privilege(current_user, 'public.airveek_recent_delete_session(uuid,uuid)', 'execute') then
    raise exception 'authenticated caller can access privileged lookup';
  end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$begin if exists(select from public.airveek_profiles) then raise exception 'read another account'; end if; end$$;
select public.airveek_save_profile('22222222-2222-4222-8222-222222222222','name','Other Account');
reset role;
do $$
begin
  if not public.airveek_recent_delete_session('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111112') then raise exception 'recent session not recognized'; end if;
  if public.airveek_recent_delete_session('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111113') then raise exception 'stale session accepted'; end if;
  if public.airveek_recent_delete_session('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111112') then raise exception 'another user session accepted'; end if;
  if has_table_privilege('anon','public.airveek_profiles','select') then raise exception 'anonymous access enabled'; end if;
end $$;
delete from auth.users where id='11111111-1111-4111-8111-111111111111';
do $$
begin
  if exists(select from public.airveek_profiles where user_id='11111111-1111-4111-8111-111111111111')
    or exists(select from auth.sessions where user_id='11111111-1111-4111-8111-111111111111')
    or exists(select from airveek_auth.challenges where email='a-profiles-test@example.invalid')
    or exists(select from airveek_auth.wrong_guesses where email='a-profiles-test@example.invalid') then
    raise exception 'account data left behind';
  end if;
  if not exists(select from public.airveek_profiles where display_name='Other Account') then raise exception 'deleted another profile'; end if;
end $$;
rollback;
