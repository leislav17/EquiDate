import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeRosterCategories,rosterCategoryLabels,saveRosterCategories} from '../src/utils/rosterCategories.ts';

test('keeps the primary category and hides equivalent aliases in the same roster profile',()=>{
 assert.deepEqual(saveRosterCategories({category:'INIC',extra_categories:[' INICIADOS ',' Pony ','']}),{category:'INIC',extra_categories:['Pony']});
 assert.deepEqual(rosterCategoryLabels({category:'INIC',extra_categories:['Pony']}).map(c=>c.name.toUpperCase()),['INICIADOS','PONY']);
});

test('combines the categories in a merge without changing which category is primary',()=>{
 assert.deepEqual(mergeRosterCategories({category:'3MN',extra_categories:['Pony']},{category:'Children',extra_categories:['PONY']}),
   {category:'3MN',extra_categories:['Pony','Children']});
 assert.deepEqual(mergeRosterCategories({category:null},{category:'Amateur'}),{category:'Amateur',extra_categories:[]});
 assert.throws(()=>saveRosterCategories({category:'Pony',extra_categories:Array.from({length:9},(_,i)=>'Custom '+i)}),/nueve/);
});
