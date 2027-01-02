import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('Trial inbox proof protects archives, originals and stale sessions', async (t) => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const uid = '10000000-0000-4000-8000-000000000001'
  const google = '10000000-0000-4000-8000-000000000002'
  const prior = '20000000-0000-4000-8000-000000000001'
  const link = '20000000-0000-4000-8000-000000000002'
  const fresh = '20000000-0000-4000-8000-000000000003'
  const tables = [
    'healthfile_records',
    'healthfile_members',
    'healthfile_emergency_cards',
    'healthfile_reminders',
    'storage.objects',
  ]
  const value = async (sql) => (await pg.query('select ' + sql + ' as result')).rows[0].result
  await pg.exec(`
    create role authenticated; create role anon; create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now(),
      deleted_at timestamptz, confirmation_sent_at timestamptz, recovery_sent_at timestamptz);
    create table auth.identities(user_id uuid, provider text, identity_data jsonb);
    create table auth.sessions(id uuid, user_id uuid, created_at timestamptz default now(), not_after timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select current_setting('test.jwt')::jsonb$$;
    grant usage on schema auth, storage to authenticated;
    insert into auth.users(id,email) values ('${uid}','trial@example.test'), ('${google}','google@example.test');
    insert into auth.identities values ('${uid}','email',null), ('${google}','email',null),
      ('${google}','google','{"email":"Google@example.test","email_verified":true}'),
      ('${uid}','google','{"email":"other@example.test","email_verified":true}');
    insert into auth.sessions(id,user_id) values ('${prior}','${uid}');
  `)
  for (const table of tables) {
    await pg.exec(`create table ${table}(owner_id uuid default auth.uid(),bucket_id text default 'healthfile-originals');
      insert into ${table}(owner_id) values ('${uid}'),('${google}');
      alter table ${table} enable row level security;
      grant select, insert, update, delete on ${table} to authenticated;
      create policy owner on ${table} for all to authenticated using(owner_id=auth.uid());`)
  }
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20270102071016_verify_trial_emails.sql', import.meta.url),
      'utf8',
    ),
  )
  assert.equal(await value('(select count(*)::int from healthfile_verification.trial_accounts)'), 1)
  const login = async (owner, session, method = 'password') => {
    await pg.exec(`set role authenticated; set test.uid='${owner}';
      set test.jwt='{"session_id":"${session}","amr":[{"method":"${method}"}]}';`)
  }
  const ready = () => value('public.healthfile_email_ready()')
  const finish = () => value('public.healthfile_finish_verification()')
  await login(google, prior)
  assert.equal(await ready(), true)
  await login(uid, prior)
  assert.equal(await ready(), false)
  assert.equal(await finish(), false)
  await assert.rejects(
    pg.query('select * from healthfile_verification.trial_accounts'),
    /permission denied/,
  )
  for (const table of tables) {
    assert.equal(await value(`(select count(*)::int from ${table})`), 0)
    await assert.rejects(pg.query(`insert into ${table} default values`), /row-level security/)
  }
  await pg.exec(`reset role; insert into auth.sessions(id,user_id) values ('${link}','${uid}');
    update auth.users set recovery_sent_at=now() where id='${uid}'`)
  await login(uid, link, 'otp')
  assert.equal(await finish(), false)
  await pg.exec(`reset role; update auth.users set recovery_sent_at=null where id='${uid}'`)
  await login(uid, link)
  assert.equal(await finish(), false)
  await login(uid, link, 'otp')
  assert.equal(await finish(), true)
  assert.equal(await ready(), false)
  await login(uid, prior)
  assert.equal(await ready(), false)
  // Model a later sign-in even when two test transactions share a clock tick.
  await pg.exec(`reset role; insert into auth.sessions(id,user_id,created_at)
    select '${fresh}',owner_id,verified_at + interval '1 second'
    from healthfile_verification.trial_accounts where owner_id='${uid}'`)
  await login(uid, fresh)
  assert.equal(await ready(), true)
  for (const table of tables) assert.equal(await value(`(select count(*)::int from ${table})`), 1)
  await pg.exec('reset role; set role anon')
  await assert.rejects(finish(), /permission denied/)
})
