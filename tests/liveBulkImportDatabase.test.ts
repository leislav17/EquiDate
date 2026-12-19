import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('bulk live import validates collisions atomically and preserves the existing snapshot and marks', async()=>{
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
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql','20261211224100_live_entry_search_order_current.sql','20261212005700_edit_live_entry_order.sql','20261212013300_double_round_order.sql','20261217000052_admin_live_results.sql','20261219101500_live_bulk_import.sql'])
      await db.exec(readFileSync('supabase/migrations/'+name,'utf8'));
    const u='00000000-0000-0000-0000-000000000001',e='00000000-0000-0000-0000-000000000002',c='00000000-0000-0000-0000-000000000003',v='00000000-0000-0000-0000-000000000004',m='00000000-0000-0000-0000-000000000005';
    await db.query("insert into auth.users values($1,'{\"equidate_external\":true}',null)",[u]);
    await db.query("insert into events values($1,current_date,'published','jumping')",[e]);
    await db.query("insert into competition_classes(id,event_id,name) values($1,$2,'1D')",[c,e]);
    await db.query('insert into external_event_assignments values($1,$2)',[u,e]);
    await db.query("insert into start_list_versions values($1,$2,'[{\"position\":1,\"category\":\"A\"},{\"position\":2,\"category\":\"A\"}]')",[v,c]);
    await db.query('insert into start_lists values($1,$2)',[c,v]);
    await db.query('insert into live_result_starts(class_id) values($1)',[c]);
    await db.query("insert into manual_live_entries(id,class_id,rider,horse) values($1,$2,'Demo','Polo')",[m,c]);
    await db.query("select equidate_published_tracking_action($1,$2,$3,$4,1,'current')",[u,e,c,v]);


    const entry=(entry_label:string, club:string|null='Club Demo')=>({entry_label,rider:'Jinete Demo',horse:'Caballo Demo',category:'1RA',club});
    const bulk=(rows:unknown, version:string|null=v)=>db.query<{count:number}>(
      'select equidate_import_live_entries($1,$2,$3,$4) AS count',[e,c,version,JSON.stringify(rows)]);
    await db.query('insert into provisional_live_results(class_id,start_version_id,position,obstacle_faults,time_seconds) values($1,$2,2,4,56)',[c,v]);
    const marks=await db.query('select * from provisional_live_results');
    const official=await db.query('select * from start_list_versions');
    await db.exec('set role anon');
    await assert.rejects(bulk([entry('A')]),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await assert.rejects(bulk([entry('A')]), /no autorizado/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(bulk([entry('A')],null), /listado cambió/);
    await assert.rejects(bulk([entry('A'),entry('2'),entry('1BIS'),entry('01 bis')]),
      (err:any)=>err.code==='23505' && err.detail==='1 bis, 2');
    await assert.rejects(bulk([entry('A'),{...entry('B'),club:42}]),/fila 2/);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select id from manual_live_entries')).rows,[{id:m}]);
    await db.exec('set role authenticated');
    assert.equal((await bulk([entry('1BIS'),entry('a',null)])).rows[0].count,2);
    await assert.rejects(bulk([entry('A')]),(err:any)=>err.code==='23505' && err.detail==='A');
    await db.exec('reset role');
    const imported=(await db.query<{id:string;entry_label:string|null;club:string|null}>('select id,entry_label,club from manual_live_entries order by entry_label')).rows;
    assert.deepEqual(imported.map(r=>[r.entry_label,r.club]),[['1 bis','Club Demo'],['A',null],[null,null]]);
    const seq=(await db.query<{entries:string[]}>('select entries from live_combined_order')).rows[0].entries;
    assert.deepEqual(seq,['m:'+imported[1].id,'p:1','m:'+imported[0].id,'p:2','m:'+m]);
    assert.deepEqual((await db.query('select * from provisional_live_results')).rows,marks.rows);
    assert.deepEqual((await db.query('select * from start_list_versions')).rows,official.rows);
    await db.query('update live_start_snapshots set finished_at=now() where class_id=$1',[c]);
    await db.exec('set role authenticated');
    await assert.rejects(bulk([entry('C')]),/Reabrí el vivo/);
  } finally { await db.close(); }
});
