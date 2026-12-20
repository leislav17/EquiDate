import test from 'node:test';
import assert from 'node:assert/strict';
import { distinctClubNames, compactCategoryList, makeDisplayCatalog } from '../src/utils/displayCatalog.ts';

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

test('rider search displays each registered club once after resolving its aliases', () => {
 const labels = makeDisplayCatalog({clubs:[
  { name:'Haras Solaguayre',code:null,aliases:['Hs Solaguayre','Solaguayre','H SOLAGUAYRE','HA. SOLAGUAYRE','HS. SOLAG','HRS. SOLAGUAYRE'] },
  { name:'Otro Club',code:'OC',aliases:[] },
 ],categories:[]});
 assert.deepEqual(distinctClubNames([
  'H SOLAGUAYRE','HA. SOLAGUAYRE','HS SOLAGUAYRE','Hs Solaguayre','HS. SOLAG','HARAS SOLAGUAYRE','HRS. SOLAGUAYRE',
  'OC','Otro Club','Club sin variante registrada','',
 ],labels),['Haras Solaguayre','Otro Club','Club sin variante registrada']);
});

test('OBS club display uses the saved code for full names or aliases and keeps uncoded names', () => {
 const labels = makeDisplayCatalog({clubs:[
  {name:'Centro Ecuestre Colón Asociación Civil',code:'CE COLON',aliases:['CECAC']},
  {name:'El Retoño Country Club',code:'EL RETOÑO CC',aliases:[]},
  {name:'Club sin sigla',code:null,aliases:[]},
 ],categories:[]});
 for (const value of ['Centro Ecuestre Colon Asociacion Civil','CECAC','CE COLON']) {
  assert.equal(labels.club(value).short,'CE COLON');
 }
 assert.equal(labels.club('El Retono Country Club').short,'EL RETOÑO CC');
 assert.equal(labels.club('Club sin sigla').short,'Club sin sigla');
 assert.equal(labels.club('Club no catalogado').short,'Club no catalogado');
 assert.equal(labels.club(null).short,'');
});
