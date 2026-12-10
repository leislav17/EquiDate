import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterUnifiedRegistry, unifiedRegistry} from '../src/utils/feaVerification.ts';
import type {RegistryListRow} from '../src/utils/registry.ts';
const local=(name:string,club:string|null,category:string|null):RegistryListRow=>({type:'contest',candidate:{key:name,name,ambiguous:false},name,club,category});
const source=[{ordinal:1,name:'Ana Suárez',club:'Club Hípico',category:'Segunda',discipline:'Salto'},{ordinal:2,name:'Luz Ejemplo',club:null,category:'Pony',discipline:'Pony'}];
test('unified registry marks exact matches and direct imports and filters unchecked rows',()=>{
  const rows=unifiedRegistry([local('ANA SUAREZ','Club Hipico','segunda'),local('Otra','Otro','Primera')],source);
  assert.equal(rows.length,3);
  assert.equal(rows.find(row=>row.name==='ANA SUAREZ')?.feaVerified,true);
  assert.equal(rows.find(row=>row.name==='Luz Ejemplo')?.type,'fea');
  assert.deepEqual(filterUnifiedRegistry(rows,'',true).map(row=>row.name),['Otra']);
  assert.deepEqual(filterUnifiedRegistry(rows,'luz pony',false).map(row=>row.name),['Luz Ejemplo']);
});
test('a club/category mismatch, a name alone, or an ambiguous match never receives a local tick',()=>{
  for(const locals of [[local('Ana Suarez','Distinto','Segunda')],[local('Ana Suarez','Club Hipico','Primera')],[local('Ana Suarez',null,null)],[local('Ana Suarez','Club Hipico','Segunda'),local('ANA SUÁREZ','Club Hipico','Segunda')]]) {
    const rows=unifiedRegistry(locals,source);
    assert.equal(rows.filter(row=>row.type==='contest' && row.feaVerified).length,0);
    assert.equal(rows.filter(row=>row.type==='fea').length,2);
  }
  assert.equal(unifiedRegistry([local('Luz Ejemplo',null,null)],[{...source[1],category:null}]).find(row=>row.type==='contest')?.feaVerified,false);
});
test('an empty source keeps every EquiDate row and verifies none',()=>{
  const rows=unifiedRegistry([local('Ana Suarez','Club Hipico','Segunda')],[]);
  assert.equal(filterUnifiedRegistry(rows,'',true).length,1);
});
test('horse result references never count as independent FEA evidence',()=>{
  const horse={...local('Ana Suarez','Club Hipico','Segunda'),resultClub:{value:'Club Hipico',date:'2026-12-09'},resultCategory:{value:'Segunda',date:'2026-12-09'}};
  assert.equal(unifiedRegistry([horse],source,'horse').find(row=>row.type==='contest')?.feaVerified,false);
  assert.equal(unifiedRegistry([local('Ana Suarez','Club Hipico','Segunda')],source,'horse').find(row=>row.type==='contest')?.feaVerified,true);
});

test('rider names in surname-first and given-name-first order match with the same club and category',()=>{
  const rider=local('Ana María de la Vega','Club Hípico','Segunda');
  const fea=[{...source[0],name:'De la Vega, Ana Maria'}];
  const rows=unifiedRegistry([rider],fea);
  assert.equal(rows.length,1);
  assert.equal(rows[0].name,'Ana María de la Vega');
  assert.equal(rows[0].feaVerified,true);
  assert.equal(unifiedRegistry([rider],fea,'horse').filter(x=>x.type==='contest' && x.feaVerified).length,0);
  assert.equal(unifiedRegistry([rider],[{...fea[0],name:'Vega de la Ana Maria'}]).length,2);
});
test('an ambiguous reordered name or different club/category does not verify a rider',()=>{
  const rider=local('Ana Suárez','Club Hípico','Segunda');
  const swapped={...source[0],ordinal:3,name:'Suárez Ana'};
  assert.equal(unifiedRegistry([rider],[source[0],swapped]).find(x=>x.type==='contest')?.feaVerified,false);
  assert.equal(unifiedRegistry([rider,local('Suárez Ana','Club Hípico','Segunda')],[swapped]).filter(x=>x.type==='contest' && x.feaVerified).length,0);
  assert.equal(unifiedRegistry([rider],[{...swapped,club:'Otro'}]).find(x=>x.type==='contest')?.feaVerified,false);
  assert.equal(unifiedRegistry([rider],[{...swapped,category:'Primera'}]).find(x=>x.type==='contest')?.feaVerified,false);
});
