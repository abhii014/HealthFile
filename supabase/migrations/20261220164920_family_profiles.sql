-- Family members share the account login. A null member_id is the owner's own archive.
create table public.healthfile_members (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  name varchar(50) not null check (name = btrim(name) and name <> ''),
  relationship varchar(40) not null default '' check (relationship = btrim(relationship)),
  primary key (owner_id, id)
);
create unique index healthfile_member_names on public.healthfile_members (owner_id, lower(name));
alter table public.healthfile_members enable row level security;
revoke all on table public.healthfile_members from public, anon, authenticated;
grant select, delete on public.healthfile_members to authenticated;
grant insert (name, relationship), update (name, relationship) on public.healthfile_members to authenticated;
create policy "Manage own family profiles" on public.healthfile_members for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- The composite key prevents linking a record to another account's profile.
-- NO ACTION also blocks deletion while the member still has records.
alter table public.healthfile_records
  add column member_id uuid,
  add constraint healthfile_records_member_fk foreign key (owner_id, member_id)
    references public.healthfile_members (owner_id, id) on delete no action;
create index healthfile_records_member on public.healthfile_records (owner_id, member_id);
grant insert (member_id), update (member_id) on public.healthfile_records to authenticated;
