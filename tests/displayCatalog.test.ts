import test from 'node:test';
import assert from 'node:assert/strict';
import { compactCategoryList, makeDisplayCatalog } from '../src/utils/displayCatalog.ts';

test('recognized rider categories have a consistent name and small-screen label',()=>{
 const labels=makeDisplayCatalog();
 for(const [raw,name,short] of [
  ['3RA MY','Tercera Mayor','3RA MY'],['3MY','Tercera Mayor','3RA MY'],
  ['TER MEN','Tercera Menor','3RA MN'],['3 RA','Tercera','3RA'],
  ['2DA','Segunda','2DA'],['1RA','Primera','1RA'],['AMA','Amateur','AMT'],['AMT','Amateur','AMT'],['Amateur','Amateur','AMT'],
  ['ESC. MN','Escuela Menor','ESC MN'],['INIC. MAY','Iniciados Mayor','INIC MY'],
  ['INIC','Iniciados','INIC'],['Esc','Escuela','ESC'],
 ]) assert.deepEqual(labels.category(raw),{name,short},raw);
 assert.equal(compactCategoryList('Tercera mayor / Tercera menor · Segunda y Primera'),'3RA MY / 3RA MN / 2DA / 1RA');
 assert.equal(labels.category('Serie II').name,'Serie II');
});
test('admin aliases choose one full label and compact code; conflicting aliases are not guessed',()=>{
 const c=makeDisplayCatalog({clubs:[
    {name:'Club Hípico Militar San Jorge',code:'CHMSJ',aliases:['C. H. M. S. J.','Compartida']},
    {name:'Club Hípico San Jorge Village',code:'SJV',aliases:['Compartida']}
  ],categories:[{name:'Categoría Especial',code:'ESP',aliases:['Especial C']} ]});
 assert.deepEqual(c.club('c.h.m.s.j.'),{name:'Club Hípico Militar San Jorge',short:'CHMSJ'});
 assert.equal(c.club('Compartida').name,'Compartida');
 assert.equal(c.club('Club Hipico San Jorge Village').short,'SJV');
 assert.equal(c.club('Club desconocido').name,'Club desconocido');
 assert.equal(c.category('Especial C').name,'Categoría Especial');
 assert.equal(c.category('Especial C').short,'ESP');
});
