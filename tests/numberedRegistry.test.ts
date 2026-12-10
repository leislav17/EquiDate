import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync,readdirSync } from 'node:fs';
import { compareRegistryFields,findProfiles,mainProfile,pairKey,type Profile } from '../src/utils/numberedRegistry.ts';
const profile=(number:number,name:string,merged_into:number|null=null):Profile=>({number,name,kind:'rider',source_key:String(number),club:null,category:null,merged_into,revision:'x',edited:false});
test('a reversed rider name is a suggestion, rejected pairs stay hidden and aliases resolve to the surviving number',()=>{
 const rows=[profile(1,'DE LA VEGA ANA'),profile(2,'ANA DE LA VEGA',3),profile(3,'Ana de la Vega'),profile(4,'Ana de la Vega')];
 assert.equal(mainProfile(new Map(rows.map(x=>[x.number,x])),2)?.number,3);
 assert.deepEqual(findProfiles(rows,['DE LA VEGA ANA'],'rider',1,new Set([pairKey(1,4)])).map(x=>x.profile.number),[3]);
 assert.deepEqual(compareRegistryFields({...rows[0],name:'María Elías'},{...rows[0],name:'MARIA ELIAS',club:'Club A'}),['club']);
});

test('TEST roster migration preserves history, binds aliases and links only an explicitly edited order',async()=>{
 const db=new PGlite();
 const id='00000000-0000-0000-0000-000000000001', rev='00000000-0000-0000-0000-000000000002', v='00000000-0000-0000-0000-000000000003';
 try{
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function public.equidate_is_admin() returns boolean language sql as $$ select coalesce(current_setting('app.test_admin',true)='yes',false) $$;
    create table competition_classes(id uuid primary key);
    create table start_list_versions(id uuid primary key,class_id uuid,entries jsonb,source_name text);
    create table start_lists(class_id uuid primary key,version_id uuid,revision uuid,updated_at timestamptz);
    create table live_start_snapshots(class_id uuid,version_id uuid,entries jsonb);
    create table provisional_live_results(class_id uuid,start_version_id uuid,position integer);
    create table live_result_outcomes(class_id uuid,entry_key text);
    create table rider_associations(source text,identity uuid,reason text,canonical_name text,name_variants text[]);
    insert into competition_classes values('${id}');
    insert into start_list_versions values('${v}','${id}','[{"position":1,"rider":"Original","horse":"Caballo Uno","club":"Local","category":"2DA"}]','archivo');
    insert into start_lists values('${id}','${v}','${rev}',now());
    insert into live_start_snapshots values('${id}','${v}','[{"position":1,"rider":"Original","horse":"Caballo Uno","club":"Local","category":"2DA"}]');
  `);
  const dir='supabase/migrations/';
  await db.exec(readFileSync(dir+'20261209193000_edit_published_start_entry.sql','utf8'));
  const migration=readdirSync(dir).find(f=>f.endsWith('_numbered_registry_workflow.sql'))!;
  await db.exec(readFileSync(dir+migration,'utf8'));
  assert.deepEqual((await db.query('select version_id from start_lists')).rows,[{version_id:v}]);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from equidate_roster_profiles'),{code:'42501'});
  await db.exec('reset role; set role authenticated');
  await assert.rejects(db.query("insert into equidate_roster_profiles(kind,source_key,name) values('rider','local:o','Original')"),{code:'42501'});
  await db.exec("select set_config('app.test_admin','yes',false)");
  await db.exec("insert into equidate_roster_profiles(kind,source_key,name) values('rider','local:o','Original'),('rider','local:a','Alternativo'),('horse','local:c','Caballo Uno')");
  const rows=(await db.query<{number:number;revision:string}>('select number,revision from equidate_roster_profiles order by number')).rows;
  const [a,b,c]=rows;
  await assert.rejects(db.query("select equidate_roster_decide($1,$2,$3,$4,'merge')",[a.number,c.number,a.revision,c.revision]),{code:'40001'});
  await db.query("select equidate_roster_decide($1,$2,$3,$4,'reject')",[b.number,a.number,b.revision,a.revision]);
  assert.equal((await db.query('select * from equidate_roster_rejected')).rows.length,1);
  await db.query("select equidate_roster_decide($1,$2,$3,$4,'merge',$5)",[b.number,a.number,b.revision,a.revision,{name:'Alternativo'}]);
  const changed=(await db.query<{revision:string}>('select revision from equidate_roster_profiles where number=$1',[b.number])).rows[0].revision;
  const targetAfter=(await db.query<{revision:string;name:string}>('select revision,name from equidate_roster_profiles where number=$1',[a.number])).rows[0];
  assert.equal(targetAfter.name,'Alternativo');
  await db.query("select equidate_roster_decide($1,$2,$3,$4,'undo')",[b.number,a.number,changed,targetAfter.revision]);
  const restored=(await db.query<{revision:string;name:string}>('select revision,name from equidate_roster_profiles where number=$1',[a.number])).rows[0];
  assert.equal(restored.name,'Original');
  assert.equal((await db.query('select * from equidate_roster_history')).rows.length,2);
  await db.query("select equidate_save_start_roster($1,$2,1,'Original','Caballo Uno','Local','2DA',false,'rider',$3,$4,'{\"club\":\"Local\"}')",[id,rev,a.number,restored.revision]);
  assert.deepEqual((await db.query('select position,kind,profile from equidate_start_roster_links')).rows,[{position:1,kind:'rider',profile:a.number}]);
  await db.query("select equidate_save_start_roster($1,$2,1,'Original','Caballo Uno','Nuevo club','2DA')",[id,rev]);
  await db.exec('reset role');
  assert.equal((await db.query<{club:string}>("select entries->0->>'club' club from start_list_versions where id=$1",[v])).rows[0].club,'Local');
  assert.equal((await db.query<{club:string}>("select entries->0->>'club' club from live_start_snapshots")).rows[0].club,'Nuevo club');
  assert.equal((await db.query('select * from equidate_start_roster_links')).rows.length,2);
 }finally{await db.close();}
});
