import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('unified championship settings seed Copa from real class IDs and public RPC exposes rules, not drafts',async()=>{
 const db=new PGlite();
 await db.exec(`create role anon; create role authenticated; create schema equidate_private;
 create table public.events(id uuid primary key,status text,slug text);
 create table public.competition_classes(id uuid primary key,event_id uuid,number text);
 create table public.championship_point_rules(event_id uuid,final_multiplier numeric,tie_policy text);
 grant select on public.events,public.competition_classes to anon,authenticated;
 create function public.equidate_is_admin() returns boolean language sql stable as 'select false';`);
 const e='00000000-0000-0000-0000-000000000001';
 await db.query("insert into events values($1,'published','copa-de-verano-2027')",[e]);
 await db.query("insert into championship_point_rules values($1,1.5,'shared')",[e]);
 for(const n of ['9','24','41','48'])await db.query("insert into competition_classes values(gen_random_uuid(),$1,$2)",[e,n]);
 for(const f of ['20261219151800_official_championship_results','20261225153000_championship_tiebreaks','20261225154000_championship_world_cup','20261225155300_championship_continental','20261225155400_championship_linked_classes','20261225155700_championship_live_configuration']){
  await db.exec(readFileSync('supabase/migrations/'+f+'.sql','utf8'));
 }
 const defs=await db.query<{title:string;discard_count:number}>('select * from equidate_live_championships($1)',[e]);
 assert.equal(defs.rows[0].title,'Gold Tour');assert.equal(defs.rows[0].discard_count,1);
 assert.equal('entries' in defs.rows[0],false);
 await db.exec('set role anon');
 assert.equal((await db.query('select * from championship_results')).rows.length,0);
 assert.equal((await db.query('select * from equidate_live_championships($1)',[e])).rows.length,1);
 await db.exec('reset role');
 await db.exec("update events set status='draft'");
 assert.equal((await db.query('select * from equidate_live_championships($1)',[e])).rows.length,0);
 await db.close();
});
