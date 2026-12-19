import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

test('official championships are admin-managed and publicly readable only when both contest and classification are published', async () => {
  const db = new PGlite();
  const event = '10000000-0000-0000-0000-000000000001';
  const hidden = '10000000-0000-0000-0000-000000000002';
  const entries = [{ position: 1, rider: 'Ana Pérez', horse: 'Luna Z' }, { position: 5, rider: 'Luz Gil', horse: 'Cielo', club: null }];
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA equidate_private;
      CREATE TABLE public.events(id uuid PRIMARY KEY, status text NOT NULL);
      GRANT SELECT ON public.events TO anon, authenticated;
      CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT current_setting('fixture.is_admin',true) = 'yes'$$;
      INSERT INTO public.events VALUES ('${event}','published'),('${hidden}','draft');
    `);
    await db.exec(readFileSync('supabase/migrations/20261219151800_official_championship_results.sql','utf8'));
    const insert = (eventId: string, published: boolean, rows: unknown) =>
      db.query<{id:string;updated_at:string}>(`INSERT INTO public.championship_results(event_id,title,category,height_label,published,entries)
        VALUES($1,'Nacional','PRIMERA','1.50m',$2,$3) RETURNING id,updated_at::text`,[eventId,published,rows]);
    const rows = () => db.query<{ entries:unknown }>('SELECT entries FROM public.championship_results');
    await db.exec("SET ROLE anon");
    await assert.rejects(insert(event,true,entries),{code:'42501'});
    await db.exec("RESET ROLE; SET ROLE authenticated; SELECT set_config('fixture.is_admin','no',false)");
    await assert.rejects(insert(event,true,entries),{code:'42501'});
    await db.exec("SELECT set_config('fixture.is_admin','yes',false)");
    await assert.rejects(insert(event,true,[]),{code:'23514'});
    await assert.rejects(insert(event,true,[{position:1,rider:'Ana',horse:'Luna',email:'private'}]),{code:'23514'});
    await assert.rejects(insert(event,true,[{position:2.5,rider:'Ana',horse:'Luna'}]),{code:'23514'});
    const draft = (await insert(event,false,entries)).rows[0]!;
    await insert(hidden,true,entries);
    assert.equal((await rows()).rows.length,2);
    await db.exec("RESET ROLE; SET ROLE anon");
    assert.equal((await rows()).rows.length,0);
    await db.exec("RESET ROLE; SET ROLE authenticated; SELECT set_config('fixture.is_admin','yes',false)");
    assert.equal((await db.query(`UPDATE public.championship_results SET published=true
      WHERE id=$1 AND updated_at=$2::timestamptz RETURNING id`,[draft.id,draft.updated_at])).rows.length,1);
    assert.equal((await db.query(`UPDATE public.championship_results SET title='stale'
      WHERE id=$1 AND updated_at=$2::timestamptz RETURNING id`,[draft.id,draft.updated_at])).rows.length,0);
    await db.exec("RESET ROLE; SET ROLE anon");
    assert.deepEqual((await rows()).rows,[{entries}]);
  } finally {
    await db.close();
  }
});
