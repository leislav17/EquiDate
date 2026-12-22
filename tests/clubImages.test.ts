import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { clubForVenue, clubImageFileType, eventImageForVenue } from '../src/utils/clubImages.ts';

const hsi={name:'Hípico San Isidro',code:'HSI',aliases:['HS I'],image_path:'one.png'};
const cha={name:'Club Hípico Argentino',code:'CHA',aliases:[],image_path:'two.png'};
test('new event gets the logo of the exact selected club, not another similar club',()=>{
 for(const value of ['hipico san isidro','HSI','HS I'])assert.equal(clubForVenue([hsi,cha],value),hsi);
 assert.equal(clubForVenue([hsi,cha],'Hípico'),undefined);
 assert.equal(clubForVenue([hsi,{...cha,aliases:['HS I']}],'HS I'),undefined);
 assert.equal(eventImageForVenue('club.png',null),'club.png');
 assert.equal(eventImageForVenue('club.png','contest.jpg'),'contest.jpg');
 assert.equal(eventImageForVenue('club.png',''),'');
 assert.equal(eventImageForVenue('other-club.png',null),'other-club.png');
 assert.equal(eventImageForVenue('other-club.png','contest.jpg'),'contest.jpg');
});
test('club logos accept only the supported image formats and size',()=>{
 assert.equal(clubImageFileType({name:'a.JPEG',type:'image/jpeg',size:30}),'jpg');
 assert.equal(clubImageFileType({name:'a.png',type:'image/png',size:30}),'png');
 assert.throws(()=>clubImageFileType({name:'a.svg',type:'image/svg+xml',size:30}),/JPG/);
 assert.throws(()=>clubImageFileType({name:'a.png',type:'image/jpeg',size:30}),/JPG/);
 assert.throws(()=>clubImageFileType({name:'a.png',type:'image/png',size:0}),/5 MB/);
 assert.throws(()=>clubImageFileType({name:'a.png',type:'image/png',size:5242881}),/5 MB/);
});
test('club logo upload is restricted to authorized editors, paths immutable, merge retains logo',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE authenticated; CREATE ROLE anon;
   CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.role',true)='admin' $$;
   CREATE FUNCTION public.equidate_can_edit_roster() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.role',true) IN ('editor','admin') $$;
   CREATE TABLE public.equidate_club_catalog(id uuid PRIMARY KEY,name text,code text,aliases text[]);
   ALTER TABLE public.equidate_club_catalog ENABLE ROW LEVEL SECURITY;
   GRANT SELECT,INSERT,UPDATE ON public.equidate_club_catalog TO authenticated;
   CREATE POLICY equidate_club_catalog_admin ON public.equidate_club_catalog FOR ALL TO authenticated
    USING (public.equidate_can_edit_roster()) WITH CHECK(public.equidate_can_edit_roster());
   CREATE SCHEMA storage;
   CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   CREATE TABLE storage.objects(bucket_id text,name text,unique(bucket_id,name));
   ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
   GRANT USAGE ON SCHEMA storage TO authenticated,anon;
   GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated,anon;
   INSERT INTO public.equidate_club_catalog VALUES
    ('00000000-0000-0000-0000-000000000001','Club Uno','UNO',ARRAY[]::text[]),
    ('00000000-0000-0000-0000-000000000002','Club Dos','DOS',ARRAY[]::text[]);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261219103000_club_catalog_merge_delete.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261222120424_club_catalog_images.sql',import.meta.url),'utf8'));
  const target='00000000-0000-0000-0000-000000000001',source='00000000-0000-0000-0000-000000000002',path='01234567-0123-0123-0123-0123456789ab.png';
  const original={name:'Club Uno',code:'UNO',aliases:[],image_path:null};
  const alternate={name:'Club Dos',code:'DOS',aliases:[],image_path:path};
  const call=(from:unknown)=>db.query('select public.equidate_manage_club_catalog($1,$2,$3,$4,$5,$6) ok',['merge',target,original,{name:'Club Uno',code:'UNO',aliases:[]},source,from]);
  await db.exec("SET ROLE authenticated; SET test.role='operator'");
  await assert.rejects(db.query("insert into storage.objects values('club-logos',$1)",[path]),/row.level security/);
  await db.exec("SET test.role='editor'");
  await assert.rejects(db.query("insert into storage.objects values('club-logos','bad.svg')"),/row.level security/);
  await db.query("insert into storage.objects values('club-logos',$1)",[path]);
  await db.query("update public.equidate_club_catalog set image_path=$1 where id=$2",[path,source]);
  await assert.rejects(call({...alternate,image_path:null}),/otro club cambió/);
  assert.deepEqual((await call(alternate)).rows,[{ok:true}]);
  assert.deepEqual((await db.query('select image_path from public.equidate_club_catalog where id=$1',[target])).rows,[{image_path:path}]);
  await db.exec('RESET ROLE');
  assert.equal((await db.query<{n:number}>('select count(*)::int as n from storage.objects')).rows[0].n,1);
  await db.exec('SET ROLE anon');
  await assert.rejects(db.query("insert into storage.objects values('club-logos',$1)",[path]),/row.level security/);
 }finally{await db.close();}
});
