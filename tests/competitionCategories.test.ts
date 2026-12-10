import {test} from 'node:test';
import assert from 'node:assert/strict';
import {competitionCategoryLabel} from '../src/utils/competitionCategories.ts';
import {categoryKey,liveCategoryName,liveTimingCategory} from '../src/utils/competitionCatalog.ts';
import {matchKey} from '../src/utils/feaVerification.ts';
import {compareRegistryFields} from '../src/utils/numberedRegistry.ts';

import { liveStandings } from "../src/utils/liveStandings.ts";
test('known EquiDate and FEA aliases display a common name without inferring tiers',()=>{
 const expected:Record<string,string[]> = {
  Primera:['Primera','1RA','1.ª','1era'],
  Segunda:['SEGUNDA','2DA','2nda'],
  Tercera:['Tercera','3RA','3.ª'],
  'Tercera Mayor':['Tercera Mayores','3RA MY','3MY','3 MAY','3.ª Mayor'],
  'Tercera Menor':['Tercera Menor','3RA MN','3MN','3 MEN'],
  Escuela:['ESC','Escuela'],
  'Escuela Mayor':['EMAY','ESC MAY'],
  'Escuela Menor':['EMEN','ESC MEN'],
  Iniciados:['INIC','INI','Iniciados'],
  'Iniciados Mayor':['INI MAY','INIC Mayor'],
  'Iniciados Menor':['INI MEN','INIC Menor'],
  Amateur:['AMAT','AMT','Amateur'],
  Pony:['PONY','Poni'],
 };
 for(const [label,aliases] of Object.entries(expected))for(const alias of aliases){
  assert.equal(competitionCategoryLabel(alias),label,alias);
  assert.equal(categoryKey(alias),categoryKey(label),alias);
 }
 for(const unchanged of ['Preliminar May/Men','MY','MN','Libre 2','Cuarta Mayor','Escuela 80','Tercera 90',''])assert.equal(competitionCategoryLabel(unchanged),unchanged);
 assert.notEqual(categoryKey('ESC'),categoryKey('ESC MEN'));
 assert.notEqual(categoryKey('3RA'),categoryKey('3MY'));
 assert.equal(competitionCategoryLabel(null),'');
});

test('padrón comparison, live categories and time groups share alias equivalences',()=>{
 const original={name:'Noa de Prueba',club:'Club Ejemplo',category:'3MY'};
 const official={...original,category:'Tercera Mayor'};
 assert.equal(matchKey(original,'rider'),matchKey(official,'rider'));
 assert.notEqual(matchKey(original,'rider'),matchKey({...official,category:'Tercera'},'rider'));
 assert.deepEqual(compareRegistryFields(original,official),[]);
 assert.deepEqual(compareRegistryFields(original,{...official,category:'3MN'}),['category']);
 assert.equal(liveCategoryName(null,'3 MAY'),'Tercera Mayor');
 assert.equal(liveTimingCategory(null,'3 MAY'),'3 MAY');
});

test('live rankings share one group for equivalent labels but keep the tiers separate',()=>{
 const entries=['3RA MY','Tercera Mayor','3 MN','3ra'].map((category,i)=>({key:String(i),rider:'Demo '+i,horse:'Demo',category,
  mark:{obstacle_faults:0,time_seconds:55+i,phase2_faults:null,phase2_seconds:null}}));
 const result=liveStandings({name:'1,00 m TD'},entries,[],{});
 assert.deepEqual(result.groups.map(g=>[g.label,g.ranked.length]),[['Tercera Mayor',2],['Tercera Menor',1],['Tercera',1]]);
});
