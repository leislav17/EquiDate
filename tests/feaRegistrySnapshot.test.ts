import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('FEA is private, excludes other disciplines and does not expose incomplete snapshots', async()=>{
  const db=new PGlite();
  const ready='00000000-0000-0000-0000-000000000001', staging='00000000-0000-0000-0000-000000000002';
  try {
    await db.exec("create role anon; create role authenticated; create function public.equidate_is_admin() returns boolean language sql as $$ select current_setting('app.test_admin',true)='yes' $$;");
    await db.exec(readFileSync('supabase/migrations/20261209233000_fea_registry_snapshot.sql','utf8'));
    await db.query("insert into fea_registry_snapshots values($1,now(),true,'{}'),($2,now(),false,'{}')",[ready,staging]);
    await db.query("insert into fea_registry_entries values($1,1,'rider','Prueba','Salto',null,'Escuela'),($1,2,'rider','Prueba','Pony',null,'Pony'),($2,1,'horse','Ejemplo','Adiestramiento',null,null)",[ready,staging]);
    await assert.rejects(db.query("insert into fea_registry_entries values($1,3,'horse','Otro','Endurance',null,null)",[ready]),{code:'23514'});
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from fea_registry_entries'),{code:'42501'});
    await db.exec('reset role; set role authenticated');
    assert.equal((await db.query('select * from fea_registry_entries')).rows.length,0);
    await db.exec("select set_config('app.test_admin','yes',false)");
    assert.deepEqual((await db.query('select discipline from fea_registry_entries order by ordinal')).rows,[{discipline:'Salto'},{discipline:'Pony'}]);
    await assert.rejects(db.query('update fea_registry_snapshots set active=false'),{code:'42501'});
  } finally {await db.close();}
});
