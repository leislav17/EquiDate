import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('qualification quotas are editable only by assigned operators and readable only in shared live results', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.uid() returns uuid language sql as
        'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      create table auth.users(id uuid primary key, raw_app_meta_data jsonb, banned_until timestamptz);
      create table events(id uuid primary key, end_date date, discipline text);
      create table external_event_assignments(user_id uuid, event_id uuid);
      create table competition_classes(id uuid primary key, event_id uuid);
      create table live_result_starts(class_id uuid primary key, public_visible boolean);
      create table live_start_snapshots(class_id uuid primary key);
      grant select on live_result_starts to anon,authenticated;`);
    await db.exec(readFileSync('supabase/migrations/20261211232600_live_qualification_limits.sql', 'utf8'));
    const user = '00000000-0000-0000-0000-000000000001';
    const event = '00000000-0000-0000-0000-000000000002';
    const cls = '00000000-0000-0000-0000-000000000003';
    await db.query(`insert into auth.users values($1,'{"equidate_external":true}',null)`,[user]);
    await db.query("insert into events values($1,current_date,'jumping')",[event]);
    await db.query('insert into competition_classes values($1,$2)',[cls,event]);
    await db.query('insert into external_event_assignments values($1,$2)',[user,event]);
    await db.query('insert into live_result_starts values($1,true)',[cls]);
    await db.query('insert into live_start_snapshots values($1)',[cls]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
    const save = (expected: object, proposed: object) =>
      db.query('select equidate_live_qualification_limits($1,$2,$3::jsonb,$4::jsonb) as limits',
        [event,cls,JSON.stringify(expected),JSON.stringify(proposed)]);
    const counts = {terceramayor:3,terceramenor:2};
    await db.exec('set role authenticated');
    assert.deepEqual((await db.query('select equidate_live_qualification_limits($1,$2) as limits',[event,cls])).rows,[{limits:{}}]);
    await assert.rejects(save({}, {terceramayor:2.5}),{code:'22023'});
    await assert.rejects(save({}, {terceramayor:'3'}),{code:'22023'});
    assert.deepEqual((await save({}, counts)).rows,[{limits:counts}]);
    await assert.rejects(save({}, counts),{code:'40001'});
    await db.exec('set role anon');
    assert.deepEqual((await db.query('select limits from live_qualification_limits')).rows,[{limits:counts}]);
    await assert.rejects(save(counts, {}),{code:'42501'});
    await db.exec('reset role; update live_result_starts set public_visible=false; set role anon');
    assert.equal((await db.query('select * from live_qualification_limits')).rows.length,0);
    await db.exec('reset role; set role authenticated');
    assert.deepEqual((await save(counts, {})).rows,[{limits:{}}]);
    await db.exec('reset role; delete from external_event_assignments; set role authenticated');
    await assert.rejects(save({}, counts),{code:'42501'});
  } finally { await db.close(); }
});
