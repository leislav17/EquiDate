import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('authorized club merge keeps the target; suppressions, stale forms and collisions are protected',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
   CREATE ROLE authenticated; CREATE ROLE anon;
   CREATE FUNCTION public.equidate_is_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.role',true)='admin' $$;
   CREATE FUNCTION public.equidate_can_edit_roster() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.role',true) IN ('editor','admin') $$;
   CREATE TABLE public.equidate_club_catalog(id uuid PRIMARY KEY,name text,code text,aliases text[]);
   ALTER TABLE public.equidate_club_catalog ENABLE ROW LEVEL SECURITY;
   GRANT SELECT,INSERT,UPDATE ON public.equidate_club_catalog TO authenticated;
   CREATE POLICY equidate_club_catalog_admin ON public.equidate_club_catalog FOR ALL TO authenticated
    USING (public.equidate_can_edit_roster()) WITH CHECK(public.equidate_can_edit_roster());
   INSERT INTO public.equidate_club_catalog VALUES
    ('00000000-0000-0000-0000-000000000001','Arelauquen Completo','ARE',ARRAY['Largo']),
    ('00000000-0000-0000-0000-000000000002','Arelauquen Solo','AS',ARRAY['A.S.','Solo','Árelauquen']),
    ('00000000-0000-0000-0000-000000000003','Tercero','TER',ARRAY['Otro']);
   CREATE TABLE public.historical_entries(club text);
   INSERT INTO public.historical_entries VALUES('Arelauquen Solo');
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261219103000_club_catalog_merge_delete.sql',import.meta.url),'utf8'));
  const target='00000000-0000-0000-0000-000000000001', source='00000000-0000-0000-0000-000000000002';
  const original={name:'Arelauquen Completo',code:'ARE',aliases:['Largo']};
  const alternate={name:'Arelauquen Solo',code:'AS',aliases:['A.S.','Solo','Árelauquen']};
  const revised={name:'Arelauquen Completo',code:'ARE',aliases:['Arelauquen','Largo']};
  const call=(op:string, t:string|null, expected:unknown, changed:unknown=null, from:string|null=null, fromExpected:unknown=null)=>db.query(
   'select public.equidate_manage_club_catalog($1,$2,$3,$4,$5,$6) ok',[op,t,expected,changed,from,fromExpected]
  );
  await db.exec(`SET ROLE authenticated; SET test.role='operator'`);
  await assert.rejects(call('merge',target,original,revised,source,alternate),/Sin permiso/);
  await db.exec(`SET test.role='editor'`);
  await assert.rejects(call('merge',target,{...original,code:null},revised,source,alternate),/club cambió/);
  await assert.rejects(call('merge',target,original,revised,source,{...alternate,code:null}),/otro club cambió/);
  await assert.rejects(call('merge',target,original,{...revised,aliases:['O.tró']},source,alternate),/ya pertenece a Tercero/);
  assert.equal((await db.query('select * from public.equidate_club_catalog')).rows.length,3);
  assert.deepEqual((await call('merge',target,original,revised,source,alternate)).rows,[{ok:true}]);
  const merged={...revised,aliases:['Arelauquen','Largo','Arelauquen Solo','AS','Solo']};
  assert.deepEqual((await db.query('select name,code,aliases from public.equidate_club_catalog where id=$1',[target])).rows,[merged]);
  assert.equal((await db.query('select id from public.equidate_club_catalog where id=$1',[source])).rows.length,0);
  await assert.rejects(db.query('delete from public.equidate_club_catalog'),/permission denied/);
  await assert.rejects(call('hide_inferred',null,{name:'Inferido',code:null,aliases:[]}),/Solo administradores/);
  await db.exec(`SET test.role='admin'`);
  await assert.rejects(call('hide_inferred',null,{name:'A.S.',code:null,aliases:[]}),/ya está en el catálogo/);
  await call('hide_inferred',null,{name:'Solo inferído',code:null,aliases:[]});
  await call('delete',target,merged);
  assert.deepEqual((await db.query('select public.equidate_deleted_club_catalog_keys() keys')).rows,[{keys:['ARE','ARELAUQUEN','ARELAUQUENCOMPLETO','ARELAUQUENSOLO','AS','LARGO','SOLO','SOLOINFERIDO']}]);
  await db.exec('RESET ROLE');
  assert.deepEqual((await db.query('select club from public.historical_entries')).rows,[{club:'Arelauquen Solo'}]);
  await db.exec('SET ROLE anon');
  await assert.rejects(db.query('select public.equidate_deleted_club_catalog_keys()'),/permission denied/);
 } finally {await db.close();}
});
