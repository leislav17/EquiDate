import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('manual entry labels order live advance; clearing a current rider never advances the sequence', async()=>{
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
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql','20261211224100_live_entry_search_order_current.sql','20261212005700_edit_live_entry_order.sql','20261212013300_double_round_order.sql'])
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

    const add=(label:string,eventId=e,classId=c,version:string|null=v)=>db.query<{id:string}>(
      "select equidate_add_ordered_live_entry($1,$2,$3,'Jinete Demo','Caballo Demo','Tercera Mayor',$4) as id",
      [eventId,classId,version,label]);
    const clear=(position:number|null,manual:string|null)=>db.query(
      'select equidate_clear_live_current($1,$2,$3,$4,$5)',[e,c,v,position,manual]);
    await db.exec('set role anon');
    await assert.rejects(add('A'), /permission denied/);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(clear(1,null), /no autorizado/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(add('A',v), /no autorizado/);
    await assert.rejects(add('12X'), /Orden inválido/);
    const letterB=(await add('b')).rows[0].id;
    const bis=(await add('1BIS')).rows[0].id;
    const letterA=(await add('a')).rows[0].id;
    const anotherBis=(await add(' 1  biS ')).rows[0].id;
    await clear(2,null);
    await db.exec('reset role');
    const order=await db.query<{entries:string[]}>('select entries from live_combined_order');
    assert.deepEqual(order.rows[0].entries,[`m:${letterA}`,`m:${letterB}`,'p:1',`m:${bis}`,`m:${anotherBis}`,'p:2',`m:${m}`]);
    assert.equal((await db.query<{current_position:number}>('select current_position from live_tracking')).rows[0].current_position,1);
    await db.exec('set role authenticated');
    await clear(1,null);
    await db.exec('reset role');
    assert.equal((await db.query<{current_position:number|null}>('select current_position from live_tracking')).rows[0].current_position,null);
    await db.query("select equidate_published_tracking_action($1,$2,$3,$4,1,'current')",[u,e,c,v]);
    await db.query("select equidate_advance_combined($1,$2,$3,$4,'p:1')",[u,e,c,v]);
    assert.equal((await db.query<{current_manual_id:string}>('select current_manual_id from manual_live_tracking')).rows[0].current_manual_id,bis);
    await db.exec('set role authenticated');
    await clear(null,bis);
    await db.exec('reset role');
    assert.equal((await db.query<{current_manual_id:string|null}>('select current_manual_id from manual_live_tracking')).rows[0].current_manual_id,null);
    const manualClass='00000000-0000-0000-0000-000000000006';
    await db.query("insert into competition_classes(id,event_id,name) values($1,$2,'TD')",[manualClass,e]);
    await db.query('insert into live_result_starts(class_id) values($1)',[manualClass]);
    await db.exec('set role authenticated');
    const manualOne=(await add('1',e,manualClass,null)).rows[0].id;
    const manualTwo=(await add('2',e,manualClass,null)).rows[0].id;
    const manualBis=(await add('1bis',e,manualClass,null)).rows[0].id;
    await db.exec('reset role');
    const manualOrder=await db.query<{entries:string[]}>('select entries from live_manual_only_order where class_id=$1',[manualClass]);
    assert.deepEqual(manualOrder.rows[0].entries,[`m:${manualOne}`,`m:${manualBis}`,`m:${manualTwo}`]);
    const edit=(position:number|null, manualId:string|null, label:string, classId=c, version:string|null=v)=>
      db.query("select equidate_edit_live_entry_with_order($1,$2,$3,$4,$5,'Inés','Tordillo','Segunda','Club nuevo',$6)",[e,classId,version,position,manualId,label]);
    await db.query("select equidate_save_published_combined($1,$2,$3,$4,1,4,55.28,null,null)",[u,e,c,v]);
    await db.exec('set role anon');
    await assert.rejects(edit(1,null,'3'),/permission denied/);
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await assert.rejects(edit(1,null,'3'),/no autorizad[oa]/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(edit(1,null,'2'),/ocupado/);
    await edit(1,null,'3');
    const relocatedBis=(await add('3 BIS')).rows[0].id;
    await edit(null,manualTwo,'A',manualClass,null);
    await assert.rejects(edit(null,manualTwo,'1',manualClass,null),/ocupado/);
    await db.exec('reset role');
    const renamed=await db.query<{entries:string[]}>('select entries from live_combined_order where class_id=$1',[c]);
    assert.deepEqual(renamed.rows[0].entries,[`m:${letterA}`,`m:${letterB}`,`m:${bis}`,`m:${anotherBis}`,'p:2','p:1',`m:${relocatedBis}`,`m:${m}`]);
    const snapshot=await db.query<{entries:any[]}>('select entries from live_start_snapshots where class_id=$1',[c]);
    assert.equal(snapshot.rows[0].entries[0].entry_label,'3');
    assert.equal(snapshot.rows[0].entries[0].club,'Club nuevo');
    assert.equal(snapshot.rows[0].entries[0].position,1);
    const marks=await db.query('select position,obstacle_faults,time_seconds from provisional_live_results where class_id=$1',[c]);
    assert.deepEqual(marks.rows,[{position:1,obstacle_faults:4,time_seconds:'55.28'}]);
    const start=await db.query<{entries:any[]}>('select entries from start_list_versions where id=$1',[v]);
    assert.equal(start.rows[0].entries[0].entry_label,undefined);
    assert.equal(start.rows[0].entries[0].position,1);
    const manualRelabeled=await db.query<{entries:string[]}>('select entries from live_manual_only_order where class_id=$1',[manualClass]);
    assert.deepEqual(manualRelabeled.rows[0].entries,[`m:${manualTwo}`,`m:${manualOne}`,`m:${manualBis}`]);

    // A separate DR order survives reload without changing the first-round sequence.
    await db.query("update competition_classes set live_format='double_round' where id=$1",[c]);
    await db.query("insert into live_second_round_qualifiers(class_id,entry_key) values($1,$2),($1,$3)",[c,'p:'+v+':1','m:'+letterA]);
    const dr=(rev:number|null,order:string[]|null)=>db.query<{state:{entries:string[];revision:number}}>(
      'select equidate_double_round_order($1,$2,$3,$4) as state',[c,v,rev,order]);
    await db.exec('set role anon');
    await assert.rejects(dr(0,['p:1','m:'+letterA]),/permission denied/);
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await assert.rejects(dr(0,['p:1']),/no autorizada/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    await assert.rejects(dr(0,['p:2']),/solo binomios/);
    await assert.rejects(dr(0,['p:1','p:1']),/solo binomios/);
    const savedDR=['m:'+letterA,'p:1'];
    assert.deepEqual((await dr(0,savedDR)).rows[0].state,{entries:savedDR,revision:1});
    assert.deepEqual((await dr(null,null)).rows[0].state,{entries:savedDR,revision:1});
    await assert.rejects(dr(0,savedDR.slice().reverse()),/Otra sesión/);
    await db.exec('reset role');
    assert.deepEqual((await db.query<{entries:string[]}>('select entries from live_combined_order where class_id=$1',[c])).rows[0].entries,renamed.rows[0].entries);
    await db.query('update live_result_starts set public_visible=false where class_id=$1',[c]);
    await db.exec('set role anon');
    assert.equal((await db.query('select entries from live_double_round_order')).rows.length,0);
    await db.exec('reset role');
    await db.query('update live_result_starts set public_visible=true where class_id=$1',[c]);
    await db.exec('set role anon');
    assert.deepEqual((await db.query('select entries from live_double_round_order')).rows,[{entries:savedDR}]);
    await db.exec('reset role');
  } finally { await db.close(); }
});
