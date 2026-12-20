-- Dedicated HealthFile trial project. Stop rather than reuse a conflicting table or bucket.
create table public.healthfile_records (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  added date not null default current_date,
  created_at timestamptz not null default now(),
  title varchar(160) not null default '',
  kind text not null default '' check (kind in ('','Prescription','Lab report','Imaging','Other')),
  doctor varchar(160) not null default '',
  clinic varchar(160) not null default '',
  address varchar(160) not null default '',
  tags varchar(160) not null default '',
  document_date date,
  starred boolean not null default false,
  review boolean not null default true,
  files jsonb not null check (
    jsonb_typeof(files) = 'array' and jsonb_array_length(files) between 1 and 10
    and octet_length(files::text) <= 2048
  ),
  primary key (owner_id, id)
);
alter table public.healthfile_records enable row level security;
revoke all on public.healthfile_records from public, anon, authenticated;
grant select, delete on public.healthfile_records to authenticated;
grant insert (id, added, files) on public.healthfile_records to authenticated;
grant update (title, kind, doctor, clinic, address, tags, document_date, starred, review)
  on public.healthfile_records to authenticated;
create policy "HealthFile own records" on public.healthfile_records for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('healthfile-originals', 'healthfile-originals', false, 15728640,
  array['image/jpeg','image/png','image/webp','application/pdf']);

-- Each original lives at <user uuid>/<record uuid>/<page number>.
create policy "HealthFile own originals" on storage.objects for all to authenticated
  using (
    bucket_id = 'healthfile-originals'
    and split_part(name, '/', 1) = (select auth.uid())::text
  )
  with check (
    bucket_id = 'healthfile-originals'
    and split_part(name, '/', 1) = (select auth.uid())::text
    and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[0-9]$'
  );
