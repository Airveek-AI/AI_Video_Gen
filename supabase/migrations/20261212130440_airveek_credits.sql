begin;

-- Keep the ledger outside the Data API's exposed schemas.
create schema airveek_credits;
revoke all on schema airveek_credits from public, anon, authenticated;
grant usage on schema airveek_credits to authenticated;

create table airveek_credits.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount <> 0),
  reason text not null check (reason <> ''),
  created_at timestamptz not null default now(),
  constraint welcome_bonus_amount check (reason <> 'welcome_bonus' or amount = 10)
);
create index credit_ledger_by_user on airveek_credits.credit_ledger (user_id);
create unique index credit_ledger_welcome_once
  on airveek_credits.credit_ledger (user_id) where reason = 'welcome_bonus';

alter table airveek_credits.credit_ledger enable row level security;
revoke all on airveek_credits.credit_ledger from public, anon, authenticated;
grant select on airveek_credits.credit_ledger to authenticated;
create policy read_own_credits on airveek_credits.credit_ledger
  for select to authenticated using (user_id = (select auth.uid()));

-- Auth invokes this on confirmed account creation or later email confirmation.
-- It isn't callable through the Data API and accepts no client inputs.
create function airveek_credits.grant_welcome_bonus()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.email_confirmed_at is not null then
      return new;
    end if;
  end if;

  insert into airveek_credits.credit_ledger (user_id, amount, reason)
  values (new.id, 10, 'welcome_bonus')
  on conflict (user_id) where reason = 'welcome_bonus' do nothing;
  return new;
end;
$$;
revoke all on function airveek_credits.grant_welcome_bonus() from public, anon, authenticated;

create trigger airveek_welcome_bonus
  after insert or update of email_confirmed_at on auth.users
  for each row
  when (new.email_confirmed_at is not null and new.email is not null and new.deleted_at is null)
  execute function airveek_credits.grant_welcome_bonus();

-- Credit existing confirmed accounts without overwriting any balance.
insert into airveek_credits.credit_ledger (user_id, amount, reason)
select id, 10, 'welcome_bonus' from auth.users
where email_confirmed_at is not null and email is not null and deleted_at is null
on conflict (user_id) where reason = 'welcome_bonus' do nothing;

-- The caller's token and RLS both enforce ownership. The expected ID prevents
-- a mismatched browser session from returning another account's balance.
create function public.airveek_credit_balance(p_expected_user uuid)
returns bigint language plpgsql stable security invoker set search_path = '' as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null or p_expected_user is distinct from caller_id then
    raise exception 'Credit account mismatch' using errcode = '42501';
  end if;

  return (select coalesce(sum(amount), 0) from airveek_credits.credit_ledger where user_id = caller_id);
end;
$$;
revoke all on function public.airveek_credit_balance(uuid) from public, anon, authenticated;
grant execute on function public.airveek_credit_balance(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
