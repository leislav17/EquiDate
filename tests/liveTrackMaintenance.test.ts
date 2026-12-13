import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('public track states share the on-course card styling and render only their title', async () => {
  const built=await build({entryPoints:['src/components/public/LiveTrackStatus.tsx'],write:false,bundle:true,format:'esm',platform:'node',jsx:'automatic'});
  const { LiveTrackStatus }=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
  const render=(title:string, children?:string)=>renderToStaticMarkup(createElement(LiveTrackStatus,{title},children));
  assert.match(render('En pista','Jinete de prueba · Caballo de prueba'),/En pista.*Jinete de prueba.*Caballo de prueba/);
  const style = (markup:string)=>markup.match(/<section[^>]*class="([^"]+)"/)?.[1];
  for (const title of ['Acondicionamiento de pista', 'Prueba detenida', 'Prueba terminada']) {
    const card = render(title);
    assert.equal(style(card), style(render('En pista','binomio')));
    assert.equal(card.replace(/<[^>]+>/g, ''), title);
  }
});

test('only assigned active operators can set maintenance per live class; public sharing is respected', async () => {
  const db=new PGlite();
  const event='00000000-0000-0000-0000-000000000001', first='00000000-0000-0000-0000-000000000002',
    second='00000000-0000-0000-0000-000000000003', user='00000000-0000-0000-0000-000000000004',
    other='00000000-0000-0000-0000-000000000005', noLive='00000000-0000-0000-0000-000000000006';
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,banned_until timestamptz);
      CREATE TABLE events(id uuid PRIMARY KEY,end_date date,status text,discipline text);
      CREATE TABLE competition_classes(id uuid PRIMARY KEY,event_id uuid);
      CREATE TABLE external_event_assignments(user_id uuid,event_id uuid);
      CREATE TABLE live_result_starts(class_id uuid PRIMARY KEY,public_visible boolean);
      CREATE TABLE sample_live(class_id uuid PRIMARY KEY,current_position integer,live_order integer[],faults integer,seconds numeric);
      GRANT SELECT ON events,competition_classes,live_result_starts TO anon,authenticated;`);
    await db.exec(readFileSync('supabase/migrations/20261209205000_live_track_maintenance.sql','utf8'));
    await db.query("INSERT INTO auth.users VALUES($1,'{\"equidate_external\":true}',NULL),($2,'{\"equidate_external\":true}',NULL)",[user,other]);
    await db.query("INSERT INTO events VALUES($1,current_date,'published','jumping')",[event]);
    await db.query("INSERT INTO competition_classes VALUES($1,$4),($2,$4),($3,$4)",[first,second,noLive,event]);
    await db.query('INSERT INTO external_event_assignments VALUES($1,$2)',[user,event]);
    await db.query('INSERT INTO live_result_starts VALUES($1,true),($2,false)',[first,second]);
    await db.query("INSERT INTO sample_live VALUES($1,7,ARRAY[7,3,4],4,66.2)",[first]);
    const set=(id:string,active:boolean|null)=>db.query<{active:boolean}>('SELECT equidate_live_track_maintenance($1,$2) active',[id,active]);
    const identity=(id:string)=>db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('SET ROLE anon');
    await assert.rejects(set(first,true),{code:'42501'});
    await db.exec('RESET ROLE; SET ROLE authenticated');
    await identity(other);
    await assert.rejects(set(first,true),{code:'42501'});
    await identity(user);
    await assert.rejects(set(noLive,true),{code:'22023'});
    assert.equal((await set(first,null)).rows[0].active,false);
    for (const id of [first,first,second]) assert.equal((await set(id,true)).rows[0].active,true);
    await db.exec('RESET ROLE; SET ROLE anon');
    assert.deepEqual((await db.query('SELECT class_id FROM live_track_maintenance')).rows,[{class_id:first}]);
    await db.exec('RESET ROLE; SET ROLE authenticated');
    assert.equal((await set(second,null)).rows[0].active,true); // operator can read the hidden class
    assert.equal((await set(first,false)).rows[0].active,false);
    assert.equal((await set(first,null)).rows[0].active,false);
    await db.exec('RESET ROLE');
    assert.deepEqual((await db.query('SELECT * FROM sample_live')).rows,[{class_id:first,current_position:7,live_order:[7,3,4],faults:4,seconds:'66.2'}]);
    await db.exec("UPDATE events SET end_date=current_date-3; SET ROLE authenticated;");
    await assert.rejects(set(second,false),{code:'42501'});
  } finally { await db.close(); }
});
