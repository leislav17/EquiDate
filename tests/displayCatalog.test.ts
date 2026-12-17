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
  ['INIC','Iniciados','INIC'],['IMA','Iniciados Mayor','INIC MY'],['IME','Iniciados Menor','INIC MN'],['Esc','Escuela','ESC'],
 ]) assert.deepEqual(labels.category(raw),{name,short},raw);
 assert.equal(compactCategoryList('Tercera mayor / Tercera menor · Segunda y Primera'),'3RA MY / 3RA MN / 2DA / 1RA');
 assert.equal(compactCategoryList('IMA / IME'),'INIC MY / INIC MN');
 assert.equal(compactCategoryList('I MA / I M E / E M A / E ME'),'INIC MY / INIC MN / ESC MY / ESC MN');
 assert.equal(compactCategoryList('I MY / I MN / E MY / E MN'),'INIC MY / INIC MN / ESC MY / ESC MN');
 assert.deepEqual(labels.category('EMA'),{name:'Escuela Mayor',short:'ESC MY'});
 assert.deepEqual(labels.category('EME'),{name:'Escuela Menor',short:'ESC MN'});
 assert.equal(labels.category('MI').name,'MI');
 assert.equal(labels.category('MN').name,'MN');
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
