import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rosterEditorOrder,nextFeaFilter,nextRosterSort,passesFeaFilter,sortRosterTable,type RosterSortColumn} from '../src/utils/rosterTable.ts';

const fixtures=[
 {number:20,name:'Álvaro',club:'Club Z',category:'Tercera Mayor',origin:'FEA · Salto',verified:true},
 {number:3,name:'Belén',club:null,category:'Primera',origin:'EquiDate',verified:false},
 {number:81,name:'Camila',club:'Club A',category:'Segunda',origin:'Concursos de EquiDate',verified:false},
];
const ids=(rows:typeof fixtures)=>rows.map(r=>r.number);
test('each data heading cycles ascending, descending, back to baseline',()=>{
 const expected:Record<RosterSortColumn,[number[],number[]]>={number:[[3,20,81],[81,20,3]],name:[[20,3,81],[81,3,20]],
  club:[[81,20,3],[20,81,3]],category:[[3,81,20],[20,81,3]],origin:[[81,3,20],[20,3,81]]};
 for(const column of Object.keys(expected) as RosterSortColumn[]){
  const up=nextRosterSort(null,column);
  const down=nextRosterSort(up,column);
  const reset=nextRosterSort(down,column);
  assert.deepEqual(ids(sortRosterTable(fixtures,up)),expected[column][0],column);
  assert.deepEqual(ids(sortRosterTable(fixtures,down)),expected[column][1],column);
  assert.equal(reset,null);
  assert.deepEqual(ids(sortRosterTable(fixtures,reset)),[3,20,81]);
 }
 assert.deepEqual(nextRosterSort(nextRosterSort(null,'name'),'club'),{column:'club',direction:'ascending'});
});

test('FEA cycles checked, unchecked and everyone independently of sorting',()=>{
 const checked=nextFeaFilter('all'),unchecked=nextFeaFilter(checked),all=nextFeaFilter(unchecked);
 const visible=(filter:typeof all)=>sortRosterTable(fixtures.filter(r=>passesFeaFilter(filter,r.verified)),{column:'number',direction:'descending'});
 assert.deepEqual(ids(visible(checked)),[20]);
 assert.deepEqual(ids(visible(unchecked)),[81,3]);
 assert.deepEqual(ids(visible(all)),[81,20,3]);
});

test('editor sorts all filtered rows before pagination, with a safe default and stable ties',()=>{
 assert.deepEqual(rosterEditorOrder(null,'rider'),[{column:'number',ascending:true,nullsFirst:false}]);
 assert.deepEqual(rosterEditorOrder({column:'name',direction:'descending'},'rider'),[
   {column:'name',ascending:false,nullsFirst:false},{column:'number',ascending:true,nullsFirst:false},
 ]);
 assert.deepEqual(rosterEditorOrder({column:'number',direction:'descending'},'horse'),[
   {column:'number',ascending:false,nullsFirst:false},
 ]);
 assert.deepEqual(rosterEditorOrder({column:'category',direction:'ascending'},'horse'),rosterEditorOrder(null,'horse'));
});
