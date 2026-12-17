import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { validateStartEntries,startEntryLabel } from '../src/utils/startLists.ts';
import { obsStartRows } from '../src/utils/obsStartOrder.ts';

const entry=(position:number|string,i:number)=>({position,rider:'Jinete '+i,horse:'Caballo '+i,scheduledTime:'08:30'});
const mixed=[entry(2,1),entry('b',2),entry('1BIS',3),entry('a',4),entry(1,5),entry(13,6)];
test('mixed published starts sort letters then number and bis, never expose artificial numbers',()=>{
 const list=validateStartEntries(mixed);
 const printed=['A','B','1','1 bis','2','13'];
 assert.deepEqual(list.map(startEntryLabel),printed);
 assert.deepEqual(list.map(x=>x.position),[1,2,3,4,5,6]);
 assert.deepEqual(list.map(x=>x.scheduledTime),Array(6).fill('08:30'));
 assert.equal(list[0].rider,'Jinete 4');
 assert.deepEqual(validateStartEntries(list),list);
 assert.deepEqual(obsStartRows(list).map(startEntryLabel),printed);
 assert.deepEqual(validateStartEntries([entry(13,6),entry(2,1)]).map(x=>x.position),[2,13]);
 assert.throws(()=>validateStartEntries([entry('B',1),entry('b',2)]),/repetido/);
 assert.throws(()=>validateStartEntries([entry('AB',1)]),/inválido/);
 assert.throws(()=>validateStartEntries([entry('0 bis',1)]),/inválido/);
});
test('database accepts encoded labels without breaking numeric IDs or allowing duplicates',async()=>{
 const db=new PGlite();
 try {
  await db.exec("create table public.competition_classes(id int primary key,name text); create table public.start_list_versions(class_id int,entries jsonb); insert into public.competition_classes values(1,'1m'),(2,'Pasadas');");
  await db.exec(await readFile(new URL('../supabase/migrations/20261215230900_structured_start_letters.sql',import.meta.url),'utf8'));
  await db.exec("create trigger check_start before insert on public.start_list_versions for each row execute function public.equidate_validate_start_entries();");
  const list=validateStartEntries(mixed);
  const saved=await db.query<{entries:typeof list}>('insert into public.start_list_versions values(1,$1::jsonb) returning entries',[JSON.stringify([...list].reverse())]);
  assert.deepEqual(saved.rows[0].entries,list);
  await assert.rejects(db.query('insert into public.start_list_versions values(1,$1::jsonb)',[JSON.stringify([{...list[0],entry_label:'B'},{...list[1],entry_label:'A'}])]),/posiciones internas/);
  await assert.rejects(db.query('insert into public.start_list_versions values(1,$1::jsonb)',[JSON.stringify([{...list[0]},{...list[1],entry_label:'A'}])]),/repetido/);
  await assert.rejects(db.query('insert into public.start_list_versions values(1,$1::jsonb)',[JSON.stringify([{...list[0],entry_label:'AA'}])]),/visible inválido/);
  await db.query('insert into public.start_list_versions values(2,$1::jsonb)',[JSON.stringify([{...list[0]},{...list[0],position:2,entry_label:'B'}])]);
 }finally{await db.close();}
});
