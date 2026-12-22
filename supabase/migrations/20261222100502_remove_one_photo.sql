-- After the first removal, display positions no longer identify storage objects.
-- New photos get unique names, so a retried deletion cannot delete a replacement.
create policy "HealthFile unique photo uploads" on storage.objects
for insert to authenticated with check (
  bucket_id = 'healthfile-originals'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}$'
  and exists (
    select 1 from public.healthfile_records r
    where r.owner_id = (select auth.uid())
      and r.id::text = split_part(storage.objects.name, '/', 2)
      and r.files->0 ? 'slot'
  )
);

create or replace function public.healthfile_check_photo_append()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  n integer := jsonb_array_length(old.files);
  total integer := jsonb_array_length(new.files);
  prefix text := old.owner_id::text||'/'||old.id::text||'/';
  item jsonb;
  key_name text;
  pending integer := -1;
  keep jsonb := '[]'::jsonb;
  keyed boolean := old.files->0 ? 'slot';
begin
  for i in 0..n-1 loop
    item := old.files->i;
    if item->'removing' = 'true'::jsonb then
      pending := i;
    else
      keep := keep || jsonb_build_array(item || jsonb_build_object('slot',coalesce(item->>'slot',i::text)));
    end if;
  end loop;

  -- Reserve one exact image before calling the Storage API. A failed request
  -- can resume, but no other change to the file list may race this one.
  if pending >= 0 then
    key_name := coalesce(old.files->pending->>'slot',pending::text);
    if n < 2 or total <> n-1 or new.files is distinct from keep
      or exists (select 1 from storage.objects where bucket_id='healthfile-originals' and name=prefix||key_name) then
      raise exception 'Finish the pending photo removal first';
    end if;
    return new;
  end if;
  if total = n and n > 1 then
    for i in 0..n-1 loop
      item := old.files->i;
      if item->>'mime' in ('image/jpeg','image/png','image/webp')
        and new.files = jsonb_set(old.files,array[i::text],item || '{"removing":true}'::jsonb) then
        return new;
      end if;
    end loop;
  end if;
  if total <= n or total > 10 then raise exception 'Invalid photo count'; end if;
  for i in 0..n-1 loop
    if new.files->i is distinct from old.files->i then
      raise exception 'Existing pages cannot be replaced';
    end if;
  end loop;
  for i in n..total-1 loop
    item := new.files->i;
    if (item->>'mime' in ('image/jpeg','image/png','image/webp')
        and item->'angle' = '0'::jsonb
        and item->>'sha256' ~ '^[0-9a-f]{64}$'
        and item - array['angle','mime','sha256','slot'] = '{}'::jsonb) is not true then
      raise exception 'Invalid photo metadata';
    end if;
    if keyed then
      key_name := item->>'slot';
      if (key_name ~ '^[a-f0-9-]{36}$') is not true
        or (select count(*) from jsonb_array_elements(new.files) as f where f->>'slot'=key_name) <> 1 then
        raise exception 'Invalid photo key';
      end if;
    else
      if item ? 'slot' then raise exception 'Invalid photo key'; end if;
      key_name := i::text;
    end if;
    if not exists (select 1 from storage.objects where bucket_id='healthfile-originals' and name=prefix||key_name) then
      raise exception 'Missing uploaded photo';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.healthfile_check_photo_append() from public, anon, authenticated;
