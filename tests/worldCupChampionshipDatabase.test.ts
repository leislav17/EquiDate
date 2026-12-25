import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('World Cup scoring mode requires original starters and persists marks; drafts remain private',async()=>{
 const db=new PGlite();
 await db.exec(`create role anon; create role authenticated; create schema equidate_private;
 create table public.events(id uuid primary key,status text);
 grant select on public.events to anon,authenticated;
 create function public.equidate_is_admin() returns boolean language sql stable as 'select false';`);
 for(const f of ['20261219151800_official_championship_results','20261225153000_championship_tiebreaks','20261225154000_championship_world_cup']){
  await db.exec(readFileSync('supabase/migrations/'+f+'.sql','utf8'));
 }
 const e='00000000-0000-0000-0000-000000000001';
 await db.query("insert into events values($1,'published')",[e]);
 await assert.rejects(db.query("insert into championship_results(event_id,title,category,scoring_mode) values($1,'C','A','world_cup')",[e]));
 await db.query("insert into championship_results(event_id,title,category,scoring_mode,initial_participants,world_cup_marks) values($1,'C','A','world_cup',80,$2::jsonb)",[e,JSON.stringify({'[]':{first:'1',second:'2',round1:'0',round2:'4',time2:'51'}})]);
 assert.equal((await db.query('select * from championship_results')).rows.length,1);
 await db.exec('set role anon');
 assert.equal((await db.query('select * from championship_results')).rows.length,0);
 await db.close();
});
