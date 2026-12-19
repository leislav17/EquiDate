import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('editor permission comes from authoritative metadata; roster editing only, bans are immediate',async()=>{
 const db=new PGlite();
 const editor='00000000-0000-0000-0000-000000000001';
 const operator='00000000-0000-0000-0000-000000000002';
 try {
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('pilot.uid',true),'')::uuid $$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,banned_until timestamptz);
 CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(current_setting('pilot.admin',true),'')='true' $$;
 CREATE TABLE public.start_list_versions(id uuid PRIMARY KEY,entries jsonb);
 CREATE TABLE public.start_lists(class_id uuid PRIMARY KEY,revision uuid,version_id uuid);
 CREATE TABLE public.competition_classes(id uuid PRIMARY KEY);
 CREATE TABLE public.events(id uuid PRIMARY KEY);
 ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,UPDATE ON public.events TO authenticated;
 CREATE POLICY events_admin ON public.events FOR ALL TO authenticated USING(public.equidate_is_admin()) WITH CHECK(public.equidate_is_admin());
 INSERT INTO public.events VALUES(gen_random_uuid());
 INSERT INTO auth.users VALUES ('${editor}','{"equidate_roster_editor":true}',null),('${operator}','{"equidate_external":true}',null);
 `);
 const sql=async (filename:string)=>db.exec(await readFile(new URL('../supabase/migrations/'+filename,import.meta.url),'utf8'));
 await sql('20261210091255_numbered_registry_workflow.sql');
 await sql('20261215224000_roster_editor_role.sql');
 await sql('20261219015000_roster_multiple_categories.sql');
 await db.exec(`SET ROLE authenticated; SET pilot.uid='${editor}'`);
 assert.equal((await db.query<{allowed:boolean}>('select public.equidate_can_edit_roster() allowed')).rows[0].allowed,true);
 assert.equal((await db.query<{admin:boolean}>('select public.equidate_is_admin() admin')).rows[0].admin,false);
 const p=await db.query<{number:number;revision:string}>(`INSERT INTO public.equidate_roster_profiles(kind,source_key,name)
  VALUES('rider','local:5cfcd7c6-b53e-402a-bb52-e45e7af402a4','Ana') RETURNING number,revision`);
 const row=p.rows[0];
 await db.query('select public.equidate_roster_edit($1,$2,$3)',[row.number,row.revision,'{"name":"ANA PEREZ"}']);
 const current=(await db.query<{revision:string}>('select revision from public.equidate_roster_profiles')).rows[0];
 await db.query('select public.equidate_roster_edit($1,$2,$3)',[row.number,current.revision,JSON.stringify({category:'Iniciados',extra_categories:['Pony']})]);
 assert.deepEqual((await db.query<{category:string,extra_categories:string[]}>('select category,extra_categories from public.equidate_roster_profiles')).rows[0],{category:'Iniciados',extra_categories:['Pony']});
 assert.equal((await db.query<{name:string}>('select name from public.equidate_roster_profiles')).rows[0].name,'ANA PEREZ');
 await assert.rejects(db.query(`INSERT INTO public.equidate_roster_profiles(kind,source_key,name) VALUES('rider','fea:no','Otro')`),/row.level security/);
 await assert.rejects(db.query('select public.equidate_roster_decide(1,2,null,null,\'merge\',null)'),/Solo administradores/);
 await assert.rejects(db.query('select public.equidate_save_start_roster(null,null,1,null,null,null,null)'),/Solo administradores/);
 assert.equal((await db.query('select * from public.events')).rows.length,0);
 await db.exec('RESET ROLE; SET pilot.admin=true');
 const before=(await db.query<{number:number;revision:string}>('select number,revision from public.equidate_roster_profiles where category=\'Iniciados\'')).rows[0];
 const source=(await db.query<{number:number;revision:string}>(`insert into public.equidate_roster_profiles(kind,source_key,name,category)
   values('rider','local:merge-pony','Ana Pérez','Escuela') returning number,revision`)).rows[0];
 await db.query('select public.equidate_roster_decide($1,$2,$3,$4,\'merge\',$5)',[source.number,before.number,source.revision,before.revision,JSON.stringify({extra_categories:['Pony','Escuela']})]);
 const merged=(await db.query<{revision:string;extra_categories:string[]}>('select revision,extra_categories from public.equidate_roster_profiles where number=$1',[before.number])).rows[0];
 assert.deepEqual(merged.extra_categories,['Pony','Escuela']);
 const mergedSource=(await db.query<{revision:string}>('select revision from public.equidate_roster_profiles where number=$1',[source.number])).rows[0];
 await db.query('select public.equidate_roster_decide($1,$2,$3,$4,\'undo\',null)',[source.number,before.number,mergedSource.revision,merged.revision]);
 assert.deepEqual((await db.query<{extra_categories:string[]}>('select extra_categories from public.equidate_roster_profiles where number=$1',[before.number])).rows[0].extra_categories,['Pony']);
 await db.exec('RESET pilot.admin');
 await db.exec(`RESET ROLE; UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='${editor}'; SET ROLE authenticated`);
 assert.equal((await db.query<{allowed:boolean}>('select public.equidate_can_edit_roster() allowed')).rows[0].allowed,false);
 await db.exec(`SET pilot.uid='${operator}'`);
 assert.equal((await db.query<{allowed:boolean}>('select public.equidate_can_edit_roster() allowed')).rows[0].allowed,false);
 } finally { await db.close(); }
});
