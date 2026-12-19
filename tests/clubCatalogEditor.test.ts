import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { clubAliasArrayLiteral, clubCatalogMatches,clubCatalogPayload,draftForClub } from '../src/utils/clubCatalogEditor.ts';
import { makeDisplayCatalog } from '../src/utils/displayCatalog.ts';

const tamanaco={id:'club-t',name:'Establecimiento El Tamanaco',code:'EET',aliases:['El Tamanaco']};
const solaguayre={id:'club-s',name:'Haras Solaguayre',code:'HS',aliases:[]};

test('an edited name and short code preserve their earlier variants',()=>{
 const draft={...draftForClub(tamanaco),name:'Club El Tamanaco',code:' etam ',aliases:'El Tamanaco\nE. T. A. M.\nE.E.T.'};
 const used=clubCatalogPayload(draft,[tamanaco,solaguayre],tamanaco);
 assert.deepEqual(used,{name:'Club El Tamanaco',code:'ETAM',aliases:['El Tamanaco','E.E.T.','Establecimiento El Tamanaco']});
 const catalog=makeDisplayCatalog({clubs:[used],categories:[]});
 for(const label of ['EET','ETAM','Establecimiento El Tamanaco','el tamanaco']) {
  assert.deepEqual(catalog.club(label),{name:'Club El Tamanaco',short:'ETAM'});
  assert.equal(clubCatalogMatches(used,label),true);
 }
 assert.equal(clubCatalogMatches(used,'SOLAGUAYRE'),false);
});

test('catalog refuses to take the official name, short code or alias of a different club',()=>{
 assert.throws(()=>clubCatalogPayload({...draftForClub(tamanaco),aliases:'h. s.'},[tamanaco,solaguayre],tamanaco),/Haras Solaguayre/);
 assert.throws(()=>clubCatalogPayload({...draftForClub(tamanaco),aliases:'---'},[tamanaco],tamanaco),/Cada variante/);
 assert.throws(()=>clubCatalogPayload({...draftForClub(tamanaco),aliases:Array.from({length:51},(_,i)=>'A'+i).join('\n')},[tamanaco],tamanaco),/hasta 50/);
});

test('permission allows only an authorized roster editor to edit clubs',async()=>{
 const db=new PGlite();
 try{
  const migration=async(name:string)=>db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  await db.exec(`
   CREATE ROLE authenticated; CREATE ROLE anon;
   CREATE SCHEMA auth;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('pilot.uid',true),'')::uuid $$;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,banned_until timestamptz);
   CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(current_setting('pilot.admin',true),'')='true' $$;
   CREATE TABLE public.start_list_versions(id uuid PRIMARY KEY,entries jsonb);
   CREATE TABLE public.start_lists(class_id uuid PRIMARY KEY,revision uuid,version_id uuid);
   CREATE TABLE public.competition_classes(id uuid PRIMARY KEY);
   CREATE TABLE public.events(id uuid PRIMARY KEY);
   CREATE TABLE public.competition_catalog(name text,code text,aliases text[],kind text,active bool);
   CREATE TABLE public.fea_registry_snapshots(id uuid,active bool);
   CREATE TABLE public.fea_registry_entries(club text,snapshot_id uuid);
   INSERT INTO auth.users VALUES
    ('00000000-0000-0000-0000-000000000001','{"equidate_roster_editor":"true"}',null),
    ('00000000-0000-0000-0000-000000000002','{"equidate_external":"true","equidate_roster_editor":"true"}',null);
  `);
  await migration('20261210091255_numbered_registry_workflow.sql');
  await migration('20261215224000_roster_editor_role.sql');
  await migration('20261215230000_club_display_catalog.sql');
  await migration('20261218225000_roster_editor_club_catalog.sql');
  await db.exec(`SET ROLE authenticated; SET pilot.uid='00000000-0000-0000-0000-000000000001'`);
  const aliases=['A','B,C','D"E',String.raw`F\G`];
  assert.deepEqual((await db.query<{a:string[]}>('select $1::text[] a',[clubAliasArrayLiteral(aliases)])).rows[0].a,aliases);
  const club=await db.query<{id:string}>(`insert into public.equidate_club_catalog(name,code,aliases) values('Establecimiento El Tamanaco','EET',ARRAY['ETAM']) returning id`);
  await db.query(`update public.equidate_club_catalog set code='ETAM', aliases=ARRAY['EET'] where id=$1`,[club.rows[0].id]);
  assert.equal((await db.query<{code:string}>(`select code from public.equidate_club_catalog where id=$1`,[club.rows[0].id])).rows[0].code,'ETAM');
  await assert.rejects(db.query('delete from public.equidate_club_catalog where id=$1',[club.rows[0].id]),/permission denied/);
  await db.exec(`SET pilot.uid='00000000-0000-0000-0000-000000000002'`);
  assert.equal((await db.query('select * from public.equidate_club_catalog')).rows.length,0);
  await assert.rejects(db.query(`insert into public.equidate_club_catalog(name) values('Inválido')`),/row.level security/);
  await db.exec(`RESET ROLE; SET ROLE anon`);
  assert.ok((await db.query(`select public.equidate_display_catalog()`)).rows.length);
  await assert.rejects(db.query(`update public.equidate_club_catalog set code='NO'`),/permission denied/);
 }finally{await db.close();}
});
