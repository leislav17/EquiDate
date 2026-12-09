import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('published order corrections preserve live marks, official records and permissions', async () => {
  const db = new PGlite();
  const c = '00000000-0000-0000-0000-000000000001';
  const v = '00000000-0000-0000-0000-000000000002';
  const rev = '00000000-0000-0000-0000-000000000003';
  const i = '00000000-0000-0000-0000-000000000004';
  const old = [{ position: 1, rider: 'Ana', horse: 'Nube', scheduledTime: '09:00' }, { position: 2, rider: 'Bea', horse: 'Sol' }];
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create function public.equidate_is_admin() returns boolean language sql as
        $$ select current_setting('app.test_admin', true) = 'yes' $$;
      create table competition_classes(id uuid primary key);
      create table start_list_versions(id uuid primary key,class_id uuid,entries jsonb,source_name text);
      create table start_lists(class_id uuid primary key,version_id uuid,revision uuid,updated_at timestamptz);
      create table live_start_snapshots(class_id uuid primary key,version_id uuid,entries jsonb);
      create table provisional_live_results(class_id uuid,start_version_id uuid,position integer,obstacle_faults integer,time_seconds numeric);
      create table live_result_outcomes(class_id uuid,entry_key text);
      create table rider_associations(source text primary key,identity uuid,reason text,canonical_name text,name_variants text[]);
      create table official_fixture(id integer, faults integer, seconds numeric);
      insert into official_fixture values (1,4,58.42);`);
    await db.exec(readFileSync('supabase/migrations/20261209193000_edit_published_start_entry.sql','utf8'));
    await db.query('insert into competition_classes values ($1)', [c]);
    await db.query("insert into start_list_versions values ($1,$2,$3,'original.pdf')", [v,c,JSON.stringify(old)]);
    await db.query('insert into start_lists values ($1,$2,$3,now())',[c,v,rev]);
    await db.query('insert into live_start_snapshots values ($1,$2,$3)',[c,v,JSON.stringify(old)]);
    await db.query('insert into provisional_live_results values ($1,$2,1,4,58.42)',[c,v]);
    await db.query("insert into rider_associations values ($1,$3,'verificada','Ana',array['A. Ana']),($2,$3,'verificada','Bea',array['B. Bea'])",[`start:${v}:1`,`start:${v}:2`,i]);
    const edit = (r:string, rider:string, horse:string, club:string|null, category:string|null, yes=false) =>
      db.query('select equidate_edit_published_start_entry($1,$2,1,$3,$4,$5,$6,$7)',[c,r,rider,horse,club,category,yes]);
    await db.exec('set role anon');
    await assert.rejects(edit(rev,'Ana','Nube','Club',null),{code:'42501'});
    await db.exec('reset role; set role authenticated');
    await assert.rejects(edit(rev,'Ana','Nube','Club',null),{code:'42501'});
    await db.exec("select set_config('app.test_admin','yes',false)");
    await assert.rejects(edit(rev,'Ana','Brisa',null,'Segunda'),{code:'P4201'});
    await edit(rev,'Ana','Brisa',null,'Segunda',true);
    await assert.rejects(edit(rev,'Ana','Nube',null,null,true),{code:'40001'});
    await db.exec('reset role');
    const head = (await db.query<{version_id:string;revision:string}>('select version_id,revision from start_lists')).rows[0];
    assert.notEqual(head.version_id,v);
    const snap = (await db.query<{version_id:string;entries:unknown[]}>('select version_id,entries from live_start_snapshots')).rows[0];
    assert.equal(snap.version_id,v);
    assert.deepEqual(snap.entries, [{...old[0], horse:'Brisa', category:'Segunda'},old[1]]);
    assert.deepEqual((await db.query('select obstacle_faults,time_seconds from provisional_live_results')).rows,[{obstacle_faults:4,time_seconds:'58.42'}]);
    assert.deepEqual((await db.query('select * from official_fixture')).rows,[{id:1,faults:4,seconds:'58.42'}]);
    assert.deepEqual((await db.query('select entries from start_list_versions where id=$1',[v])).rows,[{entries:old}]);
    assert.equal((await db.query('select * from rider_associations where source like $1',[`start:${head.version_id}:%`])).rows.length,2);
    await db.exec("update live_start_snapshots set entries=jsonb_set(entries,'{0,horse}','\"Otro\"')");
    await db.exec('set role authenticated');
    await assert.rejects(edit(head.revision,'Ana','Brisa','Club','Segunda'),{code:'P4202'});
    await db.exec('reset role');
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from start_list_versions')).rows[0].n,2);
  } finally { await db.close(); }
});
