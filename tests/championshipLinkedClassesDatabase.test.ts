import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('championship class selections preserve order and reject duplicates and foreign event classes',async()=>{
 const db=new PGlite();
 await db.exec(`create role anon; create role authenticated; create schema equidate_private;
 create table public.events(id uuid primary key,status text);
 create table public.competition_classes(id uuid primary key,event_id uuid);
 grant select on public.events,public.competition_classes to anon,authenticated;
 create function public.equidate_is_admin() returns boolean language sql stable as 'select false';`);
 for(const f of ['20261219151800_official_championship_results','20261225153000_championship_tiebreaks','20261225154000_championship_world_cup','20261225155300_championship_continental','20261225155400_championship_linked_classes']){
  await db.exec(readFileSync('supabase/migrations/'+f+'.sql','utf8'));
 }
 const id=(n:number)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 await db.query("insert into events values($1,'published'),($2,'published')",[id(1),id(2)]);
 await db.query("insert into competition_classes values($1,$3),($2,$3),($4,$5)",[id(3),id(4),id(1),id(5),id(2)]);
 await db.query("insert into championship_results(id,event_id,title,category,linked_class_ids) values($1,$2,'C','A',ARRAY[$3,$4]::uuid[])",[id(6),id(1),id(4),id(3)]);
 const result=await db.query<{linked_class_ids:string[]}>('select linked_class_ids from championship_results');
 assert.deepEqual(result.rows[0].linked_class_ids,[id(4),id(3)]);
 await assert.rejects(db.query('update championship_results set linked_class_ids=ARRAY[$1,$1]::uuid[]',[id(3)]));
 await assert.rejects(db.query('update championship_results set linked_class_ids=ARRAY[$1]::uuid[]',[id(5)]));
 await db.close();
});
