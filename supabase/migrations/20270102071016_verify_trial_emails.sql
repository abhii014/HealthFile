-- Apply after enabling Confirm Email. Snapshot only pre-confirmation accounts.
-- Google must attest the same address. Never trust client-editable user metadata.
create schema healthfile_verification;
revoke all on schema healthfile_verification from public, anon, authenticated;
grant usage on schema healthfile_verification to authenticated;

create table healthfile_verification.trial_accounts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  mailbox bytea,
  required_at timestamptz not null default now(),
  verified_at timestamptz
);
alter table healthfile_verification.trial_accounts enable row level security;
revoke all on healthfile_verification.trial_accounts from public, anon, authenticated;

insert into healthfile_verification.trial_accounts (owner_id, mailbox)
select u.id, sha256(convert_to(lower(u.email), 'UTF8'))
from auth.users u
where u.deleted_at is null and u.email is not null
  and u.email_confirmed_at is not null and u.confirmation_sent_at is null
  and exists (select 1 from auth.identities i where i.user_id=u.id and i.provider='email')
  and not exists (
    select 1 from auth.identities i where i.user_id=u.id and i.provider='google'
      and i.identity_data->>'email_verified'='true'
      and lower(i.identity_data->>'email')=lower(u.email)
  );

-- Reject old sessions even after the mailbox owner finishes the reset.
-- The recovery tab itself never gets access to the archive.
create function healthfile_verification.ready() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not exists (
    select 1 from healthfile_verification.trial_accounts t
    where t.owner_id=auth.uid() and (t.verified_at is null or not exists (
      select 1 from auth.sessions s
      where s.user_id=t.owner_id and s.id=(auth.jwt()->>'session_id')::uuid
        and s.created_at > t.verified_at and (s.not_after is null or s.not_after > now())
    ))
  )
$$;

-- The implicit recovery flow supplies a server-signed OTP authentication method.
-- Auth consumes the recovery token on click but clears recovery_sent_at on
-- password replacement, which also closes all other sessions. Never write auth.*.
create function healthfile_verification.finish() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from healthfile_verification.trial_accounts
                 where owner_id=auth.uid() and verified_at is null) then
    return auth.uid() is not null;
  end if;
  update healthfile_verification.trial_accounts t
  set verified_at=clock_timestamp(), mailbox=null
  from auth.users u join auth.sessions s on s.user_id=u.id
  where t.owner_id=auth.uid() and u.id=t.owner_id and t.verified_at is null
    and t.mailbox=sha256(convert_to(lower(u.email), 'UTF8'))
    and u.email_confirmed_at is not null and u.recovery_sent_at is null
    and s.id=(auth.jwt()->>'session_id')::uuid and s.created_at>t.required_at
    and (s.not_after is null or s.not_after>now())
    and exists (select 1 from jsonb_array_elements(auth.jwt()->'amr') m
                where m->>'method' in ('otp','recovery'));
  return found;
end
$$;
revoke all on function healthfile_verification.ready(), healthfile_verification.finish() from public, anon;
grant execute on function healthfile_verification.ready(), healthfile_verification.finish() to authenticated;

create function public.healthfile_email_ready() returns boolean
language sql stable security invoker set search_path = '' as $$
  select healthfile_verification.ready()
$$;
create function public.healthfile_finish_verification() returns boolean
language sql volatile security invoker set search_path = '' as $$
  select healthfile_verification.finish()
$$;
revoke all on function public.healthfile_email_ready(), public.healthfile_finish_verification() from public, anon;
grant execute on function public.healthfile_email_ready(), public.healthfile_finish_verification() to authenticated;

-- AND these checks with all existing owner and session policies.
create policy require_email on public.healthfile_records as restrictive for all to authenticated
  using ((select healthfile_verification.ready())) with check ((select healthfile_verification.ready()));
create policy require_email on public.healthfile_members as restrictive for all to authenticated
  using ((select healthfile_verification.ready())) with check ((select healthfile_verification.ready()));
create policy require_email on public.healthfile_emergency_cards as restrictive for all to authenticated
  using ((select healthfile_verification.ready())) with check ((select healthfile_verification.ready()));
create policy require_email on public.healthfile_reminders as restrictive for all to authenticated
  using ((select healthfile_verification.ready())) with check ((select healthfile_verification.ready()));
create policy healthfile_require_email on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'healthfile-originals' or (select healthfile_verification.ready()))
  with check (bucket_id <> 'healthfile-originals' or (select healthfile_verification.ready()));
