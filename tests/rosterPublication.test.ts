import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { projectPublishedRosterNames } from '../src/utils/rosterPublication.ts';

test('canonical names only change identities, not position, class fields, or results',()=>{
 const old={id:'v',entries:[{position:2,rider:'Olivia Bisso',horse:'Calchaqui',club:'CHAM',category:'3MY',rank:'28',values:{time:'37,87'}}]};
 const [view]=projectPublishedRosterNames([old],[{source:'result',version_id:'v',position:2,kind:'rider',name:'OLIVIA BISSO DOWDALL'}],'result');
 assert.deepEqual(view.entries,[{...old.entries[0],rider:'OLIVIA BISSO DOWDALL'}]);
 assert.equal(old.entries[0].rider,'Olivia Bisso');
});

test('public imports, aliases, conflicts, revision history and admin-only resolution',async()=>{
 const db=new PGlite();
 try {
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE SCHEMA auth; CREATE SCHEMA equidate_private;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
 CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('pilot.admin',true),'false')='true' $$;
 CREATE TABLE public.equidate_roster_profiles(number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL, name text NOT NULL,source_key text NOT NULL UNIQUE,club text,category text,edited boolean DEFAULT false,merged_into bigint);
 CREATE TABLE public.events(id int PRIMARY KEY,name text NOT NULL,status text NOT NULL);
 CREATE TABLE public.competition_classes(id int PRIMARY KEY,event_id int NOT NULL,number text,name text,event_date date);
 CREATE TABLE public.start_list_versions(id uuid PRIMARY KEY,entries jsonb);
 CREATE TABLE public.result_list_versions(id uuid PRIMARY KEY,entries jsonb);
 CREATE TABLE public.start_lists(class_id int PRIMARY KEY,version_id uuid);
 CREATE TABLE public.result_lists(class_id int PRIMARY KEY,version_id uuid);
 CREATE TABLE public.equidate_start_roster_links(version_id uuid,position int,kind text,profile bigint);
 INSERT INTO public.events VALUES(1,'CAE','published'),(2,'privado','draft');
 INSERT INTO public.competition_classes VALUES(1,1,'5','Prueba','2026-12-11'),(2,1,'6','Prueba','2026-12-11'),(3,1,'7','Prueba','2026-12-11'),(4,2,'1','Privada','2026-12-11'),(5,1,'8','Prueba','2026-12-11');
 INSERT INTO public.equidate_roster_profiles(kind,name,source_key) VALUES('rider','OLIVIA BISSO DOWDALL','fea:1'),
 ('horse','SOLAGUAYRE CALCHAQUI','fea:2'),('rider','BISSO DOWDALL OLIVIA','fea:3');
 UPDATE public.equidate_roster_profiles SET merged_into=1 WHERE number=3;
 `);
 await db.exec(await readFile(new URL('../supabase/migrations/20261215223900_roster_publication_links.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261220090144_rider_search_roster_roots.sql',import.meta.url),'utf8'));
 const id=(n:number)=>`00000000-0000-0000-0000-00000000000${n}`;
 async function publish(source:'start'|'result',n:number,name:string,horse='Solaguayre Calchaquí'){
  await db.query(`insert into public.${source}_list_versions values($1,$2)`,[id(n),JSON.stringify([{position:7,rider:name,horse,club:'CHAM',rank:'9'}])]);
  await db.query(`insert into public.${source}_lists values($1,$2)`,[n,id(n)]);
 }
 const projection=async()=>{
  const r=await db.query<{d:{names:{name:string;version_id:string}[];rider_profiles:{id:number;name:string;sources:string[]}[]}}> ('select public.equidate_roster_display_names($1::uuid[],$2::uuid[]) d',[[id(1)],[id(2),id(3),id(4),id(5)]]);
  return r.rows[0].d;
 };
 const pending=async()=> (await db.query<{p:{total:number}}>('select public.equidate_roster_pending(0) p')).rows[0].p;
 await publish('start',1,'Bisso Dowdall Olivia'); // existing merged alias
 await publish('result',2,'Olivia Bisso'); // not guessed and not blocked even without a start list
 await publish('result',4,'Olivia Bisso Dowdall'); // private event
 await db.exec('SET ROLE anon');
 assert.ok(!(await projection()).names.some(r=>r.version_id===id(4)));
 assert.deepEqual((await projection()).rider_profiles,[{id:1,name:'OLIVIA BISSO DOWDALL',sources:[`start:${id(1)}:7`]}]);
 await assert.rejects(pending,/permission denied/);
 await assert.rejects(db.query('select * from equidate_private.roster_publication_identity'),/permission denied/);
 await db.exec('RESET ROLE; SET ROLE authenticated; SET pilot.admin = false');
 await assert.rejects(pending,/Solo administradores/);
 await db.exec('SET pilot.admin = true');
 assert.equal((await pending()).total,1);
 await db.query("select public.equidate_resolve_roster_pending('result',$1,7,'rider',1,null,true)",[id(2)]);
 assert.equal((await pending()).total,0);
 await db.exec('RESET ROLE');
 await publish('result',3,'Olivia Bisso');
 assert.equal((await projection()).names.filter(r=>r.name==='OLIVIA BISSO DOWDALL'&&r.version_id!==id(4)).length,3);
 assert.deepEqual((await projection()).rider_profiles,[{id:1,name:'OLIVIA BISSO DOWDALL',sources:[`result:${id(2)}:7`,`result:${id(3)}:7`,`start:${id(1)}:7`]}]);
 const raw=await db.query<{rider:string;rank:string}>("select entries->0->>'rider' rider,entries->0->>'rank' rank from public.result_list_versions where id=$1",[id(2)]);
 assert.deepEqual(raw.rows,[{rider:'Olivia Bisso',rank:'9'}]);
 await db.exec("INSERT INTO public.equidate_roster_profiles(kind,name,source_key) VALUES('rider','Olivia Bisso','local:duplicate')");
 await publish('result',5,'Olivia Bisso','Nuevo Caballo');
 assert.equal((await pending()).total,2); // exact-name conflict with alias, and unknown horse
 await db.query("select public.equidate_resolve_roster_pending('result',$1,7,'horse',null,'Nuevo Caballo',false)",[id(5)]);
 assert.equal((await pending()).total,1);
 await db.query('UPDATE public.result_lists SET version_id=null WHERE class_id=5');
 assert.equal((await pending()).total,0);
 } finally { await db.close(); }
});
