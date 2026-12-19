import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { rebaseLiveSettings, isLiveSettingsConflict } from '../src/utils/liveSettingsConflict.ts';

test('reloads current settings without losing changed and deleted draft fields', () => {
  assert.deepEqual(rebaseLiveSettings({a:3,b:4,c:5},{a:7,b:4},{a:8,b:9,c:5,d:2}),{a:7,b:9,d:2});
  assert.deepEqual(rebaseLiveSettings({'1':{sharedAllowed:71,sharedOptimal:69}}, {'1':{sharedAllowed:72,sharedOptimal:69}}, {'1':{sharedAllowed:71,sharedOptimal:67}}), {'1':{sharedAllowed:72,sharedOptimal:67}});
  assert.equal(isLiveSettingsConflict('PT409'),true);
  assert.equal(isLiveSettingsConflict('40001'),true);
  assert.equal(isLiveSettingsConflict('42501'),false);
});
test('both GET-like RPC reads work in a read-only transaction while stale writes return PT409', async () => {
  const db=new PGlite();
  const e='00000000-0000-0000-0000-000000000011', c='00000000-0000-0000-0000-000000000012';
  try {
    await db.exec(`create schema auth; create schema equidate_live_internal;
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;
      create function equidate_live_internal.can_manage_event(uuid,uuid,date) returns boolean language sql as $$select coalesce(current_setting('test.authorized',true)='yes',false)$$;
      create table events(id uuid primary key, discipline text,end_date date);
      create table competition_classes(id uuid primary key,event_id uuid,name text,description text,catalog jsonb,live_format text);
      create table live_start_snapshots(class_id uuid primary key,finished_at timestamptz);
      create table live_result_starts(class_id uuid primary key);
      create table live_qualification_limits(class_id uuid primary key,limits jsonb default '{}' not null);
      create table live_time_limits(class_id uuid primary key,settings jsonb);
      create table live_second_round_qualifiers(class_id uuid);
      create table provisional_live_results(class_id uuid,phase2_faults int,phase2_seconds numeric);
      create table manual_live_entries(class_id uuid,phase2_faults int,phase2_seconds numeric);
      create table live_result_outcomes(class_id uuid,part int);
      insert into events values('${e}','jumping',current_date);
      insert into competition_classes values('${c}','${e}','1,00 m TD',null,null,null);
      insert into live_result_starts values('${c}');
      insert into live_start_snapshots values('${c}',null);
      set test.authorized='yes';`);
    await db.exec(readFileSync('supabase/migrations/20261219182925_live_read_contention.sql','utf8'));
    for (const [name,first,second] of [
      ['equidate_live_time_limits', {'1':{sharedAllowed:70}}, {'1':{sharedAllowed:74}}],
      ['equidate_live_qualification_limits', {amateur:4}, {amateur:5}],
    ] as const) {
      const read=()=>db.query(`select ${name}($1,$2) as current`,[e,c]);
      const save=(expected:object, next:object)=>db.query(`select ${name}($1,$2,$3::jsonb,$4::jsonb) as current`,[e,c,JSON.stringify(expected),JSON.stringify(next)]);
      await db.exec('BEGIN READ ONLY');
      assert.deepEqual((await read()).rows,[{current:{}}]);
      await db.exec('COMMIT');
      assert.deepEqual((await save({},first)).rows,[{current:first}]);
      await assert.rejects(save({},second),{code:'PT409'});
      await db.exec('BEGIN READ ONLY');
      assert.deepEqual((await read()).rows,[{current:first}]);
      await db.exec('COMMIT');
      assert.deepEqual((await save(first,second)).rows,[{current:second}]);
      await db.exec("set test.authorized='no'");
      await assert.rejects(read(),{code:'42501'});
      await assert.rejects(save(second,{}),{code:'42501'});
      await db.exec("set test.authorized='yes'");
    }
  } finally { await db.close(); }
});
