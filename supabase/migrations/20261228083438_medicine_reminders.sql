-- One schedule per saved medicine and sign-in. No copied prescription or contact details.
create table public.healthfile_reminders (
  owner_id uuid not null default auth.uid(),
  session_id uuid not null default ((auth.jwt()->>'session_id')::uuid),
  record_id uuid not null,
  slot smallint not null check(slot between 0 and 49),
  start_on date not null check(isfinite(start_on)),
  end_on date check(isfinite(end_on) and end_on >= start_on),
  zone text not null check(length(zone) between 1 and 80),
  times text[] not null check (
    array_ndims(times) = 1 and cardinality(times) between 1 and 6 and
    array_position(times,null) is null and
    array_to_string(times,',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9]){0,5}$'
  ),
  endpoint text not null check(length(endpoint) <= 2048 and
    endpoint ~ '^https://(fcm\.googleapis\.com/(fcm/send|wp)|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com/wpush/v[12])/[A-Za-z0-9_:.=-]+$'),
  last_local timestamp,
  ticket uuid,
  ticket_until timestamptz,
  primary key (owner_id, session_id, record_id, slot),
  foreign key (owner_id, record_id) references public.healthfile_records(owner_id,id) on delete cascade
);
create index healthfile_reminders_record on public.healthfile_reminders(owner_id,record_id);
alter table public.healthfile_reminders enable row level security;
revoke all on public.healthfile_reminders from public, anon, authenticated;
grant select(owner_id,session_id,record_id,slot,start_on,end_on,zone,times,endpoint), delete
  on public.healthfile_reminders to authenticated;
grant insert (record_id,slot,start_on,end_on,zone,times,endpoint),
      update (start_on,end_on,zone,times,endpoint) on public.healthfile_reminders to authenticated;
create policy reminder_session on public.healthfile_reminders for all to authenticated
  using (owner_id = (select auth.uid()) and session_id = (select (auth.jwt()->>'session_id')::uuid))
  with check (owner_id = (select auth.uid()) and session_id = (select (auth.jwt()->>'session_id')::uuid)
    and exists (select 1 from public.healthfile_records r
      where r.owner_id = healthfile_reminders.owner_id and r.id = record_id
      and r.trashed_at is null and r.entries->slot::int->>'kind' = 'medicine'));

-- Validate even direct API writes. A bad timezone must never block another device's job.
create function healthfile_private.validate_schedule() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.zone)
     or cardinality(new.times) <> (select count(distinct t) from unnest(new.times) t)
  then raise exception 'Invalid schedule'; end if;
  new.ticket := null;
  new.ticket_until := null;
  return new;
end $$;
revoke all on function healthfile_private.validate_schedule() from public, anon, authenticated;
create trigger validate_schedule before insert or update of zone,times,start_on,end_on,endpoint
on public.healthfile_reminders for each row execute function healthfile_private.validate_schedule();

-- Confirm against the exact saved member and entry under a lock, including edits on another device.
create function public.healthfile_save_reminder(
  record_key uuid, person_key uuid, entry_index integer, expected jsonb, first_day date,
  last_day date, timezone_name text, clock_times text[], push_url text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.healthfile_records r
  where r.owner_id = auth.uid() and r.id = record_key and r.trashed_at is null
    and r.member_id is not distinct from person_key and r.entries->entry_index = expected
    and expected->>'kind' = 'medicine' for share;
  if not found then raise exception 'Refresh the medicine before setting a reminder'; end if;
  insert into public.healthfile_reminders(record_id,slot,start_on,end_on,zone,times,endpoint)
  values(record_key,entry_index,first_day,last_day,timezone_name,clock_times,push_url)
  on conflict (owner_id,session_id,record_id,slot) do update set
    start_on=excluded.start_on,end_on=excluded.end_on,zone=excluded.zone,
    times=excluded.times,endpoint=excluded.endpoint;
end $$;
revoke all on function public.healthfile_save_reminder(uuid,uuid,integer,jsonb,date,date,text,text[],text) from public,anon;
grant execute on function public.healthfile_save_reminder(uuid,uuid,integer,jsonb,date,date,text,text[],text) to authenticated;

-- Remove only affected reminders, across all sign-ins, on moves, edits and binning.
create function healthfile_private.cancel_changed_medicines() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() <> old.owner_id then raise exception 'Invalid owner'; end if;
  delete from public.healthfile_reminders m where m.owner_id=old.owner_id and m.record_id=old.id
    and (new.trashed_at is not null or old.member_id is distinct from new.member_id
         or old.entries->m.slot::int is distinct from new.entries->m.slot::int);
  return new;
end $$;
revoke all on function healthfile_private.cancel_changed_medicines() from public,anon,authenticated;
create trigger cancel_changed_medicines after update of entries,member_id,trashed_at on public.healthfile_records
for each row execute function healthfile_private.cancel_changed_medicines();

-- Mark a wall-clock minute once, including when clocks repeat. No notifications for missed times.
create function healthfile_private.dispatch_reminders() returns void
language plpgsql security invoker set search_path = '' as $$
declare
  batch uuid := gen_random_uuid();
begin
  delete from public.healthfile_reminders m
    where m.end_on < (now() at time zone m.zone)::date or not exists (
      select 1 from auth.sessions s where s.id = m.session_id and s.user_id = m.owner_id
      and (s.not_after is null or s.not_after > now())
    );
  update public.healthfile_reminders m set
    last_local=date_trunc('minute',now() at time zone m.zone),
    ticket=batch,ticket_until=now()+interval '60 seconds'
    where (now() at time zone m.zone)::date >= m.start_on
    and to_char(now() at time zone m.zone,'HH24:MI') = any(m.times)
    and (m.last_local is null or m.last_local < date_trunc('minute',now() at time zone m.zone));
  if found then
    perform net.http_post(
      url := 'https://kbbygsokcqmsltfrasyc.supabase.co/functions/v1/medicine-reminders',
      headers := jsonb_build_object('Content-Type','application/json','X-Reminder-Ticket',batch::text),
      body := '{}'::jsonb, timeout_milliseconds := 30000
    );
  end if;
end $$;
revoke all on function healthfile_private.dispatch_reminders() from public,anon,authenticated;

-- Only a one-time ticket issued by the scheduler can select push destinations.
create function public.healthfile_claim_reminders(batch_ticket uuid) returns table(push_url text)
language sql volatile security invoker set search_path = '' as $$
  with claimed as (
    update public.healthfile_reminders set ticket=null, ticket_until=null
    where ticket=batch_ticket and ticket_until > clock_timestamp() returning endpoint
  ) select distinct endpoint from claimed;
$$;
revoke all on function public.healthfile_claim_reminders(uuid) from public,anon,authenticated;
grant execute on function public.healthfile_claim_reminders(uuid) to service_role;
grant select,update,delete on public.healthfile_reminders to service_role;
-- Keep expired endpoints out of URL logs as well as the UI.
create function public.healthfile_retire_endpoint(expired_url text) returns void
language sql volatile security invoker set search_path = '' as $$
  delete from public.healthfile_reminders where endpoint=expired_url;
$$;
revoke all on function public.healthfile_retire_endpoint(text) from public,anon,authenticated;
grant execute on function public.healthfile_retire_endpoint(text) to service_role;
select cron.schedule('healthfile-medicine-reminders','* * * * *','select healthfile_private.dispatch_reminders()');
