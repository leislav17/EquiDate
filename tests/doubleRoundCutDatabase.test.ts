import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('DR confirms an authorized cutoff atomically, keeps marks and rejects stale edits', async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key,raw_app_meta_data jsonb,banned_until timestamptz);
      create table events(id uuid primary key,end_date date,status text,discipline text);
      create table external_event_assignments(user_id uuid,event_id uuid,primary key(user_id,event_id));
      create table competition_classes(id uuid primary key,event_id uuid,name text,description text,catalog jsonb);
      create table start_list_versions(id uuid primary key,class_id uuid,entries jsonb,unique(class_id,id));
      create table start_lists(class_id uuid primary key,version_id uuid);
      grant select on events,competition_classes,start_lists,start_list_versions to anon,authenticated;`);
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql','20261212013300_double_round_order.sql','20261213155552_double_round_cut.sql'])
      await db.exec(readFileSync('supabase/migrations/'+name,'utf8'));
    const u='00000000-0000-0000-0000-000000000001',e='00000000-0000-0000-0000-000000000002',c='00000000-0000-0000-0000-000000000003',v='00000000-0000-0000-0000-000000000004',m='00000000-0000-0000-0000-000000000005';
    await db.query(`insert into auth.users values($1,'{"equidate_external":true}',null)`,[u]);
    await db.query("insert into events values($1,current_date,'published','jumping')",[e]);
    await db.query("insert into competition_classes(id,event_id,name) values($1,$2,'DR')",[c,e]);
    await db.query('insert into external_event_assignments values($1,$2)',[u,e]);
    await db.query('insert into start_list_versions values($1,$2,$3::jsonb)',[v,c,JSON.stringify([1,2,3,4].map(position=>({position,category:'SEGUNDA'})))]);
    await db.query('insert into start_lists values($1,$2)',[c,v]);
    await db.query('insert into live_result_starts(class_id) values($1)',[c]);
    await db.query('insert into provisional_live_results(class_id,start_version_id,position,obstacle_faults,time_seconds) values($1,$2,1,0,42),($1,$2,2,4,45),($1,$2,3,8,56)',[c,v]);
    await db.query("insert into manual_live_entries(id,class_id,rider,horse,obstacle_faults,time_seconds) values($1,$2,'Demo','Polo',0,41)",[m,c]);
    await db.query("insert into live_result_outcomes(class_id,entry_key,part,status) values($1,'p:3',1,'eliminated')",[c]);
    const cut=(rev:number,keys:string[],ver=v)=>db.query<{result:{entries:string[];revision:number}}>('select equidate_confirm_double_round_cut($1,$2,$3,$4) as result',[c,ver,rev,keys]);
    await db.exec('set role anon');await assert.rejects(cut(0,['p:1']),/permission denied/i);
    await db.exec('reset role; set role authenticated');await assert.rejects(cut(0,['p:1']),/Prueba no autorizada/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    const keys=['p:2','p:1','m:'+m];
    assert.deepEqual((await cut(0,keys)).rows[0]?.result,{entries:keys,revision:1});
    await assert.rejects(cut(0,['p:1']),/Otro operador/);
    await assert.rejects(cut(1,['p:4']),/sin resultado válido/);
    await assert.rejects(cut(1,['p:3']),/sin resultado válido/);
    await assert.rejects(cut(1,['p:1','p:1']),/Selección inválida/);
    assert.deepEqual((await cut(1,['p:1','m:'+m])).rows[0]?.result,{entries:['p:1','m:'+m],revision:2});
    await db.exec('reset role; set role anon');
    assert.deepEqual((await db.query<{entry_key:string}>('select entry_key from live_second_round_qualifiers order by entry_key')).rows.map(row=>row.entry_key),['m:'+m,'p:'+v+':1']);
    assert.equal((await db.query('select position from provisional_live_results')).rows.length,3);
    await db.exec('reset role');
    await db.query('update provisional_live_results set phase2_faults=0,phase2_seconds=38 where class_id=$1 and position=1',[c]);
    await db.exec('set role authenticated');
    await assert.rejects(cut(2,['p:2','p:1']),/Ya se cargó/);
    await db.exec('reset role');
    assert.equal((await db.query('select entry_key from live_second_round_qualifiers')).rows.length,2);
  } finally { await db.close(); }
});
