import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('statuses are scoped to an authorized class, never invent a mark, advance the queue and respect sharing', async()=>{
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
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql'])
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
    const outcome=(key:string,part:number,status:string|null,faults:number|null=null)=>db.query('select equidate_live_outcome($1,\'save\',$2,$3::smallint,$4,$5)',[c,key,part,status,faults]);
    const editClub=(position:number|null,manual:string|null,club:string|null,eventId=e)=>
      db.query('select equidate_edit_live_entry_club($1,$2,$3,$4,$5,$6,$7,$8,$9)',[eventId,c,v,position,manual,'Demo','Polo','A',club]);
    await db.exec('set role anon');
    await assert.rejects(editClub(1,null,'Club público'),/permission denied/i);
    assert.equal((await db.query('select * from manual_live_entries')).rows.length,0);
    await assert.rejects(outcome('p:1',1,'retired'));
    await db.exec('reset role; set role authenticated');
    await assert.rejects(outcome('p:1',1,'retired'));
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(editClub(1,null,'Club ajeno',v),/Concurso no autorizado/);
    await assert.rejects(editClub(1,null,'x'.repeat(301)),/Club inválido/);
    await assert.rejects(outcome('p:77',1,'retired'));
    await assert.rejects(outcome('p:1',2,'retired'));
    await outcome(`m:${m}`,1,'eliminated');
    await outcome('p:1',1,'pending',0);
    await outcome(`m:${m}`,1,'retired');
    await editClub(1,null,'  CAE  ');
    await editClub(null,m,'Club manual');
    await db.exec('reset role');
    assert.equal((await db.query<{club:string}>("select entries->0->>'club' as club from live_start_snapshots")).rows[0].club,'CAE');
    assert.equal((await db.query<{club:string|null}>("select entries->0->>'club' as club from start_list_versions")).rows[0].club,null);
    assert.equal((await db.query<{club:string}>('select club from manual_live_entries')).rows[0].club,'Club manual');
    await db.exec('set role authenticated');
    await editClub(null,m,'  ');
    assert.equal((await db.query<{club:string|null}>('select club from manual_live_entries')).rows[0].club,null);
    const saved = await db.query<{entry_key:string;status:string}>('select entry_key,status from live_result_outcomes order by recorded_order');
    assert.deepEqual(saved.rows,[{entry_key:`m:${m}`,status:'retired'},{entry_key:'p:1',status:'pending'}]);
    await db.exec('reset role');
    assert.equal((await db.query('select * from provisional_live_results')).rows.length,0);
    assert.equal((await db.query<{current_position:number}>('select current_position from live_tracking')).rows[0].current_position,2);
    await db.exec('set role anon');
    assert.equal((await db.query('select * from live_result_outcomes')).rows.length,2);
    assert.equal((await db.query('select * from manual_live_entries')).rows.length,1);
    await db.exec('reset role');
    await db.query('select equidate_save_published_combined($1,$2,$3,$4,1,0,55,null,null)',[u,e,c,v]);
    assert.equal((await db.query("select * from live_result_outcomes where entry_key='p:1'")).rows.length,0);
    await db.query('select equidate_set_second_round_qualification($1,$2,$3,$4,1,null,true)',[u,e,c,v]);
    await db.exec('set role authenticated');
    await outcome('p:1',2,'retired');
    await db.exec('reset role');
    await db.exec('set role authenticated');
    await editClub(1,null,'Club corregido después del resultado');
    await db.exec('reset role');
    assert.equal((await db.query<{club:string}>("select entries->0->>'club' as club from live_start_snapshots")).rows[0].club,
      'Club corregido después del resultado');
    assert.equal((await db.query<{status:string}>("select status from live_result_outcomes where entry_key='p:1' and part=2")).rows[0].status,'retired');
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds,phase2_seconds from provisional_live_results')).rows,
      [{obstacle_faults:0,time_seconds:'55.00',phase2_seconds:null}]);
    const setFinished=(value:boolean|null,eventId=e)=>
      db.query<{state:{started:boolean;finished_at:string|null}}>('select equidate_live_class_finished($1,$2,$3) as state',[eventId,c,value]);
    const admin='00000000-0000-0000-0000-000000000006';
    await db.query("insert into auth.users values($1,'{\"equidate_admin\":true}',null)",[admin]);
    await db.exec('set role anon');
    await assert.rejects(setFinished(true),/permission denied/i);
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(setFinished(true,v),/Concurso no autorizado/);
    assert.deepEqual((await setFinished(null)).rows[0].state,{started:true,finished_at:null});
    const finished=(await setFinished(true)).rows[0].state.finished_at;
    assert.ok(finished);
    assert.equal((await setFinished(true)).rows[0].state.finished_at,finished);
    await db.exec('reset role; set role anon');
    assert.ok((await db.query<{finished_at:Date}>('select finished_at from live_start_snapshots')).rows[0].finished_at);
    assert.equal((await db.query('select * from provisional_live_results')).rows.length,1);
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
    assert.equal((await setFinished(false)).rows[0].state.finished_at,null);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await setFinished(true);
    await db.exec('reset role');
    await db.query('select equidate_set_live_visibility($1,$2,$3,false)',[u,e,c]);
    await db.exec('set role anon');
    assert.equal((await db.query('select finished_at from live_start_snapshots')).rows.length,0);
    await db.exec('reset role');
    await db.exec('set role anon');
    assert.equal((await db.query('select * from live_result_outcomes')).rows.length,0);
    assert.equal((await db.query('select * from manual_live_entries')).rows.length,0);
    await db.exec('reset role; set role authenticated');
    assert.equal((await db.query<{equidate_live_outcome:unknown[]}>('select equidate_live_outcome($1)',[c])).rows[0].equidate_live_outcome.length,2);
    // Exercise the same RPC the live editor uses as an Admin with no external assignment.
    await db.exec('reset role');
    for (const name of ['20261211225000_optional_first_phase_live_time.sql',
      '20261212002400_combined_live_row_save.sql','20261217000052_admin_live_results.sql']) {
      await db.exec(readFileSync('supabase/migrations/' + name, 'utf8'));
    }
    await db.query("select equidate_set_live_visibility($1,$2,$3,true)",[admin,e,c]);
    await db.query("update events set end_date=current_date-5 where id=$1",[e]);
    await db.exec('set role authenticated');
    const save = () => db.query("select equidate_save_live_row($1,$2,'p:1',$3::jsonb,null)",
      [c,v,JSON.stringify({faults:4,seconds:56.23})]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(save(),/Concurso no autorizado/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
    await save();
    await db.exec('reset role');
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds from provisional_live_results')).rows,
      [{obstacle_faults:4,time_seconds:'56.23'}]);
    await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[admin]);
    await db.exec('set role authenticated');
    await assert.rejects(save(),/Concurso no autorizado/);
  } finally { await db.close(); }
});
