-- Keep each record and its original files together during the recovery window.
alter table public.healthfile_records
  add column trashed_at timestamptz,
  add column purge_requested boolean not null default false,
  add constraint healthfile_purge_only_from_bin check (not purge_requested or trashed_at is not null);
create index healthfile_bin_expiry on public.healthfile_records(trashed_at)
  where trashed_at is not null;

revoke delete on public.healthfile_records from authenticated;
grant update (trashed_at, purge_requested) on public.healthfile_records to authenticated;

create function public.healthfile_guard_bin() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.trashed_at is null and new.trashed_at is null and not new.purge_requested then
    return new;
  end if;
  if old.purge_requested or
    (to_jsonb(new) - array['trashed_at','purge_requested']) is distinct from
    (to_jsonb(old) - array['trashed_at','purge_requested']) then
    raise exception 'Restore this record before editing it';
  end if;
  if old.trashed_at is null and not new.purge_requested then
    if old.files @> '[{"removing":true}]'::jsonb then
      raise exception 'Finish the pending photo removal first';
    end if;
    -- A device clock (or an arbitrary client value) must never shorten retention.
    new.trashed_at := clock_timestamp();
  elsif new.purge_requested and new.trashed_at = old.trashed_at then
    return new;
  elsif new.trashed_at is not null or new.purge_requested
    or old.trashed_at <= clock_timestamp() - interval '720 hours' then
    raise exception 'Recovery period ended or record changed';
  end if;
  return new;
end;
$$;
revoke all on function public.healthfile_guard_bin() from public, anon, authenticated;
create trigger healthfile_guard_bin before update on public.healthfile_records
  for each row execute function public.healthfile_guard_bin();

-- A cached older app may still try to erase originals before deleting a row.
-- Allow failed-upload cleanup and the existing reserved single-photo removal only.
create policy "Protect attached HealthFile originals" on storage.objects
as restrictive for delete to authenticated using (
  bucket_id <> 'healthfile-originals' or not exists (
    select 1 from public.healthfile_records r
    cross join lateral jsonb_array_elements(r.files) with ordinality f(item, n)
    where r.owner_id = (select auth.uid())
      and r.id::text = split_part(storage.objects.name,'/',2)
      and coalesce(f.item->>'slot',(f.n-1)::text) = split_part(storage.objects.name,'/',3)
      and (r.trashed_at is not null or f.item->'removing' is distinct from 'true'::jsonb)
  )
);
