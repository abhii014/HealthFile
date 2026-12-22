import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { validateConfig } from '../supabase-config.mjs'

test('Only a Supabase project URL and a publishable key can reach the browser', () => {
  const env = {
    SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  }
  assert.equal(validateConfig(env).url, env.SUPABASE_URL)
  assert.throws(() => validateConfig({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }))
  assert.throws(() => validateConfig({ ...env, SUPABASE_URL: 'https://other.example.test' }))
})

test('Apply the trial migration and verify ownership of documents and storage paths', async (t) => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const a = '10000000-0000-4000-8000-000000000001'
  const b = '10000000-0000-4000-8000-000000000002'
  const id = '20000000-0000-4000-8000-000000000001'
  // Minimal local equivalents of the Supabase service schemas for testing policy expressions.
  await pg.exec(`
 create role anon;
 create role authenticated;
 create schema auth;
 create table auth.users (id uuid primary key);
 insert into auth.users values ('${a}'), ('${b}');
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
 create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema auth, storage to authenticated;
 grant select, insert, update, delete on storage.objects to authenticated;
 `)
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261220090233_healthfile.sql', import.meta.url),
      'utf8',
    ),
  )
  const one = async (sql) => (await pg.query(sql)).rows[0]
  assert.equal((await one('select public from storage.buckets')).public, false)
  await pg.exec("set role authenticated; set test.uid='" + a + "'")
  await pg.query('insert into public.healthfile_records (id,files) values ($1,$2)', [
    id,
    JSON.stringify([{ angle: 0, mime: 'application/pdf' }]),
  ])
  await pg.query("insert into storage.objects values ('healthfile-originals',$1)", [a + '/' + id + '/0'])
  await pg.exec("update public.healthfile_records set title='Sample'")
  assert.equal((await one('select title from public.healthfile_records')).title, 'Sample')
  // Migrate an existing library, then test using the same restricted roles as the app.
  await pg.exec('reset role')
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261220164920_family_profiles.sql', import.meta.url),
      'utf8',
    ),
  )
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261220203207_record_entries.sql', import.meta.url),
      'utf8',
    ),
  )
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261222095343_append_photos.sql', import.meta.url),
      'utf8',
    ),
  )
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261222100502_remove_one_photo.sql', import.meta.url),
      'utf8',
    ),
  )
  await pg.exec('set role anon')
  await assert.rejects(pg.query('select * from public.healthfile_members'), /permission denied/)
  await pg.exec('set role authenticated')
  assert.equal((await one('select member_id from public.healthfile_records')).member_id, null)
  const append = 'update public.healthfile_records set files=files || $1::jsonb'
  const photo = JSON.stringify([{ mime: 'image/jpeg', angle: 0, sha256: 'b'.repeat(64) }])
  await assert.rejects(pg.query(append, [photo]), /Missing uploaded photo/)
  await pg.query("insert into storage.objects values ('healthfile-originals',$1)", [a + '/' + id + '/1'])
  await assert.rejects(pg.query(append, ['[{}]']), /Invalid photo metadata/)
  assert.equal((await pg.query(append, [photo])).affectedRows, 1)
  await assert.rejects(
    pg.query('update public.healthfile_records set files=files - 1'),
    /Invalid photo count/,
  )
  await assert.rejects(
    pg.query('update public.healthfile_records set files=(files - 0) || files'),
    /cannot be replaced/,
  )
  assert.deepEqual((await one('select entries from public.healthfile_records')).entries, [])
  const entries = [{ kind: 'lab', name: 'Demo marker', value: '<4.2', unit: 'U/L', range: '2–6' }]
  await pg.query('update public.healthfile_records set entries=$1', [JSON.stringify(entries)])
  await assert.rejects(pg.query("update public.healthfile_records set entries='{}'"), /check constraint/)
  const member = await one(
    "insert into public.healthfile_members(name,relationship) values ('Mira','Child') returning id",
  )
  await assert.rejects(pg.query("insert into public.healthfile_members(name) values ('mira')"), /unique/)
  await pg.query('update public.healthfile_records set member_id=$1', [member.id])
  await assert.rejects(pg.query('delete from public.healthfile_members'), /foreign key/)
  await pg.exec("update public.healthfile_members set name='Mira K'")
  assert.equal((await one('select name from public.healthfile_members')).name, 'Mira K')
  await pg.exec("set test.uid='" + b + "'")
  const markPhoto = `update public.healthfile_records set files=jsonb_set(files,'{1,removing}','true')`
  assert.equal((await pg.query(markPhoto)).affectedRows, 0)
  assert.equal((await pg.query(append, [photo])).affectedRows, 0)
  assert.equal((await pg.query("update public.healthfile_records set entries='[]'")).affectedRows, 0)
  assert.equal((await one('select count(*) as n from public.healthfile_members')).n, 0)
  assert.equal((await pg.query('delete from public.healthfile_members')).affectedRows, 0)
  await assert.rejects(
    pg.query('insert into public.healthfile_records(id,member_id,files) values ($1,$2,$3)', [
      id,
      member.id,
      JSON.stringify([{ angle: 0, mime: 'application/pdf' }]),
    ]),
    /foreign key/,
  )
  await pg.exec("insert into public.healthfile_members(name) values ('Mira K')")
  assert.equal((await one('select count(*) as n from public.healthfile_records')).n, 0)
  assert.equal((await one('select count(*) as n from storage.objects')).n, 0)
  assert.equal((await pg.query('delete from public.healthfile_records')).affectedRows, 0)
  assert.equal((await pg.query('delete from storage.objects')).affectedRows, 0)
  await pg.exec("set test.uid='" + a + "'")
  await assert.rejects(
    pg.query("update public.healthfile_records set files=jsonb_set(files,'{0,removing}','true')"),
    /Invalid photo count/,
  )
  assert.equal((await pg.query(markPhoto)).affectedRows, 1)
  const keepPdf =
    "update public.healthfile_records set files=jsonb_set(files - 1,'{0,slot}',to_jsonb('0'::text))"
  await assert.rejects(pg.query(keepPdf), /pending photo removal/)
  await pg.query('delete from storage.objects where name=$1', [a + '/' + id + '/1'])
  await assert.rejects(
    pg.query('update public.healthfile_records set files=files - 0'),
    /pending photo removal/,
  )
  assert.equal((await pg.query(keepPdf)).affectedRows, 1)
  const slot = '30000000-0000-4000-8000-000000000003'
  await pg.query("insert into storage.objects values ('healthfile-originals',$1)", [
    a + '/' + id + '/' + slot,
  ])
  const keyed = [{ ...JSON.parse(photo)[0], slot }]
  assert.equal((await pg.query(append, [JSON.stringify(keyed)])).affectedRows, 1)
  await assert.rejects(pg.query(append, [JSON.stringify(keyed)]), /Invalid photo key/)
  assert.deepEqual((await one('select entries from public.healthfile_records')).entries, entries)
  await pg.exec('update public.healthfile_records set member_id=null')
  assert.equal((await pg.query('delete from public.healthfile_members')).affectedRows, 1)
  assert.equal((await pg.query('delete from storage.objects')).affectedRows, 2)
  assert.equal((await pg.query('delete from public.healthfile_records')).affectedRows, 1)
})
