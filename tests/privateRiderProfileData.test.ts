import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('private read only includes current public records linked to the authorized rider', async () => {
 const db = new PGlite();
 try {
 await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE SCHEMA equidate_private; CREATE SCHEMA equidate_rider_private;
  CREATE FUNCTION equidate_rider_private.authorized_profile(s text,t text) RETURNS bigint
  LANGUAGE sql STABLE AS $$SELECT CASE WHEN s='matias-albarracin' AND t='valid-fixture-token' THEN 843::bigint END$$;
  REVOKE ALL ON FUNCTION equidate_rider_private.authorized_profile(text,text) FROM PUBLIC;
  CREATE TABLE equidate_roster_profiles(number bigint, kind text, name text, merged_into bigint);
  INSERT INTO equidate_roster_profiles VALUES
  (843,'rider','MATÍAS ALBARRACÍN',NULL),(844,'rider','MATÍAS ALBARRACÍN',NULL),
  (845,'rider','ALBARRACÍN MATÍAS',843),(846,'horse','MATÍAS ALBARRACÍN',NULL);
  CREATE TABLE equidate_private.roster_publication_identity(source text,version_id int,position int,kind text,profile bigint);
  CREATE TABLE equidate_start_roster_links(version_id int,position int,kind text,profile bigint);
  CREATE TABLE equidate_private.import_roster_heads(source text,version_id int,class_id int);
  CREATE TABLE competition_classes(id int, sort_order int, number int, event_date date,name text, start_time time,is_approximate bool,is_continuous bool,arena_id int,event_id int);
  CREATE TABLE competition_arenas(id int,event_id int,name text);
  CREATE TABLE events(id int,name text,slug text,status text,discipline text);
  CREATE TABLE start_list_versions(id int, entries jsonb);
  CREATE TABLE result_list_versions(id int, entries jsonb);
  CREATE TABLE result_lists(class_id int,version_id int);
  CREATE TABLE documents(class_id int,type text);
  CREATE TABLE live_start_snapshots(class_id int,finished_at timestamptz);
  INSERT INTO events VALUES (1,'Concurso publicado','concurso','published','jumping'), (2,'Borrador privado','borrador','draft','jumping');
  INSERT INTO competition_arenas VALUES(1,1,'Césped');
  INSERT INTO competition_classes
  SELECT i,i,i,(now() at time zone 'America/Argentina/Buenos_Aires')::date + CASE WHEN i=8 THEN -1 ELSE 0 END,'Prueba '||i,'14:30',true,false,1,CASE WHEN i=3 THEN 2 ELSE 1 END FROM generate_series(1,8) i;
  INSERT INTO equidate_private.import_roster_heads VALUES
   ('start',11,1),('result',22,2),('start',33,3),('start',44,4),('start',55,5),('start',66,6),('result',77,7),('start',88,8);
  INSERT INTO equidate_private.roster_publication_identity VALUES
   ('start',11,1,'rider',845),('start',11,2,'rider',844),('start',11,3,'rider',843),('start',11,5,'horse',843),
   ('result',22,1,'rider',843),('result',22,2,'rider',845),('result',22,3,'rider',844),('result',21,1,'rider',843),
   ('start',33,1,'rider',843),('start',44,1,'rider',843),('start',55,1,'rider',843),('start',66,1,'rider',843),
   ('result',77,1,'rider',844),('start',88,1,'rider',843);
  INSERT INTO equidate_start_roster_links VALUES (11,3,'rider',844),(11,4,'rider',843),(11,1,'rider',843);
  INSERT INTO start_list_versions VALUES (11,'[{"position":1,"horse":"Próximo A","entry_label":"A","scheduledTime":"14:38"},{"position":2,"horse":"Homónimo"},{"position":3,"horse":"Reasignado"},{"position":4,"horse":"Próximo B"},{"position":5,"horse":"Sin jinete"}]');
  INSERT INTO start_list_versions SELECT j,'[{"position":1,"horse":"No debería aparecer"}]' FROM unnest(array[33,44,55,66,88]) j;
  INSERT INTO result_list_versions VALUES (22,'[{"position":1,"horse":"Oficial A","rank":"1"},{"position":2,"horse":"Oficial B","rank":"1"},{"position":3,"horse":"Otro jinete","rank":"3"}]'),(21,'[{"position":1,"horse":"Versión archivada"}]'),(77,'[{"position":1,"horse":"Otro jinete","rank":"3"}]');
  INSERT INTO live_start_snapshots VALUES(4,now());
  INSERT INTO documents VALUES(5,'RESULT');
  INSERT INTO result_lists VALUES(2,22),(6,777),(7,77);
 `);
 const sql = await readFile(new URL('../supabase/migrations/20261220014242_private_rider_profile.sql',import.meta.url),'utf8');
 const [authSql,dataSql]=sql.split('\n-- Protected rider dashboard data\n');
 await db.exec('BEGIN;\n'+dataSql);
 await db.exec(`
   ALTER TABLE result_list_versions ADD COLUMN columns jsonb;
   UPDATE result_list_versions SET columns='[{"key":"round1_time","group":"Recorrido inicial"},{"key":"round2_time","group":"Desempate"}]',
     entries=jsonb_set(entries,'{0,values}','{"round1_faults":"0","round1_time":"65,20","round2_faults":"4","round2_time":"45,20","note":"do not return"}')
     WHERE id=22;
   CREATE TABLE equidate_rider_private.profiles(id bigint,slug text);
   INSERT INTO equidate_rider_private.profiles VALUES(1,'matias-albarracin'),(2,'another-rider');
   CREATE TABLE equidate_rider_private.official_result_copies(profile_id bigint,class_id int,position int,result jsonb);
   INSERT INTO equidate_rider_private.official_result_copies VALUES
     (1,2,4,'{"horse":"Copia","date":"2000-01-01","rank":"3","marks":[{"label":"","faults":"0","time":"38,64"}]}'),
     (2,2,4,'{"horse":"Otra ficha","date":"2000-01-01"}');
   CREATE FUNCTION equidate_private.import_roster_key(text) RETURNS text LANGUAGE sql AS $$ SELECT lower($1) $$;
 `);
 const marksSql = await readFile(new URL('../supabase/migrations/20261220015324_private_rider_result_marks.sql',import.meta.url),'utf8');
 await db.exec(marksSql);
 await db.exec('SET ROLE anon');
 const call = (slug:string, token:string) => db.query<{v: any}>('select public.equidate_private_profile_data($1,$2) v',[slug,token]).then(r=>r.rows[0].v);
 assert.equal(await call('matias-albarracin','no'),null);
 assert.equal(await call('another-rider','valid-fixture-token'),null);
 const data = await call('matias-albarracin','valid-fixture-token');
 assert.equal(data.name,'MATÍAS ALBARRACÍN');
 assert.deepEqual(data.upcoming.map((r:any)=>[r.horse,r.entry_number,r.scheduled_time,r.schedule_status]),[['Próximo A','A','14:38',undefined],['Próximo B','4','14:30','estimated']]);
 assert.deepEqual(data.results.map((r:any)=>[r.horse,r.rank]), [['Oficial A','1'],['Oficial B','1'],['Copia','3']]);
 assert.deepEqual(data.results.slice(0,2).map((r:any)=>r.path),['/concurso/results/2','/concurso/results/2']);
 assert.deepEqual(data.results[0].marks, [{label:'Recorrido inicial',faults:'0',time:'65,20'},{label:'Desempate',faults:'4',time:'45,20'}]);
 assert.deepEqual(data.results[1].marks,[]);
 assert.deepEqual(data.results[2].marks,[{label:'',faults:'0',time:'38,64'}]);
 assert.equal(JSON.stringify(data).includes('do not return'),false);
 assert.equal(data.upcoming[0].class_number,'1');
 assert.deepEqual(Object.keys(data).sort(),['name','results','upcoming']);
 } finally { await db.close(); }
});
