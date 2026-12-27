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
  await pg.exec(
    await readFile(
      new URL('../supabase/migrations/20261227081116_recycle_bin.sql', import.meta.url),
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
  await assert.rejects(pg.query('delete from public.healthfile_records'), /permission denied/)
  assert.equal((await pg.query('delete from storage.objects')).affectedRows, 0)
  await pg.exec("set test.uid='" + a + "'")
  await assert.rejects(
    pg.query("update public.healthfile_records set files=jsonb_set(files,'{0,removing}','true')"),
    /Invalid photo count/,
  )
  assert.equal((await pg.query(markPhoto)).affectedRows, 1)
  await assert.rejects(
    pg.query('update public.healthfile_records set trashed_at=now()'),
    /pending photo removal/,
  )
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
  await pg.exec(`reset role;
    create role service_role bypassrls;
    create schema cron;
    create schema net;
    create function cron.schedule(text,text,text) returns integer language sql as $$ select 1 $$;
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
      returns integer language sql as $$ select 1 $$;`)
  const sql = await readFile(
    new URL('../supabase/migrations/20261227081117_recycle_bin_cleanup.sql', import.meta.url),
    'utf8',
  )
  await pg.exec(sql.replace(/^create extension .*;$/gm, ''))
  const trash = "update public.healthfile_records set trashed_at='2001-01-01'"
  const restore = 'update public.healthfile_records set trashed_at=null'
  const clean = 'select healthfile_private.clean_bin()'
  await pg.exec('set role authenticated')
  await assert.rejects(pg.query('delete from public.healthfile_records'), /permission denied/)
  assert.equal((await pg.query('delete from storage.objects')).affectedRows, 0)
  await assert.rejects(pg.query('update public.healthfile_records set purge_requested=true'))
  await pg.exec(trash)
  assert(
    (await one("select trashed_at>now()-interval '10 seconds' as ok from public.healthfile_records")).ok,
  )
  assert.equal((await pg.query('delete from storage.objects')).affectedRows, 0)
  await assert.rejects(pg.query(trash))
  await assert.rejects(pg.query("update public.healthfile_records set title='Changed'"))
  await assert.rejects(pg.query('delete from public.healthfile_members'), /foreign key/)
  await assert.rejects(pg.query(clean), /permission denied/)
  await assert.rejects(
    pg.query('select public.healthfile_take_batch(gen_random_uuid())'),
    /permission denied/,
  )
  await pg.exec("set test.uid='" + b + "'")
  assert.equal((await pg.query(restore)).affectedRows, 0)
  assert.equal(
    (await pg.query('update public.healthfile_records set purge_requested=true')).affectedRows,
    0,
  )
  await pg.exec("set test.uid='" + a + "'")
  await pg.exec(restore)
  const restored = await one('select * from public.healthfile_records')
  assert.equal(restored.member_id, member.id)
  assert.deepEqual(restored.entries, entries)
  assert.equal(restored.files[1].slot, slot)
  await pg.exec(trash)
  await pg.exec('begin; update public.healthfile_records set purge_requested=true')
  await assert.rejects(pg.query(restore))
  await pg.exec('rollback')
  await pg.exec('reset role; ' + clean)
  assert.equal((await one('select count(*) n from healthfile_private.cleanup_batch')).n, 0)
  // Advance this fictional row to the boundary without waiting a month.
  await pg.exec(`alter table public.healthfile_records disable trigger healthfile_guard_bin;
    update public.healthfile_records set trashed_at=now()-interval '720 hours';
    alter table public.healthfile_records enable trigger healthfile_guard_bin;
    set role authenticated`)
  await assert.rejects(pg.query(restore), /Recovery period ended/)
  await pg.exec('reset role; ' + clean)
  const { ticket } = await one('select ticket from healthfile_private.cleanup_batch')
  assert((await one('select purge_requested from public.healthfile_records')).purge_requested)
  await pg.exec('set role service_role')
  const take = () => one("select public.healthfile_take_batch('" + ticket + "') paths")
  assert.deepEqual((await take()).paths, [a + '/' + id + '/0', a + '/' + id + '/' + slot])
  assert.equal((await take()).paths, null)
  await pg.exec('reset role; ' + clean)
  assert.equal((await one('select count(*) n from healthfile_private.cleanup_batch')).n, 1)
  // Stand in for successful Storage API removal in this test database only.
  await pg.exec('delete from storage.objects; ' + clean)
  assert.equal((await one('select count(*) n from public.healthfile_records')).n, 0)
  await pg.exec('set role authenticated')
  assert.equal((await pg.query('delete from public.healthfile_members')).affectedRows, 1)
})
