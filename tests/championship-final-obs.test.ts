import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('championship OBS is scoped, validates eligible current binomios, and publishes only a frozen, complete podium',async()=>{
 const db=new PGlite();
 const id=(i:number)=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0');
 const [event,privateEvent,td,dr,tie,otherClass,admin,operator,outsider,disabled,manual,foreign]=Array.from({length:12},(_,i)=>id(i+1));
 const migration=(name:string)=>readFileSync('supabase/migrations/'+name+'.sql','utf8');
 const state=(cls:string,action='read',enabled:boolean|null=null,selection:object|null=null,category='terceramayor')=>
   db.query<{value:{enabled:boolean; selections:object; visible:boolean; published_category:string|null; published_category_key:string|null; categories:Array<{key:string;label:string;entries:string[]}>}}>('SELECT equidate_championship_final($1,$2,$3,$4,$5) value',[cls,action,enabled,selection,(action==='save'||action==='publish'||action==='hide')?category:null]).then(r=>r.rows[0]!.value);
 const stateSummary=async (...args:Parameters<typeof state>)=>{const value=await state(...args);return {enabled:value.enabled, selection:(value.selections as Record<string,object>).terceramayor??{},visible:value.visible};};
 const obs=(cls:string)=>db.query<{value:unknown}>('SELECT equidate_championship_obs($1) value',[cls]).then(r=>r.rows[0]?.value);
 const login=async (role:'anon'|'authenticated',uid='')=>{
   await db.exec('RESET ROLE; SET ROLE '+role);
   await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid]);
 };
 const pairs=[{position:1,rider:'Ana',horse:'Sol',category:'3MY'},{position:2,rider:'Paz',horse:'Luna',category:'3ra mayor'},{position:3,rider:'José',horse:'Cielo',category:'Tercera mayor'},{position:4,rider:'  ana ',horse:'SOL',category:'TERCERA MAYOR'},
 {position:5,rider:'Julia',horse:'Prado',category:'INIC MN'},{position:6,rider:'Juan',horse:'Río',category:'IME'},{position:7,rider:'Sara',horse:'Mar',category:'INICIADOS MENOR'}];
 const third='m:'+manual;
 const podium={champion:'p:1',runner_up:'p:2',third};
 const publicPodium={category:'TERCERA MAYOR',champion:{rider:'Ana',horse:'Sol'},runner_up:{rider:'Paz',horse:'Luna'},third:{rider:'Luz',horse:'Nube'}};
 try {
   await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon;
   CREATE SCHEMA auth; CREATE SCHEMA equidate_private;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   CREATE TABLE auth.users (id uuid PRIMARY KEY,raw_app_meta_data jsonb NOT NULL,banned_until timestamptz);
   CREATE TABLE public.events (id uuid PRIMARY KEY,end_date date,status text,discipline text);
   CREATE TABLE public.external_event_assignments(user_id uuid,event_id uuid);
   CREATE TABLE public.competition_classes(id uuid PRIMARY KEY,event_id uuid,name text,description text,live_format text,catalog jsonb);
   CREATE TABLE public.live_result_starts(class_id uuid PRIMARY KEY,started_at timestamptz NOT NULL);
   CREATE TABLE public.live_start_snapshots(class_id uuid PRIMARY KEY,version_id uuid,entries jsonb,finished_at timestamptz);
   CREATE TABLE public.manual_live_entries(id uuid PRIMARY KEY,class_id uuid,rider text,horse text,category text,obstacle_faults integer,time_seconds numeric);
   CREATE TABLE public.provisional_live_results(class_id uuid,start_version_id uuid,position integer,obstacle_faults integer,time_seconds numeric);
   CREATE TABLE public.live_tracking(class_id uuid,start_version_id uuid,no_shows integer[]);
   CREATE TABLE public.manual_live_tracking(class_id uuid,no_shows uuid[]);
   CREATE TABLE public.live_result_outcomes(class_id uuid,entry_key text,part integer);
   CREATE FUNCTION public.equidate_category_key(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
    select regexp_replace(translate(lower(value), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g') $$;
   CREATE TABLE public.live_second_round_qualifiers(class_id uuid,entry_key text,PRIMARY KEY(class_id,entry_key));
   CREATE TABLE public.live_view_revisions(class_id uuid PRIMARY KEY,revision uuid NOT NULL DEFAULT gen_random_uuid());`);
   const manage=migration('20261212174530_obs_logo_uploads_and_track_state').match(/CREATE OR REPLACE FUNCTION equidate_private.can_manage_obs_event[\s\S]*?REVOKE ALL ON FUNCTION equidate_private.can_manage_obs_event\(uuid\) FROM PUBLIC, anon, authenticated;/)?.[0];
   assert.ok(manage);
   await db.exec(manage);
   await db.exec(migration('20261218191000_championship_final_obs'));
   await db.query(`INSERT INTO auth.users VALUES($1,'{"equidate_admin":true}',NULL),($2,'{"equidate_external":true}',NULL),($3,'{"equidate_external":true}',NULL),($4,'{"equidate_external":true}',now()+interval '1 day')`,[admin,operator,outsider,disabled]);
   await db.query("INSERT INTO events VALUES($1,current_date,'published','jumping'),($2,current_date,'draft','jumping')",[event,privateEvent]);
   await db.query("INSERT INTO external_event_assignments VALUES ($1,$2),($3,$2)",[operator,event,disabled]);
   await db.query(`INSERT INTO competition_classes VALUES
     ($1,$5,'TD','',NULL,NULL),($2,$5,'DR','',NULL,'{"definition":{"behavior":"DR"}}'),
     ($3,$5,'1 Desempate','',NULL,NULL),($4,$6,'TD','',NULL,NULL)`,[td,dr,tie,otherClass,event,privateEvent]);
   for(const cls of [td,dr,tie,otherClass]){
     await db.query('INSERT INTO live_result_starts VALUES($1,now())',[cls]);
     await db.query('INSERT INTO live_start_snapshots(class_id,version_id,entries) VALUES($1,gen_random_uuid(),$2)',[cls,pairs]);
   }
   await db.query("INSERT INTO manual_live_entries VALUES($1,$2,'Luz','Nube','3RA MY',0,50),($3,$4,'Luz','Nube','3RA MY',0,50)",[manual,td,foreign,otherClass]);

   await login('anon');
   assert.equal(await obs(td),null);
   await assert.rejects(state(td),{code:'42501'});
   await login('authenticated',outsider);
   await assert.rejects(state(td),{code:'42501'});
   await login('authenticated',disabled);
   await assert.rejects(state(td),{code:'42501'});
   await login('authenticated',operator);
   await assert.rejects(state(otherClass),{code:'42501'});
   await assert.rejects(state(td,'configure',true),{code:'42501'});
   assert.deepEqual(await stateSummary(td),{enabled:false,selection:{},visible:false});

   await login('authenticated',admin);
   for(const cls of [td,dr,tie,otherClass]){
     assert.deepEqual(await stateSummary(cls,'configure',true),{enabled:true,selection:{},visible:false});
   }
   await state(otherClass,'publish',null,{champion:'p:1',runner_up:'p:2',third:'p:3'});
   assert.equal(await obs(otherClass),null);

   await login('authenticated',operator);
   await assert.rejects(state(td,'save',null,{champion:'m:'+foreign}),{code:'22023'});
   await assert.rejects(state(td,'save',null,{champion:'p:5'}),{code:'22023'});
   assert.deepEqual((await state(td)).categories.map(({key,label})=>[key,label]),[['iniciadosmenor','INICIADOS MENOR'],['terceramayor','TERCERA MAYOR']]);
   await assert.rejects(state(td,'save',null,{champion:'p:1',runner_up:'p:1'}),{code:'22023'});
   await assert.rejects(state(td,'save',null,{champion:'p:1',runner_up:'p:4'}),{code:'22023'});
   await assert.rejects(state(td,'save',null,{champion:null}),{code:'22023'});
   await assert.rejects(state(td,'save',null,{extra:'p:1'}),{code:'22023'});
   await assert.rejects(state(dr,'save',null,{champion:'p:1'}),{code:'22023'});
   await assert.rejects(state(tie,'save',null,{champion:'p:1'}),{code:'22023'});
   assert.deepEqual(await stateSummary(td,'save',null,{}),{enabled:true,selection:{},visible:false});
   assert.deepEqual(await stateSummary(td,'save',null,{runner_up:'p:2'}),{enabled:true,selection:{runner_up:'p:2'},visible:false});
   await assert.rejects(state(td,'publish'),{code:'22023'});
   await state(td,'save',null,podium);
   assert.equal(await obs(td),null);
   assert.deepEqual(await stateSummary(td,'publish'),{enabled:true,selection:podium,visible:true});
   await login('anon');
   assert.deepEqual(await obs(td),publicPodium);
   await login('authenticated',operator);
   const alternate={champion:'p:5',runner_up:'p:6',third:'p:7'};
   assert.deepEqual((await state(td,'save',null,alternate,'iniciadosmenor')).selections,{terceramayor:podium,iniciadosmenor:alternate});
   assert.deepEqual(await obs(td),publicPodium);
   const shown=await state(td,'publish',null,null,'iniciadosmenor');
   assert.equal(shown.published_category,'INICIADOS MENOR');
   assert.equal(shown.published_category_key,'iniciadosmenor');
   assert.equal((await obs(td) as {category:string}).category,'INICIADOS MENOR');
   await assert.rejects(state(td,'hide'),{code:'22023'});
   assert.deepEqual((await state(td,'publish')).selections,{terceramayor:podium,iniciadosmenor:alternate});
   assert.deepEqual(await obs(td),publicPodium);

   await db.exec('RESET ROLE');
   await db.query(`INSERT INTO live_second_round_qualifiers
     SELECT class_id, 'p:'||version_id::text||':1' FROM live_start_snapshots WHERE class_id=$1
     UNION ALL SELECT $1::uuid,'p:'||gen_random_uuid()::text||':2'
     UNION ALL SELECT $1::uuid,'p:3'`,[dr]);
   const revision=async()=>db.query<{revision:string}>('SELECT revision FROM live_view_revisions WHERE class_id=$1',[td]).then(r=>r.rows[0]?.revision);
   await db.query(`INSERT INTO live_second_round_qualifiers
     SELECT class_id, 'p:'||version_id::text||':1' FROM live_start_snapshots WHERE class_id=$1`,[tie]);
   const before=await revision();
   await db.query(`INSERT INTO provisional_live_results
     SELECT s.class_id,s.version_id,p,4,51 FROM live_start_snapshots s CROSS JOIN unnest(ARRAY[2,3,4]) p WHERE s.class_id IN ($1,$2)`,[tie,dr]);
   await db.query(`INSERT INTO provisional_live_results
     SELECT s.class_id,s.version_id,p,4,51 FROM live_start_snapshots s CROSS JOIN unnest(ARRAY[5,6,7]) p WHERE s.class_id=$1`,[tie]);
   await db.query("INSERT INTO live_result_outcomes VALUES($1,'p:4',1)",[tie]);
   await login('authenticated',operator);
   assert.deepEqual(await stateSummary(dr,'save',null,{champion:'p:1'}),{enabled:true,selection:{champion:'p:1'},visible:false});
   await assert.rejects(state(dr,'save',null,{champion:'p:2'}),{code:'22023'});
   await assert.rejects(state(dr,'save',null,{champion:'p:3'}),{code:'22023'});
   await assert.rejects(state(dr,'publish',null,{champion:'p:1',runner_up:'p:2',third:'p:3'}),{code:'22023'});
   assert.deepEqual(await stateSummary(tie,'save',null,{champion:'p:1'}),{enabled:true,selection:{champion:'p:1'},visible:false});
   await assert.rejects(state(tie,'save',null,{runner_up:'p:2'}),{code:'22023'});
   await db.exec('RESET ROLE');
   await db.query('UPDATE live_start_snapshots SET finished_at=now() WHERE class_id IN ($1,$2)',[tie,dr]);
   await login('authenticated',operator);
   await assert.rejects(state(tie,'save',null,{champion:'p:2'}),{code:'22023'});
   await assert.rejects(state(tie,'save',null,{runner_up:'p:4'}),{code:'22023'});
   await assert.rejects(state(dr,'save',null,{runner_up:'p:2'}),{code:'22023'});
   await state(tie,'publish',null,{champion:'p:1',runner_up:'p:2',third:'p:3'});
   assert.equal((await obs(tie) as {category:string}).category,'TERCERA MAYOR');
   await state(tie,'publish',null,{champion:'p:5',runner_up:'p:6',third:'p:7'},'iniciadosmenor');
   assert.equal((await obs(tie) as {category:string}).category,'INICIADOS MENOR');
   await state(td,'save',null,{champion:'p:2'});
   await db.exec('RESET ROLE');
   assert.equal(await revision(),before);
   await db.query('UPDATE live_start_snapshots SET finished_at=now() WHERE class_id=$1',[td]);
   assert.deepEqual(await obs(td),publicPodium);
   await db.query("UPDATE live_start_snapshots SET entries=jsonb_set(entries,'{0,rider}','\"Renata\"') WHERE class_id=$1",[td]);
   assert.deepEqual(await obs(td),publicPodium);
   await db.query("UPDATE live_result_starts SET started_at=started_at+interval '1 second' WHERE class_id=$1",[td]);
   await login('authenticated',operator);
   assert.deepEqual(await stateSummary(td),{enabled:true,selection:{},visible:true});
   await assert.rejects(state(td,'publish'),{code:'22023'});
   assert.deepEqual(await stateSummary(td,'hide'),{enabled:true,selection:{},visible:false});
   await login('anon');
   assert.equal(await obs(td),null);
   await db.exec('RESET ROLE');
   assert.notEqual(await revision(),before);
   await login('authenticated',admin);
   await state(td,'publish',null,podium);
   await state(td,'configure',false);
   assert.equal(await obs(td),null);
   await state(td,'configure',true);
   assert.equal(await obs(td),null);
   await db.exec('RESET ROLE');
   assert.equal((await db.query<{count:number}>('SELECT count(*)::int count FROM live_result_starts')).rows[0]?.count,4);


   // Upgrade the same database to prove the new migration preserves existing state.
   await db.exec(migration('20261219105000_championship_jump_off_eligibility'));
   await db.query('UPDATE live_start_snapshots SET finished_at=NULL WHERE class_id=$1',[tie]);
   await db.query(`UPDATE live_start_snapshots SET entries=entries || '[{"position":8,"rider":"Alba","horse":"Lago","category":"3MY"},{"position":9,"rider":"Eva","horse":"Luz","category":"3MY"}]'::jsonb WHERE class_id=$1`,[tie]);
   await db.query(`INSERT INTO live_second_round_qualifiers
     SELECT class_id, 'p:'||version_id::text||':'||p FROM live_start_snapshots CROSS JOIN unnest(ARRAY[3,8]) p WHERE class_id=$1`,[tie]);
   await db.query(`INSERT INTO live_tracking SELECT class_id,version_id,ARRAY[6] FROM live_start_snapshots WHERE class_id=$1`,[tie]);
   const scoring=()=>db.query('SELECT * FROM provisional_live_results ORDER BY class_id,position').then(r=>r.rows);
   const scoringBefore=await scoring();
   await login('authenticated',operator);
   assert.equal((await obs(tie) as {category:string}).category,'INICIADOS MENOR');
   const currentCandidates=(await state(tie)).categories.find(c=>c.key==='terceramayor')!.entries;
   // More than two qualifiers and no finish: a valid completed first-round rider can be champion.
   assert.deepEqual(currentCandidates,['p:1','p:3','p:8','p:2']);
   await assert.rejects(state(tie,'save',null,{champion:'p:4'}),{code:'22023'}); // recorded status
   await assert.rejects(state(tie,'save',null,{champion:'p:9'}),{code:'22023'}); // no result
   await assert.rejects(state(tie,'save',null,{champion:'p:6'},'iniciadosmenor'),{code:'22023'}); // no-show
   await assert.rejects(state(tie,'save',null,{champion:'p:5'}),{code:'22023'}); // other category
   await state(tie,'publish',null,{champion:'p:2',runner_up:'p:8',third:'p:1'});
   assert.deepEqual((await obs(tie) as {champion:{rider:string;horse:string}}).champion,{rider:'Paz',horse:'Luna'});
   assert.ok((await state(tie)).categories.find(c=>c.key==='iniciadosmenor')?.entries.includes('p:5')); // no qualifiers in category
   await assert.rejects(state(dr,'save',null,{champion:'p:2'}),{code:'22023'}); // DR cut unchanged
   await login('authenticated',outsider);
   await assert.rejects(state(tie,'publish',null,{champion:'p:2',runner_up:'p:8',third:'p:1'}),{code:'42501'});
   await login('anon');
   assert.equal((await obs(tie) as {category:string}).category,'TERCERA MAYOR');
   await db.exec('RESET ROLE');
   assert.deepEqual(await scoring(),scoringBefore);
   await db.exec(migration('20261219105800_championship_all_jump_off_entries'));
   await login('authenticated',operator);
   const allCandidates=(await state(tie)).categories.find(c=>c.key==='terceramayor')!.entries;
   assert.ok(allCandidates.includes('p:9')); // registered, no mark, and not in the jump-off
   assert.ok(allCandidates.includes('p:4')); // recorded status does not decide a championship
   const fullList=await state(tie,'save',null,{champion:'p:9',runner_up:'p:4',third:'p:8'});
   assert.equal((fullList.selections as Record<string,{champion:string}>).terceramayor.champion,'p:9');
   await assert.rejects(state(tie,'save',null,{champion:'p:5'}),{code:'22023'}); // cross-category stays invalid
   await assert.rejects(state(dr,'save',null,{champion:'p:2'}),{code:'22023'}); // DR eligibility untouched
   assert.deepEqual((await obs(tie) as {champion:{rider:string;horse:string}}).champion,{rider:'Paz',horse:'Luna'});
   await db.exec('RESET ROLE');
   assert.deepEqual(await scoring(),scoringBefore);

 }finally{await db.close();}
});
