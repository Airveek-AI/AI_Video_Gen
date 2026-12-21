-- No limits on own styles, for everyone: any number kept, any number a day, several made at once, any number of tries.
-- Redefines the three functions from 20261222090000_airveek_own_styles.sql with the limit checks removed. Same
-- signatures, return types and security settings, so the existing grants stay. The per-template lock
-- (template_busy in airveek_template_run) and the size / name / link checks are not touched.

begin;

create or replace function public.airveek_own_limits(p_user uuid, p_retry boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- No limits any more. Kept so callers keep working.
  return;
end $$;

create or replace function public.airveek_own_style_start(p_user uuid, p_template uuid)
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
  insert into public.airveek_template_runs (template_id, kind, created_by, owner, created_at)
  values (tpl.id, 'extract', p_user, p_user, clock_timestamp())
  returning id into new_run;
  update public.airveek_templates set updated_at = now() where id = tpl.id;
  return new_run;
end $$;

create or replace function public.airveek_own_style_retry(p_user uuid, p_template uuid)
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
  if last_run.reference_url is null and (tpl.reference_path is null or tpl.reference_removed_at is not null) then
    raise exception 'no_reference' using errcode = 'P0001';
  end if;
  insert into public.airveek_template_runs (template_id, kind, created_by, owner, reference_url, link_site, created_at)
  values (tpl.id, 'extract', p_user, p_user, last_run.reference_url, last_run.link_site, clock_timestamp())
  returning id into new_run;
  update public.airveek_templates set updated_at = now() where id = tpl.id;
  return new_run;
end $$;

commit;
