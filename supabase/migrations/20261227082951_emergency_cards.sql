-- One private, manually maintained emergency summary per profile, including Me.
-- QR codes have no public endpoint or stored token.
create table public.healthfile_emergency_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  member_id uuid,
  updated_at timestamptz not null default clock_timestamp(),
  display_name varchar(80) not null default '',
  blood varchar(3) not null default '' check (blood in ('','A+','A-','B+','B-','AB+','AB-','O+','O-')),
  allergies varchar(500) not null default '',
  conditions varchar(500) not null default '',
  medicines varchar(700) not null default '',
  contact_name varchar(80) not null default '',
  phone varchar(32) not null default '',
  other_name varchar(80) not null default '',
  other_phone varchar(32) not null default '',
  insurer varchar(120) not null default '',
  policy varchar(80) not null default '',
  constraint emergency_profile unique nulls not distinct (owner_id,member_id),
  constraint emergency_family_fk foreign key (owner_id,member_id)
    references public.healthfile_members(owner_id,id) on delete no action,
  check ((contact_name = '' and phone = '') or (btrim(contact_name) <> '' and phone ~ '^[+]?[0-9 ()-]{3,31}$' and phone ~ '[0-9]')),
  check ((other_name = '' and other_phone = '') or (btrim(other_name) <> '' and other_phone ~ '^[+]?[0-9 ()-]{3,31}$' and other_phone ~ '[0-9]')),
  check (btrim(display_name||blood||allergies||conditions||medicines||contact_name||other_name||insurer||policy) <> '')
);
alter table public.healthfile_emergency_cards enable row level security;
revoke all on public.healthfile_emergency_cards from public, anon, authenticated;
grant select, delete on public.healthfile_emergency_cards to authenticated;
grant insert (member_id,display_name,blood,allergies,conditions,medicines,contact_name,phone,other_name,other_phone,insurer,policy),
  update (display_name,blood,allergies,conditions,medicines,contact_name,phone,other_name,other_phone,insurer,policy)
  on public.healthfile_emergency_cards to authenticated;
create policy "Manage own emergency cards" on public.healthfile_emergency_cards
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create function public.healthfile_stamp_card() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.healthfile_stamp_card() from public, anon, authenticated;
create trigger healthfile_stamp_card before update on public.healthfile_emergency_cards
  for each row execute function public.healthfile_stamp_card();
