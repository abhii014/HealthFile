-- Reviewed transcriptions follow the same owner policy and lifecycle as the original record.
alter table public.healthfile_records
  add column entries jsonb not null default '[]'::jsonb
  check (jsonb_typeof(entries) = 'array' and jsonb_array_length(entries) <= 50
    and octet_length(entries::text) <= 65536);
grant update (entries) on public.healthfile_records to authenticated;
