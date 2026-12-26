import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feaVerifiedRosterRoots} from '../src/utils/feaVerification.ts';
import type {Profile,Seed} from '../src/utils/numberedRegistry.ts';

const row=(number:number,name:string,source_key:string,overrides:Partial<Profile>={}):Profile=>({
  number,name,source_key,kind:'rider',club:'Club Hípico Argentino',category:'Primera',
  merged_into:null,revision:'test',edited:false,...overrides
});
const ref=(...profiles:Profile[])=>new Map<string,Seed>(profiles.map(p=>[p.source_key,{
  source_key:p.source_key,kind:p.kind,name:p.name,club:p.club,category:p.category
}]));

test('FEA tick survives editing the direct FEA profile name, club and category',()=>{
  const fea=row(3185,'JUSTO CARLOS ALBARRACIN','fea:current:65');
  const edited={...fea,name:'JUSTO ALBARRACIN',club:'Club City Bell',category:'Segunda',edited:true};
  assert.deepEqual([...feaVerifiedRosterRoots([edited],ref(fea))],[3185]);
});

test('FEA tick follows a merged FEA profile even when the surviving local name differs',()=>{
  const fea=row(3821,'Cesaroni Lucrecia Sofia','fea:current:701',{merged_into:686});
  const local=row(686,'LUCRECIA CESARONI','contest:manual:686',{edited:true,club:'CHA',category:'1RA'});
  const alias=row(10911,'LUCRECIA SOFIA CESARONI','contest:alias:10911',{merged_into:686});
  assert.deepEqual([...feaVerifiedRosterRoots([local,fea,alias],ref(fea))],[686]);
});

test('FEA tick follows merge chains and applies to horses independent of fields',()=>{
  const fea=row(10,'CABALLO UNO','fea:current:2',{kind:'horse',merged_into:11});
  const alias=row(11,'CABALLO 1','contest:horse:alias',{kind:'horse',merged_into:12});
  const local=row(12,'CABALLO UNO Z','contest:horse:local',{kind:'horse',edited:true,club:null,category:null});
  assert.deepEqual([...feaVerifiedRosterRoots([fea,alias,local],ref(fea))],[12]);
});

test('unlinked exact matches keep conservative behavior; ambiguous or inactive references do not verify',()=>{
  const fea=row(1,'Ana Suarez','fea:current:1');
  const same=row(2,'SUAREZ ANA','local:2');
  const duplicate=row(3,'ANA SUAREZ','local:3');
  const other=row(4,'Ana Maria Suarez','local:4');
  const inactive=row(5,'Otra persona','fea:inactive:1');
  assert.deepEqual([...feaVerifiedRosterRoots([fea,same,other,inactive],ref(fea))].sort((a,b)=>a-b),[1,2]);
  assert.deepEqual([...feaVerifiedRosterRoots([fea,same,duplicate,other,inactive],ref(fea))],[1]);
  assert.deepEqual([...feaVerifiedRosterRoots([inactive],new Map())],[]);
});

test('same fields on a horse do not inherit a rider reference',()=>{
  const fea=row(1,'ANA SUAREZ','fea:current:1');
  const horse=row(2,'ANA SUAREZ','contest:horse:1',{kind:'horse'});
  assert.deepEqual([...feaVerifiedRosterRoots([fea,horse],ref(fea))],[1]);
});
