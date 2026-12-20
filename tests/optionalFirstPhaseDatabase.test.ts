import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('2F and 2FE can save unknown initial timing without weakening access or status controls', async()=>{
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
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql','20261204233813_manual_live_mark_timestamp.sql','20261211225000_optional_first_phase_live_time.sql','20261212002400_combined_live_row_save.sql','20261212013400_clear_live_phase.sql','20261212014200_advance_second_round.sql'])
      await db.exec(readFileSync('supabase/migrations/'+name,'utf8'));

    const u='00000000-0000-0000-0000-000000000001',e='00000000-0000-0000-0000-000000000002',c='00000000-0000-0000-0000-000000000003',v='00000000-0000-0000-0000-000000000004',m='00000000-0000-0000-0000-000000000005';
    await db.query("insert into auth.users values($1,'{\"equidate_external\":true}',null)",[u]);
    await db.query("insert into events values($1,current_date,'published','jumping')",[e]);
    await db.query("insert into competition_classes(id,event_id,name) values($1,$2,'Doble Faz Especial')",[c,e]);
    await db.query('insert into external_event_assignments values($1,$2)',[u,e]);
    await db.query("insert into start_list_versions values($1,$2,'[{\"position\":1,\"category\":\"Primera\"},{\"position\":2,\"category\":\"Primera\"}]')",[v,c]);
    await db.query('insert into start_lists values($1,$2)',[c,v]);
    await db.query('insert into live_result_starts(class_id) values($1)',[c]);
    await db.query("insert into manual_live_entries(id,class_id,rider,horse) values($1,$2,'Demo','Polo')",[m,c]);

    const published = (seconds:number|null, secondFaults:number|null=0, secondSeconds:number|null=31) =>
      db.query('select equidate_save_published_combined($1,$2,$3,$4,1,4,$5,$6,$7)',[u,e,c,v,seconds,secondFaults,secondSeconds]);
    const manual = (seconds:number|null, secondFaults:number|null=4, secondSeconds:number|null=34) =>
      db.query('select equidate_save_manual_combined($1,$2,$3,$4,$5,0,$6,$7,$8)',[u,e,c,v,m,seconds,secondFaults,secondSeconds]);
    const outcome=(key:string,part:number,status:string|null,faults:number|null=null)=>db.query('select equidate_live_outcome($1,\'save\',$2,$3::smallint,$4,$5)',[c,key,part,status,faults]);

    await db.exec('set role anon');
    await assert.rejects(published(null),/permission denied/);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(manual(null),/permission denied/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await outcome('p:1',1,'pending',4);
    await outcome(`m:${m}`,1,'pending',0);
    await db.exec('reset role; set role service_role');
    await published(null);
    await manual(null);
    await db.exec('reset role');
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from live_result_outcomes')).rows[0].n,0);
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds,phase2_faults,phase2_seconds from provisional_live_results')).rows,
      [{obstacle_faults:4,time_seconds:null,phase2_faults:0,phase2_seconds:'31.00'}]);
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds,phase2_faults,phase2_seconds from manual_live_entries')).rows,
      [{obstacle_faults:0,time_seconds:null,phase2_faults:4,phase2_seconds:'34.00'}]);
    assert.ok((await db.query<{updated_at:Date}>('select updated_at from manual_live_entries')).rows[0].updated_at);
    await assert.rejects(db.query("select equidate_manual_tracking_action($1,$2,$3,$4,'absent')",[u,e,c,m]),/Ya tiene resultado/);

    const nextManual='00000000-0000-0000-0000-000000000006';
    await db.query("insert into manual_live_entries(id,class_id,rider,horse,created_at) values($1,$2,'Next','Polo',clock_timestamp()+interval '1 second')",[nextManual,c]);
    await db.query("select equidate_published_tracking_action($1,$2,$3,$4,2,'current')",[u,e,c,v]);
    await db.query("select equidate_advance_combined($1,$2,$3,$4,'p:2')",[u,e,c,v]);
    assert.equal((await db.query<{current_manual_id:string}>('select current_manual_id from manual_live_tracking')).rows[0].current_manual_id,nextManual);

    await db.exec('set role authenticated');
    await outcome('p:1',2,'retired');
    await outcome(`m:${m}`,2,'eliminated');
    await db.exec('reset role');
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from live_result_outcomes')).rows[0].n,2);

    // Corrections and other formats keep their validation; a null second-phase time with faults is invalid.
    await db.query("update competition_classes set name='Doble faz' where id=$1",[c]);
    await published(null,null,null);
    await published(null,0,32);
    await manual(null,0,36);
    await assert.rejects(published(null,0,null),/Datos inválidos/);
    await assert.rejects(manual(null,4,null),/Datos inválidos/);
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from live_result_outcomes')).rows[0].n,0);

    await db.query("update competition_classes set name='Prueba', catalog='{\"definition\":{\"behavior\":\"2FE\"}}' where id=$1",[c]);
    await published(null);
    await manual(null);
    await db.query("update competition_classes set name='1D', catalog=null where id=$1",[c]);
    await assert.rejects(published(null),/tiempo es obligatorio/);
    await assert.rejects(manual(null),/tiempo es obligatorio/);
    await published(55);
    await manual(56);
    assert.equal((await db.query<{time_seconds:string|null}>('select time_seconds from provisional_live_results')).rows[0].time_seconds,'55.00');
    await db.query("update competition_classes set name='2FE', catalog='{\"definition\":{\"behavior\":\"TD\"}}' where id=$1",[c]);
    await assert.rejects(published(null),/tiempo es obligatorio/);
    await assert.rejects(manual(null),/tiempo es obligatorio/);
    // The unified action saves marks and statuses as a single transaction.
    const combined = (key:string, first:object|null, second:object|null, version:string=v) => db.query(
      'select equidate_save_live_row($1,$2,$3,$4,$5)', [c,version,key,first,second]);
    await db.query("update competition_classes set name='Doble Faz Especial',catalog='{\"definition\":{\"behavior\":\"2FE\"}}' where id=$1",[c]);
    await db.exec('set role anon');
    await assert.rejects(combined('p:1',{status:'pending'},null),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await assert.rejects(combined('p:1',{status:'pending'},null),/no autorizado/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(combined('p:1',{status:'pending'},null,c),/Listado cambiado/);
    await combined('p:1',{faults:4,seconds:null},{status:'pending',faults:8});
    await combined('p:2',{status:'eliminated'},null);
    await combined(`m:${m}`,{status:'retired'},null);
    await assert.rejects(combined('p:1',{faults:12,seconds:56},{status:'xxx'}),/Datos inválidos/);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds from provisional_live_results where position=1')).rows,
      [{obstacle_faults:4,time_seconds:null}]);
    assert.deepEqual((await db.query("select status,known_faults from live_result_outcomes where entry_key='p:1' and part=2")).rows,
      [{status:'pending',known_faults:8}]);
    await db.exec('set role authenticated');
    await combined('p:1',null,{faults:0,seconds:32});
    await db.exec('reset role');
    assert.equal((await db.query<{phase2_seconds:string}>('select phase2_seconds from provisional_live_results where position=1')).rows[0].phase2_seconds,'32.00');
    assert.equal((await db.query<{n:number}>("select count(*)::int n from live_result_outcomes where entry_key='p:1'")).rows[0].n,0);
    // An explicit clear deletes only the targeted scores and statuses.
    const state = async () => (await db.query(
      "select s.entries,(select jsonb_agg(t) from live_tracking t) tracking,(select jsonb_agg(t) from manual_live_tracking t) manual_tracking from live_start_snapshots s"
    )).rows;
    const beforeClear = await state();
    await db.exec('set role authenticated');
    await assert.rejects(combined('p:1',{clear:true},null),/Borrá primero el resultado de la segunda parte/);
    await assert.rejects(combined('p:1',{clear:true},{clear:true}),/Borrá un recorrido a la vez/);
    await assert.rejects(combined('p:99',{clear:true},null),/Binomio inválido/);
    await combined('p:1',{status:'pending',faults:4},null);
    await combined('p:1',null,{clear:true});
    await db.exec('reset role');
    assert.deepEqual((await db.query("select status,known_faults from live_result_outcomes where entry_key='p:1'")).rows,[{status:'pending',known_faults:4}]);
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds,phase2_faults,phase2_seconds from provisional_live_results where position=1')).rows,[{obstacle_faults:4,time_seconds:null,phase2_faults:null,phase2_seconds:null}]);
    await db.exec('set role authenticated');
    await combined('p:1',{clear:true},null);
    await combined('p:1',{clear:true},null); // Idempotent after clearing.
    await combined('p:2',{clear:true},null); // Status-only published mark.
    await combined(`m:${m}`,{faults:0,seconds:50},null);
    await combined(`m:${m}`,null,{status:'pending',faults:4});
    await assert.rejects(combined(`m:${m}`,{clear:true},null),/Borrá primero el resultado de la segunda parte/);
    await combined(`m:${m}`,null,{clear:true});
    await combined(`m:${m}`,{clear:true},null);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select position from provisional_live_results')).rows,[]);
    assert.deepEqual((await db.query("select rider,horse,obstacle_faults,time_seconds,phase2_faults,phase2_seconds from manual_live_entries where id=$1",[m])).rows,
      [{rider:'Demo',horse:'Polo',obstacle_faults:null,time_seconds:null,phase2_faults:null,phase2_seconds:null}]);
    assert.deepEqual((await db.query('select status from live_result_outcomes')).rows,[]);
    assert.deepEqual(await state(),beforeClear);
    await db.exec(`create function equidate_live_internal.can_manage_event(uuid,uuid,date) returns boolean language sql
      as $$ select exists(select 1 from public.external_event_assignments where user_id=$1 and event_id=$2) $$;`);
    await db.exec(readFileSync('supabase/migrations/20261217211200_live_no_show_outcome.sql','utf8'));
    // Second-round tracking follows its displayed queue, never the first-round order.
    const stageSave = (key:string, phase:object, order:string[], version:string=v) => db.query(
      'select equidate_save_second_round_and_advance($1,$2,$3,$4,$5)', [c,version,key,phase,order]);
    const p1='p:1',p2='p:2',m1=`m:${m}`,m2=`m:${nextManual}`;
    const stageOrder=[p2,m2,m1,p1];
    await db.exec(readFileSync('supabase/migrations/20261220113000_live_partial_faults_keep_current.sql','utf8'));
    await db.query("update competition_classes set name='TD',catalog=null where id=$1",[c]);
    await db.query("update live_tracking set current_position=1 where class_id=$1",[c]);
    await db.query("update manual_live_tracking set current_manual_id=null where class_id=$1",[c]);
    await db.exec('set role authenticated');
    await combined(p1,{status:'pending',faults:4},null);
    await combined(p1,{status:'pending',faults:8},null);
    await db.exec('reset role');
    assert.equal((await db.query<{current_position:number}>('select current_position from live_tracking')).rows[0].current_position,1);
    assert.deepEqual((await db.query("select status,known_faults from live_result_outcomes where entry_key='p:1'")).rows,[{status:'pending',known_faults:8}]);
    await db.exec('set role authenticated');
    await combined(p1,{faults:8,seconds:55},null);
    await db.exec('reset role');
    assert.equal((await db.query<{current_position:number}>('select current_position from live_tracking')).rows[0].current_position,2);
    await db.exec('set role authenticated');
    await combined(p1,{clear:true},null);
    await db.exec('reset role');
    await db.query("update competition_classes set name='Doble faz especial',catalog=null where id=$1",[c]);
    await db.query("update live_tracking set current_position=1 where class_id=$1",[c]);
    await db.exec('set role authenticated');
    await combined(p1,{faults:4,seconds:null},{status:'pending',faults:8});
    await db.exec('reset role');
    assert.equal((await db.query<{current_position:number}>('select current_position from live_tracking')).rows[0].current_position,1);
    await db.exec('set role authenticated');
    await combined(p1,null,{clear:true});
    await combined(p1,{clear:true},null);
    await db.exec('reset role');

    const current = async () => (await db.query<{key:string}>(
      "select coalesce((select 'm:'||current_manual_id::text from manual_live_tracking where class_id=$1),(select 'p:'||current_position::text from live_tracking where class_id=$1)) key",[c]
    )).rows[0].key;
    await db.query("update competition_classes set name='Doble recorrido',catalog=null where id=$1",[c]);
    await db.query("insert into live_second_round_qualifiers select $1,unnest($2::text[])",[c,[`p:${v}:1`,`p:${v}:2`,m1,m2]]);
    await db.exec('set role authenticated');
    for (const key of [p1,p2,m1,m2]) await combined(key,{faults:0,seconds:55},null);
    await db.exec('reset role');
    await db.query("update live_tracking set current_position=2 where class_id=$1",[c]);
    await db.query("update manual_live_tracking set current_manual_id=null,no_shows=array[$2]::uuid[] where class_id=$1",[c,nextManual]);
    await db.exec('set role anon');
    await assert.rejects(stageSave(p2,{faults:0,seconds:40},stageOrder),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await assert.rejects(stageSave(p2,{faults:0,seconds:40},stageOrder,c),/Listado cambiado/);
    await assert.rejects(stageSave(p2,{faults:0,seconds:40},[p2,'p:99']),/orden del segundo recorrido cambió/);
    await assert.rejects(stageSave(p2,{faults:0,seconds:40},[p2,p2]),/orden del segundo recorrido cambió/);
    await stageSave(p2,{status:'pending'},stageOrder);
    await db.exec('reset role');
    assert.equal(await current(),p2); // Pending did not advance.
    await db.exec('set role authenticated');
    await stageSave(p2,{faults:0,seconds:40},stageOrder);
    await db.exec('reset role');
    assert.equal(await current(),m1); // Skips no-show, then follows manually supplied DR order.
    await db.exec('set role authenticated');
    await stageSave(p2,{faults:4,seconds:40},stageOrder);
    await db.exec('reset role');
    assert.equal(await current(),m1); // A correction for a different binomio leaves tracking alone.
    await db.exec('set role authenticated');
    await assert.rejects(outcome(m1,2,'no_show',4),/Datos inválidos/);
    await stageSave(m1,{status:'no_show'},stageOrder);
    await db.exec('reset role');
    assert.equal(await current(),p1);
    assert.deepEqual((await db.query('select status,known_faults from live_result_outcomes where part=2')).rows,[{status:'no_show',known_faults:null}]);
    assert.deepEqual((await db.query('select obstacle_faults,phase2_faults,phase2_seconds from manual_live_entries where id=$1',[m])).rows,
      [{obstacle_faults:0,phase2_faults:null,phase2_seconds:null}]);
    await db.query("update competition_classes set name='1D',catalog=null where id=$1",[c]);
    await db.exec('set role authenticated');
    await stageSave(p1,{status:'eliminated'},[p1,m2,m1,p2]);
    await db.exec('reset role');
    assert.equal(await current(),null); // No-show and completed numeric/status entries all skipped.
    await db.query("update live_tracking set current_position=2 where class_id=$1",[c]);
    await db.exec('set role authenticated');
    await stageSave(p2,{faults:0,seconds:35},stageOrder);
    await stageSave(p2,{clear:true},stageOrder);
    await db.exec('reset role');
    assert.equal(await current(),p2); // Correcting or clearing the selected previous result does not advance.
    assert.equal((await db.query<{phase2_seconds:string|null}>('select phase2_seconds from provisional_live_results where position=2')).rows[0].phase2_seconds,null);
  } finally { await db.close(); }
});
