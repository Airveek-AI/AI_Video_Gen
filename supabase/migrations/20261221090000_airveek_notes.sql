begin;

-- Editor v3, phase A: notes. A change can be made of notes (point-and-comment in the editor): the editor sends a change spec
-- v2 (v, base, ops, notes, ask), and the worker writes a report of what happened to each note, saved with the version.
--   change_report: the per-note report and the version name, written by the worker just before the version is done
--   (airveek_set_report). Readable by the creator, like timeline. It stays on a done version; a failed, deleted or retried
--   video drops it, as the timeline.
--   airveek_change_spec_ok: now also accepts a spec v2, and a larger size for it. The size is measured on Postgres' own text
--   form of jsonb, which adds a space after every ':' and ','. A v2 spec of at most 10240 bytes of compact JSON (the Edge
--   Function's limit) comes to about 13 KB in that form, so its limit here is 16384. A v1 spec keeps its 10240.

alter table public.airveek_videos
  add column change_report jsonb
    check (change_report is null or (jsonb_typeof(change_report) = 'object' and octet_length(change_report::text) <= 16384));
grant select (change_report) on public.airveek_videos to authenticated;

-- The column limit of the spec follows (the constraint was made without a name: <table>_<column>_check).
alter table public.airveek_videos drop constraint airveek_videos_change_spec_check;
alter table public.airveek_videos add constraint airveek_videos_change_spec_check
  check (change_spec is null or (jsonb_typeof(change_spec) = 'object'
    and octet_length(change_spec::text) <= case when change_spec->'v' = '2'::jsonb then 16384 else 10240 end));

-- Internal: a change spec the editor can send. The Edge Function checks every field; the engine checks the meaning.
--   v 1: exactly v, base, ops and ask; v 1; base 16 hex; 0-20 ops, each an object; ask null or an object; at least one op or
--        an ask (as before).
--   v 2: exactly v, base, ops, notes and ask; base 16 hex; ask null; 0-20 ops, each an object that names a note (n0-n99);
--        1-20 notes, each an object with an id (n0-n99, unique), a text of 1-280 characters (n0, the chat box, up to 1000), a boolean ai (at most 10 notes
--        with ai true); at least one op or one note for the AI.
create or replace function public.airveek_change_spec_ok(p_spec jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p_spec is null or jsonb_typeof(p_spec) <> 'object'
     or octet_length(p_spec::text) > (case when p_spec->'v' = '2'::jsonb then 16384 else 10240 end) then
    return false;
  end if;
  if jsonb_typeof(p_spec->'base') is distinct from 'string' or p_spec->>'base' !~ '^[0-9a-f]{16}$' then
    return false;
  end if;
  if jsonb_typeof(p_spec->'ops') is distinct from 'array' or jsonb_array_length(p_spec->'ops') > 20 then
    return false;
  end if;
  if exists (select 1 from jsonb_array_elements(p_spec->'ops') as e(op) where jsonb_typeof(e.op) <> 'object') then
    return false;
  end if;

  if p_spec->'v' = '1'::jsonb then
    if (select array_agg(k order by k) from jsonb_object_keys(p_spec) as k) is distinct from array['ask', 'base', 'ops', 'v'] then
      return false;
    end if;
    if jsonb_typeof(p_spec->'ask') not in ('null', 'object') then
      return false;
    end if;
    return not (jsonb_array_length(p_spec->'ops') = 0 and jsonb_typeof(p_spec->'ask') = 'null');
  end if;

  if p_spec->'v' = '2'::jsonb then
    if (select array_agg(k order by k) from jsonb_object_keys(p_spec) as k) is distinct from array['ask', 'base', 'notes', 'ops', 'v'] then
      return false;
    end if;
    if jsonb_typeof(p_spec->'ask') is distinct from 'null' then
      return false;
    end if;
    if jsonb_typeof(p_spec->'notes') is distinct from 'array' or jsonb_array_length(p_spec->'notes') not between 1 and 20 then
      return false;
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_spec->'notes') as n(note)
      where jsonb_typeof(n.note) <> 'object'
        or jsonb_typeof(n.note->'id') is distinct from 'string' or n.note->>'id' !~ '^n[0-9]{1,2}$'
        or jsonb_typeof(n.note->'text') is distinct from 'string' or char_length(btrim(n.note->>'text')) < 1
        or char_length(n.note->>'text') > case when n.note->>'id' = 'n0' then 1000 else 280 end
        or jsonb_typeof(n.note->'ai') is distinct from 'boolean'
    ) then
      return false;
    end if;
    if (select count(distinct n.note->>'id') from jsonb_array_elements(p_spec->'notes') as n(note)) <> jsonb_array_length(p_spec->'notes') then
      return false;
    end if;
    if (select count(*) from jsonb_array_elements(p_spec->'notes') as n(note) where n.note->'ai' = 'true'::jsonb) > 10 then
      return false;
    end if;
    -- Every op names one of the notes.
    if exists (
      select 1 from jsonb_array_elements(p_spec->'ops') as e(op)
      where jsonb_typeof(e.op->'note') is distinct from 'string'
        or not exists (select 1 from jsonb_array_elements(p_spec->'notes') as n(note) where n.note->>'id' = e.op->>'note')
    ) then
      return false;
    end if;
    return jsonb_array_length(p_spec->'ops') > 0
      or exists (select 1 from jsonb_array_elements(p_spec->'notes') as n(note) where n.note->'ai' = 'true'::jsonb);
  end if;

  return false;
end $$;

-- Internal: a per-note report the web can show (the engine's work/report.json). v 1; name 1-32 characters; at most 21 notes,
-- each exactly id (n0-n99), status (applied, partly or skipped), why (at most 120 characters) and kind; extra (optional) at
-- most 140 characters; no control characters; at most 8192 bytes of Postgres' text form.
create function public.airveek_report_ok(p_report jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if p_report is null or jsonb_typeof(p_report) is distinct from 'object' or octet_length(p_report::text) > 8192 then
    return false;
  end if;
  if exists (select 1 from jsonb_object_keys(p_report) as k where k not in ('v', 'name', 'notes', 'extra')) then
    return false;
  end if;
  if p_report->'v' is distinct from '1'::jsonb then
    return false;
  end if;
  if jsonb_typeof(p_report->'name') is distinct from 'string' or char_length(p_report->>'name') not between 1 and 32
     or p_report->>'name' ~ '[[:cntrl:]]' then
    return false;
  end if;
  if p_report ? 'extra' and (jsonb_typeof(p_report->'extra') is distinct from 'string' or char_length(p_report->>'extra') > 140
     or p_report->>'extra' ~ '[[:cntrl:]]') then
    return false;
  end if;
  if jsonb_typeof(p_report->'notes') is distinct from 'array' or jsonb_array_length(p_report->'notes') > 21 then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_array_elements(p_report->'notes') as n(note)
    where jsonb_typeof(n.note) is distinct from 'object'
      or exists (select 1 from jsonb_object_keys(n.note) as k where k not in ('id', 'status', 'why', 'kind'))
      or jsonb_typeof(n.note->'id') is distinct from 'string' or n.note->>'id' !~ '^n[0-9]{1,2}$'
      or jsonb_typeof(n.note->'status') is distinct from 'string' or n.note->>'status' not in ('applied', 'partly', 'skipped')
      or jsonb_typeof(n.note->'why') is distinct from 'string' or char_length(n.note->>'why') > 120 or n.note->>'why' ~ '[[:cntrl:]]'
      or jsonb_typeof(n.note->'kind') is distinct from 'string'
      or n.note->>'kind' not in ('captions', 'text', 'zoom', 'cut', 'music', 'sfx', 'picture', 'other')
  );
end $$;

-- Worker: the report of the change it is making, saved just before it completes. Only while the video is processing and
-- the claim is the worker's; otherwise nothing is written. invalid_request when the report is not one the web can show.
create function public.airveek_set_report(p_video uuid, p_claim uuid, p_report jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.airveek_report_ok(p_report), false) then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.airveek_videos set change_report = p_report, updated_at = now()
  where id = p_video and claim = p_claim and status = 'processing';
end $$;

-- A video that ends, fails or is deleted drops its draft picture. A video queued again after a lost lease also drops its
-- questions and the answers to them, so the next worker asks again. The timeline and strip are saved just before done,
-- so done keeps them; failing, deleting and a lost lease drop them. The change report goes with them (done keeps it).
create or replace function public.airveek_videos_reset_preview()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'failed', 'deleting') then
    new.preview := null;
    new.preview_at := null;
  end if;
  if new.status in ('failed', 'deleting') then
    new.timeline := null;
    new.strip := null;
    new.change_report := null;
  end if;
  if old.status = 'processing' and new.status = 'queued' then
    new.preview := null;
    new.preview_at := null;
    new.questions := null;
    new.feel_question := null;
    new.answers := new.answers - 'q1' - 'q2' - 'q3' - 'feel';
    new.timeline := null;
    new.strip := null;
    new.change_report := null;
  end if;
  return new;
end $$;

revoke all on function public.airveek_change_spec_ok(jsonb) from public, anon, authenticated;
revoke all on function public.airveek_report_ok(jsonb) from public, anon, authenticated;
revoke all on function public.airveek_set_report(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.airveek_videos_reset_preview() from public, anon, authenticated;
grant execute on function public.airveek_set_report(uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
