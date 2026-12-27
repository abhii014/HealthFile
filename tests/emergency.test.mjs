import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { cardFields, qrFits, qrSummary } from '../src/emergency.ts'

test('Emergency cards allow only explicit, complete details and QR fields', () => {
  for (const bad of [
    {},
    { blood: 'maybe' },
    { contact_name: 'A' },
    { phone: '1234' },
    { other_name: 'Sam', other_phone: 'javascript:4' },
    { conditions: 'x'.repeat(501) },
  ]) {
    assert.throws(() => cardFields(bad))
  }
  const card = {
    ...cardFields({
      display_name: 'Sample Person',
      blood: 'B+',
      insurer: 'Test',
      policy: 'private',
      owner_id: 'hidden',
      allergies: 'Pollen\nExample',
    }),
    updated_at: '2026-10-05T07:00:00Z',
  }
  assert(!('owner_id' in card))
  assert.equal(qrSummary(card, []), '')
  assert.equal(qrSummary(card, ['owner_id', 'profile', 'other_name']), '')
  assert.equal(
    qrSummary(card, ['blood', 'allergies']),
    'HealthFile • Emergency card\nSelf-reported • 2026-10-05 UTC\nBlood group — B+\nKnown allergies — Pollen Example',
  )
  assert(!qrSummary(card, ['insurer']).includes('private'))
  assert(!qrFits(''))
  assert(!qrFits('ह'.repeat(240)))
  assert(qrFits(qrSummary(card, ['blood'])))
})

test('Supabase limits card reads and writes to the owner and binds each card to its family member', async (t) => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const a = '10000000-0000-4000-8000-000000000001',
    b = '10000000-0000-4000-8000-000000000002'
  await pg.exec(`create role anon;create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${a}'),('${b}');
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
    grant usage on schema auth to authenticated;
    create table public.healthfile_records(owner_id uuid references auth.users(id), id uuid,primary key(owner_id,id));`)
  for (const file of ['20261220164920_family_profiles', '20261227082951_emergency_cards']) {
    await pg.exec(
      await readFile(new URL('../supabase/migrations/' + file + '.sql', import.meta.url), 'utf8'),
    )
  }
  const table = 'public.healthfile_emergency_cards'
  const one = async (sql) => (await pg.query(sql)).rows[0]
  await pg.exec('set role anon')
  await assert.rejects(pg.query('select * from ' + table), /permission denied/)
  await pg.exec("set role authenticated;set test.uid='" + a + "'")
  const { id } = await one(
    "insert into public.healthfile_members(name) values('Test member') returning id",
  )
  await pg.query('insert into ' + table + "(blood) values ('O-')")
  await assert.rejects(pg.query('insert into ' + table + "(blood) values ('B+')"), /unique/)
  const add = 'insert into ' + table + "(member_id,conditions) values ('" + id + "','Sample')"
  await pg.query(add)
  await assert.rejects(pg.query(add), /unique/)
  await assert.rejects(pg.query('delete from public.healthfile_members'), /foreign key/)
  await assert.rejects(pg.query('update ' + table + ' set member_id=null'), /permission denied/)
  await assert.rejects(pg.query('update ' + table + ' set updated_at=now()'), /permission denied/)
  await assert.rejects(pg.query('update ' + table + " set phone='123'"), /check constraint/)
  await pg.exec("set test.uid='" + b + "'")
  assert.equal((await one('select count(*) n from ' + table)).n, 0)
  await assert.rejects(pg.query(add), /foreign key/)
  assert.equal((await pg.query('update ' + table + " set blood='AB+'")).affectedRows, 0)
  assert.equal((await pg.query('delete from ' + table)).affectedRows, 0)
  await pg.exec("set test.uid='" + a + "'")
  assert.equal(
    (await pg.query('update ' + table + " set medicines='Sample' where member_id is null")).affectedRows,
    1,
  )
  assert.equal((await pg.query('delete from ' + table + ' where member_id is not null')).affectedRows, 1)
  assert.equal((await pg.query('delete from public.healthfile_members')).affectedRows, 1)
  assert.equal((await one('select count(*) n from ' + table)).n, 1)
})
