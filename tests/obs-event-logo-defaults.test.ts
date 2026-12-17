import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {normalizeObsEventLogos,withContestObsLogos,obsTableLogoSlot} from '../src/utils/obsEventLogos.ts';
import {normalizeObsEntryOptions,obsEntryCategoryHint,obsCatalogLogoChoice,obsUploadedLogoPath,obsUploadedLogoFilename} from '../src/utils/obsEntry.ts';

const evt='00000000-0000-0000-0000-000000000001', otherEvt='00000000-0000-0000-0000-000000000002';
const cls='00000000-0000-0000-0000-000000000003',usr='00000000-0000-0000-0000-000000000004',other='00000000-0000-0000-0000-000000000005',cls2='00000000-0000-0000-0000-000000000006';
const file=cls+'--escudo.png', uploaded='archivo:'+file;

test('OBS uses only contest logos and keeps class captions intact',()=>{
 const defaults=normalizeObsEventLogos({start_order:uploaded,lower_left:usr,lower_right:uploaded});
 const legacy=normalizeObsEntryOptions({title:'Título',categories:'PONY',broadcaster:other,club:'00000000-0000-0000-0000-000000000000'});
 assert.deepEqual(withContestObsLogos(legacy,defaults),
  {title:'Título',categories:'PONY',broadcaster:usr,club:uploaded});
 assert.deepEqual(withContestObsLogos(legacy,normalizeObsEventLogos(null)),
  {title:'Título',categories:'PONY',broadcaster:'',club:''});
});

test('only assigned live users can update event defaults, shared uploads are reusable, and public overlays are invalidated',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
   CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA equidate_private;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,banned_until timestamptz);
   CREATE TABLE events(id uuid PRIMARY KEY,end_date date,status text,discipline text);
   CREATE TABLE competition_classes(id uuid PRIMARY KEY,event_id uuid);
   CREATE TABLE external_event_assignments(user_id uuid,event_id uuid);
   CREATE TABLE live_result_starts(class_id uuid PRIMARY KEY,public_visible boolean);
   CREATE TABLE live_view_revisions(class_id uuid PRIMARY KEY,revision uuid NOT NULL DEFAULT gen_random_uuid());
   CREATE TABLE sponsors(id uuid PRIMARY KEY,active boolean,image_url text);
   CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
   CREATE TABLE storage.objects(bucket_id text,name text);
   ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
   GRANT USAGE ON SCHEMA storage TO authenticated,anon;
   GRANT SELECT,INSERT ON storage.objects TO authenticated,anon;
   GRANT SELECT ON events,competition_classes,live_result_starts TO anon,authenticated;`);
  for(const name of ['20261209205000_live_track_maintenance','20261212174530_obs_logo_uploads_and_track_state','20261213000137_obs_event_logo_defaults','20261216114700_shared_obs_logo_catalog','20261217002415_obs_full_results_logo'])
   await db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8'));
  await db.query("INSERT INTO auth.users VALUES($1,'{\"equidate_external\":true}',NULL),($2,'{\"equidate_external\":true}',NULL)",[usr,other]);
  await db.query("INSERT INTO events VALUES($1,current_date,'published','jumping'),($2,current_date,'draft','jumping')",[evt,otherEvt]);
  await db.query("INSERT INTO competition_classes VALUES($1,$3),($2,$3)",[cls,cls2,evt]);
  await db.query("INSERT INTO external_event_assignments VALUES($1,$2)",[usr,evt]);
  await db.query("INSERT INTO storage.objects VALUES('obs-logos',$1),('obs-logos',$2)",[evt+'/'+file,otherEvt+'/'+cls+'--otro.png']);
  const sharedPath=otherEvt+'/'+cls+'--otro.png';
  const shared='archivo:'+sharedPath;
  await db.query("INSERT INTO storage.objects VALUES('other-bucket',$1),('obs-logos',$2)",[evt+'/'+cls+'--no.png',evt+'/private.txt']);
  await db.query("INSERT INTO sponsors VALUES($1,true,'https://example.test/logo.png')",[other]);
  const identity=(id:string)=>db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
  const put=(eventId:string,logo:string)=>db.query(`INSERT INTO obs_event_logo_defaults(event_id,start_order,lower_left)
   VALUES($1,$2,$3) ON CONFLICT(event_id) DO UPDATE SET event_id=excluded.event_id,start_order=excluded.start_order,lower_left=excluded.lower_left
   RETURNING start_order,lower_left`,[eventId,logo,other]);
  await db.exec('SET ROLE authenticated');await identity(other);
  const putResults=(eventId:string,logo:string)=>db.query(`INSERT INTO obs_event_logo_defaults(event_id,full_results)
   VALUES($1,$2) ON CONFLICT(event_id) DO UPDATE SET full_results=excluded.full_results
   RETURNING start_order,lower_left,full_results`,[eventId,logo]);
  const catalog=(eventId:string,after:string|null=null)=>db.query('SELECT * FROM equidate_obs_logo_catalog($1,$2)',[eventId,after]);
  await assert.rejects(put(evt,uploaded),{code:'42501'});
  await assert.rejects(putResults(evt,uploaded),{code:'42501'});
  await assert.rejects(catalog(evt),{code:'42501'});
  await identity(usr);
  await assert.rejects(put(otherEvt,shared),{code:'42501'});
  await assert.rejects(putResults(otherEvt,shared),{code:'42501'});
  await assert.rejects(putResults(evt,'https://example.test/invalid.png'),{code:'42501'});
  await assert.rejects(catalog(otherEvt),{code:'42501'});
  assert.deepEqual((await catalog(evt)).rows,[{object_name:evt+'/'+file},{object_name:sharedPath}]);
  assert.deepEqual((await catalog(evt,evt+'/'+file)).rows,[{object_name:sharedPath}]);
  assert.deepEqual((await put(evt,shared)).rows,[{start_order:shared,lower_left:other}]);
  await assert.rejects(put(evt,'archivo:'+otherEvt+'/'+cls+'--no.png'),{code:'42501'});
  await assert.rejects(put(evt,'archivo:'+otherEvt+'/../'+file),{code:'42501'});
  await assert.rejects(put(evt,'archivo:'+cls+'--otro.png'),{code:'42501'});
  assert.deepEqual((await put(evt,uploaded)).rows,[{start_order:uploaded,lower_left:other}]);
  await db.exec('RESET ROLE');
  const revisions=await db.query('SELECT * FROM live_view_revisions ORDER BY class_id');
  assert.equal(revisions.rows.length,2);
  await db.exec('SET ROLE anon');await identity('');
  assert.deepEqual((await db.query('SELECT start_order FROM obs_event_logo_defaults')).rows,[{start_order:uploaded}]);
  await assert.rejects(put(evt,''),{code:'42501'});
  await assert.rejects(putResults(evt,''),{code:'42501'});
  await assert.rejects(catalog(evt),{code:'42501'});
  await db.exec('RESET ROLE; SET ROLE authenticated');await identity(usr);
  await assert.rejects(putResults(evt,'archivo:'+otherEvt+'/'+cls+'--inexistente.png'),{code:'42501'});
  assert.deepEqual((await putResults(evt,shared)).rows,[{start_order:uploaded,lower_left:other,full_results:shared}]);
  await db.exec('RESET ROLE');
  const next=await db.query('SELECT * FROM live_view_revisions ORDER BY class_id');
  assert.notDeepEqual(next.rows,revisions.rows);
  await db.exec('SET ROLE anon');await identity('');
  assert.deepEqual((await db.query('SELECT full_results FROM obs_event_logo_defaults')).rows,[{full_results:shared}]);
  await db.exec('RESET ROLE; SET ROLE authenticated');await identity(usr);
  assert.deepEqual((await putResults(evt,'')).rows,[{start_order:uploaded,lower_left:other,full_results:''}]);
  await db.exec('RESET ROLE');
  await db.query("UPDATE events SET status='draft' WHERE id=$1",[evt]);
  await db.exec('SET ROLE anon');await identity('');
  assert.equal((await db.query('SELECT * FROM obs_event_logo_defaults')).rows.length,0);
  await db.exec('RESET ROLE; SET ROLE authenticated');await identity(usr);
  assert.equal((await db.query('SELECT * FROM obs_event_logo_defaults')).rows.length,1);
 }finally{await db.close();}
});

test('category suggestions use the real categories without duplicates',()=>{
 assert.equal(obsEntryCategoryHint(['segunda','2DA','3MY','Tercera Mayor','Escuela Menor',undefined]),'2DA · 3RA MY · ESC MN');
});

test('the shared OBS gallery renders the same file in both overlays without copying it',()=>{
 const path=otherEvt+'/'+file;
 assert.equal(obsCatalogLogoChoice(otherEvt,path),uploaded);
 const shared=obsCatalogLogoChoice(evt,path);
 assert.equal(shared,'archivo:'+path);
 assert.equal(obsUploadedLogoFilename(shared),file);
 assert.equal(obsUploadedLogoPath(evt,shared),path);
 assert.equal(obsUploadedLogoPath(otherEvt,uploaded),path);
 assert.deepEqual(normalizeObsEventLogos({start_order:shared,lower_left:shared,lower_right:shared}),
  {start_order:shared,lower_left:shared,lower_right:shared,full_results:''});
 for(const bad of ['../'+file,otherEvt+'/../'+file,otherEvt+'/'+file+'/','https://evil.test/'+file]){
  assert.equal(obsCatalogLogoChoice(evt,bad),'');
  assert.equal(obsUploadedLogoPath(evt,'archivo:'+bad),'');
 }
});

test('results and start order choose separate sponsor slots, with no implicit fallback',()=>{
 const startOnly=normalizeObsEventLogos({start_order:uploaded});
 assert.equal(startOnly[obsTableLogoSlot(true)],'');
 const resultLogo='archivo:'+otherEvt+'/'+cls+'--otro.png';
 const configured=normalizeObsEventLogos({start_order:uploaded,full_results:resultLogo});
 assert.equal(configured[obsTableLogoSlot(false)],uploaded);
 assert.equal(configured[obsTableLogoSlot(true)],resultLogo);
});
