-- Run against an isolated database with the migration applied, never production.
begin;
do $test$
declare
  alice text := 'alice-code@example.test';
  bob text := 'bob-code@example.test';
  fresh uuid := gen_random_uuid();
  alice_id uuid := gen_random_uuid();
  old_id uuid;
  answer jsonb;
  d text := repeat('a', 64);
  wrong text := repeat('b', 64);
begin
  assert not has_function_privilege('anon', 'public.airveek_code_reserve(uuid,text,text,text,integer,text)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.airveek_code_consume(uuid,text)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.airveek_code_account(text)', 'EXECUTE');
  assert has_function_privilege('service_role', 'public.airveek_code_consume(uuid,text)', 'EXECUTE');
  assert public.airveek_code_reserve(alice_id, alice, 'login', d, 120, d)->>'result' = 'reserved';
  assert public.airveek_code_reserve(fresh, alice, 'login', d, 120, d)->>'result' = 'cooldown';
  for i in 1..3 loop
    update airveek_auth.challenges set issued_at = issued_at - interval '61 seconds' where email = alice;
    old_id := alice_id;
    alice_id := gen_random_uuid();
    assert public.airveek_code_reserve(alice_id, alice, 'login', d, 120, d)->>'result' = 'reserved';
    assert public.airveek_code_consume(old_id, d)->>'result' = 'invalid';
  end loop;
  update airveek_auth.challenges set issued_at = issued_at - interval '61 seconds' where email = alice;
  assert public.airveek_code_reserve(gen_random_uuid(), alice, 'login', d, 120, d)->>'result' = 'address_limit';
  assert public.airveek_code_reserve(fresh, bob, 'signup', d, 120, d)->>'result' = 'reserved';
  assert public.airveek_code_reserve(gen_random_uuid(), 'other@example.test', 'login', d, 5, d)->>'result' = 'capacity';
  answer := public.airveek_code_consume(fresh, d);
  assert answer->>'result' = 'verified' and answer->>'email' = bob and answer->>'mode' = 'signup';
  assert public.airveek_code_consume(fresh, d)->>'result' = 'invalid';
  for i in 1..5 loop
    assert public.airveek_code_consume(alice_id, wrong)->>'result' = 'invalid';
  end loop;
  assert public.airveek_code_consume(alice_id, d)->>'result' = 'attempt_limit';
  update airveek_auth.challenges set issued_at = issued_at - interval '2 hours' where email = alice;
  fresh := gen_random_uuid();
  assert public.airveek_code_reserve(fresh, alice, 'signup', d, 120, d)->>'result' = 'reserved';
  assert public.airveek_code_consume(fresh, d)->>'result' = 'attempt_limit';
  update airveek_auth.wrong_guesses set attempted_at = attempted_at - interval '901 seconds' where email = alice;
  update airveek_auth.challenges set expires_at = clock_timestamp() - interval '1 second' where id = fresh;
  assert public.airveek_code_consume(fresh, d)->>'result' = 'invalid';
  for i in 1..12 loop
    assert public.airveek_code_reserve(gen_random_uuid(), 'network-' || i || '@example.test', 'login', d, 120, wrong)->>'result' = 'reserved';
  end loop;
  assert public.airveek_code_reserve(gen_random_uuid(), 'cap@example.test', 'login', d, 120, wrong)->>'result' = 'network_limit';
  assert public.airveek_code_reserve(gen_random_uuid(), 'cap@example.test', 'login', d, 120, repeat('c',64))->>'result' = 'reserved';
  perform airveek_auth.prune();
  assert (select digest is null from airveek_auth.challenges where id = fresh);
end;
$test$;
rollback;
