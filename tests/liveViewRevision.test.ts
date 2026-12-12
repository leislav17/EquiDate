import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { liveViewPolling } from '../src/utils/liveViewPolling.ts';

test('only changed versions reload OBS and retain original refresh intervals', async () => {
  let clock = 0, probes = 0, fullReads = 0;
  let revision:string|null = null;
  let state = 'first rider';
  let ok = true;
  const refresh = liveViewPolling(() => clock, 60000);
  const run = () => refresh(async () => { probes++; return {ok,revision}; },
    async () => { fullReads++; return state; }, value => value !== 'error');
  assert.equal(await run(), 'first rider');
  for (let i=0; i<10; i++) {clock+=3000; assert.equal(await run(), undefined);}
  assert.deepEqual({probes,fullReads},{probes:11,fullReads:1});
  revision='new'; state='next rider'; clock+=3000;
  assert.equal(await run(),'next rider');
  revision='final'; state='error';
  assert.equal(await run(),'error');
  state='closed'; assert.equal(await run(),'closed');
  assert.equal(await run(),undefined);
  clock+=60000; assert.equal(await run(),'closed');
  ok=false; state='legacy'; assert.equal(await run(),'legacy');
  ok=true; assert.equal(await run(),'legacy');
});

test('invalidate on result, rider, official replacement and OBS settings; isolate classes and anonymous writes', async () => {
  const db = new PGlite();
  const script = readFileSync('supabase/migrations/20261212204800_live_view_revision.sql','utf8');
  const dependencies = [...script.matchAll(/'([a-z_]+)'/g)].map(m=>m[1])
    .filter(name => /^(obs_|live_|manual_live_|start_list|provisional_live_results|result_lists|documents)/.test(name));
  const scope = '00000000-0000-0000-0000-00000000000';
  const [event, a, b] = [1,2,3].map(n=>scope+n);
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA equidate_private;
      CREATE TABLE events(id uuid primary key, name text, status text);
      CREATE TABLE competition_classes(id uuid primary key, name text, description text, catalog jsonb, live_format text, event_id uuid references events);
      GRANT SELECT ON events,competition_classes TO anon, authenticated;
      ${[...new Set(dependencies)].map(n=>`CREATE TABLE ${n}(class_id uuid references competition_classes on delete cascade, payload text);`).join('')}
      INSERT INTO events VALUES ('${event}','test','published');
      INSERT INTO competition_classes(id,event_id) VALUES ('${a}','${event}'),('${b}','${event}');`);
    await db.exec(script);
    const revision=async(id:string)=>(await db.query<{revision:string}>('select revision from live_view_revisions where class_id=$1',[id])).rows[0]?.revision;
    for (const table of ['provisional_live_results','live_tracking','live_result_starts','live_start_snapshots','obs_entry_settings','obs_start_order_settings','start_lists','result_lists','documents']) {
      const before=await revision(a);
      await db.exec(`insert into ${table} values ('${a}','one')`);
      const created=await revision(a); assert.ok(created); assert.notEqual(created,before);
      await db.exec(`update ${table} set payload='two' where class_id='${a}'`);
      const changed=await revision(a); assert.notEqual(changed,created);
      await db.exec(`delete from ${table} where class_id='${a}'`);
      assert.notEqual(await revision(a),changed);
      assert.equal(await revision(b),undefined);
    }
    const baseline=await revision(a);
    await db.exec(`BEGIN; insert into live_tracking values ('${a}','pending'); ROLLBACK;`);
    assert.equal(await revision(a),baseline);
    await db.exec('SET ROLE anon');
    assert.equal(await revision(a),baseline);
    await assert.rejects(db.exec("UPDATE live_view_revisions SET revision=gen_random_uuid()"),{code:'42501'});
    await db.exec("RESET ROLE; UPDATE events SET status='draft'; SET ROLE anon");
    assert.equal(await revision(a),undefined);
    await db.exec(`RESET ROLE; DELETE FROM competition_classes WHERE id='${a}'`);
    assert.equal(await revision(a),undefined);
  } finally { await db.close(); }
});
