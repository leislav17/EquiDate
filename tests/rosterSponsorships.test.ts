import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const uuid=(n:number)=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const migration = (file:string)=>readFile(new URL('../supabase/migrations/'+file+'.sql',import.meta.url),'utf8');

test('sponsorships respect permissions, scope, canonical links, live visibility and result versions',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated;
   CREATE SCHEMA auth; CREATE SCHEMA equidate_private; CREATE SCHEMA equidate_live_internal;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('pilot.actor',true),'')::uuid $$;
   CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('pilot.admin',true)='true' $$;
   CREATE TABLE public.equidate_roster_profiles(number bigint PRIMARY KEY,kind text NOT NULL,name text NOT NULL,
     merged_into bigint REFERENCES public.equidate_roster_profiles(number));
   CREATE TABLE public.events(id uuid PRIMARY KEY,name text,status text,hide_global_sponsors boolean NOT NULL DEFAULT false, discipline text);
   CREATE TABLE public.competition_classes(id uuid PRIMARY KEY,event_id uuid REFERENCES public.events(id),number text,name text,event_date date);
   CREATE TABLE public.start_list_versions(id uuid PRIMARY KEY,entries jsonb);
   CREATE TABLE public.result_list_versions(id uuid PRIMARY KEY,entries jsonb);
   CREATE TABLE public.start_lists(class_id uuid PRIMARY KEY,version_id uuid);
   CREATE TABLE public.result_lists(class_id uuid PRIMARY KEY,version_id uuid);
   CREATE TABLE public.equidate_start_roster_links(version_id uuid,position int,kind text,profile bigint);
   CREATE TABLE public.live_start_snapshots(class_id uuid PRIMARY KEY,version_id uuid,entries jsonb);
   CREATE TABLE public.live_result_starts(class_id uuid PRIMARY KEY,public_visible boolean);
   CREATE TABLE public.manual_live_entries(class_id uuid,id uuid,rider text,horse text);
   CREATE TABLE public.documents(class_id uuid,type text);
   CREATE TABLE equidate_live_internal.live_roster_links(class_id uuid,entry_key text,kind text,name_key text,profile bigint);
   CREATE TABLE equidate_live_internal.live_roster_dismissals(class_id uuid,entry_key text,kind text,name_key text);
   CREATE TABLE public.sponsors(id uuid PRIMARY KEY,name text,image_url text,scope text,event_id uuid,active boolean,
     starts_at date,ends_at date,sort_order int);
   INSERT INTO public.events(id,name,status,hide_global_sponsors) VALUES ('${uuid(101)}','Test','published',false),
                                   ('${uuid(102)}','Private','draft',false),
                                   ('${uuid(103)}','Other','published',false);
   INSERT INTO public.competition_classes VALUES ('${uuid(201)}','${uuid(101)}','1','Prueba',CURRENT_DATE),
     ('${uuid(202)}','${uuid(102)}','2','Privada',CURRENT_DATE),
     ('${uuid(203)}','${uuid(101)}','3','Manual',CURRENT_DATE);
   INSERT INTO public.equidate_roster_profiles VALUES
     (1,'rider','Damián Ancic',null),(2,'horse','Caballo Uno',null),(3,'rider','Nombre antiguo',null),
     (4,'rider','Homónimo',null),(5,'rider','Homónimo',null),(6,'rider','Otra persona',null);
   INSERT INTO public.sponsors VALUES
    ('${uuid(301)}','AD','https://example.com/ad.png','global',NULL,true,NULL,NULL,1),
    ('${uuid(302)}','Haras','https://example.com/horse.png','global',NULL,true,NULL,NULL,2),
    ('${uuid(303)}','Baja','https://example.com/inactive.png','global',NULL,false,NULL,NULL,3),
    ('${uuid(304)}','Vencido','https://example.com/expired.png','global',NULL,true,NULL,CURRENT_DATE-10,4),
    ('${uuid(305)}','Otro concurso','https://example.com/elsewhere.png','event','${uuid(103)}',true,NULL,NULL,5),
    ('${uuid(306)}','Este concurso','https://example.com/here.png','event','${uuid(101)}',true,NULL,NULL,6);
  `);
  await db.exec(await migration('20261215223900_roster_publication_links'));
  await db.exec(await migration('20261219232841_roster_sponsorships'));
  await db.exec(await migration('20261220012434_rider_search_sponsors'));
  const admin=()=>db.exec(`RESET ROLE; SET ROLE authenticated; SET pilot.actor='${uuid(555)}'; SET pilot.admin='true'`);
  const asAnon=()=>db.exec('RESET ROLE; SET ROLE anon');
  const set=(p:number,ids?:number[])=>
    db.query<{value:{selected_ids:string[]; choices:{id:string;active:boolean}[]}}>(
      'select public.equidate_roster_sponsors($1::bigint,$2::uuid[]) AS value',[p,ids?.map(uuid)??null])
      .then(r=>r.rows[0].value);
  const batch=(id=201)=>db.query<{value:{versions: Record<string,string|null>;start: Record<string,{id:string}[]>;
    results: Record<string,{id:string}[]>;live: Record<string,{id:string}[]>}}>(
      'select public.equidate_public_binomial_sponsors($1) as value',[uuid(id)]).then(r=>r.rows[0].value);
  const ids=(logos:{id:string}[]|undefined)=>logos?.map(x=>x.id);

  await asAnon();
  await assert.rejects(set(1,[301]),/permission denied/);
  await assert.rejects(db.query('select * from equidate_sponsor_internal.roster_sponsors'),/permission denied/);
  await db.exec(`RESET ROLE; SET ROLE authenticated; SET pilot.actor='${uuid(444)}'; SET pilot.admin='false'`);
  await assert.rejects(set(1,[301]),/Solo administradores/);
  await admin();
  assert.deepEqual((await set(1,[301,301,303,304,305,306])).selected_ids,[301,303,304,305,306].map(uuid));
  assert.equal((await set(1)).choices.find(x=>x.id===uuid(304))?.active,false);
  await assert.rejects(set(1,[301,999]),/no válidos/);
  assert.ok((await set(1)).selected_ids.includes(uuid(306))); // invalid batch did not partially replace assignments
  await set(2,[301,302]); await set(3,[302]); await set(4,[302]);
  await db.exec(`RESET ROLE;
   UPDATE public.equidate_roster_profiles SET merged_into=1 WHERE number=3;
   INSERT INTO public.start_list_versions VALUES
    ('${uuid(401)}','[{"position":7,"rider":"Nombre antiguo","horse":"Caballo Uno"},{"position":9,"rider":"Alias desconocido","horse":""}]'),
    ('${uuid(402)}','[{"position":4,"rider":"Damián Ancic","horse":"Caballo Uno"}]');
   INSERT INTO public.start_lists VALUES ('${uuid(201)}','${uuid(401)}'),('${uuid(202)}','${uuid(402)}');
   INSERT INTO public.equidate_start_roster_links VALUES ('${uuid(401)}',9,'rider',1);
   INSERT INTO public.live_result_starts VALUES ('${uuid(201)}',true),('${uuid(203)}',true);
   INSERT INTO public.live_start_snapshots VALUES
     ('${uuid(201)}','${uuid(401)}','[{"position":7,"rider":"Otra persona","horse":"Caballo Uno"},{"position":9,"rider":"Alias desconocido","horse":""}]'),
     ('${uuid(203)}',null,'[]');
   INSERT INTO public.manual_live_entries VALUES
    ('${uuid(201)}','${uuid(501)}','Entrada nueva','Venta'),
    ('${uuid(201)}','${uuid(502)}','DAmian Ancic','Caballo Uno'),
    ('${uuid(201)}','${uuid(503)}','Homónimo','Venta'),
    ('${uuid(203)}','${uuid(504)}','Damián Ancic','Venta'),
    ('${uuid(201)}','${uuid(505)}','Damián Ancic','Venta');
   INSERT INTO equidate_live_internal.live_roster_dismissals VALUES ('${uuid(201)}','m:${uuid(505)}','rider','DAMIAN ANCIC');
   INSERT INTO equidate_live_internal.live_roster_links VALUES ('${uuid(201)}','m:${uuid(501)}','rider','ENTRADA NUEVA',1);
  `);
  await asAnon();
  const logos=await batch();
  assert.deepEqual(logos.versions,{start:uuid(401),live:uuid(401),results:null});
  assert.deepEqual(ids(logos.start[7]),[301,302,306].map(uuid)); // dual assignment AD appears once
  assert.deepEqual(ids(logos.start[9]),[301,302,306].map(uuid)); // explicit link and inherited horse-branded rider sponsor
  assert.deepEqual(ids(logos.live['p:7']),[301,302].map(uuid)); // new rider cannot inherit original rider sponsors
  assert.deepEqual(ids(logos.live['p:9']),[301,302,306].map(uuid));
  assert.deepEqual(ids(logos.live['m:'+uuid(501)]),[301,302,306].map(uuid)); // manually approved
  assert.deepEqual(ids(logos.live['m:'+uuid(502)]),[301,302,306].map(uuid)); // exact canonical
  assert.equal(logos.live['m:'+uuid(503)],undefined); // ambiguous exact name
  assert.equal(logos.live['m:'+uuid(505)],undefined); // explicit operator X suppresses fallback
  assert.deepEqual(ids((await batch(203)).live['m:'+uuid(504)]),[301,302,306].map(uuid)); // live without initial list
  const directory = (refs: unknown) => db.query<{value:Record<string,{id:string}[]>}>(
    'select public.equidate_public_rider_search_sponsors($1::jsonb) as value',[JSON.stringify(refs)]).then(r=>r.rows[0].value);
  const publicRiderLogos=await directory([
    [`start:${uuid(401)}:7`,`start:${uuid(401)}:9`],
    [`start:${uuid(402)}:4`], [`start:${uuid(401)}:800`], ['start:not-a-uuid:1'],
  ]);
  assert.deepEqual(ids(publicRiderLogos[1]),[301,302].map(uuid)); // only active global rider assignments, including inherited ones
  assert.deepEqual(Object.keys(publicRiderLogos),['1']); // draft, nonexistent and malformed references do not resolve
  assert.deepEqual(await directory(null),{});
  assert.deepEqual(await batch(202),{start:{},live:{},results:{},versions:{start:null,live:null,results:null}});

  await db.exec(`RESET ROLE; UPDATE public.live_result_starts SET public_visible=false WHERE class_id='${uuid(201)}'`);
  await asAnon();
  assert.deepEqual((await batch()).live,{});
  await db.exec(`RESET ROLE; UPDATE public.live_result_starts SET public_visible=true WHERE class_id='${uuid(201)}';
    INSERT INTO public.documents VALUES ('${uuid(201)}','RESULT')`);
  await asAnon();
  assert.deepEqual((await batch()).live,{}); // an official PDF also supersedes live
  await db.exec(`RESET ROLE; DELETE FROM public.documents;
    INSERT INTO public.result_list_versions VALUES ('${uuid(601)}','[{"position":3,"rider":"Damián Ancic","horse":"Caballo Uno"}]');
    INSERT INTO public.result_lists VALUES ('${uuid(201)}','${uuid(601)}')`);
  await asAnon();
  assert.deepEqual(ids((await batch()).results[3]),[301,302,306].map(uuid));
  assert.deepEqual((await batch()).live,{});
  await db.exec(`RESET ROLE; UPDATE public.events SET hide_global_sponsors=true WHERE id='${uuid(101)}'`);
  await asAnon();
  assert.deepEqual(ids((await batch()).results[3]),[uuid(306)]);
  await admin();
  assert.deepEqual((await set(1,[])).selected_ids,[]); // clears inherited links, not horse links
  await asAnon();
  assert.deepEqual((await batch()).results,{});
 } finally { await db.close(); }
});
