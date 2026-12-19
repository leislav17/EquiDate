import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('live roster suggestions require authorized access and preserve independent scores and official list', async()=>{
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
    for(const name of ['20261118151405_provisional_live_results.sql','20261119104700_live_results_two_phases.sql','20261119105343_live_tracking.sql','20261119230837_live_reorder.sql','20261120010000_manual_live_entries.sql','20261120020000_live_manual_order.sql','20261120130308_combined_live_tracking_order.sql','20261120163022_manual_live_tracking.sql','20261120124332_live_result_starts.sql','20261120170632_live_results_visibility.sql','20261120214451_double_round_qualification.sql','20261121072240_recognize_single_jump_off.sql','20261122130000_live_start_snapshot.sql','20261205003846_live_result_outcomes.sql','20261122140000_edit_live_entry.sql','20261209124956_edit_live_entry_club.sql','20261209132419_live_class_finished.sql','20261211224100_live_entry_search_order_current.sql','20261212005700_edit_live_entry_order.sql','20261212013300_double_round_order.sql','20261217000052_admin_live_results.sql'])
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



    await db.exec(`create schema if not exists equidate_private;
      create table public.equidate_roster_profiles(number bigint primary key, kind text, name text, club text, category text, merged_into bigint);`);
    const names = readFileSync('supabase/migrations/20261215223900_roster_publication_links.sql','utf8');
    await db.exec(names.slice(names.indexOf('CREATE FUNCTION'),names.indexOf('CREATE TABLE')));
    await db.exec(readFileSync('supabase/migrations/20261219102500_live_roster_suggestions.sql','utf8'));
    await db.exec(`insert into equidate_roster_profiles values
      (1,'rider','María Juana Torres',null,null,null),(2,'horse','Tormenta',null,null,null),(3,'rider','Leandro Test',null,null,null);`);
    await db.query(`update live_start_snapshots set entries='[{"position":1,"rider":"Maria Juanna Torres","horse":"Tormentaa"},{"position":2,"rider":"Leandro Test","horse":"Otro"}]' where class_id=$1`,[c]);
    await db.query('insert into provisional_live_results(class_id,start_version_id,position,obstacle_faults,time_seconds) values($1,$2,1,4,56)',[c,v]);
    const before=await db.query('select * from provisional_live_results');
    const official=await db.query('select * from start_list_versions');
    const rpc=(action='list',key:string|null=null,kind:string|null=null,profile:number|null=null,name:string|null=null)=>db.query<{res:any[]}>(
      'select equidate_live_roster_suggestions($1,$2,$3,$4,$5,$6,$7,$8) as res',[e,c,v,action,key,kind,profile,name]);
    await db.exec('set role anon');
    await assert.rejects(rpc(),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await assert.rejects(rpc(),/no autorizado/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
    const listed=(await rpc()).rows[0].res;
    assert.deepEqual(listed.map(x=>[x.entry_key,x.kind,x.suggestions.map((j:any)=>j.id)]).sort(),[['p:1','horse',['2']],['p:1','rider',['1']]]);
    await assert.rejects(rpc('accept','p:1','rider',1,'wrong'),/nombre cambió/);
    assert.equal((await rpc('reject','p:1','horse',null,'Tormentaa')).rows[0].res.length,1);
    const accepted=(await rpc('accept','p:1','rider',1,'Maria Juanna Torres')).rows[0].res;
    assert.deepEqual(accepted.map(x=>[x.name,x.linked]),[['María Juana Torres',true]]);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select * from provisional_live_results')).rows,before.rows);
    assert.deepEqual((await db.query('select * from start_list_versions')).rows,official.rows);
    await db.query(`update live_start_snapshots set entries=jsonb_set(entries,'{0,rider}','"Maria Juanna Torres"') where class_id=$1`,[c]);
    assert.equal((await db.query('select * from equidate_live_internal.live_roster_links')).rows.length,0);
    await db.query("update manual_live_entries set horse='Tormentaa' where id=$1",[m]);
    await db.exec('set role authenticated');
    const manual=(await rpc('accept','m:'+m,'horse',2,'Tormentaa')).rows[0].res;
    assert(manual.some(x=>x.entry_key==='m:'+m && x.name==='Tormenta' && x.linked));
    await db.exec('reset role');
    assert.equal((await db.query<{horse:string}>('select horse from manual_live_entries where id=$1',[m])).rows[0].horse,'Tormenta');
    await db.query("update manual_live_entries set horse='Otro' where id=$1",[m]);
    assert.equal((await db.query('select * from equidate_live_internal.live_roster_links')).rows.length,0);
  } finally { await db.close(); }
});
