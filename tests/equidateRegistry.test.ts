import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {filterRegistryList,registryCandidates,registryExactNames,type RegistryRecord} from '../src/utils/registry.ts';

test('registry suggestions omit placeholders and never assert horse identity by name',()=>{
  const horses=registryCandidates([{id:'manual:123',name:'Ana',horses:['Nube','NÚBE','Sin caballo'],clubs:[],records:[]}],'horse');
  assert.equal(horses.length,1);
  assert.equal(horses[0].ambiguous,true);
  assert.equal(registryExactNames(horses,' nube ').length,1);
});

test('local registry is private to admins and leaves historical results intact',async()=>{
  const db=new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create function equidate_is_admin() returns boolean language sql as $$ select current_setting('app.test_admin',true)='yes' $$; create table official_fixture(category text); insert into official_fixture values ('Tercera');");
    await db.exec(readFileSync('supabase/migrations/20261209200000_equidate_registry.sql','utf8'));
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from equidate_registry'),{code:'42501'});
    await db.exec('reset role; set role authenticated');
    await assert.rejects(db.query("insert into equidate_registry(kind,name) values('rider','Ana')"),{code:'42501'});
    await db.exec("select set_config('app.test_admin','yes',false)");
    await db.query("insert into equidate_registry(kind,name,equidate_key) values('rider','Ana','manual:123')");
    await assert.rejects(db.query("insert into equidate_registry(kind,name,equidate_key) values('rider','Ana','manual:123')"),{code:'23505'});
    await db.query("update equidate_registry set category='Segunda'");
    assert.equal((await db.query('select category from equidate_registry')).rows.length,1);
    await db.exec("select set_config('app.test_admin','no',false)");
    assert.equal((await db.query('select * from equidate_registry')).rows.length,0);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select * from official_fixture')).rows,[{category:'Tercera'}]);
  } finally {await db.close();}
});

test('empty search lists saved and contest records; filter never adds unrelated matches',()=>{
  const fichas: RegistryRecord[] = [
    {id:'1',kind:'rider',name:'Ana Ávila',club:'Club Alemán',category:'Segunda',equidate_key:'ana',revision:'a'},
    {id:'2',kind:'rider',name:'Julia',club:null,category:null,equidate_key:null,revision:'b'},
  ];
  const concursos = [
    {key:'ana',name:'Ana A. (concurso)',ambiguous:false},
    {key:'maria',name:'María',ambiguous:false},
    {key:'julia-homonima',name:'Julia',ambiguous:false},
  ];
  assert.deepEqual(filterRegistryList(fichas,concursos,'  ').map(r=>r.name),['Ana Ávila','Julia','Julia','María']);
  assert.deepEqual(filterRegistryList(fichas,concursos,'AVILA segunda').map(r=>r.name),['Ana Ávila']);
  assert.deepEqual(filterRegistryList(fichas,concursos,'maria').map(r=>r.type),['contest']);
  assert.deepEqual(filterRegistryList(fichas,concursos,'Club Alemán').map(r=>r.name),['Ana Ávila']);
  assert.deepEqual(filterRegistryList(fichas,concursos,'Sin coincidencias'),[]);
});

test('club and category use latest published results by competition date; saved values win',()=>{
  const mk=(classId:string,kind:'start'|'result',club:string,category:string,created_at='2026-12-15')=>({
    classId,kind,source:classId,identity:'ana',row:{position:1,rider:'Ana',horse:'Nube',club,category},
    version:{id:classId,class_id:classId,created_at,source_name:'fixture.pdf',entries:[]},
  });
  const dates=new Map([['old','2026-11-19'],['latest','2026-12-09'],['order','2026-12-10'],['also','2026-12-09']]);
  const rider={id:'ana',name:'Ana',horses:['Nube'],clubs:[],records:[
    mk('latest','result','Club Alemán',''),mk('old','result','Hípico','Segunda'),mk('order','start','Otro','Primera'),
  ]};
  const c=registryCandidates([rider],'rider',dates);
  const [fromResult]=filterRegistryList([],c,'aleman segunda');
  assert.equal(fromResult.club,'Club Alemán');
  assert.equal(fromResult.category,'Segunda');
  assert.equal(fromResult.resultClub?.date,'2026-12-09');
  const ficha: RegistryRecord={id:'1',kind:'rider',name:'Ana',club:'Club confirmado',category:null,equidate_key:'ana',revision:'1'};
  const [saved]=filterRegistryList([ficha],c,'confirmado segunda');
  assert.equal(saved.club,'Club confirmado');
  assert.equal(saved.resultClub,undefined);
  assert.equal(saved.category,'Segunda');
  assert.deepEqual(filterRegistryList([ficha],c,'aleman'),[]);
  assert.equal(registryCandidates([{...rider,records:[...rider.records,mk('also','result','Otro club','')]}],'rider',dates)[0].resultClub,undefined);
  const [horse] = registryCandidates([rider],'horse',dates);
  assert.equal(horse.resultClub?.value,'Club Alemán');
  assert.equal(horse.resultCategory?.value,'Segunda');
  const [conflictingHorse]=registryCandidates([rider,{
    ...rider,id:'otro',name:'Otro',records:[mk('also','result','Otro club','')],
  }],'horse',dates);
  assert.equal(conflictingHorse.resultClub,undefined);
});
