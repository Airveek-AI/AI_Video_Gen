-- Integration regression test. Uses only synthetic accounts and rolls back all changes.
begin;

insert into auth.users (id, email, email_confirmed_at)
values ('00000000-0000-4000-8000-00000000c001', 'credits-new@example.invalid', now()),
       ('00000000-0000-4000-8000-00000000c002', 'credits-pending@example.invalid', null);

do $$
begin
  if (select sum(amount) from airveek_credits.credit_ledger where user_id = '00000000-0000-4000-8000-00000000c001') is distinct from 10 then
    raise exception 'Confirmed signup did not receive exactly 10 credits';
  end if;
  if exists (select 1 from airveek_credits.credit_ledger where user_id = '00000000-0000-4000-8000-00000000c002') then
    raise exception 'Unconfirmed signup received credits';
  end if;
end;
$$;

update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-00000000c002';
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-00000000c001';
insert into airveek_credits.credit_ledger (user_id, amount, reason)
values ('00000000-0000-4000-8000-00000000c001', 10, 'welcome_bonus')
on conflict (user_id) where reason = 'welcome_bonus' do nothing;

-- Simulate a future debit; reads and duplicate grants must not reset the balance.
insert into airveek_credits.credit_ledger (user_id, amount, reason)
values ('00000000-0000-4000-8000-00000000c001', -3, 'test_debit');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c001', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c001","role":"authenticated"}', true);
do $$
begin
  if public.airveek_credit_balance('00000000-0000-4000-8000-00000000c001') <> 7 then
    raise exception 'Incorrect owner balance';
  end if;
  if exists (select 1 from airveek_credits.credit_ledger where user_id = '00000000-0000-4000-8000-00000000c002') then
    raise exception 'Another account’s ledger is visible';
  end if;
  begin
    perform public.airveek_credit_balance('00000000-0000-4000-8000-00000000c002');
    raise exception 'A mismatched account can call balance';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into airveek_credits.credit_ledger (user_id, amount, reason)
    values ('00000000-0000-4000-8000-00000000c001', 20, 'unauthorized');
    raise exception 'Authenticated client can modify its credits';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

set local role anon;
do $$
begin
  begin
    perform public.airveek_credit_balance('00000000-0000-4000-8000-00000000c001');
    raise exception 'Anonymous client can read balances';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
begin
  if (select sum(amount) from airveek_credits.credit_ledger where user_id = '00000000-0000-4000-8000-00000000c002') is distinct from 10 then
    raise exception 'Later confirmation did not receive exactly 10 credits';
  end if;
end;
$$;

delete from auth.users where id = '00000000-0000-4000-8000-00000000c001';
do $$
begin
  if exists (select 1 from airveek_credits.credit_ledger where user_id = '00000000-0000-4000-8000-00000000c001') then
    raise exception 'Deleting an account did not remove its ledger';
  end if;
end;
$$;
rollback;
