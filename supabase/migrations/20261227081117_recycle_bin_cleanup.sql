-- The scheduler can only dispatch files belonging to irreversibly closed records.
-- Never put a service key in the HTTP queue, job definition, or repository.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema healthfile_private;
revoke all on schema healthfile_private from public, anon, authenticated;
create table healthfile_private.cleanup_batch (
  ticket uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '2 minutes',
  paths text[] not null
);
alter table healthfile_private.cleanup_batch enable row level security;
revoke all on healthfile_private.cleanup_batch from public, anon, authenticated;
grant usage on schema healthfile_private to service_role;
grant select, delete on healthfile_private.cleanup_batch to service_role;

create function public.healthfile_take_batch(batch_ticket uuid) returns text[]
language sql volatile security invoker set search_path = '' as $$
  delete from healthfile_private.cleanup_batch
  where ticket = batch_ticket and expires_at > clock_timestamp()
  returning paths;
$$;
revoke all on function public.healthfile_take_batch(uuid) from public, anon, authenticated;
grant execute on function public.healthfile_take_batch(uuid) to service_role;

create function healthfile_private.clean_bin() returns void
language plpgsql security invoker set search_path = '' as $$
declare
  batch uuid;
begin
  delete from healthfile_private.cleanup_batch where expires_at <= now();
  update public.healthfile_records set purge_requested = true
    where not purge_requested and trashed_at <= now() - interval '720 hours';

  -- Only finish rows after Storage confirms the originals are gone.
  delete from public.healthfile_records r
    where r.purge_requested and not exists (
      select 1 from storage.objects o where o.bucket_id = 'healthfile-originals'
      and o.name like r.owner_id::text || '/' || r.id::text || '/%'
    );

  insert into healthfile_private.cleanup_batch(paths)
    select array_agg(p.name) from (
      select o.name from public.healthfile_records r
      join storage.objects o on o.bucket_id = 'healthfile-originals'
        and o.name like r.owner_id::text || '/' || r.id::text || '/%'
      where r.purge_requested
      order by r.trashed_at, o.name limit 100
    ) p having count(*) > 0
    returning ticket into batch;

  if batch is not null then
    perform net.http_post(
      url := 'https://kbbygsokcqmsltfrasyc.supabase.co/functions/v1/clean-bin',
      headers := jsonb_build_object('Content-Type','application/json','X-Cleanup-Ticket',batch::text),
      body := '{}'::jsonb, timeout_milliseconds := 30000
    );
  end if;
end;
$$;
revoke all on function healthfile_private.clean_bin() from public, anon, authenticated;
select cron.schedule('healthfile-clean-bin', '*/10 * * * *', 'select healthfile_private.clean_bin()');
