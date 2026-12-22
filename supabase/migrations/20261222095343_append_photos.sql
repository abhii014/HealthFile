-- Existing record and storage ownership policies still apply. Only append metadata
-- for new images already uploaded to the next numbered slots.
create function public.healthfile_check_photo_append()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  first_new integer := jsonb_array_length(old.files);
  total integer := jsonb_array_length(new.files);
  item jsonb;
begin
  if total <= first_new or total > 10 then
    raise exception 'Invalid photo count';
  end if;
  for i in 0..first_new-1 loop
    if new.files->i is distinct from old.files->i then
      raise exception 'Existing pages cannot be replaced';
    end if;
  end loop;
  for i in first_new..total-1 loop
    item := new.files->i;
    if (item->>'mime' in ('image/jpeg','image/png','image/webp')
        and item->'angle' = '0'::jsonb
        and item->>'sha256' ~ '^[0-9a-f]{64}$'
        and item - array['angle','mime','sha256'] = '{}'::jsonb) is not true then
      raise exception 'Invalid photo metadata';
    end if;
    if not exists (
      select 1 from storage.objects
      where bucket_id='healthfile-originals'
        and name=old.owner_id::text||'/'||old.id::text||'/'||i::text
    ) then
      raise exception 'Missing uploaded photo';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.healthfile_check_photo_append() from public, anon, authenticated;
create trigger healthfile_append_photos before update of files on public.healthfile_records
for each row execute function public.healthfile_check_photo_append();
grant update (files) on public.healthfile_records to authenticated;
