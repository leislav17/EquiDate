import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('DR mode persists without changing recorded scores, only on DR and before confirmation', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
      create schema equidate_live_internal;
      create function equidate_live_internal.can_manage_event(uuid,uuid,date) returns boolean language sql as $$ select $3 is not null $$;
      create table events(id uuid primary key,end_date date,discipline text);
      create table competition_classes(id uuid primary key,event_id uuid,name text,description text,catalog jsonb,live_format text);
      create table live_time_limits(class_id uuid primary key,settings jsonb);
      create table live_result_starts(class_id uuid primary key);
      create table live_start_snapshots(class_id uuid, finished_at timestamptz);
      create table live_second_round_qualifiers(class_id uuid);
      create table provisional_live_results(class_id uuid,obstacle_faults integer,phase2_faults integer,phase2_seconds numeric);
      create table manual_live_entries(class_id uuid,phase2_faults integer,phase2_seconds numeric);
      create table live_result_outcomes(class_id uuid,part integer);
    `);
    await db.exec(readFileSync('supabase/migrations/20261217205700_double_round_faults_mode.sql','utf8'));
    const event='00000000-0000-0000-0000-000000000002', dr='00000000-0000-0000-0000-000000000003', td='00000000-0000-0000-0000-000000000004';
    await db.query("insert into events values ($1,current_date,'jumping')",[event]);
    await db.query("insert into competition_classes(id,event_id,name) values ($1,$3,'1,40 m · DR'),($2,$3,'1,40 m · TD')",[dr,td,event]);
    await db.query('insert into live_result_starts values ($1),($2)',[dr,td]);
    await db.query('insert into provisional_live_results(class_id,obstacle_faults) values ($1,4)',[dr]);
    const save=(id:string, before:object, after:object)=>db.query<{settings:object}>('select equidate_live_time_limits($1,$2,$3::jsonb,$4::jsonb) as settings',[event,id,before,after]);
    const standard={1:{sharedAllowed:75}}, faults={...standard,doubleRoundMode:'faults_only'};
    await assert.rejects(save(td,{},faults),/Modalidad inválida/);
    await assert.rejects(save(dr,{}, {...standard,doubleRoundMode:'unknown'}),/Modalidad inválida/);
    await save(dr,{},standard);
    assert.deepEqual((await save(dr,standard,faults)).rows[0].settings,faults);
    await assert.rejects(save(dr,standard,{}),/Otra sesión/);
    const edited={...faults,1:{sharedAllowed:76}};
    await db.query('insert into live_second_round_qualifiers values ($1)',[dr]);
    assert.deepEqual((await save(dr,faults,edited)).rows[0].settings,edited);
    await assert.rejects(save(dr,edited,standard),/ya no puede cambiar/);
    assert.equal((await db.query<{obstacle_faults:number}>('select obstacle_faults from provisional_live_results')).rows[0].obstacle_faults,4);
  } finally { await db.close(); }
});
